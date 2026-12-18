'use strict';
// معلومات عرض الرحلة: الخدمات، الوصول المتوقع، وتقييم الشركة. بدون اعتماد على booking لتجنّب الدوران.
const db = require('./db');

const AMENITIES = {
  ac: 'تكييف',
  wifi: 'واي فاي',
  usb: 'شاحن جوال',
  water: 'مياه',
  meal: 'وجبة',
  wc: 'حمّام',
  tv: 'شاشة',
  recline: 'مقاعد مريحة',
};
Object.setPrototypeOf(AMENITIES, null); // مفاتيح من المستخدم ما توصل لـ __proto__ أو constructor

function parseAmenities(s) {
  return String(s || '').split(',').map((x) => x.trim()).filter((x) => AMENITIES[x]);
}
function cleanAmenities(list) {
  if (!Array.isArray(list)) return '';
  return [...new Set(list.filter((x) => AMENITIES[x]))].join(',');
}

// "YYYY-MM-DDTHH:MM" محلي + دقائق ← نفس الصيغة (الحساب في UTC بدون إزاحة لأن الصيغتين محليتين)
function addMinutes(localDT, minutes) {
  const ms = Date.parse(localDT + ':00Z') + minutes * 60000;
  return new Date(ms).toISOString().slice(0, 16);
}

function arrival(trip) {
  if (!trip.duration_min) return null;
  return addMinutes(trip.depart_at, trip.duration_min + (trip.delay_min || 0));
}

const OP_AR = {
  '': 'مجدولة',
  boarding: 'بدأ الصعود',
  departed: 'في الطريق',
  delayed: 'متأخرة',
  arrived: 'وصلت',
};
Object.setPrototypeOf(OP_AR, null); // مفاتيح من المستخدم ما توصل لـ __proto__ أو constructor

function opStatus(trip) {
  if (trip.status === 'cancelled') return { key: 'cancelled', text: 'ملغية' };
  const key = trip.op_status || '';
  let text = OP_AR[key] || OP_AR[''];
  if (key === 'delayed') text = trip.departed_at ? `في الطريق — متأخرة ${trip.delay_min} دقيقة` : `متأخرة ${trip.delay_min} دقيقة`;
  return { key, text };
}

// تقييم الشركات: متوسط وعدد (التقييمات المخفية من الإدارة لا تُحسب)
function ratings(companyIds) {
  const ids = [...new Set(companyIds)].filter(Boolean);
  const out = new Map();
  if (!ids.length) return out;
  const rows = db.get().prepare(`SELECT company_id, AVG(rating) AS avg, COUNT(*) AS n FROM reviews
    WHERE hidden = 0 AND company_id IN (${ids.map(() => '?').join(',')}) GROUP BY company_id`).all(...ids);
  for (const r of rows) out.set(r.company_id, { avg: Math.round(r.avg * 10) / 10, count: r.n });
  return out;
}
function rating(companyId) {
  return ratings([companyId]).get(companyId) || { avg: 0, count: 0 };
}

module.exports = { AMENITIES, parseAmenities, cleanAmenities, addMinutes, arrival, opStatus, OP_AR, ratings, rating };
