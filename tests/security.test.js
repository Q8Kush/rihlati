'use strict';
// اختبارات هجوم: انتحال العنوان، الوصول لبيانات غيرك، الحقن، التلاعب بالمال، التسابق، وسلامة الدفتر المالي
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, PNG, sudanNow, addDays, db } = require('./helpers');

let app, admin, co, rival, ins, rivalIns;
const S = {};
const raw = (path, opts = {}) => fetch(app.base + path, opts);

test.before(async () => {
  app = await startApp();
  admin = client(app.base); co = client(app.base); rival = client(app.base); ins = client(app.base); rivalIns = client(app.base);
  await admin.login('boss@example.com', 'admin-pass-123');
  await admin.post('/api/admin/companies', { name: 'الشركة الضحية', phone: '0922200001', commissionPct: 5, ownerName: 'أحمد', ownerPhone: '0933200001', ownerPassword: 'company-pass-1' });
  await admin.post('/api/admin/companies', { name: 'المهاجم', phone: '0922200002', commissionPct: 5, ownerName: 'بكري', ownerPhone: '0933200002', ownerPassword: 'company-pass-2' });
  await admin.put('/api/admin/pricing', { account: { bank: 'بنك زول سيوبر', account: '999888', holder: 'زول سيوبر', note: '' } });
  // رصيد افتتاحي للشركتين (الحجز بيتقفل لو المحفظة ما بتغطي العمولة)
  for (const c of db.get().prepare('SELECT id FROM companies').all()) await admin.post(`/api/admin/wallets/${c.id}/adjust`, { amount: 2000000, note: 'رصيد اختبار' });
  await co.login('0933200001', 'company-pass-1');
  await rival.login('0933200002', 'company-pass-2');
  await co.put('/api/company/payment', { bank: 'بنك الخرطوم', account: '1234567', holder: 'الضحية', note: '', password: 'company-pass-1' });
  await co.post('/api/company/inspectors', { name: 'مضيف', phone: '0944200001', password: 'inspector-pass' });
  await rival.post('/api/company/inspectors', { name: 'مضيف منافس', phone: '0944200002', password: 'inspector-pass' });
  await ins.login('0944200001', 'inspector-pass');
  await rivalIns.login('0944200002', 'inspector-pass');
  const C = Object.fromEntries((await co.get('/api/cities')).data.cities.map((c) => [c.name, c.id]));
  S.C = C;
  S.v = (await co.post('/api/company/vehicles', { kind: 'bus', label: 'بص 1', plate: 'ض 1', seatCount: 40 })).data.id;
  S.trip = (await co.post('/api/company/trips', { vehicleId: S.v, fromCityId: C['الخرطوم'], toCityId: C['عطبرة'], departAt: `${addDays(sudanNow().date, 2)}T08:00`, basePrice: 100000 })).data.created[0];
  // رصيد للضحية
  const tp = await co.post('/api/company/wallet/topup?amount=500000&txn=SECTOP1', PNG, { 'content-type': 'image/png' });
  S.topup = tp.data.id;
});
test.after(async () => { await app.close(); });

async function bookConfirmed(seat, tripId = S.trip) {
  const p = client(app.base);
  const o = await p.post('/api/orders', { tripId, contactName: 'راكب تجربة', contactPhone: '0912777888', passengers: [{ seatNo: seat, name: 'راكب تجربة', phone: '0912777888', idType: 'passport', idNumber: 'P99' + seat + '000' }] });
  assert.equal(o.status, 200, JSON.stringify(o.data));
  await p.post(`/api/orders/${o.data.ref}/receipt?txn=SEC${seat}X${Date.now() % 100000}`, PNG, { 'content-type': 'image/png' });
  const id = db.get().prepare('SELECT id FROM orders WHERE ref = ?').get(o.data.ref).id;
  const c = await co.post(`/api/company/orders/${id}/confirm`);
  assert.equal(c.status, 200, JSON.stringify(c.data));
  return { ref: o.data.ref, id };
}

