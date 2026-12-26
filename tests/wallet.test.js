'use strict';
// النموذج الجديد (ديسمبر 2026): لا عمولة على التذاكر. المحفظة للشراء فقط (اشتراك، توثيق، إبراز).
// «احجز لأهلك»: المسافر بيدفع لحساب زول سيوبر، الإدارة بتأكد، وحق التذاكر بيتحوّل للشركة — وكل جنيه محسوب.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, PNG, sudanNow, addDays, db } = require('./helpers');

let app, admin, co, pub, cid;
const S = {};
const wallet = async () => (await co.get('/api/company/wallet')).data.status;
const owed = async () => (await admin.get(`/api/admin/payouts/${cid}`)).data.statement.owed;

test.before(async () => {
  app = await startApp();
  admin = client(app.base); co = client(app.base); pub = client(app.base);
  await admin.login('boss@example.com', 'admin-pass-123');
  await admin.post('/api/admin/companies', { name: 'شندي للسفريات', phone: '0922400001', commissionPct: 10, ownerName: 'عثمان', ownerPhone: '0933400001', ownerPassword: 'company-pass-1' });
  await co.login('0933400001', 'company-pass-1');
  cid = db.get().prepare('SELECT id FROM companies').get().id;
  await co.put('/api/company/payment', { bank: 'بنك الخرطوم', account: '1234567', holder: 'شندي', note: '', password: 'company-pass-1' });
  const C = Object.fromEntries((await co.get('/api/cities')).data.cities.map((c) => [c.name, c.id]));
  const v = (await co.post('/api/company/vehicles', { kind: 'bus', label: 'بص 1', plate: 'ش 1', seatCount: 40 })).data.id;
  S.trip = (await co.post('/api/company/trips', { vehicleId: v, fromCityId: C['الخرطوم'], toCityId: C['عطبرة'], departAt: `${addDays(sudanNow().date, 3)}T08:00`, basePrice: 100000 })).data.created[0];
});
test.after(() => app.close());

const book = (seat, forOther = false) => client(app.base).post('/api/orders', { tripId: S.trip, contactName: 'راكب', contactPhone: '0912888999', forOther, passengers: [{ seatNo: seat, name: 'راكب', phone: '0912888999', idType: 'passport', idNumber: 'P5' + seat + '0000' }] });
async function paid(seat, forOther) {
  const o = await book(seat, forOther);
  assert.equal(o.status, 200, JSON.stringify(o.data));
  await client(app.base).post(`/api/orders/${o.data.ref}/receipt?txn=W${seat}X${Date.now() % 100000}`, PNG, { 'content-type': 'image/png' });
  return { ref: o.data.ref, id: db.get().prepare('SELECT id FROM orders WHERE ref = ?').get(o.data.ref).id, total: o.data.total, fee: o.data.familyFee };
}

test('حجز عادي: الشركة تأكد، وما في أي خصم من محفظتها (لا عمولة)', async () => {
  assert.equal((await wallet()).balance, 0);
  assert.equal((await wallet()).bookable, true, 'المحفظة الفاضية ما بتقفل الحجز — المحفظة للشراء بس');
  const o = await paid(1, false);
  assert.equal((await co.post(`/api/company/orders/${o.id}/confirm`)).status, 200);
  assert.equal((await wallet()).balance, 0);
  assert.equal(db.get().prepare('SELECT COUNT(*) AS n FROM wallet_tx').get().n, 0);
});

test('«احجز لأهلك» قبل ضبط حساب زول سيوبر: الخدمة مقفولة', async () => {
  const r = await book(2, true);
  assert.equal(r.status, 409);
  assert.equal(r.data.code, 'family_unavailable');
  await admin.put('/api/admin/pricing', { account: { bank: 'بنك زول سيوبر', account: '999888', holder: 'زول سيوبر', note: '' } });
});

test('«احجز لأهلك»: الدفع لحسابنا، الشركة ما تأكد، الإدارة تأكد، والمستحق = المبلغ ناقص رسوم الخدمة', async () => {
  const o = await paid(3, true);
  S.fam = o;
  assert.ok(o.fee > 0);
  const view = await pub.get(`/api/orders/${o.ref}?phone=0912888999`);
  assert.equal(view.data.order.collect, 'platform');
  assert.equal((await co.post(`/api/company/orders/${o.id}/confirm`)).status, 409);
  assert.equal(await owed(), 0, 'قبل التأكيد ما في مستحق');
  assert.equal((await admin.post(`/api/admin/orders/${o.id}/confirm`)).status, 200);
  assert.equal(await owed(), o.total - o.fee);
  assert.equal((await wallet()).balance, 0, 'ولا خصم من المحفظة');
  const rev = (await admin.get('/api/admin/finance/summary?preset=today')).data.income;
  assert.equal(rev.lines.find((l) => l.key === 'family_fee').value, o.fee);
  assert.equal(rev.lines.find((l) => l.key === 'commission').value, 0);
});

