'use strict';
// اختبارات البوابات بعد إعادة التصميم: لوحات القيادة، التقارير، التصدير، السجل، المسافرون، البلاغات، وحجوزاتي
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, PNG, sudanNow, addDays, db } = require('./helpers');

let app, admin, co, other, ins;
const S = {};
test.before(async () => {
  app = await startApp();
  admin = client(app.base); co = client(app.base); other = client(app.base); ins = client(app.base);
  await admin.login('boss@example.com', 'admin-pass-123');
  await admin.post('/api/admin/companies', { name: 'كسلا السريع', phone: '0922100001', commissionPct: 5, ownerName: 'آدم', ownerPhone: '0933100001', ownerPassword: 'company-pass-1' });
  await admin.post('/api/admin/companies', { name: 'شركة منافسة', phone: '0922100002', commissionPct: 5, ownerName: 'بكري', ownerPhone: '0933100002', ownerPassword: 'company-pass-2' });
  await admin.put('/api/admin/pricing', { account: { bank: 'بنك زول سيوبر', account: '999888', holder: 'زول سيوبر', note: '' } });
  await co.login('0933100001', 'company-pass-1');
  await other.login('0933100002', 'company-pass-2');
  await co.put('/api/company/payment', { bank: 'بنك الخرطوم', account: '1234567', holder: 'كسلا', note: '', password: 'company-pass-1' });
  await co.post('/api/company/wallet/topup?amount=1000000&txn=TOPP01', PNG, { 'content-type': 'image/png' });
  await admin.post(`/api/admin/topups/${(await admin.get('/api/admin/topups')).data.topups[0].id}/approve`);
  await co.post('/api/company/inspectors', { name: 'يوسف', phone: '0944100001', password: 'inspector-pass' });
  await ins.login('0944100001', 'inspector-pass');
  const C = Object.fromEntries((await co.get('/api/cities')).data.cities.map((c) => [c.name, c.id]));
  const v = (await co.post('/api/company/vehicles', { kind: 'bus', label: 'بص 7', plate: 'ك 7', seatCount: 40 })).data.id;
  S.trip = (await co.post('/api/company/trips', { vehicleId: v, fromCityId: C['الخرطوم'], toCityId: C['كسلا'], departAt: `${addDays(sudanNow().date, 1)}T07:00`, basePrice: 100000, durationMin: 480 })).data.created[0];
  const p = client(app.base);
  const o = await p.post('/api/orders', { tripId: S.trip, contactName: 'منى الطيب', contactPhone: '0912555666', passengers: [{ seatNo: 4, name: 'منى الطيب', phone: '0912555666', idType: 'passport', idNumber: 'P7654321' }] });
  S.ref = o.data.ref;
  await p.post(`/api/orders/${S.ref}/receipt?txn=TXP001`, PNG, { 'content-type': 'image/png' });
  const id = db.get().prepare('SELECT id FROM orders WHERE ref = ?').get(S.ref).id;
  assert.equal((await co.post(`/api/company/orders/${id}/confirm`)).status, 200);
});
test.after(async () => { await app.close(); });

test('لوحة الإدارة التنفيذية: أرقام حقيقية ومحمية', async () => {
  assert.equal((await co.get('/api/admin/overview')).status, 403);
  const o = await admin.get('/api/admin/overview?days=7');
  assert.equal(o.status, 200);
  assert.equal(o.data.kpis.bookings.value, 1);
  assert.equal(o.data.kpis.passengers.value, 1);
  assert.equal(o.data.kpis.ticketSales.value, 100000);
  assert.equal(o.data.kpis.revenue.value, 0); // لا عمولة على التذاكر — الإيراد من الاشتراك والتوثيق والإبراز ورسوم احجز لأهلك
  assert.equal(o.data.series.bookings.length, 7);
  assert.equal(o.data.series.bookings.reduce((a, x) => a + x.v, 0), 1);
  assert.equal(o.data.recent[0].ref, S.ref);
  assert.equal((await admin.get('/api/admin/overview?from=2026-01-05&to=2026-01-01')).status, 400);
});

test('الرحلات، المسافرون، الإلغاءات، والتقارير للإدارة', async () => {
  const t = await admin.get(`/api/admin/trips?from=${sudanNow().date}&to=${addDays(sudanNow().date, 3)}`);
  const row = t.data.trips.find((x) => x.id === S.trip);
  assert.equal(row.confirmed, 1);
  assert.equal(row.state, 'scheduled');
  assert.equal(row.company, 'كسلا السريع');
  assert.equal((await admin.get(`/api/admin/trips/${S.trip}/board`)).data.seats[0].seat, 4);
  const p = await admin.get('/api/admin/passengers?q=منى');
  assert.equal(p.data.passengers.length, 1);
  assert.equal(p.data.passengers[0].orders, 1);
  const pd = await admin.get(`/api/admin/passengers/${encodeURIComponent('+249912555666')}`);
  assert.equal(pd.data.orders[0].ref, S.ref);
  const rep = await admin.get('/api/admin/reports?days=30');
  assert.equal(rep.data.totals.tickets, 1);
  assert.equal(rep.data.routes[0].route, 'الخرطوم ← كسلا');
  assert.equal((await admin.get('/api/admin/cancel-requests')).status, 200);
});

