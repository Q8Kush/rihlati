'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, PNG, sudanNow, addDays, db } = require('./helpers');

let app, admin, co, ins;
const S = {};
const day = () => addDays(sudanNow().date, 2);

test.before(async () => {
  app = await startApp();
  admin = client(app.base); co = client(app.base); ins = client(app.base);
  await admin.login('boss@example.com', 'admin-pass-123');
  await admin.post('/api/admin/companies', { name: 'النيل للسفريات', phone: '0922000001', commissionPct: 5, ownerName: 'حسن', ownerPhone: '0933000001', ownerPassword: 'company-pass-1' });
  await admin.put('/api/admin/pricing', { account: { bank: 'بنك زول سيوبر', account: '999888', holder: 'زول سيوبر', note: '' } });
  await co.login('0933000001', 'company-pass-1');
  await co.put('/api/company/payment', { bank: 'بنك الخرطوم', account: '1234567', holder: 'النيل', note: '', password: 'company-pass-1' });
  await co.post('/api/company/wallet/topup?amount=2000000&txn=TOPJ01', PNG, { 'content-type': 'image/png' });
  await admin.post(`/api/admin/topups/${(await admin.get('/api/admin/topups')).data.topups[0].id}/approve`);
  await co.post('/api/company/inspectors', { name: 'مصطفى', phone: '0944000001', password: 'inspector-pass' });
  await ins.login('0944000001', 'inspector-pass');
  S.c = Object.fromEntries((await co.get('/api/cities')).data.cities.map((c) => [c.name, c.id]));
  S.v = [];
  for (let i = 1; i <= 4; i++) S.v.push((await co.post('/api/company/vehicles', { kind: 'bus', label: `بص ${i}`, plate: `ن ${i}`, seatCount: 40 })).data.id);
});
test.after(async () => { await app.close(); });

const mk = (v, from, to, at, extra = {}) => co.post('/api/company/trips', { vehicleId: v, fromCityId: S.c[from], toCityId: S.c[to], departAt: `${day()}T${at}`, basePrice: 120000, ...extra });

