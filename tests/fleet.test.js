'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, PNG, sudanNow, addDays, db } = require('./helpers');

let app, admin, company, inspector, other;
const S = {};

test.before(async () => {
  app = await startApp();
  admin = client(app.base); company = client(app.base); inspector = client(app.base); other = client(app.base);
  await admin.login('boss@example.com', 'admin-pass-123');
  await admin.post('/api/admin/companies', { name: 'آسيا للنقل', phone: '0922222222', commissionPct: 5, ownerName: 'أحمد', ownerPhone: '0933333333', ownerPassword: 'company-pass-1' });
  await admin.post('/api/admin/companies', { name: 'شركة أخرى', phone: '0922222223', commissionPct: 5, ownerName: 'علي', ownerPhone: '0933333334', ownerPassword: 'company-pass-2' });
  await admin.put('/api/admin/pricing', { account: { bank: 'بنك رحلتي', account: '999888', holder: 'رحلتي', note: '' } });
  await company.login('0933333333', 'company-pass-1');
  await other.login('0933333334', 'company-pass-2');
  await company.put('/api/company/payment', { bank: 'بنك الخرطوم', account: '1234567', holder: 'آسيا', note: '', password: 'company-pass-1' });
  await company.post('/api/company/wallet/topup?amount=1000000&txn=TOP777', PNG, { 'content-type': 'image/png' });
  const req = (await admin.get('/api/admin/topups')).data.topups[0];
  await admin.post(`/api/admin/topups/${req.id}/approve`);
  const cities = (await company.get('/api/cities')).data.cities;
  S.c = Object.fromEntries(cities.map((c) => [c.name, c.id]));
  await company.post('/api/company/inspectors', { name: 'عثمان', phone: '0944444444', password: 'inspector-pass' });
  await inspector.login('0944444444', 'inspector-pass');
});
test.after(async () => { await app.close(); });

test('البصات: إضافة بالنوع والاسم واللوحة والعدد والصورة', async () => {
  const noPlate = await company.post('/api/company/vehicles', { kind: 'bus', label: 'بص 1', seatCount: 49 });
  assert.equal(noPlate.status, 400);
  const v = await company.post('/api/company/vehicles', { kind: 'bus', label: 'بص 1', plate: 'نهر النيل 4521', seatCount: 49 });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  S.v1 = v.data.id;
  S.v2 = (await company.post('/api/company/vehicles', { kind: 'bus', label: 'بص 2', plate: 'خ 77', seatCount: 45 })).data.id;
  S.v3 = (await company.post('/api/company/vehicles', { kind: 'bus', label: 'بص 3', plate: 'ج 88', seatCount: 45 })).data.id;
  // قطار ما محتاج لوحة
  assert.equal((await company.post('/api/company/vehicles', { kind: 'train', label: 'قطار عطبرة', seatCount: 300 })).status, 200);
  assert.equal((await company.post('/api/company/vehicles', { kind: 'bus', label: 'بص 1', plate: 'x 1', seatCount: 49 })).status, 409);
  // الصورة: غير الصور مرفوضة، وشركة تانية ما تقدر ترفع لبصنا
  assert.equal((await company.post(`/api/company/vehicles/${S.v1}/photo`, Buffer.from('hello'), { 'content-type': 'image/png' })).status, 400);
  assert.equal((await other.post(`/api/company/vehicles/${S.v1}/photo`, PNG, { 'content-type': 'image/png' })).status, 404);
  const ph = await company.post(`/api/company/vehicles/${S.v1}/photo`, PNG, { 'content-type': 'image/png' });
  assert.equal(ph.status, 200, JSON.stringify(ph.data));
  assert.ok(ph.data.photo.startsWith(`/api/vehicles/${S.v1}/photo`));
  const pub = await client(app.base).get(ph.data.photo);
  assert.equal(pub.status, 200);
  assert.ok(Buffer.isBuffer(pub.data) && pub.data.equals(PNG));
  const list = (await company.get('/api/company/vehicles')).data.vehicles;
  const b1 = list.find((x) => x.id === S.v1);
  assert.equal(b1.plate, 'نهر النيل 4521');
  assert.ok(b1.photo);
  // تعديل
  const ed = await company.put(`/api/company/vehicles/${S.v2}`, { kind: 'bus', label: 'بص 2 VIP', plate: 'خ 77', seatCount: 40 });
  assert.equal(ed.status, 200);
  assert.equal((await company.get('/api/company/vehicles')).data.vehicles.find((x) => x.id === S.v2).label, 'بص 2 VIP');
});

