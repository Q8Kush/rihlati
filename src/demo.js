'use strict';
// حسابات تجريبية على الموقع المنشور: شركة واضحة الاسم، بصات، رحلات، ومشرف.
// تعمل فقط عند ضبط DEMO_PASSWORD، ولا تكرر نفسها. أوقف الشركة من الإدارة قبل الإطلاق.
const db = require('./db');
const auth = require('./auth');
const { sudanNow, addDays } = require('./util');

const DEMO_COMPANY = 'شركة تجريبية (للتجربة فقط)';
const OWNER_PHONE = '+249100000001';
const INSPECTOR_PHONE = '+249100000002';

function ensureDemo(password) {
  if (!password || password.length < 10) return false;
  const d = db.get();
  if (d.prepare('SELECT 1 FROM companies WHERE name = ?').get(DEMO_COMPANY)) return false;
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
  console.log('تم إنشاء الحسابات التجريبية.');
  return true;
}

module.exports = { ensureDemo, DEMO_COMPANY, OWNER_PHONE, INSPECTOR_PHONE };
