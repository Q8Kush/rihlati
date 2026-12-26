'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, PNG, sudanNow, addDays, db } = require('./helpers');

let app, admin, company, inspector, passenger, otherCompany;
const S = {};

test.before(async () => {
  app = await startApp();
  admin = client(app.base);
  company = client(app.base);
  inspector = client(app.base);
  passenger = client(app.base);
  otherCompany = client(app.base);
});
test.after(async () => { await app.close(); });

test('الإدارة: الدخول وضبط بيانات الدفع وإنشاء شركتين', async () => {
  const u = await admin.login(' boss@example.COM ', 'admin-pass-123');
  assert.equal(u.role, 'admin');
  const bad = await client(app.base).post('/api/auth/login', { phone: 'boss@example.com', password: 'wrong-password' });
  assert.equal(bad.status, 401);
  const c1 = await admin.post('/api/admin/companies', {
    name: 'شركة النيل', phone: '0922222222', commissionPct: 5, ownerName: 'أحمد', ownerPhone: '0933333333', ownerPassword: 'company-pass-1',
  });
  assert.equal(c1.status, 200, JSON.stringify(c1.data));
  S.companyId = c1.data.id;
  const c2 = await admin.post('/api/admin/companies', {
    name: 'شركة الشرق', phone: '0922222223', commissionPct: 5, ownerName: 'علي', ownerPhone: '0933333334', ownerPassword: 'company-pass-2',
  });
  assert.equal(c2.status, 200);
  const dup = await admin.post('/api/admin/companies', {
    name: 'شركة النيل', phone: '0922222222', commissionPct: 5, ownerName: 'xx', ownerPhone: '0933333399', ownerPassword: 'company-pass-1',
  });
  assert.equal(dup.status, 409);
});

test('الصلاحيات: كل قسم مقفول على أصحابه', async () => {
  const anon = client(app.base);
  assert.equal((await anon.get('/api/admin/dashboard')).status, 401);
  await company.login('0933333333', 'company-pass-1');
  assert.equal((await company.get('/api/admin/dashboard')).status, 403);
  assert.equal((await company.get('/api/inspector/trips')).status, 403);
  // بدون ترويسة الحماية يُرفض الطلب
  const res = await fetch(app.base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 403);
  // طلب من موقع آخر يُرفض
  const cross = await fetch(app.base + '/api/auth/logout', { method: 'POST', headers: { 'x-requested-with': 'rihlati', origin: 'https://evil.example' } });
  assert.equal(cross.status, 403);
});

test('الشركة: حساب الاستلام مطلوب قبل فتح الحجز', async () => {
  // بدون كلمة المرور (مثلاً جلسة مسروقة) ما ينفع يتغير الحساب اللي بيستلم الفلوس
  const noPw = await company.put('/api/company/payment', { bank: 'بنك المحتال', account: '999999', holder: 'محتال', note: '' });
  assert.equal(noPw.status, 403);
  const p = await company.put('/api/company/payment', { bank: 'بنك الخرطوم', account: '1234567', holder: 'شركة النيل', note: 'اكتب رقم الحجز', password: 'company-pass-1' });
  assert.equal(p.status, 200);
  assert.equal((await company.get('/api/company/payment')).data.account, '1234567');
});

test('المحفظة: الشركة تشحن بإيصال ورقم عملية والإدارة توافق', async () => {
  await admin.put('/api/admin/pricing', { account: { bank: 'بنك زول سيوبر', account: '999888', holder: 'زول سيوبر', note: '' } });
  const w0 = await company.get('/api/company/wallet');
  assert.equal(w0.data.status.balance, 0);
  assert.equal(w0.data.account.account, '999888');
  assert.equal(w0.data.status.subscriptionActive, true); // شهر مجاني عند التسجيل
  const small = await company.post('/api/company/wallet/topup?amount=100&txn=TOP111', PNG, { 'content-type': 'image/png' });
  assert.equal(small.status, 400);
  const t = await company.post('/api/company/wallet/topup?amount=1000000&txn=TOP111', PNG, { 'content-type': 'image/png' });
  assert.equal(t.status, 200, JSON.stringify(t.data));
  const again = await company.post('/api/company/wallet/topup?amount=1000000&txn=top111', PNG, { 'content-type': 'image/png' });
  assert.equal(again.status, 409);
  const list = await admin.get('/api/admin/topups');
  const req = list.data.topups.find((x) => x.paymentRef === 'TOP111');
  assert.equal((await admin.get(`/api/admin/topups/${req.id}/receipt`)).status, 200);
  assert.equal((await company.post(`/api/admin/topups/${req.id}/approve`)).status, 403);
  assert.equal((await admin.post(`/api/admin/topups/${req.id}/approve`)).status, 200);
  assert.equal((await admin.post(`/api/admin/topups/${req.id}/approve`)).status, 409);
  assert.equal((await company.get('/api/company/wallet')).data.status.balance, 1000000);
});