test('الرحلات: كل رحلة تظهر مع مدينة تحركها ومرتبة بالأقرب', async () => {
  const tomorrow = addDays(sudanNow().date, 1);
  const mk = (vehicleId, from, to, at) => company.post('/api/company/trips', { vehicleId, fromCityId: S.c[from], toCityId: S.c[to], departAt: `${tomorrow}T${at}`, basePrice: 150000 });
  S.t1 = (await mk(S.v1, 'عطبرة', 'الخرطوم', '07:00')).data.created[0];
  S.t2 = (await mk(S.v2, 'الخرطوم', 'ود مدني', '06:00')).data.created[0];
  S.t3 = (await mk(S.v3, 'عطبرة', 'ود مدني', '05:30')).data.created[0];
  const r = await company.get('/api/company/trips');
  assert.equal(r.status, 200);
  const atbara = r.data.trips.filter((t) => t.fromId === S.c['عطبرة']);
  assert.deepEqual(atbara.map((t) => t.id), [S.t3, S.t1]);
  assert.equal(r.data.trips.find((t) => t.id === S.t2).from, 'الخرطوم');
  // المسافر يشوف صورة البص
  const pt = await client(app.base).get(`/api/trips/${S.t1}`);
  assert.ok(pt.data.trip.photo.includes(`/api/vehicles/${S.v1}/photo`));
  // حذف بص عنده رحلات جاية ممنوع، والبص الفاضي ينحذف
  assert.equal((await company.del(`/api/company/vehicles/${S.v1}`)).status, 409);
  const spare = (await company.post('/api/company/vehicles', { kind: 'bus', label: 'احتياطي', plate: 'ع 1', seatCount: 30 })).data.id;
  assert.equal((await company.del(`/api/company/vehicles/${spare}`)).status, 200);
  assert.ok(!(await company.get('/api/company/vehicles')).data.vehicles.some((x) => x.id === spare));
  // الاسم اتحرر
  assert.equal((await company.post('/api/company/vehicles', { kind: 'bus', label: 'احتياطي', plate: 'ع 2', seatCount: 30 })).status, 200);
});

async function book(seats, name) {
  const p = client(app.base);
  const o = await p.post('/api/orders', {
    tripId: S.t1, contactName: name, contactPhone: '0912000001',
    passengers: seats.map((s, i) => ({ seatNo: s, name: `${name} ${i + 1}`, phone: '0912000001', idType: 'national_no', idNumber: '11223344' })),
  });
  assert.equal(o.status, 200, JSON.stringify(o.data));
  return o.data.ref;
}

