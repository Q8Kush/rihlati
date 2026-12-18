'use strict';
const crypto = require('node:crypto');
const config = require('./config');

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || 'error';
  }
}
const bad = (msg, code = 'bad_request') => new HttpError(400, msg, code);
const notFound = (msg = 'غير موجود') => new HttpError(404, msg, 'not_found');
const forbidden = (msg = 'غير مسموح') => new HttpError(403, msg, 'forbidden');
const conflict = (msg, code = 'conflict') => new HttpError(409, msg, code);

// ---------- الوقت بتوقيت السودان ----------
function sudanNow(ms = Date.now()) {
  const d = new Date(ms + config.tzOffsetMinutes * 60000);
  const iso = d.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16), dateTime: iso.slice(0, 16) };
}
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
function isValidDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function isValidDateTime(s) {
  if (typeof s !== 'string' || !DATETIME_RE.test(s)) return false;
  if (!isValidDate(s.slice(0, 10))) return false;
  const [h, m] = s.slice(11).split(':').map(Number);
  return h < 24 && m < 60;
}

// ---------- التحقق من المدخلات ----------
function str(v, field, { min = 1, max = 120 } = {}) {
  if (typeof v !== 'string') throw bad(`الحقل «${field}» مطلوب`);
  const s = v.trim().replace(/\s+/g, ' ');
  if (s.length < min) throw bad(`الحقل «${field}» قصير جداً`);
  if (s.length > max) throw bad(`الحقل «${field}» طويل جداً`);
  return s;
}
function int(v, field, { min = -Infinity, max = Infinity } = {}) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (!Number.isInteger(n)) throw bad(`الحقل «${field}» يجب أن يكون رقماً صحيحاً`);
  if (n < min || n > max) throw bad(`الحقل «${field}» خارج الحدود المسموحة`);
  return n;
}
// تحويل الأرقام العربية والهندية إلى إنجليزية
function normalizeDigits(s) {
  return String(s).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}
// رقم الهاتف: نقبل السوداني والدولي ونخزنه بصيغة +XXXXXXXX
function phone(v, field = 'رقم الهاتف') {
  if (typeof v !== 'string') throw bad(`الحقل «${field}» مطلوب`);
  let s = normalizeDigits(v).replace(/[\s\-()]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (/^0\d{9}$/.test(s)) s = '+249' + s.slice(1);          // 0912345678
  if (/^[19]\d{8}$/.test(s)) s = '+249' + s;                 // 912345678
  if (/^[1-9]\d{10,14}$/.test(s)) s = '+' + s;               // 249912345678 أو + ضاعت في الرابط
  if (!/^\+\d{9,15}$/.test(s)) throw bad(`«${field}» غير صحيح`);
  return s;
}

// إثبات الشخصية: جواز سفر، رقم وطني، أو بطاقة قومية
const ID_TYPES = { passport: 'جواز سفر', national_no: 'رقم وطني', national_card: 'بطاقة قومية' };
// مرافق: طفل أو كبير سن بدون إثبات، يُسجَّل بإثبات ورقم الراكب المسؤول عنه
const ID_LABELS = { ...ID_TYPES, companion: 'مرافق' };
function idDoc(type, number, label) {
  if (!Object.prototype.hasOwnProperty.call(ID_TYPES, type)) throw bad(`اختار نوع إثبات الشخصية ${label}`);
  const n = normalizeDigits(String(number || '')).replace(/[\s\-/]/g, '').toUpperCase();
  if (!/^[A-Z0-9]{5,20}$/.test(n)) throw bad(`رقم ${ID_TYPES[type]} ${label} غير صحيح`);
  return { idType: type, idNumber: n };
}

// رقم عملية التحويل البنكي
function paymentRef(v) {
  const s = normalizeDigits(String(v || '')).replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z0-9\-_/.#]{4,40}$/.test(s)) throw bad('اكتب رقم العملية كما يظهر في إشعار التحويل', 'bad_payment_ref');
  return s;
}

// معرّف الدخول: رقم هاتف، أو بريد إلكتروني (لحساب الإدارة)
function loginId(v) {
  if (typeof v === 'string' && v.includes('@')) {
    const e = v.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 120) throw bad('البريد الإلكتروني غير صحيح');
    return e;
  }
  return phone(v);
}

// ---------- مُعرّفات عشوائية ----------
const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function randomRef(len = 10) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += REF_ALPHABET[bytes[i] % REF_ALPHABET.length];
  return out;
}

module.exports = {
  HttpError, bad, notFound, forbidden, conflict,
  sudanNow, addDays, isValidDate, isValidDateTime,
  str, int, phone, loginId, idDoc, paymentRef, ID_TYPES, ID_LABELS, normalizeDigits, randomRef,
};
Object.setPrototypeOf(ID_LABELS, null); // مفاتيح من المستخدم ما توصل لـ __proto__ أو constructor
Object.setPrototypeOf(ID_TYPES, null); // مفاتيح من المستخدم ما توصل لـ __proto__ أو constructor
