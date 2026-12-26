'use strict';
// بيانات تجريبية للتشغيل المحلي فقط. لا تُشغّل على قاعدة الإنتاج.
const config = require('../src/config');
if (config.isProd && !process.argv.includes('--force')) {
  console.error('هذا السكربت للتجربة فقط. لن يُشغّل في الإنتاج.');
  process.exit(1);
}
const db = require('../src/db');
const auth = require('../src/auth');
const booking = require('../src/booking');
const { sudanNow, addDays } = require('../src/util');

db.open();
db.setSetting('pay_bank', 'بنك الخرطوم (بنكك)');
db.setSetting('pay_account', '[حساب زول سيوبر]');
db.setSetting('pay_holder', 'زول سيوبر');
const d = db.get();
const now = Date.now();
const today = sudanNow().date;

if (d.prepare('SELECT COUNT(*) AS n FROM companies').get().n > 0) {
  console.log('توجد بيانات من قبل، لم نضف شيئاً.');
  process.exit(0);
}

if (!d.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) {
  d.prepare("INSERT INTO users (role, name, phone, password_hash, created_at) VALUES ('admin', 'الإدارة', '+249900000000', ?, ?)")
    .run(auth.hashPassword('admin-demo-123'), now);
}

const city = (name) => d.prepare('SELECT id FROM cities WHERE name = ?').get(name).id;
const companies = [
  { name: 'شركة أ للنقل', owner: ['مسؤول شركة أ', '+249911000001'], inspector: ['مشرف أ', '+249911000101'] },
  { name: 'شركة ب للسفريات', owner: ['مسؤول شركة ب', '+249911000002'], inspector: ['مشرف ب', '+249911000102'] },
];
const routes = [['الخرطوم', 'بورتسودان', '06:00', 175000, 720], ['الخرطوم', 'عطبرة', '07:30', 90000, 330], ['الخرطوم', 'ود مدني', '09:00', 40000, 150], ['عطبرة', 'بورتسودان', '14:00', 110000, 420]];