test('الشركة: بص ورحلات وزيادة مؤقتة ومشرف', async () => {
  const v = await company.post('/api/company/vehicles', { kind: 'bus', label: 'بص 12', plate: 'خ 1234', seatCount: 49 });
  assert.equal(v.status, 200);
  S.vehicleId = v.data.id;
  const cities = (await company.get('/api/cities')).data.cities;
  S.khartoum = cities.find((c) => c.name === 'الخرطوم').id;
  S.port = cities.find((c) => c.name === 'بورتسودان').id;
  const tomorrow = addDays(sudanNow().date, 1);
  S.date = tomorrow;
  const t = await company.post('/api/company/trips', {
    vehicleId: S.vehicleId, fromCityId: S.khartoum, toCityId: S.port, departAt: `${tomorrow}T06:00`, basePrice: 175000, station: 'الميناء البري', repeatDays: 2,
  });
  assert.equal(t.status, 200, JSON.stringify(t.data));
  assert.equal(t.data.created.length, 3);
  S.tripId = t.data.created[0];
  // نفس البص في نفس اليوم مرفوض
  const clash = await company.post('/api/company/trips', { vehicleId: S.vehicleId, fromCityId: S.port, toCityId: S.khartoum, departAt: `${tomorrow}T18:00`, basePrice: 175000 });
  assert.equal(clash.status, 409);
  // رحلة في الماضي مرفوضة
  const past = await company.post('/api/company/trips', { vehicleId: S.vehicleId, fromCityId: S.khartoum, toCityId: S.port, departAt: '2020-01-01T06:00', basePrice: 1000 });
  assert.equal(past.status, 400);
  // زيادة 30% في يوم الرحلة الثالثة فقط
  const third = addDays(tomorrow, 2);
  const sc = await company.post('/api/company/surcharges', { label: 'موسم العيد', percent: 30, startsOn: third, endsOn: third });
  assert.equal(sc.status, 200);
  const list = await company.get(`/api/company/trips?from=${tomorrow}&to=${third}`);
  assert.deepEqual(list.data.trips.map((x) => x.price), [175000, 175000, 227500]);
  const ins = await company.post('/api/company/inspectors', { name: 'عثمان', phone: '0944444444', password: 'inspector-pass' });
  assert.equal(ins.status, 200);
  await otherCompany.login('0933333334', 'company-pass-2');
  // شركة أخرى لا ترى ركاب رحلتنا
  assert.equal((await otherCompany.get(`/api/company/trips/${S.tripId}/passengers`)).status, 404);
});

