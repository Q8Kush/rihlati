'use strict';
// هوية التذكرة، الوجبات مع الحجز، ومجتمع رحلتي — مع محاولات التلاعب
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, PNG, sudanNow, addDays, db } = require('./helpers');

let app, admin, co, rival, pub;
const S = {};
const DEV = 'abcdef0123456789abcdef01';

test.before(async () => {
  app = await startApp();
  admin = client(app.base); co = client(app.base); rival = client(app.base); pub = client(app.base);
  await admin.login('boss@example.com', 'admin-pass-123');
  await admin.post('/api/admin/companies', { name: 'باصات النيل', phone: '0922300001', commissionPct: 5, ownerName: 'أحمد', ownerPhone: '0933300001', ownerPassword: 'company-pass-1' });
  await admin.post('/api/admin/companies', { name: 'شركة منافسة', phone: '0922300002', commissionPct: 5, ownerName: 'بكري', ownerPhone: '0933300002', ownerPassword: 'company-pass-2' });
  await co.login('0933300001', 'company-pass-1');
  await rival.login('0933300002', 'company-pass-2');
  await co.put('/api/company/payment', { bank: 'بنك الخرطوم', account: '1234567', holder: 'النيل', note: '', password: 'company-pass-1' });
  const C = Object.fromEntries((await co.get('/api/cities')).data.cities.map((c) => [c.name, c.id]));
  S.C = C;
  S.v = (await co.post('/api/company/vehicles', { kind: 'bus', label: 'بص 1', plate: 'خ 7788', seatCount: 40 })).data.id;
  S.trip = (await co.post('/api/company/trips', { vehicleId: S.v, fromCityId: C['الخرطوم'], toCityId: C['عطبرة'], departAt: `${addDays(sudanNow().date, 2)}T08:00`, basePrice: 100000 })).data.created[0];
});
test.after(async () => { await app.close(); });

test('هوية التذكرة: لون صالح فقط، ووقت الحضور، والشعار يرفض الملفات المزيفة', async () => {
  assert.equal((await co.put('/api/company/brand', { color: 'red;background:url(x)' })).status, 400);
  assert.equal((await co.put('/api/company/brand', { checkinMin: 999 })).status, 400);
  const ok = await co.put('/api/company/brand', { color: '#c62828', checkinMin: 45 });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.brand.color, '#C62828');
  assert.equal(ok.data.brand.checkinMin, 45);
  const fake = await co.post('/api/company/logo', Buffer.from('<svg onload=alert(1)>'), { 'content-type': 'image/png' });
  assert.equal(fake.status, 400);
  const logo = await co.post('/api/company/logo', PNG, { 'content-type': 'image/png' });
  assert.equal(logo.status, 200);
  assert.ok(logo.data.brand.logo.startsWith('/api/companies/'));
  const t = (await pub.get(`/api/trips/${S.trip}`)).data.trip;
  assert.equal(t.companyColor, '#C62828');
  assert.equal(t.plate, 'خ 7788');
  assert.equal(t.checkinMin, 45);
  assert.equal((await pub.get(t.companyLogo)).status, 200);
  // المسافر ما يقدر يغيّر هوية شركة
  assert.equal((await pub.put('/api/company/brand', { color: '#000000' })).status, 401);
});