companies.forEach((c, ci) => {
  const cid = d.prepare(`INSERT INTO companies (name, phone, commission_pct, pay_bank, pay_account, pay_holder, pay_note, subscription_until, created_at)
    VALUES (?, ?, 5, 'بنك الخرطوم (بنكك)', ?, ?, 'اكتب رقم الحجز في خانة التعليق', ?, ?)`).run(c.name, c.owner[1], `[حساب ${c.name}]`, c.name, now + 30 * 86400000, now).lastInsertRowid;
  d.prepare("INSERT INTO wallet_tx (company_id, amount, kind, note, created_at) VALUES (?, 500000, 'adjust', 'رصيد تجريبي', ?)").run(cid, now);
  d.prepare('UPDATE companies SET brand_color = ? WHERE id = ?').run(ci ? '#1565C0' : '#C62828', cid);
  if (!ci) {
    d.prepare('UPDATE companies SET flexi_fee = 5000 WHERE id = ?').run(cid);
    const city = (n) => d.prepare('SELECT id FROM cities WHERE name = ?').get(n).id;
    for (const [c, k, n, off, m] of [['الخرطوم', 'board', 'بحري — محطة المؤسسة', 20, '15.6420,32.5340'], ['الخرطوم', 'board', 'أمدرمان — السوق الشعبي', 35, ''], ['بورتسودان', 'drop', 'بورتسودان — السوق الكبير', 0, ''], ['عطبرة', 'drop', 'عطبرة — السوق', 0, '']]) {
      d.prepare('INSERT INTO company_points (company_id, city_id, kind, name, offset_min, map_query, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(cid, city(c), k, n, off, m, now);
    }
  }
  for (const [n, cat, p] of [['سندوتش فول', 'meal', 3000], ['وجبة فراخ مع رز', 'meal', 9000], ['شاي حليب', 'hot', 1000], ['قهوة', 'hot', 1500], ['مياه صحة', 'cold', 1000], ['عصير كركدي', 'cold', 1500], ['بسكويت', 'snack', 1000]]) {
    d.prepare('INSERT INTO menu_items (company_id, name, category, price, created_at) VALUES (?, ?, ?, ?, ?)').run(cid, n, cat, p + ci * 500, now);
  }
  d.prepare('UPDATE companies SET baggage_policy = ?, cancel_policy = ? WHERE id = ?').run('شنطة واحدة حتى 20 كيلو مجاناً، والشنطة الإضافية 3,000 ج.', 'استرداد كامل قبل 24 ساعة من القيام، و50% قبل 6 ساعات، ولا يوجد استرداد بعد ذلك.', cid);
  d.prepare("INSERT INTO users (role, name, phone, password_hash, company_id, created_at) VALUES ('company', ?, ?, ?, ?, ?)")
    .run(c.owner[0], c.owner[1], auth.hashPassword('company-demo-123'), cid, now);
  d.prepare("INSERT INTO users (role, name, phone, password_hash, company_id, created_at) VALUES ('inspector', ?, ?, ?, ?, ?)")
    .run(c.inspector[0], c.inspector[1], auth.hashPassword('inspector-demo-123'), cid, now);
  routes.forEach(([from, to, time, price, dur], ri) => {
    const vid = d.prepare("INSERT INTO vehicles (company_id, kind, label, plate, seat_count) VALUES (?, 'bus', ?, ?, 49)").run(cid, `بص ${ri + 1}${ci ? '0' : ''}`, `خ ${4500 + ri * 7 + ci}`).lastInsertRowid;
    for (let i = 0; i < 7; i++) {
      const date = addDays(today, i);
      const [h, m] = time.split(':').map(Number);
      const at = `${date}T${String((h + ci * 2) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      if (at <= sudanNow().dateTime) continue;
      d.prepare(`INSERT INTO trips (company_id, vehicle_id, from_city_id, to_city_id, depart_at, depart_date, base_price, station, created_at, duration_min, amenities)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'الميناء البري', ?, ?, ?)`).run(cid, vid, city(from), city(to), at, date, price + ci * 5000, now, dur + ci * 15, ci ? 'ac,water' : 'ac,wifi,usb,water,wc');
    }
  });
});

// حجوزات تجريبية على أول رحلة الخرطوم ← بورتسودان غداً
const trip = d.prepare(`SELECT id FROM trips WHERE from_city_id = ? AND to_city_id = ? AND depart_date = ? ORDER BY depart_at LIMIT 1`)
  .get(city('الخرطوم'), city('بورتسودان'), addDays(today, 1));
const admin = d.prepare("SELECT id FROM users WHERE role = 'admin'").get().id;
const names = ['محمد أحمد', 'فاطمة عثمان', 'عمر الطيب', 'آمنة حسن', 'خالد إبراهيم', 'سلمى يوسف', 'حسن علي', 'مريم صالح'];
const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf000000030101005d2ad3f40000000049454e44ae426082', 'hex');
const seats = [1, 2, 5, 6, 9, 10, 13, 17, 18, 21, 22, 25, 29, 30, 33, 34, 37, 38, 41, 45, 46];
seats.forEach((s, i) => {
  const name = names[i % names.length];
  const phone = `+2499120000${String(i).padStart(2, '0')}`;
  const o = booking.createOrder({ tripId: trip.id, passengers: [{ seatNo: s, name, phone, idType: 'national_no', idNumber: String(1100000000 + i) }], contactName: name, contactPhone: phone, forOther: false });
  booking.attachReceipt(o.ref, png, 'image/png', `TX${100000 + i}`);
  if (i < seats.length - 2) {
    const id = d.prepare('SELECT id FROM orders WHERE ref = ?').get(o.ref).id;
    booking.confirmOrder(id, admin);
  }
});

console.log(`تمت إضافة البيانات التجريبية.
الإدارة:   /admin      +249900000000  /  admin-demo-123
شركة أ:    /company    +249911000001  /  company-demo-123
مشرف أ:    /inspector  +249911000101  /  inspector-demo-123`);
