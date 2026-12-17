'use strict';
// تدريب واختبار الموظفين الإلكترونيين: أسئلة حقيقية بالدارجة السودانية، والمتوقع من كل موظف
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, PNG, sudanNow, addDays, db } = require('./helpers');
const assistant = require('../src/assistant');
const booking = require('../src/booking');

let app;
const S = {};

test.before(async () => {
  app = await startApp();
  const d = db.get();
  const now = Date.now();
  const city = (n) => d.prepare('SELECT id FROM cities WHERE name = ?').get(n).id;
  const cid = d.prepare(`INSERT INTO companies (name, phone, commission_pct, pay_bank, pay_account, pay_holder, subscription_until, verified_until, created_at)
    VALUES ('شركة الأمانة', '+249911000001', 5, 'بنكك', '12345', 'الأمانة', ?, ?, ?)`).run(now + 30 * 86400000, now + 30 * 86400000, now).lastInsertRowid;
  d.prepare("INSERT INTO wallet_tx (company_id, amount, kind, note, created_at) VALUES (?, 1000000, 'adjust', 'x', ?)").run(cid, now);
  const vid = d.prepare("INSERT INTO vehicles (company_id, kind, label, seat_count) VALUES (?, 'bus', 'بص 7', 49)").run(cid).lastInsertRowid;
  const today = sudanNow().date;
  const add = (from, to, date, time, price) => d.prepare(`INSERT INTO trips (company_id, vehicle_id, from_city_id, to_city_id, depart_at, depart_date, base_price, station, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'الميناء البري', ?)`).run(cid, vid, city(from), city(to), `${date}T${time}`, date, price, now).lastInsertRowid;
  S.tomorrow = addDays(today, 1);
  S.trip = add('الخرطوم', 'بورتسودان', S.tomorrow, '06:00', 175000);
  add('الخرطوم', 'بورتسودان', S.tomorrow, '08:30', 180000);
  add('الخرطوم', 'عطبرة', addDays(today, 2), '07:30', 90000);
  add('ود مدني', 'الخرطوم', addDays(today, 3), '09:00', 40000);
  const o = booking.createOrder({ tripId: S.trip, contactName: 'مجاهد', contactPhone: '+249912345678', forOther: false,
    passengers: [{ seatNo: 3, name: 'مجاهد', phone: '+249912345678', idType: 'national_no', idNumber: '1234567' }] });
  S.ref = o.ref;
});
test.after(async () => { await app.close(); });

const ask = (message, context = {}, audience = 'passenger') => assistant.reply({ message, context, audience });