test('الوجبات: تتسعّر من القائمة، وما ينفع صنف شركة تانية أو كمية مبالغة أو سعر من المتصفح', async () => {
  const a = (await co.post('/api/company/menu', { name: 'سندوتش فول', category: 'meal', price: 3000 })).data;
  const b = (await co.post('/api/company/menu', { name: 'شاي', category: 'hot', price: 1000 })).data;
  const r = (await rival.post('/api/company/menu', { name: 'عصير', category: 'cold', price: 2000 })).data;
  assert.equal((await co.post('/api/company/menu', { name: 'x', category: '__proto__', price: 10 })).status, 400);
  // الشركة المنافسة ما تقدر تعدّل أو تحذف صنف غيرها
  assert.equal((await rival.put(`/api/company/menu/${a.id}`, { active: false })).status, 404);
  assert.equal((await rival.del(`/api/company/menu/${a.id}`)).status, 404);

  const menu = (await pub.get(`/api/trips/${S.trip}`)).data.trip.menu;
  assert.equal(menu.length, 2);
  const book = (seat, items) => pub.post('/api/orders', { tripId: S.trip, contactName: 'راكب', contactPhone: '0912555444', items, passengers: [{ seatNo: seat, name: 'راكب تجربة', phone: '0912555444', idType: 'passport', idNumber: 'P1234' + seat }] });
  // صنف شركة تانية
  assert.equal((await book(1, [{ itemId: r.id, qty: 1 }])).status, 409);
  // كمية أكتر من المسموح، وكمية سالبة
  assert.equal((await book(1, [{ itemId: a.id, qty: 50 }])).status, 400);
  assert.equal((await book(1, [{ itemId: a.id, qty: -3 }])).status, 400);
  // محاولة فرض سعر من المتصفح تتجاهل
  const o = await book(2, [{ itemId: a.id, qty: 2, price: 1 }, { itemId: b.id, qty: 1 }]);
  assert.equal(o.status, 200, JSON.stringify(o.data));
  assert.equal(o.data.itemsTotal, 7000);
  assert.equal(o.data.total, 107000);
  const view = (await pub.get(`/api/orders/${o.data.ref}?phone=0912555444`)).data.order;
  assert.deepEqual(view.items.map((i) => [i.name, i.qty]), [['سندوتش فول', 2], ['شاي', 1]]);
  assert.equal(view.trip.plate, 'خ 7788');
  // الصنف الموقوف ما يتطلب
  await co.put(`/api/company/menu/${b.id}`, { active: false });
  assert.equal((await book(3, [{ itemId: b.id, qty: 1 }])).status, 409);
  // العمولة على التذاكر فقط، ما على الوجبات
  await pub.post(`/api/orders/${o.data.ref}/receipt?txn=FOOD1234`, PNG, { 'content-type': 'image/png' });
  await co.post('/api/company/wallet/topup?amount=500000&txn=TOPFOOD1', PNG, { 'content-type': 'image/png' });
  const tp = db.get().prepare("SELECT id FROM topups WHERE payment_ref = 'TOPFOOD1'").get().id;
  await admin.post(`/api/admin/topups/${tp}/approve`, {});
  const id = db.get().prepare('SELECT id FROM orders WHERE ref = ?').get(o.data.ref).id;
  assert.equal((await co.post(`/api/company/orders/${id}/confirm`)).status, 200);
  assert.equal(db.get().prepare('SELECT commission FROM orders WHERE id = ?').get(id).commission, 5000);
  const card = (await co.get('/api/company/orders?status=confirmed')).data.orders.find((x) => x.ref === o.data.ref);
  assert.equal(card.items.length, 2);
});

