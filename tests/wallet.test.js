'use strict';
// دقة محفظة الشركة: العمولة تنخصم تلقائياً عند التأكيد، وترجع بالضبط حسب من ألغى وكم اترد للمسافر،
// والرصيد لازم يغطي عمولة الحجوزات المعلقة — عشان ما في ثغرة تخلي الشركة تتهرب من العمولة
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, PNG, sudanNow, addDays, db } = require('./helpers');

let app, admin, co, pub, cid;
const S = {};
const bal = async () => (await co.get('/api/company/wallet')).data.status;
const ledger = (kind) => db.get().prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM wallet_tx WHERE company_id = ? AND kind = ?').get(cid, kind).s;

test.before(async () => {
  app = await startApp();
  admin = client(app.base); co = client(app.base); pub = client(app.base);
  await admin.login('boss@example.com', 'admin-pass-123');
  await admin.post('/api/admin/companies', { name: 'شندي للسفريات', phone: '0922400001', commissionPct: 10, ownerName: 'عثمان', ownerPhone: '0933400001', ownerPassword: 'company-pass-1' });
  await admin.put('/api/admin/pricing', { account: { bank: 'بنك زول سيوبر', account: '999888', holder: 'زول سيوبر', note: '' } });
  await co.login('0933400001', 'company-pass-1');
  cid = db.get().prepare('SELECT id FROM companies').get().id;
  await co.put('/api/company/payment', { bank: 'بنك الخرطوم', account: '1234567', holder: 'شندي', note: '', password: 'company-pass-1' });
  const C = Object.fromEntries((await co.get('/api/cities')).data.cities.map((c) => [c.name, c.id]));
  const v = (await co.post('/api/company/vehicles', { kind: 'bus', label: 'بص 1', plate: 'ش 1', seatCount: 40 })).data.id;
  S.trip = (await co.post('/api/company/trips', { vehicleId: v, fromCityId: C['الخرطوم'], toCityId: C['عطبرة'], departAt: `${addDays(sudanNow().date, 3)}T08:00`, basePrice: 100000 })).data.created[0];
});
test.after(() => app.close());

async function book(seat, extra = {}) {
  const p = client(app.base);
  const o = await p.post('/api/orders', { tripId: S.trip, contactName: 'راكب', contactPhone: '0912888999', passengers: [{ seatNo: seat, name: 'راكب', phone: '0912888999', idType: 'passport', idNumber: 'P5' + seat + '0000' }], ...extra });
  return o;
}
async function bookConfirmed(seat, extra) {
  const o = await book(seat, extra);
  assert.equal(o.status, 200, JSON.stringify(o.data));
  await client(app.base).post(`/api/orders/${o.data.ref}/receipt?txn=W${seat}X${Date.now() % 100000}`, PNG, { 'content-type': 'image/png' });
  const id = db.get().prepare('SELECT id FROM orders WHERE ref = ?').get(o.data.ref).id;
  assert.equal((await co.post(`/api/company/orders/${id}/confirm`)).status, 200);
  return { ref: o.data.ref, id };
}

test('محفظة فاضية: الحجز مقفول، وبعد الشحن يتفتح', async () => {
  const st = await bal();
  assert.equal(st.bookable, false);
  assert.ok(st.reasons.some((r) => r.includes('رصيد المحفظة صفر')));
  assert.equal((await book(1)).status, 409);
  await co.post('/api/company/wallet/topup?amount=60000&txn=WTOP01', PNG, { 'content-type': 'image/png' });
  const tp = db.get().prepare("SELECT id FROM topups WHERE payment_ref = 'WTOP01'").get().id;
  await admin.post(`/api/admin/topups/${tp}/approve`, {});
  assert.equal((await bal()).balance, 60000);
  assert.equal((await bal()).bookable, true);
});

test('الرصيد بيتحجز لعمولة الحجوزات المعلقة — ما ممكن تتراكم مديونية', async () => {
  // العمولة 10% من 100,000 = 10,000 لكل حجز. الرصيد 60,000 يغطي 6 حجوزات معلقة بس
  for (let s = 1; s <= 6; s++) assert.equal((await book(s)).status, 200);
  const st = await bal();
  assert.equal(st.reserved, 60000);
  assert.equal(st.available, 0);
  assert.equal(st.bookable, false);
  assert.equal((await book(7)).status, 409, 'السابع مرفوض لأن الرصيد ما بيغطي عمولته');
});