async function book(tripId, seats, opts = {}) {
  const p = client(app.base);
  const r = await p.post('/api/orders', {
    tripId, contactName: 'سلمى أحمد', contactPhone: '0912111222', idempotencyKey: opts.key,
    passengers: seats.map((s) => ({ seatNo: s, name: 'سلمى أحمد', phone: '0912111222', idType: 'passport', idNumber: 'P1234567' })),
  });
  return r;
}
async function confirm(ref) {
  await client(app.base).post(`/api/orders/${ref}/receipt?txn=T${ref}`, PNG, { 'content-type': 'image/png' });
  const o = db.get().prepare('SELECT id FROM orders WHERE ref = ?').get(ref);
  const r = await co.post(`/api/company/orders/${o.id}/confirm`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
}

test('معلومات الرحلة: المدة والوصول المتوقع والخدمات والسياسات', async () => {
  await co.put('/api/company/profile', { about: 'سفريات منذ 1998', baggage: 'شنطة 20 كيلو مجاناً', cancel: 'استرداد كامل قبل 24 ساعة' });
  const r = await mk(S.v[0], 'الخرطوم', 'عطبرة', '06:00', { durationMin: 300, amenities: ['ac', 'wifi', 'hack', 'ac'] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  S.t1 = r.data.created[0];
  const s = await client(app.base).get(`/api/trips?from=${S.c['الخرطوم']}&to=${S.c['عطبرة']}&date=${day()}`);
  const t = s.data.trips[0];
  assert.equal(t.arriveAt, `${day()}T11:00`);
  assert.equal(t.durationMin, 300);
  assert.deepEqual(t.amenities.map((a) => a.key), ['ac', 'wifi']);
  assert.deepEqual(t.rating, { avg: 0, count: 0 });
  const d = await client(app.base).get(`/api/trips/${S.t1}`);
  assert.equal(d.data.trip.policies.baggage, 'شنطة 20 كيلو مجاناً');
  assert.equal(d.data.trip.policies.cancel, 'استرداد كامل قبل 24 ساعة');
  // تعديل المدة لاحقاً
  assert.equal((await co.put(`/api/company/trips/${S.t1}/info`, { durationMin: 330, amenities: ['ac', 'wifi', 'usb'] })).status, 200);
  assert.equal((await client(app.base).get(`/api/trips/${S.t1}`)).data.trip.arriveAt, `${day()}T11:30`);
});

test('منع تكرار الحجز عند إعادة الإرسال (Idempotency)', async () => {
  const key = 'k_' + 'a'.repeat(30);
  const a = await book(S.t1, [1], { key });
  const b = await book(S.t1, [1], { key });
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  assert.equal(a.data.ref, b.data.ref);
  assert.equal(b.data.replayed, true);
  assert.equal(db.get().prepare('SELECT COUNT(*) AS n FROM orders WHERE idem_key = ?').get(key).n, 1);
  S.ref1 = a.data.ref;
  await confirm(S.ref1);
  // بدون مفتاح: نفس المقعد ممنوع (لا يُباع مرتين)
  assert.equal((await book(S.t1, [1])).status, 409);
});

test('حالة الرحلة والتتبع ومشاركته مع الأهل', async () => {
  const P = `?p=${encodeURIComponent('+249912111222')}`;
  let ex = (await client(app.base).get(`/api/orders/${S.ref1}/extras${P}`)).data;
  assert.ok(ex.trackToken && ex.trackToken.length >= 16);
  assert.equal(ex.live.status, '');
  assert.equal(ex.canRequestCancel, true);
  assert.equal(ex.canReview, false);
  assert.equal((await client(app.base).get(`/api/orders/${S.ref1}/extras?p=0999999999`)).status, 404);
  const tok = ex.trackToken;

  assert.equal((await ins.post(`/api/inspector/trips/${S.t1}/status`, { status: 'arrived' })).status, 409);
  assert.equal((await ins.post(`/api/inspector/trips/${S.t1}/location`, { lat: 15.6, lng: 32.5 })).status, 409); // قبل التحرك ممنوع
  assert.equal((await ins.post(`/api/inspector/trips/${S.t1}/status`, { status: 'boarding' })).status, 200);
  assert.equal((await ins.post(`/api/inspector/trips/${S.t1}/status`, { status: 'departed' })).status, 200);
  assert.equal((await ins.post(`/api/inspector/trips/${S.t1}/location`, { lat: 15.6, lng: 32.53, acc: 12 })).status, 200);
  assert.equal((await ins.post(`/api/inspector/trips/${S.t1}/location`, { lat: 200, lng: 32.5 })).status, 400);
  assert.equal((await ins.post(`/api/inspector/trips/${S.t1}/status`, { status: 'delayed', delayMin: 2 })).status, 400);
  assert.equal((await co.post(`/api/company/trips/${S.t1}/status`, { status: 'delayed', delayMin: 45, note: 'عطل بسيط في الإطار' })).status, 200);

  const tr = await client(app.base).get(`/api/track/${tok}`);
  assert.equal(tr.status, 200);
  assert.equal(tr.data.live.status, 'delayed');
  assert.equal(tr.data.live.delayMin, 45);
  assert.equal(tr.data.live.arriveAt, `${day()}T12:15`);
  assert.equal(tr.data.live.location.lat, 15.6);
  assert.equal(tr.data.live.location.stale, false);
  assert.deepEqual(tr.data.live.events.map((e) => e.status), ['boarding', 'departed', 'delayed']);
  assert.ok(!JSON.stringify(tr.data).includes('سلمى'), 'رابط التتبع لا يكشف بيانات الركاب');
  assert.equal((await client(app.base).get('/api/track/not-a-real-token-xxxxxx')).status, 404);

  assert.equal((await ins.post(`/api/inspector/trips/${S.t1}/status`, { status: 'arrived' })).status, 200);
  const after = (await client(app.base).get(`/api/track/${tok}`)).data;
  assert.equal(after.live.status, 'arrived');
  assert.equal(after.live.location, null); // الموقع يختفي بعد الوصول
  assert.equal((await ins.post(`/api/inspector/trips/${S.t1}/location`, { lat: 15.7, lng: 32.5 })).status, 409);
  assert.equal((await ins.post(`/api/inspector/trips/${S.t1}/status`, { status: 'departed' })).status, 409);
  ex = (await client(app.base).get(`/api/orders/${S.ref1}/extras${P}`)).data;
  assert.equal(ex.canRequestCancel, false);
});

test('التقييم بعد الرحلة مرة واحدة، ويظهر في البحث', async () => {
  const P = `?p=${encodeURIComponent('0912111222')}`;
  const ex = (await client(app.base).get(`/api/orders/${S.ref1}/extras${P}`)).data;
  assert.equal(ex.canReview, true);
  assert.equal((await client(app.base).post(`/api/orders/${S.ref1}/review${P}`, { rating: 9 })).status, 400);
  assert.equal((await client(app.base).post(`/api/orders/${S.ref1}/review${P}`, { rating: 4, comment: 'البص نضيف والسواق محترم' })).status, 200);
  assert.equal((await client(app.base).post(`/api/orders/${S.ref1}/review${P}`, { rating: 5 })).status, 409);
  const rv = (await co.get('/api/company/reviews')).data;
  assert.deepEqual(rv.rating, { avg: 4, count: 1 });
  assert.equal(rv.reviews[0].author, 'سلمى');
  assert.equal((await co.post(`/api/company/reviews/${rv.reviews[0].id}/reply`, { reply: 'شكراً ليك' })).status, 200);
  const t2 = (await mk(S.v[1], 'الخرطوم', 'عطبرة', '09:00', { durationMin: 300 })).data.created[0];
  S.t2 = t2;
  const s = await client(app.base).get(`/api/trips?from=${S.c['الخرطوم']}&to=${S.c['عطبرة']}&date=${day()}`);
  assert.deepEqual(s.data.trips.find((t) => t.id === t2).rating, { avg: 4, count: 1 });
  const d = await client(app.base).get(`/api/trips/${t2}`);
  assert.equal(d.data.trip.reviews[0].reply, 'شكراً ليك');
  assert.equal(d.data.trip.reviews[0].hidden, undefined);
});

test('طلب الإلغاء والاسترداد: المسافر يطلب، الشركة توافق وترجع المبلغ', async () => {
  const P = `?p=${encodeURIComponent('0912111222')}`;
  const r = await book(S.t2, [5, 6]);
  await confirm(r.data.ref);
  const ref = r.data.ref;
  assert.equal((await client(app.base).post(`/api/orders/${ref}/cancel-request${P}`, { reason: '', refundTo: 'بنكك 123' })).status, 400);
  assert.equal((await client(app.base).post(`/api/orders/${ref}/cancel-request${P}`, { reason: 'ظرف عائلي', refundTo: 'بنكك 445566' })).status, 200);
  assert.equal((await client(app.base).post(`/api/orders/${ref}/cancel-request${P}`, { reason: 'ظرف عائلي', refundTo: 'بنكك 445566' })).status, 409);
  const list = (await co.get('/api/company/cancel-requests')).data.requests;
  const req = list.find((x) => x.ref === ref);
  assert.equal(req.status, 'pending');
  assert.equal(req.ticketsTotal, 240000);
  assert.deepEqual(req.seats, [5, 6]);
  assert.equal((await co.get('/api/company/alerts')).data.cancelPending, 1);
  assert.equal((await co.post(`/api/company/cancel-requests/${req.id}/decide`, { approve: true, refundAmount: 999999 })).status, 400);
  const bal0 = (await co.get('/api/company/wallet')).data.status.balance;
  assert.equal((await co.post(`/api/company/cancel-requests/${req.id}/decide`, { approve: true, refundAmount: 216000, note: 'خصم 10% حسب السياسة' })).status, 200);
  // الحجز اتلغى والمقاعد اتحررت والعمولة رجعت للمحفظة
  assert.equal(db.get().prepare('SELECT status FROM orders WHERE ref = ?').get(ref).status, 'cancelled');
  assert.equal((await book(S.t2, [5])).status, 200);
  assert.equal((await co.get('/api/company/wallet')).data.status.balance, bal0); // لا عمولة اتخصمت، فما في شي يرجع
  assert.equal((await co.post(`/api/company/cancel-requests/${req.id}/refunded`, { refundRef: '' })).status, 400);
  assert.equal((await co.post(`/api/company/cancel-requests/${req.id}/refunded`, { refundRef: 'RF-7788' })).status, 200);
  const ex = (await client(app.base).get(`/api/orders/${ref}/extras${P}`)).data;
  assert.equal(ex.cancelRequest.status, 'refunded');
  assert.equal(ex.cancelRequest.refundAmount, 216000);
  assert.equal(ex.cancelRequest.refundRef, 'RF-7788');
  // رفض يحتاج سبب
  const r2 = await book(S.t2, [9]); await confirm(r2.data.ref);
  await client(app.base).post(`/api/orders/${r2.data.ref}/cancel-request${P}`, { reason: 'غيرت رأيي', refundTo: 'فوري 0912' });
  const id2 = (await co.get('/api/company/cancel-requests?status=pending')).data.requests[0].id;
  assert.equal((await co.post(`/api/company/cancel-requests/${id2}/decide`, { approve: false })).status, 400);
  assert.equal((await co.post(`/api/company/cancel-requests/${id2}/decide`, { approve: false, note: 'الإلغاء بعد الموعد المسموح' })).status, 200);
  assert.equal(db.get().prepare('SELECT status FROM orders WHERE ref = ?').get(r2.data.ref).status, 'confirmed');
});

test('الرحلات المتصلة لما ما في رحلة مباشرة', async () => {
  // عطبرة ← بورتسودان مافي مباشر. عطبرة ← الخرطوم 06:00 (5 ساعات) ثم الخرطوم ← بورتسودان 13:00
  await mk(S.v[2], 'عطبرة', 'الخرطوم', '06:00', { durationMin: 300 });
  await mk(S.v[3], 'الخرطوم', 'بورتسودان', '13:00', { durationMin: 600 });
  const s = (await client(app.base).get(`/api/trips?from=${S.c['عطبرة']}&to=${S.c['بورتسودان']}&date=${day()}`)).data;
  assert.equal(s.trips.length, 0);
  assert.equal(s.connections.length, 1);
  const c = s.connections[0];
  assert.equal(c.via, 'الخرطوم');
  assert.equal(c.waitMin, 120);
  assert.equal(c.arriveAt, `${day()}T23:00`);
  assert.equal(c.total, 240000);
  // مسار فيه رحلة مباشرة: ما في اقتراح اتصال
  const direct = (await client(app.base).get(`/api/trips?from=${S.c['الخرطوم']}&to=${S.c['عطبرة']}&date=${day()}`)).data;
  assert.equal(direct.connections.length, 0);
});

test('فحص الصحة والنسخ الاحتياطي', async () => {
  const h = await client(app.base).get('/api/health');
  assert.equal(h.status, 200);
  assert.equal(h.data.ok, true);
  const b = require('../src/backup').runBackup();
  assert.equal(b.ok, true);
});