test('لوحة المقاعد: أحمر ما دفع، أصفر تحت المراجعة، أزرق دفع، أخضر صعد', async () => {
  const unpaid = await book([1], 'أحمد');
  const review = await book([2], 'بكري');
  const paid = await book([3, 4], 'سارة');
  for (const ref of [review, paid]) {
    const r = await client(app.base).post(`/api/orders/${ref}/receipt?txn=TX${ref.slice(0, 6)}`, PNG, { 'content-type': 'image/png' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  const oid = db.get().prepare('SELECT id FROM orders WHERE ref = ?').get(paid).id;
  assert.equal((await company.post(`/api/company/orders/${oid}/confirm`)).status, 200);
  // الكمساري يمسح مقعد 3
  const man = (await inspector.get(`/api/inspector/trips/${S.t1}/manifest`)).data;
  const k3 = man.tickets.find((k) => k.seat === 3);
  assert.equal((await inspector.post('/api/inspector/board', { tripId: S.t1, items: [{ ticketId: k3.id, at: Date.now() }] })).status, 200);

  const b = await company.get(`/api/company/trips/${S.t1}/board`);
  assert.equal(b.status, 200);
  const st = Object.fromEntries(b.data.seats.map((s) => [s.seat, s.state]));
  assert.deepEqual(st, { 1: 'unpaid', 2: 'review', 3: 'boarded', 4: 'paid' });
  assert.deepEqual(b.data.counts, { free: 45, unpaid: 1, review: 1, paid: 1, boarded: 1 });
  const s4 = b.data.seats.find((s) => s.seat === 4);
  assert.equal(s4.name, 'سارة 2');
  assert.equal(s4.ref, paid);
  assert.ok(s4.paymentRef.startsWith('TX'));
  assert.equal(s4.idNumber, '11223344');
  assert.equal(b.data.trip.plate, 'نهر النيل 4521');
  assert.equal(b.data.trip.departed, false);
  assert.deepEqual(b.data.missing, []);
  // قبل التحرك ما في تنبيه
  assert.equal((await company.post(`/api/company/trips/${S.t1}/alert`, {})).status, 400);
  // شركة تانية ما تشوف لوحتنا
  assert.equal((await other.get(`/api/company/trips/${S.t1}/board`)).status, 404);
  S.unpaid = unpaid;
});

test('بعد تحرك البص: المقعد الما صعد ينبّه الكمساري والإدارة', async () => {
  // نرجّع وقت الرحلة لقبل ساعة (كأن البص اتحرك)
  const { localDT } = require('../src/fleet');
  const at = localDT(Date.now() - 3600000);
  db.get().prepare('UPDATE trips SET depart_at = ?, depart_date = ? WHERE id = ?').run(at, at.slice(0, 10), S.t1);
  const b = (await company.get(`/api/company/trips/${S.t1}/board`)).data;
  assert.equal(b.trip.departed, true);
  assert.deepEqual(b.missing, [4]); // 1 و2 ما دفعوا فما بيتحسبوا
  assert.equal(b.seats.find((s) => s.seat === 4).missing, true);
  // تنبيه تلقائي للإدارة
  const al = (await company.get('/api/company/alerts')).data.missing;
  assert.deepEqual(al.map((a) => [a.tripId, a.seats]), [[S.t1, [4]]]);
  // تنبيه تلقائي للكمساري
  let ia = (await inspector.get('/api/inspector/alerts')).data;
  assert.deepEqual(ia.departed[0].seats, [4]);
  assert.equal(ia.company.length, 0);
  // الإدارة ترسل تنبيه للكمساري
  const send = await company.post(`/api/company/trips/${S.t1}/alert`, { message: 'اتصل بالراكب قبل ما تبعد' });
  assert.equal(send.status, 200, JSON.stringify(send.data));
  assert.equal((await company.post(`/api/company/trips/${S.t1}/alert`, {})).status, 409); // مرة كل دقيقة
  ia = (await inspector.get('/api/inspector/alerts')).data;
  assert.equal(ia.company.length, 1);
  assert.deepEqual(ia.company[0].seats, [4]);
  assert.equal(ia.company[0].message, 'اتصل بالراكب قبل ما تبعد');
  assert.equal((await other.get('/api/company/alerts')).data.missing.length, 0);
  // الكمساري يستلم التنبيه ثم يمسح التذكرة: يتحول أخضر ويختفي التنبيه
  assert.equal((await inspector.post(`/api/inspector/alerts/${ia.company[0].id}/ack`)).status, 200);
  assert.equal((await inspector.get('/api/inspector/alerts')).data.company.length, 0);
  const man = (await inspector.get(`/api/inspector/trips/${S.t1}/manifest`)).data;
  const k4 = man.tickets.find((k) => k.seat === 4);
  await inspector.post('/api/inspector/board', { tripId: S.t1, items: [{ ticketId: k4.id, at: Date.now() }] });
  const b2 = (await company.get(`/api/company/trips/${S.t1}/board`)).data;
  assert.equal(b2.seats.find((s) => s.seat === 4).state, 'boarded');
  assert.deepEqual(b2.missing, []);
  assert.equal((await company.get('/api/company/alerts')).data.missing.length, 0);
  // الرحلة اللي اتحركت تظهر في القادمة (آخر 12 ساعة) وفي السابقة
  assert.ok((await company.get('/api/company/trips')).data.trips.some((t) => t.id === S.t1 && t.departed));
  assert.ok((await company.get('/api/company/trips?view=past')).data.trips.some((t) => t.id === S.t1));
});