test('انتحال عنوان IP عبر X-Forwarded-For ما بيتجاوز حد محاولات الدخول', async () => {
  let blocked = false;
  for (let i = 0; i < 12; i++) {
    const r = await raw('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'rihlati', 'x-forwarded-for': `10.0.${i}.1` }, body: JSON.stringify({ phone: '0933200001', password: 'guess-' + i }) });
    if (r.status === 429) { blocked = true; break; }
  }
  assert.ok(blocked, 'لازم يتقفل الرقم بعد محاولات قليلة حتى مع تغيير العنوان');
});

test('ترويسات الأمان موجودة، والموقع مسموح لصفحاتنا (تتبع المضيف)', async () => {
  const r = await raw('/inspector');
  assert.match(r.headers.get('permissions-policy'), /geolocation=\(self\)/);
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin');
  const api = await raw('/api/health');
  assert.equal(api.headers.get('x-content-type-options'), 'nosniff');
});

test('روابط وكوكيز تالفة ما بتوقع الخادم', async () => {
  assert.equal((await raw('/api/orders/%E0%A4%A')).status, 400);
  assert.equal((await raw('/%E0%A4%A')).status, 400);
  assert.equal((await raw('/../../etc/passwd')).status, 404);
  assert.equal((await raw('/assets/..%2f..%2fserver.js')).status, 400);
  const r = await raw('/api/auth/me', { headers: { cookie: 'rh_session=%E0%A4%A' } });
  assert.equal(r.status, 200);
});

test('شركة ما تقدر تلمس بيانات شركة تانية (IDOR)', async () => {
  const { id } = await bookConfirmed(1);
  S.order1 = id;
  for (const [m, u, b] of [
    ['post', `/api/company/orders/${id}/cancel`, { reason: 'هجوم' }],
    ['post', `/api/company/orders/${id}/reject`, { reason: 'هجوم' }],
    ['get', `/api/company/orders/${id}/receipt`],
    ['get', `/api/company/trips/${S.trip}/board`],
    ['put', `/api/company/trips/${S.trip}/info`, { durationMin: 60 }],
    ['post', `/api/company/trips/${S.trip}/status`, { status: 'departed' }],
    ['post', `/api/company/trips/${S.trip}/cancel`],
    ['patch', `/api/company/vehicles/${S.v}`, { active: false }],
    ['del', `/api/company/vehicles/${S.v}`],
    ['get', `/api/company/topups/${S.topup}/receipt`],
  ]) {
    const r = await rival[m](u, b);
    assert.ok([403, 404].includes(r.status), `${m} ${u} رجع ${r.status}`);
  }
  // مضيف شركة تانية
  assert.equal((await rivalIns.get(`/api/inspector/trips/${S.trip}/manifest`)).status, 404);
  assert.equal((await rivalIns.post(`/api/inspector/trips/${S.trip}/status`, { status: 'departed' })).status, 404);
  const tk = db.get().prepare('SELECT id FROM tickets WHERE order_id = ?').get(id).id;
  assert.equal((await rivalIns.post('/api/inspector/board', { tripId: S.trip, items: [{ ticketId: tk, at: Date.now() }] })).status, 404);
  // الأدوار: شركة ما تدخل الإدارة، ومضيف ما يدخل الشركة
  assert.equal((await co.get('/api/admin/overview')).status, 403);
  assert.equal((await co.post(`/api/admin/topups/${S.topup}/approve`)).status, 403);
  assert.equal((await ins.get('/api/company/wallet')).status, 403);
  assert.equal((await client(app.base).get('/api/company/wallet')).status, 401);
});

test('حقن SQL في البحث والفلاتر ما بيأثر', async () => {
  for (const q of ["' OR 1=1 --", '"; DROP TABLE orders; --', '%', "\\' UNION SELECT password_hash FROM users --"]) {
    const a = await admin.get(`/api/admin/passengers?q=${encodeURIComponent(q)}`);
    assert.equal(a.status, 200);
    assert.ok(!JSON.stringify(a.data).includes('scrypt$'));
    assert.equal((await co.get(`/api/company/orders?q=${encodeURIComponent(q)}`)).status, 200);
    assert.equal((await admin.get(`/api/admin/audit?q=${encodeURIComponent(q)}`)).status, 200);
  }
  assert.ok(db.get().prepare('SELECT COUNT(*) AS n FROM orders').get().n >= 1, 'الجدول ما اتمسح');
  assert.equal((await admin.get(`/api/admin/orders?status=${encodeURIComponent("confirmed' OR '1'='1")}`)).status, 400);
});

test('المالية: الشحن يُعتمد مرة واحدة فقط وبالمبلغ الواصل فعلاً', async () => {
  const before = (await co.get('/api/company/wallet')).data.status.balance;
  assert.equal((await admin.post(`/api/admin/topups/${S.topup}/approve`, { amount: 900000 })).status, 400); // أكثر من المطلوب
  assert.equal((await admin.post(`/api/admin/topups/${S.topup}/approve`, { amount: -5 })).status, 400);
  // طلبين متزامنين للاعتماد: واحد بس ينجح
  const [a, b] = await Promise.all([admin.post(`/api/admin/topups/${S.topup}/approve`, { amount: 450000 }), admin.post(`/api/admin/topups/${S.topup}/approve`, { amount: 450000 })]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  assert.equal((await co.get('/api/company/wallet')).data.status.balance, before + 450000);
  // نفس رقم العملية ما بيتكرر حتى من شركة تانية
  assert.equal((await rival.post('/api/company/wallet/topup?amount=500000&txn=SECTOP1', PNG, { 'content-type': 'image/png' })).status, 409);
  // مبالغ عبثية
  assert.equal((await co.post('/api/company/wallet/topup?amount=-1000&txn=NEG001', PNG, { 'content-type': 'image/png' })).status, 400);
  assert.equal((await co.post('/api/company/wallet/topup?amount=1e15&txn=BIG001', PNG, { 'content-type': 'image/png' })).status, 400);
  assert.equal((await co.post('/api/company/wallet/topup?amount=60000&txn=HTML01', Buffer.from('<script>alert(1)</script>'), { 'content-type': 'image/png' })).status, 400);
});

test('المالية: الشراء ما بيتجاوز الرصيد حتى مع طلبات متزامنة', async () => {
  const bal = (await co.get('/api/company/wallet')).data.status.balance;
  const price = (await co.get('/api/company/wallet')).data.products.find((p) => p.key === 'verify_6').price;
  const n = Math.floor(bal / price) + 2;
  const rs = await Promise.all(Array.from({ length: n }, () => co.post('/api/company/purchase', { product: 'verify_6' })));
  const ok = rs.filter((r) => r.status === 200).length;
  assert.equal(ok, Math.floor(bal / price));
  assert.ok((await co.get('/api/company/wallet')).data.status.balance >= 0, 'الرصيد ما بقى سالب');
  assert.equal((await co.post('/api/company/purchase', { product: '__proto__' })).status, 400);
  assert.equal((await co.post('/api/company/purchase', { product: 'constructor' })).status, 400);
});

test('المالية: دفتر المحافظ وسجل العمليات للإضافة فقط', async () => {
  assert.throws(() => db.get().prepare('UPDATE wallet_tx SET amount = 99999999').run(), /append-only/);
  assert.throws(() => db.get().prepare('DELETE FROM wallet_tx').run(), /append-only/);
  assert.throws(() => db.get().prepare('DELETE FROM audit_log').run(), /append-only/);
  assert.throws(() => db.get().prepare("UPDATE audit_log SET action = 'x'").run(), /append-only/);
});

test('المالية: الشركة ما تلغي حجز بعد تحرك الرحلة عشان تسترجع العمولة', async () => {
  const { id } = await bookConfirmed(2);
  const bal = (await co.get('/api/company/wallet')).data.status.balance;
  db.get().prepare('UPDATE trips SET departed_at = ? WHERE id = ?').run(Date.now(), S.trip);
  const r = await co.post(`/api/company/orders/${id}/cancel`, { reason: 'تهرب من العمولة' });
  assert.equal(r.status, 409);
  assert.equal((await co.get('/api/company/wallet')).data.status.balance, bal);
  // الإدارة تقدر عند الضرورة
  assert.equal((await admin.post(`/api/admin/orders/${id}/cancel`, { reason: 'قرار إداري موثق' })).status, 200);
  // ولا تقدر تلغي الرحلة بعد تحركها
  assert.equal((await co.post(`/api/company/trips/${S.trip}/cancel`)).status, 409);
  db.get().prepare('UPDATE trips SET departed_at = NULL WHERE id = ?').run(S.trip);
});

test('المالية: إلغاء الرحلة يفتح استرداد كامل لكل مسافر دفع ويرجع العمولة', async () => {
  const t2 = (await co.post('/api/company/trips', { vehicleId: S.v, fromCityId: S.C['الخرطوم'], toCityId: S.C['عطبرة'], departAt: `${addDays(sudanNow().date, 3)}T08:00`, basePrice: 100000 })).data.created[0];
  const a = await bookConfirmed(5, t2);
  // حجز تاني إيصاله تحت المراجعة
  const p = client(app.base);
  const o = await p.post('/api/orders', { tripId: t2, contactName: 'سارة', contactPhone: '0912000999', passengers: [{ seatNo: 6, name: 'سارة', phone: '0912000999', idType: 'passport', idNumber: 'P6000001' }] });
  await p.post(`/api/orders/${o.data.ref}/receipt?txn=SECREV1`, PNG, { 'content-type': 'image/png' });
  const bal = (await co.get('/api/company/wallet')).data.status.balance;
  const r = await co.post(`/api/company/trips/${t2}/cancel`);
  assert.equal(r.status, 200);
  assert.equal(r.data.refunds, 2);
  assert.equal((await co.get('/api/company/wallet')).data.status.balance, bal + 5000); // رجعت عمولة الحجز المؤكد
  const reqs = (await co.get('/api/company/cancel-requests?status=approved')).data.requests.filter((x) => [a.ref, o.data.ref].includes(x.ref));
  assert.equal(reqs.length, 2);
  assert.ok(reqs.every((x) => x.refundAmount === 100000));
  // المسافر يشوف الاسترداد في تذكرته
  const ex = await client(app.base).get(`/api/orders/${o.data.ref}/extras?p=0912000999`);
  assert.equal(ex.data.cancelRequest.status, 'approved');
  // إلغاء مكرر ما بيكرر الاسترداد
  const again = await co.post(`/api/company/trips/${t2}/cancel`);
  assert.equal(again.data.refunds, 0);
});

test('المالية: الإيرادات ما بتحسب التعديلات اليدوية', async () => {
  const id = db.get().prepare("SELECT id FROM companies WHERE name = 'المهاجم'").get().id;
  const before = (await admin.get('/api/admin/overview?days=7')).data.kpis.revenue.value;
  assert.equal((await admin.post(`/api/admin/wallets/${id}/adjust`, { amount: -70000, note: 'تصحيح خطأ' })).status, 200);
  assert.equal((await admin.get('/api/admin/overview?days=7')).data.kpis.revenue.value, before);
  assert.equal((await admin.post(`/api/admin/wallets/${id}/adjust`, { amount: 0, note: 'صفر' })).status, 400);
  assert.equal((await admin.post(`/api/admin/wallets/${id}/adjust`, { amount: 5, note: '' })).status, 400);
});

test('الجلسات: الإدارة 12 ساعة، والخروج يلغي الجلسة فعلاً', async () => {
  const s = db.get().prepare("SELECT s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.role = 'admin' ORDER BY s.expires_at DESC LIMIT 1").get();
  assert.ok(s.expires_at - Date.now() <= 12 * 3600000 + 5000);
  const c = client(app.base);
  await c.login('0933200002', 'company-pass-2');
  assert.equal((await c.get('/api/company/wallet')).status, 200);
  await c.post('/api/auth/logout');
  assert.equal((await c.get('/api/company/wallet')).status, 401);
  // شركة موقوفة: جلستها تتقفل فوراً
  const rid = db.get().prepare("SELECT id FROM companies WHERE name = 'المهاجم'").get().id;
  await admin.patch(`/api/admin/companies/${rid}`, { active: false });
  assert.equal((await rival.get('/api/company/wallet')).status, 401);
  assert.equal((await rivalIns.get('/api/inspector/trips')).status, 401);
});

test('المسافر: ما يقدر يشوف أو يعدّل حجز غيره', async () => {
  const p = client(app.base);
  const o = await p.post('/api/orders', { tripId: S.trip, contactName: 'هالة', contactPhone: '0912343434', passengers: [{ seatNo: 9, name: 'هالة', phone: '0912343434', idType: 'passport', idNumber: 'P9000009' }] });
  const ref = o.data.ref;
  assert.equal((await p.get(`/api/orders/${ref}?phone=0911111111`)).status, 404);
  assert.equal((await p.get(`/api/orders/${ref}/extras?p=0911111111`)).status, 404);
  assert.equal((await p.post(`/api/orders/${ref}/cancel-request?p=0911111111`, { reason: 'هجوم', refundTo: 'حسابي' })).status, 404);
  assert.equal((await p.post('/api/orders/lookup', { items: [{ ref, phone: '0911111111' }] })).data.orders.length, 0);
  // المقعد ما بيتباع مرتين حتى بطلبات متزامنة
  const tries = await Promise.all(Array.from({ length: 6 }, (_, i) => client(app.base).post('/api/orders', { tripId: S.trip, contactName: 'سباق', contactPhone: '091200100' + i, passengers: [{ seatNo: 20, name: 'سباق', phone: '091200100' + i, idType: 'passport', idNumber: 'P20000' + i }] })));
  assert.equal(tries.filter((t) => t.status === 200).length, 1);
  // XSS مخزن: النص بيتحفظ كما هو والواجهة بتعرضه كنص
  const x = await client(app.base).post('/api/orders', { tripId: S.trip, contactName: '<img src=x onerror=alert(1)>', contactPhone: '0912565656', passengers: [{ seatNo: 21, name: '<script>alert(1)</script>', phone: '0912565656', idType: 'passport', idNumber: 'P2100001' }] });
  assert.equal(x.status, 200);
});
