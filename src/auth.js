'use strict';
const crypto = require('node:crypto');
const db = require('./db');
const config = require('./config');
const { HttpError } = require('./util');

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };

function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new HttpError(400, 'كلمة المرور يجب أن تكون 8 أحرف على الأقل', 'weak_password');
  }
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const [alg, n, saltB64, hashB64] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length,
    { N: Number(n), r: SCRYPT.r, p: SCRYPT.p });
  return crypto.timingSafeEqual(expected, actual);
}

// كلمة مرور وهمية لتوحيد زمن الرد عندما لا يوجد المستخدم
const DUMMY_HASH = hashPassword('dummy-password-for-timing');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// مدة الجلسة حسب الدور: الإدارة أقصر لأن صلاحياتها أخطر
const SESSION_HOURS = { admin: 12, company: 24 * 14, inspector: 24 * 30 };
function createSession(userId, role = 'inspector') {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = Date.now() + (SESSION_HOURS[role] || 24) * 3600000;
  db.get().prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.get().prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(sha256(token), userId, expires);
  return { token, expires };
}

function destroySession(token) {
  if (token) db.get().prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

function destroyOtherSessions(userId, keepToken) {
  db.get().prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(userId, sha256(keepToken || ''));
}

function userFromToken(token) {
  if (!token) return null;
  const row = db.get().prepare(`
    SELECT u.id, u.role, u.name, u.phone, u.company_id, u.active, s.expires_at,
           c.name AS company_name, c.active AS company_active
    FROM sessions s JOIN users u ON u.id = s.user_id
    LEFT JOIN companies c ON c.id = u.company_id
    WHERE s.token_hash = ?`).get(sha256(token));
  if (!row || row.expires_at < Date.now() || !row.active) return null;
  if (row.role !== 'admin' && !row.company_active) return null;
  return row;
}

function login(phone, password) {
  const user = db.get().prepare('SELECT * FROM users WHERE phone = ?').get(phone);
  const ok = verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok || !user.active) return null;
  return user;
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* كوكي تالف: نتجاهله */ } }
  }
  return out;
}

function sessionCookie(token, expires) {
  const attrs = [`rh_session=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Expires=${new Date(expires).toUTCString()}`];
  if (config.isProd) attrs.push('Secure');
  return attrs.join('; ');
}
function clearCookie() {
  return 'rh_session=; Path=/; HttpOnly; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT';
}

// حد بسيط لعدد المحاولات لكل مفتاح (رقم هاتف أو عنوان IP)
const buckets = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset < now) { b = { n: 0, reset: now + windowMs }; buckets.set(key, b); }
  b.n++;
  if (buckets.size > 50000) for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
  if (b.n > max) throw new HttpError(429, 'محاولات كثيرة، حاول بعد قليل', 'rate_limited');
}

module.exports = {
  hashPassword, verifyPassword, createSession, destroySession, destroyOtherSessions, userFromToken, login,
  parseCookies, sessionCookie, clearCookie, rateLimit,
};
Object.setPrototypeOf(SESSION_HOURS, null); // مفاتيح من المستخدم ما توصل لـ __proto__ أو constructor