test('المجتمع: نشر وإعجاب مرة لكل جهاز وتعليق، والروابط ممنوعة، والمخفي ما يظهر', async () => {
  assert.equal((await pub.post('/api/community', { body: 'تجربة', device: 'short' })).status, 400);
  assert.equal((await pub.post('/api/community', { body: 'زوروا موقعنا www.spam.com', device: DEV })).status, 400);
  assert.equal((await pub.post('/api/community', { body: 'ابسط', device: DEV })).status, 400);
  const p = await pub.post('/api/community', { author: 'محمد', body: 'ياريت تضيفوا رقم لوحة الباص <img src=x onerror=alert(1)>', kind: 'suggestion', device: DEV });
  assert.equal(p.status, 200);
  const id = p.data.post.id;
  // تكرار نفس الكلام
  assert.equal((await pub.post('/api/community', { author: 'محمد', body: 'ياريت تضيفوا رقم لوحة الباص <img src=x onerror=alert(1)>', device: DEV })).status, 400);
  // الإعجاب: مرة واحدة للجهاز، والضغط التاني يلغيه
  assert.deepEqual((await pub.post(`/api/community/${id}/like`, { device: DEV })).data, { liked: true, likes: 1 });
  assert.deepEqual((await pub.post(`/api/community/${id}/like`, { device: DEV })).data, { liked: false, likes: 0 });
  await pub.post(`/api/community/${id}/like`, { device: DEV });
  await pub.post(`/api/community/${id}/like`, { device: 'zzzzzzzzzzzzzzzzzzzzzzzz' });
  const feed = (await pub.get(`/api/community?d=${DEV}`)).data;
  assert.equal(feed.posts[0].likes, 2);
  assert.equal(feed.posts[0].liked, true);
  // انتحال اسم الفريق الرسمي في التعليق ممنوع
  assert.equal((await pub.post(`/api/community/${id}/comments`, { author: 'فريق رحلتي', body: 'تم', device: DEV })).status, 400);
  assert.equal((await pub.post(`/api/community/${id}/comments`, { author: 'علي', body: 'فكرة حلوة', device: DEV })).status, 200);
  // المسافر ما يقدر يستخدم أدوات الإشراف
  assert.equal((await pub.post(`/api/admin/community/${id}/hide`, { hidden: true })).status, 401);
  assert.equal((await co.post(`/api/admin/community/${id}/hide`, { hidden: true })).status, 403);
  // رد رسمي ثم إخفاء
  assert.equal((await admin.post(`/api/admin/community/${id}/reply`, { body: 'اتضافت في التحديث الجديد' })).status, 200);
  const withReply = (await pub.get('/api/community')).data.posts[0];
  assert.equal(withReply.official.body, 'اتضافت في التحديث الجديد');
  assert.equal(withReply.comments, 2);
  await admin.post(`/api/admin/community/${id}/hide`, { hidden: true });
  assert.equal((await pub.get('/api/community')).data.posts.length, 0);
  assert.equal((await pub.post(`/api/community/${id}/like`, { device: DEV })).status, 404);
  assert.equal((await pub.get(`/api/community/${id}/comments`)).status, 404);
  // سجل الإشراف
  assert.ok(db.get().prepare("SELECT 1 FROM audit_log WHERE action = 'community.hidden'").get());
});

test('الشركات على المسار للبحث', async () => {
  const r = await pub.get(`/api/route-companies?from=${S.C['الخرطوم']}&to=${S.C['عطبرة']}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.companies.length, 1);
  assert.equal(r.data.companies[0].name, 'باصات النيل');
  assert.equal(r.data.companies[0].minPrice, 100000);
});

test('مقاعد السيدات: تظهر أرقام المقاعد فقط، والقيمة غير المعروفة تتجاهل', async () => {
  const book = (seat, gender) => pub.post('/api/orders', { tripId: S.trip, contactName: 'راكبة', contactPhone: '0912777888', passengers: [{ seatNo: seat, name: 'راكبة تجربة', phone: '0912777888', idType: 'passport', idNumber: 'P99' + seat, gender }] });
  assert.equal((await book(20, 'f')).status, 200);
  assert.equal((await book(21, '<script>')).status, 200);
  const t = (await pub.get(`/api/trips/${S.trip}`)).data.trip;
  assert.deepEqual(t.womenSeats, [20]);
  assert.ok(!JSON.stringify(t).includes('راكبة تجربة'));
  assert.equal(db.get().prepare('SELECT gender FROM tickets WHERE trip_id = ? AND seat_no = 21').get(S.trip).gender, '');
});

test('تقويم الأسعار: أقل سعر فعلي لكل يوم', async () => {
  const r = await pub.get(`/api/route-prices?from=${S.C['الخرطوم']}&to=${S.C['عطبرة']}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.days, [{ date: addDays(sudanNow().date, 2), minPrice: 100000 }]);
  assert.equal((await pub.get('/api/route-prices?from=abc&to=1')).status, 400);
});