test('العمولة تنخصم تلقائياً عند التأكيد بالضبط، ومرة واحدة بس', async () => {
  await admin.post(`/api/admin/wallets/${cid}/adjust`, { amount: 1000000, note: 'رصيد' });
  db.get().prepare("UPDATE orders SET status = 'expired' WHERE status = 'held'").run(); // نفضّي المعلقات
  const before = (await bal()).balance;
  const o = await bookConfirmed(10);
  assert.equal((await bal()).balance, before - 10000);
  assert.equal((await co.post(`/api/company/orders/${o.id}/confirm`)).status, 409, 'تأكيد مرتين ما بيخصم مرتين');
  assert.equal((await bal()).balance, before - 10000);
  S.full = o;
});

test('طلب إلغاء من المسافر بدون استرداد: العمولة ما بترجع للشركة', async () => {
  const o = await bookConfirmed(11);
  const b0 = (await bal()).balance;
  const r = await pub.post(`/api/orders/${o.ref}/cancel-request`, { phone: '0912888999', reason: 'ظرف طارئ', refundTo: 'بنكك 123' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const reqId = db.get().prepare('SELECT id FROM cancel_requests WHERE order_id = ?').get(o.id).id;
  assert.equal((await co.post(`/api/company/cancel-requests/${reqId}/decide`, { approve: true, refundAmount: 0 })).status, 200);
  assert.equal((await bal()).balance, b0, 'الشركة احتفظت بالمبلغ كله، فالعمولة بتفضل');
});

test('طلب إلغاء من المسافر باسترداد نص المبلغ: نص العمولة بس يرجع', async () => {
  const o = await bookConfirmed(12);
  const b0 = (await bal()).balance;
  await pub.post(`/api/orders/${o.ref}/cancel-request`, { phone: '0912888999', reason: 'تغيير خطة', refundTo: 'بنكك 123' });
  const reqId = db.get().prepare('SELECT id FROM cancel_requests WHERE order_id = ?').get(o.id).id;
  await co.post(`/api/company/cancel-requests/${reqId}/decide`, { approve: true, refundAmount: 50000 });
  assert.equal((await bal()).balance, b0 + 5000);
});

test('الشركة تلغي حجز بنفسها: العمولة ترجع كاملة، والمسافر يتفتح له استرداد كامل لازم يتقفل برقم تحويل', async () => {
  const o = await bookConfirmed(13);
  const b0 = (await bal()).balance;
  assert.equal((await co.post(`/api/company/orders/${o.id}/cancel`, { reason: 'عطل في البص' })).status, 200);
  assert.equal((await bal()).balance, b0 + 10000);
  const cr = db.get().prepare('SELECT * FROM cancel_requests WHERE order_id = ?').get(o.id);
  assert.equal(cr.status, 'approved');
  assert.equal(cr.initiator, 'company');
  assert.equal(cr.refund_amount, 100000);
});

test('إلغاء الرحلة كلها: المسافر يسترد كل اللي دفعه حتى رسوم احجز لأهلك', async () => {
  const o = await bookConfirmed(14, { forOther: true });
  const ord = db.get().prepare('SELECT total, family_fee, commission FROM orders WHERE id = ?').get(o.id);
  assert.ok(ord.family_fee > 0);
  const b0 = (await bal()).balance;
  assert.equal((await co.post(`/api/company/trips/${S.trip}/cancel`)).status, 200);
  const cr = db.get().prepare('SELECT refund_amount FROM cancel_requests WHERE order_id = ?').get(o.id);
  assert.equal(cr.refund_amount, ord.total);
  // رجعت العمولة + رسوم احجز لأهلك لكل الحجوزات المؤكدة اللي لسه شغالة في الرحلة
  assert.ok((await bal()).balance >= b0 + ord.commission + ord.family_fee);
});

test('سلامة الدفاتر: كل الإرجاعات مضبوطة والدفتر ما بيتعدّل', async () => {
  const I = (await admin.get('/api/admin/finance/integrity')).data;
  const failed = I.checks.filter((c) => !c.ok && c.level === 'err');
  assert.deepEqual(failed, []);
  assert.throws(() => db.get().prepare('UPDATE wallet_tx SET amount = 0').run(), /append-only/);
  assert.throws(() => db.get().prepare('DELETE FROM wallet_tx').run(), /append-only/);
  // المجموع = الرصيد
  assert.equal((await bal()).balance, db.get().prepare('SELECT SUM(amount) AS s FROM wallet_tx WHERE company_id = ?').get(cid).s);
  assert.ok(ledger('commission') < 0 && ledger('refund') > 0);
});