test('تصدير CSV بالعربي ومحمي من حقن الصيغ', async () => {
  const r = await fetch(`${app.base}/api/admin/export/bookings?days=30`, { headers: { cookie: admin.cookie(), 'x-requested-with': 'rihlati' } });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/csv/);
  const buf = Buffer.from(await r.arrayBuffer());
  assert.deepEqual([...buf.slice(0, 3)], [0xef, 0xbb, 0xbf], 'BOM عشان Excel');
  const text = buf.toString('utf8');
  assert.ok(text.includes(S.ref) && text.includes('منى الطيب'));
  // خلية تبدأ بـ = لازم تتعطل في Excel
  const { toCsv } = require('../src/analytics');
  const out = toCsv([{ a: '=HYPERLINK("x")', b: 'عادي, بفاصلة' }], [['a', 'أ'], ['b', 'ب']]);
  assert.ok(out.includes(`"'=HYPERLINK(""x"")"`), out);
  assert.ok(out.includes('"عادي, بفاصلة"'));
  assert.equal((await admin.get('/api/admin/export/unknown')).status, 400);
  // الشركة تصدّر حجوزاتها فقط
  const c = await fetch(`${app.base}/api/company/export/bookings?days=30`, { headers: { cookie: other.cookie(), 'x-requested-with': 'rihlati' } });
  assert.ok(!(await c.text()).includes(S.ref));
});

test('سجل الأمان يسجل الدخول الفاشل بمعرف مخفي', async () => {
  const bad = client(app.base);
  const r = await bad.post('/api/auth/login', { phone: '0933100001', password: 'wrong-password' });
  assert.equal(r.status, 401);
  const a = await admin.get('/api/admin/audit?kind=fail');
  assert.ok(a.data.entries.length >= 1);
  assert.ok(!a.data.entries[0].detail.includes('933100001'), 'الرقم مخفي جزئياً');
  assert.ok(a.data.stats.fails24h >= 1);
  const sys = await admin.get('/api/admin/system');
  assert.equal(sys.data.services.find((s) => s.key === 'db').ok, true);
  assert.equal((await admin.post('/api/admin/system/backup')).data.ok, true);
});

test('لوحة الشركة، المسافرون، التقارير — كل شركة تشوف بياناتها فقط', async () => {
  const o = await co.get('/api/company/overview?days=7');
  assert.equal(o.data.kpis.tickets.value, 1);
  assert.equal(o.data.kpis.sales.value, 100000);
  assert.equal(o.data.kpis.upcomingTrips, 1);
  assert.equal((await other.get('/api/company/overview')).data.kpis.tickets.value, 0);
  const ps = await co.get(`/api/company/passengers?from=${sudanNow().date}&to=${addDays(sudanNow().date, 3)}`);
  assert.equal(ps.data.passengers[0].name, 'منى الطيب');
  assert.equal((await other.get(`/api/company/passengers?from=${sudanNow().date}&to=${addDays(sudanNow().date, 3)}`)).data.passengers.length, 0);
  const rep = await co.get('/api/company/reports?days=30');
  assert.equal(rep.data.perf[0].name, 'بص 7');
});

test('بلاغات المضيف تصل للشركة وتتقفل بإجراء', async () => {
  assert.equal((await ins.post(`/api/inspector/trips/${S.trip}/report`, { kind: 'bad', note: 'x' })).status, 400);
  assert.equal((await ins.post(`/api/inspector/trips/${S.trip}/report`, { kind: 'vehicle', note: '' })).status, 400);
  const r = await ins.post(`/api/inspector/trips/${S.trip}/report`, { kind: 'vehicle', note: 'تكييف البص بايظ' });
  assert.equal(r.status, 200);
  assert.equal((await co.get('/api/company/alerts')).data.openIncidents, 1);
  const list = (await co.get('/api/company/incidents?status=open')).data.reports;
  assert.equal(list[0].kindText, 'عطل في البص');
  assert.equal(list[0].byName, 'يوسف');
  assert.equal((await other.post(`/api/company/incidents/${list[0].id}/close`, {})).status, 404);
  assert.equal((await co.post(`/api/company/incidents/${list[0].id}/close`, { reply: 'اتصلحت في المحطة' })).status, 200);
  const mine = (await ins.get(`/api/inspector/trips/${S.trip}/reports`)).data.reports;
  assert.equal(mine[0].reply, 'اتصلحت في المحطة');
  assert.equal((await co.get('/api/company/overview')).data.kpis.openReports, 0);
});

test('مضيف: رحلاته بالحالة، والكشف فيه رقم الحجز', async () => {
  const t = (await ins.get('/api/inspector/trips')).data.trips.find((x) => x.id === S.trip);
  assert.equal(t.opText, 'مجدولة');
  assert.equal(t.arrived, false);
  assert.ok(t.arriveAt);
  const m = (await ins.get(`/api/inspector/trips/${S.trip}/manifest`)).data;
  assert.equal(m.tickets[0].ref, S.ref);
});

test('المسافر: حجوزاتي دفعة واحدة، ومسارات شائعة من بيانات حقيقية', async () => {
  const pub = client(app.base);
  const r = await pub.post('/api/orders/lookup', { items: [{ ref: S.ref, phone: '0912555666' }, { ref: S.ref, phone: '0999999999' }, { ref: 'NOPE', phone: '0912555666' }] });
  assert.equal(r.data.orders.length, 1); // الرقم الغلط ما بيشوف الحجز
  assert.equal(r.data.orders[0].status, 'confirmed');
  assert.equal(r.data.orders[0].from, 'الخرطوم');
  const pop = (await pub.get('/api/popular')).data.routes;
  assert.equal(pop[0].toName, 'كسلا');
  assert.equal(pop[0].minPrice, 100000);
});