test('التحويل للشركة: لازم رقم عملية ومبلغ مطابق، وما بيتكرر', async () => {
  const amount = await owed();
  assert.equal((await admin.post('/api/admin/payouts', { companyId: cid, amount, transferRef: '' })).status, 400);
  assert.equal((await admin.post('/api/admin/payouts', { companyId: cid, amount: amount + 1, transferRef: 'PAY-001' })).data.code, 'amount_changed');
  const r = await admin.post('/api/admin/payouts', { companyId: cid, amount, transferRef: 'PAY-001' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(await owed(), 0);
  assert.equal((await admin.post('/api/admin/payouts', { companyId: cid, amount: 0, transferRef: 'PAY-002' })).data.code, 'nothing_owed');
  const mine = (await co.get('/api/company/payouts')).data;
  assert.equal(mine.history[0].transferRef, 'PAY-001');
  assert.equal(mine.history[0].amount, amount);
  assert.throws(() => db.get().prepare('UPDATE payouts SET amount = 1').run(), /append-only/);
  assert.equal((await co.post('/api/admin/payouts', { companyId: cid, amount: 1, transferRef: 'X1' })).status, 403);
});

test('إلغاء بطلب المسافر بعد التحويل: الشركة احتفظت بجزء، والباقي يتخصم من التحويل الجاي', async () => {
  const r = await pub.post(`/api/orders/${S.fam.ref}/cancel-request`, { phone: '0912888999', reason: 'ظرف طارئ', refundTo: 'بنكك 123' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const reqId = db.get().prepare('SELECT id FROM cancel_requests WHERE order_id = ?').get(S.fam.id).id;
  const base = S.fam.total - S.fam.fee;
  assert.equal((await co.post(`/api/company/cancel-requests/${reqId}/decide`, { approve: true, refundAmount: 60000 })).status, 200);
  // الشركة احتفظت بـ (base − 60000)، واتحوّل ليها base ← عليها 60000 تتخصم
  assert.equal(await owed(), -60000);
  // الاسترداد للمسافر من الإدارة (الفلوس كانت عندنا)، ما من الشركة
  assert.equal((await co.post(`/api/company/cancel-requests/${reqId}/refunded`, { refundRef: 'RF-1' })).data.code, 'platform_collect');
  assert.equal((await admin.post(`/api/admin/cancel-requests/${reqId}/refunded`, { refundRef: 'RF-1' })).status, 200);
  // حجز أهل جديد: المستحق يتصافى مع الخصم
  const o2 = await paid(4, true);
  await admin.post(`/api/admin/orders/${o2.id}/confirm`);
  assert.equal(await owed(), (o2.total - o2.fee) - 60000);
  assert.ok(base > 0);
});

test('الشركة تلغي حجز أهل مؤكد: المسافر يسترد كامل المبلغ والشركة ما تستحق شي منه', async () => {
  const o = await paid(5, true);
  await admin.post(`/api/admin/orders/${o.id}/confirm`);
  const before = await owed();
  assert.equal((await co.post(`/api/company/orders/${o.id}/cancel`, { reason: 'عطل في البص' })).status, 200);
  assert.equal(await owed(), before - (o.total - o.fee));
  const cr = db.get().prepare('SELECT * FROM cancel_requests WHERE order_id = ?').get(o.id);
  assert.equal(cr.status, 'approved');
  assert.equal(cr.initiator, 'company');
  assert.equal(cr.refund_amount, o.total, 'حتى رسوم الخدمة ترجع للمسافر لأن الإلغاء ما منه');
});

test('سلامة الدفاتر: التحويلات مطابقة لبنودها وما في حجز اتحوّل أكتر من حقه', async () => {
  const I = (await admin.get('/api/admin/finance/integrity')).data;
  const failed = I.checks.filter((c) => !c.ok && c.level === 'err');
  assert.deepEqual(failed, []);
  assert.ok(I.checks.find((c) => c.key === 'payouts_sum').ok);
});