// [السؤال، الموظف المتوقع، كلمة لازم تظهر في الرد]
const CASES = [
  // الاستقبال
  ['السلام عليكم', 'somaya', 'سمية'],
  ['ازيكم يا جماعة', 'somaya', 'أهلاً'],
  ['صباح الخير', 'somaya', 'رحلتي'],
  // الرحلات — عمر
  ['عايز امشي بورتسودان', 'omar', 'من وين'],
  ['داير اسافر من الخرطوم لبورتسودان بكرة', 'omar', '6:00 ص'],
  ['في بص من الخرطوم لي بورتسودان بكره؟', 'omar', 'شركة الأمانة'],
  ['رحلات الخرطوم بورتسودان', 'omar', 'متين'],
  ['بكم التذكرة من الخرطوم لبورت سودان بكرة', 'omar', '175,000'],
  ['السعر كم', 'omar', 'وين ماشي'],
  ['مواعيد البصات للخرطوم من مدني', 'omar', 'متين'],
  ['عايز احجز تذكرة', 'omar', 'وين ماشي'],
  ['كيف احجز', 'omar', 'رسمة البص'],
  ['طريقة الحجز شنو', 'omar', 'رقم العملية'],
  ['داير مقعد جنب الشباك', 'omar', 'رسمة البص'],
  ['من الخرطوم لعطبرة بعد بكرة', 'omar', '7:30 ص'],
  ['من الخرطوم لكسلا بكرة', 'omar', 'ما لقيت'],
  ['في قطر لعطبرة؟', 'omar', 'من وين'],
  // الدفع — سمية
  ['كيف ادفع', 'somaya', 'رقم العملية'],
  ['حولت القروش بنكك وين اكتب رقم العملية', 'somaya', 'رقم العملية'],
  ['الايصال برفعو كيف', 'somaya', 'الإيصال'],
  ['حجزي ما اتأكد لسه', 'somaya', 'رقم الحجز'],
  ['وين تذكرتي ما وصلتني', 'somaya', 'رقم الحجز'],
  // احجز لأهلك والمرافقين — سامية
  ['انا في السعودية داير احجز لامي من الخرطوم', 'samia', 'احجز لأهلك'],
  ['ممكن احجز لاهلي وانا مغترب', 'samia', 'ريال'],
  ['الرسوم الخمسة ريال دي شنو', 'samia', 'ريال'],
  ['معاي شافع صغير ما عنده جواز', 'samia', 'مرافق'],
  ['حبوبتي كبيرة في السن ما عندها اثبات', 'samia', 'مرافق'],
  ['ولدي عمره 12 سنة يسافر معاي كيف', 'samia', 'مرافق'],
  ['شنو الاثبات المطلوب', 'samia', 'رقم وطني'],
  ['ينفع بالجواز', 'samia', 'جواز'],
  // التذاكر والتطبيق والشكاوى — يحيى
  ['رمز الكمساري شنو', 'yahya', 'H7362'],
  ['تلفوني ما بمسح الكيو ار', 'yahya', 'رمز الكمساري'],
  ['كيف انزل التطبيق في الايفون', 'yahya', 'Safari'],
  ['التطبيق ما شغال معاي', 'yahya', 'تحدّث'],
  ['داير الغي الحجز وارجع قروشي', 'yahya', 'إدارة'],
  ['البص اتأخر ساعتين وعايز اشتكي', 'yahya', 'شكوتك'],
  ['عايز اكلم الادارة', 'yahya', 'إدارة'],
  ['السواق كان بسرع', 'yahya', 'شكوتك'],
  // الشكر
  ['شكراً جزيلاً', 'somaya', 'العفو'],
  // الجولة الثانية: صياغات أصعب
  ['بكم البص لبورتسودان', 'omar', 'من وين'],
  ['مسافرين 3 من مدني للخرطوم', 'omar', 'متين'],
  ['hello', 'somaya', 'سمية'],
  ['ابغى احجز لاخوي وانا في قطر', 'samia', 'احجز لأهلك'],
  ['الكمساري قال الرمز غلط', 'yahya', 'رمز الكمساري'],
  ['التذكره بتستعمل كم مره', 'yahya', 'مرة واحدة'],
  ['رفضوا الايصال بتاعي ليه', 'somaya', 'رقم الحجز'],
  ['انتهت المهله قبل ما ارفع الايصال', 'somaya', 'رقم الحجز'],
  ['عندكم رحلات لحلفا', 'omar', 'من وين'],
  ['يعني شنو العلامة الزرقاء جنب اسم الشركة', 'somaya', 'موثّقة'],
  ['الرحلة المميزة دي شنو', 'somaya', 'مميّزة'],
  ['البص فيهو مكيف؟', 'omar', 'وين ماشي'],
  ['ما عندي حساب بنك كيف ادفع', 'somaya', 'تحويل'],
  ['اختي حتسافر براها ممكن احجز ليها', 'samia', 'احجز لأهلك'],
  ['داير اغير موعد السفر', 'yahya', 'إدارة'],
  ['نزلت التطبيق بس ما بفتح', 'yahya', 'تحدّث'],
  ['ابن عمي عمره 15 ما عنده بطاقه', 'samia', 'مرافق'],
  ['الخرتوم بورسودان الخميس', 'omar', 'الخرطوم'],
];

for (const [q, emp, must] of CASES) {
  test(`«${q}» ← ${emp}`, async () => {
    const r = await ask(q);
    assert.equal(r.employee.key, emp, `الموظف: ${r.employee.key} | الرد: ${r.text}`);
    assert.ok(r.text.includes(must), `الرد لا يحتوي «${must}»: ${r.text}`);
    assert.ok(r.text.length < 900);
  });
}

test('محادثة متعددة الخطوات: الوجهة ثم المدينة ثم اليوم', async () => {
  let r = await ask('داير امشي بورتسودان');
  assert.equal(r.context.ask, 'from');
  r = await ask('الخرطوم', r.context);
  assert.equal(r.employee.key, 'omar');
  assert.equal(r.context.ask, 'date');
  assert.ok(r.actions.some((a) => a.send === 'بكرة'));
  r = await ask('بكرة', r.context);
  assert.ok(r.text.includes('لقيت ليك 2 رحلات'), r.text);
  assert.ok(r.actions[0].href.includes(`date=${S.tomorrow}`));
});

test('متابعة الحجز: الرقم ثم الجوال، والحالة الحقيقية', async () => {
  let r = await ask('داير اتابع حجزي');
  assert.equal(r.employee.key, 'somaya');
  assert.equal(r.context.ask, 'ref');
  r = await ask(S.ref.toLowerCase(), r.context);
  assert.equal(r.context.ask, 'phone');
  r = await ask('0912345678', r.context);
  assert.ok(r.text.includes('في انتظار الدفع'), r.text);
  assert.ok(r.actions[0].href.includes(S.ref));
  // رقم جوال غلط لا يكشف الحجز
  const bad = await ask(`حجزي ${S.ref} رقمي 0999999999`);
  assert.ok(bad.text.includes('ما لقيت'), bad.text);
});

