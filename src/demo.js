'use strict';
// حسابات تجريبية على الموقع المنشور: شركة واضحة الاسم، بصات، رحلات، ومشرف.
// تعمل فقط عند ضبط DEMO_PASSWORD، ولا تكرر نفسها. أوقف الشركة من الإدارة قبل الإطلاق.
const db = require('./db');
const auth = require('./auth');
const { sudanNow, addDays } = require('./util');

const DEMO_COMPANY = 'شركة تجريبية (للتجربة فقط)';
const OWNER_PHONE = '+249100000001';
const INSPECTOR_PHONE = '+249100000002';

// رصيد تجريبي واشتراك ساري للشركة التجريبية فقط
function setDemoWallet(companyId) {
  const d = db.get();
  if (!d.prepare('SELECT 1 FROM wallet_tx WHERE company_id = ?').get(companyId)) {
    d.prepare("INSERT INTO wallet_tx (company_id, amount, kind, note, created_at) VALUES (?, 1000000, 'adjust', 'رصيد تجريبي', ?)").run(companyId, Date.now());
  }
  d.prepare('UPDATE companies SET subscription_until = MAX(subscription_until, ?) WHERE id = ?').run(Date.now() + 30 * 86400000, companyId);
}

function setDemoPayment(companyId) {
  db.get().prepare("UPDATE companies SET pay_bank = 'بنك تجريبي', pay_account = '0000000000', pay_holder = 'شركة تجريبية', pay_note = 'حساب للتجربة فقط' WHERE id = ?")
    .run(companyId);
}

// هوية التذكرة وقائمة وجبات تجريبية (مرة واحدة)
function setDemoExtras(companyId) {
  const d = db.get();
  d.prepare("UPDATE companies SET brand_color = '#C62828', checkin_min = 60 WHERE id = ? AND brand_color = ''").run(companyId);
  d.prepare("UPDATE vehicles SET plate = 'خ ' || (1200 + id) WHERE company_id = ? AND plate = ''").run(companyId);
  d.prepare('UPDATE companies SET flexi_fee = 5000 WHERE id = ? AND flexi_fee = 0').run(companyId);
  if (!d.prepare('SELECT 1 FROM company_points WHERE company_id = ?').get(companyId)) {
    const city = (n) => d.prepare('SELECT id FROM cities WHERE name = ?').get(n);
    const insP = d.prepare('INSERT INTO company_points (company_id, city_id, kind, name, offset_min, map_query, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const [c, k, n, off, m] of [['الخرطوم', 'board', 'بحري — محطة المؤسسة', 20, '15.6420,32.5340'], ['الخرطوم', 'board', 'أمدرمان — السوق الشعبي', 35, '15.6290,32.4650'],
      ['بورتسودان', 'drop', 'بورتسودان — السوق الكبير', 0, ''], ['عطبرة', 'drop', 'عطبرة — السوق', 0, ''], ['عطبرة', 'board', 'الدامر — الموقف', 15, '']]) {
      const ci = city(c); if (ci) insP.run(companyId, ci.id, k, n, off, m, Date.now());
    }
  }
  if (!d.prepare('SELECT 1 FROM menu_items WHERE company_id = ?').get(companyId)) {
    const ins = d.prepare('INSERT INTO menu_items (company_id, name, category, price, created_at) VALUES (?, ?, ?, ?, ?)');
    for (const [n, c, p] of [['سندوتش فول', 'meal', 3000], ['وجبة فراخ مع رز', 'meal', 9000], ['شاي حليب', 'hot', 1000], ['قهوة', 'hot', 1500],
      ['مياه صحة', 'cold', 1000], ['عصير كركدي', 'cold', 1500], ['بسكويت', 'snack', 1000], ['تسالي', 'snack', 1000]]) ins.run(companyId, n, c, p, Date.now());
  }
}

function ensureDemo(password) {
  if (!password || password.length < 10) return false;
  const d = db.get();
  const existing = d.prepare('SELECT id, pay_account FROM companies WHERE name = ?').get(DEMO_COMPANY);
  if (existing) {
    if (!existing.pay_account) setDemoPayment(existing.id);
    setDemoWallet(existing.id);
    setDemoExtras(existing.id);
    return false;
  }
  const hash = auth.hashPassword(password);
  const now = Date.now();
  db.tx((tx) => {
    const cid = tx.prepare('INSERT INTO companies (name, phone, commission_pct, created_at) VALUES (?, ?, 5, ?)').run(DEMO_COMPANY, OWNER_PHONE, now).lastInsertRowid;
    tx.prepare("INSERT INTO users (role, name, phone, password_hash, company_id, created_at) VALUES ('company', 'مسؤول تجريبي', ?, ?, ?, ?)").run(OWNER_PHONE, hash, cid, now);
    tx.prepare("INSERT INTO users (role, name, phone, password_hash, company_id, created_at) VALUES ('inspector', 'مشرف تجريبي', ?, ?, ?, ?)").run(INSPECTOR_PHONE, hash, cid, now);
    const city = (n) => tx.prepare('SELECT id FROM cities WHERE name = ?').get(n).id;
    const routes = [['الخرطوم', 'بورتسودان', '06:00', 175000], ['الخرطوم', 'عطبرة', '07:30', 90000], ['عطبرة', 'الخرطوم', '15:00', 90000]];
    const today = sudanNow().date;
    routes.forEach(([from, to, time, price], i) => {
      const vid = tx.prepare("INSERT INTO vehicles (company_id, kind, label, seat_count) VALUES (?, 'bus', ?, 49)").run(cid, `بص تجريبي ${i + 1}`).lastInsertRowid;
      for (let k = 0; k < 7; k++) {
        const date = addDays(today, k);
        const at = `${date}T${time}`;
        if (at <= sudanNow().dateTime) continue;
        tx.prepare(`INSERT INTO trips (company_id, vehicle_id, from_city_id, to_city_id, depart_at, depart_date, base_price, station, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'الميناء البري', ?)`).run(cid, vid, city(from), city(to), at, date, price, now);
      }
    });
  });
  const demoId = d.prepare('SELECT id FROM companies WHERE name = ?').get(DEMO_COMPANY).id;
  setDemoPayment(demoId);
  setDemoWallet(demoId);
  setDemoExtras(demoId);
  console.log('تم إنشاء الحسابات التجريبية.');
  return true;
}

module.exports = { ensureDemo, DEMO_COMPANY, OWNER_PHONE, INSPECTOR_PHONE };