test('المسافر: البحث وخريطة المقاعد', async () => {
  const r = await passenger.get(`/api/trips?from=${S.khartoum}&to=${S.port}&date=${S.date}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.trips.length, 1);
  assert.equal(r.data.trips[0].seatsLeft, 49);
  assert.equal(r.data.trips[0].bookable, true);
  const t = await passenger.get(`/api/trips/${S.tripId}`);
  assert.deepEqual(t.data.trip.taken, []);
});

test('المسافر: حجز مقعدين ثم منع حجز نفس المقعد', async () => {
  const o = await passenger.post('/api/orders', {
    tripId: S.tripId, contactName: 'مجاهد', contactPhone: '+966500000000', forOther: true,
    passengers: [{ seatNo: 14, name: 'محمد أحمد', phone: '0912000001', idType: 'national_no', idNumber: '11223344' }, { seatNo: 15, name: 'فاطمة أحمد', phone: '٠٩١٢٠٠٠٠٠٢', idType: 'national_no', idNumber: '11223344' }],
  });
  assert.equal(o.status, 200, JSON.stringify(o.data));
  // 2 × 175,000 + رسوم احجز لأهلك 2 × (5 ريال × 2,800) = 378,000
  assert.equal(o.data.familyFee, 28000);
  assert.equal(o.data.total, 378000);
  S.ref = o.data.ref;
  const again = await client(app.base).post('/api/orders', {
    tripId: S.tripId, contactName: 'شخص', contactPhone: '0912000009', passengers: [{ seatNo: 15, name: 'شخص آخر', phone: '0912000009', idType: 'national_no', idNumber: '11223344' }],
  });
  assert.equal(again.status, 409);
  assert.equal(again.data.code, 'seat_taken');
  const dupSeat = await client(app.base).post('/api/orders', {
    tripId: S.tripId, contactName: 'شخص', contactPhone: '0912000009',
    passengers: [{ seatNo: 20, name: 'أ', phone: '0912000009', idType: 'national_no', idNumber: '11223344' }, { seatNo: 20, name: 'ب ب', phone: '0912000009', idType: 'national_no', idNumber: '11223344' }],
  });
  assert.equal(dupSeat.status, 400);
  const noId = await client(app.base).post('/api/orders', {
    tripId: S.tripId, contactName: 'شخص', contactPhone: '0912000009', passengers: [{ seatNo: 20, name: 'شخص', phone: '0912000009' }],
  });
  assert.equal(noId.status, 400);
  const badId = await client(app.base).post('/api/orders', {
    tripId: S.tripId, contactName: 'شخص', contactPhone: '0912000009', passengers: [{ seatNo: 20, name: 'شخص', phone: '0912000009', idType: 'passport', idNumber: '<x>' }],
  });
  assert.equal(badId.status, 400);
  const outOfRange = await client(app.base).post('/api/orders', {
    tripId: S.tripId, contactName: 'شخص', contactPhone: '0912000009', passengers: [{ seatNo: 50, name: 'شخص', phone: '0912000009', idType: 'national_no', idNumber: '11223344' }],
  });
  assert.equal(outOfRange.status, 400);
  const t = await passenger.get(`/api/trips/${S.tripId}`);
  assert.deepEqual(t.data.trip.taken, [14, 15]);
  // رقم الهاتف العربي حُوّل إلى صيغة دولية
  const view = await passenger.get(`/api/orders/${S.ref}?phone=0912000002`);
  assert.equal(view.status, 200);
  assert.equal(view.data.order.status, 'held');
  // «احجز لأهلك»: الدفع لحساب زول سيوبر، ما لحساب الشركة
  assert.equal(view.data.order.payment.account, '999888');
  assert.equal(view.data.order.payment.company, 'زول سيوبر');
  assert.equal(view.data.order.payment.platform, true);
  assert.equal(view.data.order.collect, 'platform');
  assert.equal(view.data.order.tickets[0].code, null);
  // المسافر يرى آخر 3 أرقام فقط من الإثبات
  assert.equal(view.data.order.tickets[0].idText, 'رقم وطني ••••344');
  // رقم غريب لا يرى الحجز
  assert.equal((await passenger.get(`/api/orders/${S.ref}?phone=0912999999`)).status, 404);
});

test('المهلة: الحجز غير المدفوع ينتهي ويتحرر المقعد', async () => {
  const o = await client(app.base).post('/api/orders', {
    tripId: S.tripId, contactName: 'متأخر', contactPhone: '0912000010', passengers: [{ seatNo: 30, name: 'متأخر', phone: '0912000010', idType: 'national_no', idNumber: '11223344' }],
  });
  assert.equal(o.status, 200);
  db.get().prepare('UPDATE orders SET hold_expires_at = ? WHERE ref = ?').run(Date.now() - 1000, o.data.ref);
  const t = await passenger.get(`/api/trips/${S.tripId}`);
  assert.ok(!t.data.trip.taken.includes(30));
  const late = await client(app.base).post(`/api/orders/${o.data.ref}/receipt?txn=TX9001`, PNG, { 'content-type': 'image/png' });
  assert.equal(late.status, 409);
});

test('الإيصال: يرفض غير الصور ويقبل الصورة', async () => {
  const fake = await passenger.post(`/api/orders/${S.ref}/receipt?txn=TX9002`, Buffer.from('<script>alert(1)</script>'), { 'content-type': 'image/png' });
  assert.equal(fake.status, 400);
  const big = await passenger.post(`/api/orders/${S.ref}/receipt?txn=TX9003`, Buffer.alloc(6 * 1024 * 1024), { 'content-type': 'image/png' });
  assert.equal(big.status, 413);
  const noTxn = await passenger.post(`/api/orders/${S.ref}/receipt`, PNG, { 'content-type': 'image/png' });
  assert.equal(noTxn.status, 400);
  assert.equal(noTxn.data.code, 'bad_payment_ref');
  const ok = await passenger.post(`/api/orders/${S.ref}/receipt?txn=TX9004`, PNG, { 'content-type': 'image/png' });
  assert.equal(ok.status, 200);
  const view = await passenger.get(`/api/orders/${encodeURIComponent(S.ref)}?phone=%2B966500000000`);
  assert.equal(view.data.order.status, 'pending_review');
  S.txn = view.data.order.paymentRef;
  assert.match(S.txn, /^TX9\d{3}$/);
});

test('الشركة: ترى الحجز كاملاً مع رقم العملية والإيصال، وتمنع تكرار رقم العملية', async () => {
  const list = await company.get('/api/company/orders?status=pending_review');
  assert.equal(list.status, 200);
  assert.equal(list.data.pending, 1);
  const o = list.data.orders.find((x) => x.ref === S.ref);
  assert.equal(o.paymentRef, S.txn);
  assert.equal(o.passengers.length, 2);
  assert.equal(o.passengers[0].idNumber, '11223344');
  assert.equal(o.passengers[1].name, 'فاطمة أحمد');
  const img = await company.get(`/api/company/orders/${o.id}/receipt`);
  assert.equal(img.status, 200);
  assert.equal((await otherCompany.get(`/api/company/orders/${o.id}/receipt`)).status, 404);
  assert.equal((await otherCompany.post(`/api/company/orders/${o.id}/confirm`)).status, 404);
  assert.equal((await otherCompany.get('/api/company/orders')).data.orders.length, 0);
  // نفس رقم العملية لحجز آخر عند نفس الشركة مرفوض
  const o2 = await client(app.base).post('/api/orders', {
    tripId: S.tripId, contactName: 'محتال', contactPhone: '0912000077',
    passengers: [{ seatNo: 33, name: 'محتال', phone: '0912000077', idType: 'national_no', idNumber: '99887766' }],
  });
  const dup = await client(app.base).post(`/api/orders/${o2.data.ref}/receipt?txn=${S.txn.toLowerCase()}`, PNG, { 'content-type': 'image/png' });
  assert.equal(dup.status, 409);
  assert.equal(dup.data.code, 'payment_ref_used');
  // البحث برقم العملية
  assert.equal((await company.get(`/api/company/orders?q=${S.txn}`)).data.orders[0].ref, S.ref);
});

test('الإدارة: مراجعة الإيصال وتأكيد الحجز يُصدر رموز المضيف', async () => {
  const list = await admin.get('/api/admin/orders?status=pending_review');
  const order = list.data.orders.find((x) => x.ref === S.ref);
  assert.ok(order);
  S.orderId = order.id;
  const img = await admin.get(`/api/admin/orders/${order.id}/receipt`);
  assert.equal(img.status, 200);
  assert.ok(Buffer.isBuffer(img.data));
  assert.equal((await company.get(`/api/admin/orders/${order.id}/receipt`)).status, 403);
  // الشركة ما بتقدر تأكد حجز فلوسه عند زول سيوبر
  const byCo = await company.post(`/api/company/orders/${order.id}/confirm`);
  assert.equal(byCo.status, 409);
  assert.equal(byCo.data.code, 'platform_collect');
  assert.equal((await company.post(`/api/company/orders/${order.id}/reject`, { reason: 'تجربة' })).status, 409);
  const c = await admin.post(`/api/admin/orders/${order.id}/confirm`);
  assert.equal(c.status, 200);
  assert.equal((await admin.post(`/api/admin/orders/${order.id}/confirm`)).status, 409);
  const view = await passenger.get(`/api/orders/${S.ref}?phone=0912000001`);
  const tickets = view.data.order.tickets;
  assert.equal(view.data.order.status, 'confirmed');
  for (const t of tickets) {
    assert.match(t.code, /^[A-HJ-NP-Z][0-9]{4}$/);
    assert.ok(t.qrSvg.startsWith('<svg'));
  }
  assert.notEqual(tickets[0].code, tickets[1].code);
  S.codes = tickets.map((t) => t.code);
  // لا عمولة ولا خصم من المحفظة — رسوم احجز لأهلك عند زول سيوبر، وحق التذاكر مستحق للشركة
  assert.equal((await company.get('/api/company/wallet')).data.status.balance, 1000000);
  const due = (await company.get('/api/company/payouts')).data.statement;
  assert.equal(due.owed, 378000 - 28000);
  // البحث بالرمز في لوحة الإدارة
  const byCode = await admin.get(`/api/admin/orders?q=${S.codes[0]}`);
  assert.equal(byCode.data.orders[0].ref, S.ref);
  const byPhone = await admin.get('/api/admin/orders?q=0912000001');
  assert.equal(byPhone.data.orders[0].ref, S.ref);
});

test('المشرف: تحميل القائمة والصعود ومنع الصعود مرتين', async () => {
  await inspector.login('0944444444', 'inspector-pass');
  const trips = await inspector.get('/api/inspector/trips');
  assert.ok(trips.data.trips.some((t) => t.id === S.tripId));
  const m = await inspector.get(`/api/inspector/trips/${S.tripId}/manifest`);
  assert.equal(m.data.tickets.length, 2);
  assert.equal(m.data.tickets[0].idType, 'رقم وطني');
  assert.equal(m.data.tickets[0].idNumber, '11223344');
  const k = m.data.tickets.find((x) => x.code === S.codes[0]);
  assert.ok(k.qr.startsWith(`RH1.${k.id}.`));
  const b1 = await inspector.post('/api/inspector/board', { tripId: S.tripId, items: [{ ticketId: k.id, at: Date.now() - 60000 }] });
  assert.equal(b1.data.results[0].ok, true);
  // إعادة المزامنة من نفس الجهاز مقبولة
  const b2 = await inspector.post('/api/inspector/board', { tripId: S.tripId, items: [{ ticketId: k.id, at: Date.now() }] });
  assert.equal(b2.data.results[0].reason, 'already');
  assert.equal(b2.data.results[0].ok, true);
  // تذكرة من رحلة أخرى غير صالحة
  const b3 = await inspector.post('/api/inspector/board', { tripId: S.tripId, items: [{ ticketId: 99999, at: Date.now() }] });
  assert.equal(b3.data.results[0].ok, false);
  // مشرف شركة أخرى لا يرى الرحلة
  await otherCompany.post('/api/company/inspectors', { name: 'غريب', phone: '0955555555', password: 'inspector-pass-2' });
  const stranger = client(app.base);
  await stranger.login('0955555555', 'inspector-pass-2');
  assert.equal((await stranger.get(`/api/inspector/trips/${S.tripId}/manifest`)).status, 404);
  const pass = await company.get(`/api/company/trips/${S.tripId}/passengers`);
  assert.equal(pass.data.passengers.filter((p) => p.boarded).length, 1);
});

test('الإلغاء: لا يمكن إلغاء حجز صعد صاحبه', async () => {
  const r = await admin.post(`/api/admin/orders/${S.orderId}/cancel`, { reason: 'طلب العميل' });
  assert.equal(r.status, 409);
});

test('الرفض: يحرر المقاعد', async () => {
  const o = await client(app.base).post('/api/orders', {
    tripId: S.tripId, contactName: 'سارة', contactPhone: '0912000020', passengers: [{ seatNo: 40, name: 'سارة', phone: '0912000020', idType: 'national_no', idNumber: '11223344' }],
  });
  await client(app.base).post(`/api/orders/${o.data.ref}/receipt?txn=TX9005`, PNG, { 'content-type': 'image/png' });
  const id = (await admin.get(`/api/admin/orders?q=${o.data.ref}`)).data.orders[0].id;
  assert.equal((await admin.post(`/api/admin/orders/${id}/reject`, { reason: 'المبلغ ناقص' })).status, 200);
  const t = await passenger.get(`/api/trips/${S.tripId}`);
  assert.ok(!t.data.trip.taken.includes(40));
  const v = await passenger.get(`/api/orders/${o.data.ref}?phone=0912000020`);
  assert.equal(v.data.order.rejectReason, 'المبلغ ناقص');
});

test('التسوية: حساب العمولة وتسجيل الدفع مرة واحدة', async () => {
  const s = await admin.get(`/api/admin/settlements?day=${S.date}`);
  const row = s.data.rows.find((x) => x.companyId === S.companyId);
  assert.equal(row.gross, 350000);
  assert.equal(row.commission, 17500);
  assert.equal(row.net, 332500);
  // يوم في المستقبل لا يُسوّى
  assert.equal((await admin.post('/api/admin/settlements', { companyId: S.companyId, day: S.date })).status, 400);
  const today = sudanNow().date;
  assert.equal((await admin.post('/api/admin/settlements', { companyId: S.companyId, day: today })).status, 200);
  assert.equal((await admin.post('/api/admin/settlements', { companyId: S.companyId, day: today })).status, 409);
});

test('المرافق: طفل بدون إثبات يُسجّل بإثبات ورقم المسؤول', async () => {
  const onlyKid = await client(app.base).post('/api/orders', {
    tripId: S.tripId, contactName: 'أم', contactPhone: '0912000040', passengers: [{ seatNo: 47, name: 'طفل', companion: true }],
  });
  assert.equal(onlyKid.status, 400);
  const o = await client(app.base).post('/api/orders', {
    tripId: S.tripId, contactName: 'أم محمد', contactPhone: '0912000040',
    passengers: [
      { seatNo: 47, name: 'أم محمد', phone: '0912000040', idType: 'national_card', idNumber: '55667788' },
      { seatNo: 48, name: 'محمد الصغير', companion: true },
      { seatNo: 49, name: 'الجدة', companion: true, phone: 'تُتجاهل', idType: 'x', idNumber: '!' },
    ],
  });
  assert.equal(o.status, 200, JSON.stringify(o.data));
  const v = await passenger.get(`/api/orders/${o.data.ref}?phone=0912000040`);
  assert.equal(v.data.order.tickets[1].idText, 'مرافق (بإثبات المسؤول عنه)');
  assert.equal(v.data.order.tickets[1].phone, '+249912000040');
  await client(app.base).post(`/api/orders/${o.data.ref}/receipt?txn=TX9006`, PNG, { 'content-type': 'image/png' });
  const id = (await admin.get(`/api/admin/orders?q=${o.data.ref}`)).data.orders[0].id;
  assert.equal((await admin.post(`/api/admin/orders/${id}/confirm`)).status, 200);
  const m = await inspector.get(`/api/inspector/trips/${S.tripId}/manifest`);
  const kid = m.data.tickets.find((t) => t.seat === 48);
  assert.equal(kid.companion, true);
  assert.equal(kid.guardian, 'أم محمد (مقعد 47)');
  assert.equal(kid.idType, 'بطاقة قومية');
  assert.equal(kid.idNumber, '55667788');
  assert.match(kid.code, /^[A-HJ-NP-Z][0-9]{4}$/);
  const pax = await company.get(`/api/company/trips/${S.tripId}/passengers`);
  assert.equal(pax.data.passengers.find((p) => p.seatNo === 49).idType, 'مرافق');
});

test('إيقاف الشركة يقفل حساباتها ورحلاتها', async () => {
  const other = (await admin.get('/api/admin/companies')).data.companies.find((c) => c.name === 'شركة الشرق');
  assert.equal((await admin.patch(`/api/admin/companies/${other.id}`, { active: false })).status, 200);
  assert.equal((await otherCompany.get('/api/company/vehicles')).status, 401);
  const relog = await client(app.base).post('/api/auth/login', { phone: '0933333334', password: 'company-pass-2' });
  assert.equal(relog.status, 403);
});

test('إلغاء الرحلة: يلغي غير المدفوع ويُخفي الرحلة من البحث', async () => {
  const o = await client(app.base).post('/api/orders', {
    tripId: S.tripId, contactName: 'حامد', contactPhone: '0912000030', passengers: [{ seatNo: 44, name: 'حامد', phone: '0912000030', idType: 'national_no', idNumber: '11223344' }],
  });
  assert.equal(o.status, 200);
  assert.equal((await company.post(`/api/company/trips/${S.tripId}/cancel`)).status, 200);
  const v = await passenger.get(`/api/orders/${o.data.ref}?phone=0912000030`);
  assert.equal(v.data.order.status, 'cancelled');
  const r = await passenger.get(`/api/trips?from=${S.khartoum}&to=${S.port}&date=${S.date}`);
  assert.equal(r.data.trips.length, 0);
  // الحجوزات المدفوعة اتلغت تلقائياً واتفتح لكل واحد سجل استرداد كامل تتابعه الشركة
  const dash = await admin.get('/api/admin/dashboard');
  assert.equal(dash.data.cancelledTripsWithBookings, 0);
  const refunds = (await company.get('/api/company/cancel-requests?status=approved')).data.requests;
  assert.ok(refunds.length >= 1);
  assert.ok(refunds.every((x) => x.refundAmount > 0));
});

test('الاشتراك والتوثيق والإبراز: الشراء من المحفظة وأثره على البحث', async () => {
  const before = (await company.get('/api/company/wallet')).data;
  const verify = before.products.find((p) => p.key === 'verify_3');
  const r = await company.post('/api/company/purchase', { product: 'verify_3' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.balance, before.status.balance - verify.price);
  const r2 = await company.post('/api/company/purchase', { product: 'promo_7' });
  assert.equal(r2.status, 200);
  assert.equal((await company.post('/api/company/purchase', { product: 'nothing' })).status, 400);
  const w = (await company.get('/api/company/wallet')).data;
  assert.equal(w.status.verified, true);
  assert.equal(w.status.featured, true);
  assert.ok(w.tx.some((t) => t.kind === 'verification'));
  // التمديد يضاف بعد نهاية المدة الحالية
  const until1 = w.status.verifiedUntil;
  await company.post('/api/company/purchase', { product: 'verify_1' });
  const until2 = (await company.get('/api/company/wallet')).data.status.verifiedUntil;
  assert.ok(Math.abs(until2 - until1 - 30 * 86400000) < 5000);
  // رصيد غير كافٍ
  await admin.put('/api/admin/pricing', { pricing: { promo_30: 999999999 } });
  const poor = await company.post('/api/company/purchase', { product: 'promo_30' });
  assert.equal(poor.status, 409);
  assert.equal(poor.data.code, 'insufficient_balance');
  // الأرباح عند الإدارة
  const rev = (await admin.get('/api/admin/revenue')).data;
  assert.ok(!rev.byKind.commission, 'ما في عمولة تذاكر');
  assert.ok(rev.byKind.verification.total > 0);
  assert.ok(rev.net > 0);
});

test('الاشتراك المنتهي يقفل الحجز، والتجديد يفتحه', async () => {
  const c = db.get().prepare("SELECT id FROM companies WHERE name = 'شركة النيل'").get();
  const tomorrow = addDays(sudanNow().date, 1);
  const tr = await company.post('/api/company/trips', { vehicleId: S.vehicleId, fromCityId: S.khartoum, toCityId: S.port, departAt: `${addDays(tomorrow, 5)}T06:00`, basePrice: 100000 });
  const tripId = tr.data.created[0];
  db.get().prepare('UPDATE companies SET subscription_until = ? WHERE id = ?').run(Date.now() - 1000, c.id);
  assert.equal((await passenger.get(`/api/trips/${tripId}`)).data.trip.bookable, false);
  const w = (await company.get('/api/company/wallet')).data;
  assert.equal(w.status.subscriptionActive, false);
  assert.ok(w.status.reasons.includes('انتهى الاشتراك الشهري'));
  assert.equal((await company.post('/api/company/purchase', { product: 'sub_1' })).status, 200);
  assert.equal((await passenger.get(`/api/trips/${tripId}`)).data.trip.bookable, true);
  // محفظة بالسالب تقفل الحجز
  db.tx((d) => d.prepare("INSERT INTO wallet_tx (company_id, amount, kind, note, created_at) VALUES (?, -99999999, 'adjust', 'اختبار', ?)").run(c.id, Date.now()));
  assert.equal((await passenger.get(`/api/trips/${tripId}`)).data.trip.bookable, false);
});