test('حالة الحجز بعد الإيصال والتأكيد', async () => {
  booking.attachReceipt(S.ref, PNG, 'image/png', 'TXN5555');
  let r = await ask(`وين حجزي ${S.ref} جوالي 0912345678`);
  assert.ok(r.text.includes('TXN5555') && r.text.includes('بتراجعه'), r.text);
  const id = db.get().prepare('SELECT id FROM orders WHERE ref = ?').get(S.ref).id;
  booking.confirmOrder(id, null);
  r = await ask(`حجزي ${S.ref} 0912345678`);
  assert.ok(r.text.includes('مؤكد'), r.text);
});

test('تغيير الموظف يعرّف بنفسه', async () => {
  const a = await ask('كيف ادفع');
  const b = await ask('معاي طفل ما عنده اثبات', a.context);
  assert.equal(b.employee.key, 'samia');
  assert.ok(b.text.startsWith('معاك سامية'), b.text);
});

test('خالد يخدم الشركات بالأسعار الحالية', async () => {
  const r = await ask('عندي شركة بصات وداير انضم', {}, 'passenger');
  assert.equal(r.employee.key, 'khalid');
  assert.ok(r.text.includes('التوثيق') && r.text.includes('100,000'), r.text);
  const c = await ask('كيف اشحن المحفظة', {}, 'company');
  assert.equal(c.employee.key, 'khalid');
  const c2 = await ask('السلام عليكم', {}, 'company');
  assert.equal(c2.employee.key, 'khalid');
});

test('سؤال خارج الموضوع بدون ذكاء اصطناعي: خيارات مفيدة', async () => {
  const r = await ask('الطقس كيف في كسلا الاسبوع الجاي ولا الجو حار');
  assert.ok(r.actions.length >= 3, r.text);
});

test('الاستخدام عبر الخادم + التحويل للإدارة', async () => {
  const c = client(app.base);
  const r = await c.post('/api/assistant', { message: 'من الخرطوم لبورتسودان بكرة' });
  assert.equal(r.status, 200);
  assert.equal(r.data.employee.name, 'عمر');
  const h = await c.post('/api/assistant/handoff', { name: 'مجاهد', phone: '0912345678', message: 'البص اتأخر', employee: 'yahya', transcript: '...' });
  assert.equal(h.status, 200);
  const admin = client(app.base);
  await admin.login('boss@example.com', 'admin-pass-123');
  const list = await admin.get('/api/admin/support');
  assert.equal(list.data.tickets[0].phone, '+249912345678');
  assert.equal((await admin.post(`/api/admin/support/${list.data.tickets[0].id}/close`)).status, 200);
  assert.equal((await admin.get('/api/admin/support')).data.tickets.length, 0);
});

test('خالد يجاوب على موضوع الشركة المحدد', async () => {
  const co = (m) => assistant.reply({ message: m, context: {}, audience: 'company' });
  let r = await co('كم سعر التوثيق؟');
  assert.equal(r.employee.key, 'khalid');
  assert.ok(r.text.includes('علامة زرقاء') && r.text.includes('3 أشهر') && !r.text.includes('اكتب اسم الشركة'), r.text);
  r = await co('كيف اشحن المحفظة');
  assert.ok(r.text.includes('رقم العملية') && r.actions[0].href === '#/wallet', r.text);
  r = await co('ليه الحجز مقفول عندنا');
  assert.ok(r.text.includes('حساب الاستلام'), r.text);
  r = await co('العمولة كم؟');
  assert.ok(r.text.includes('5%'), r.text);
  r = await co('داير اظهر في اول القائمة');
  assert.ok(r.text.includes('أسبوع'), r.text);
  r = await co('كيف اضيف كمساري');
  assert.ok(r.text.includes('رمز الكمساري'), r.text);
  r = await co('السلام عليكم');
  assert.ok(r.text.includes('خالد'), r.text);
});

test('يحيى يشرح التتبع وطلب الإلغاء الجديد', async () => {
  let r = await assistant.reply({ message: 'البص وين هسي داير اعرف متين يصل', context: {} });
  assert.equal(r.employee.key, 'yahya');
  assert.ok(r.text.includes('الوصول المتوقع') && r.text.includes('أهلك'), r.text);
  r = await assistant.reply({ message: 'داير الغي حجزي وارجع قروشي', context: {} });
  assert.ok(r.text.includes('طلب إلغاء الحجز') && r.text.includes('رقم التحويل'), r.text);
});
