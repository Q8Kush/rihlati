'use strict';
const crypto = require('node:crypto');
const config = require('./config');

// حرف واحد + 4 أرقام. حذفنا I و O لأنهما يشبهان 1 و 0
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ][0-9]{4}$/;
const CAPACITY_PER_DAY = LETTERS.length * 10000; // 240,000

function randomCode() {
  const letter = LETTERS[crypto.randomInt(LETTERS.length)];
  const digits = String(crypto.randomInt(10000)).padStart(4, '0');
  return letter + digits;
}

// يُرجع رمزاً غير مستخدم في يوم السفر المحدد. يجب استدعاؤه داخل معاملة.
function allocateCode(db, travelDate) {
  const exists = db.prepare('SELECT 1 FROM tickets WHERE travel_date = ? AND code = ?');
  for (let i = 0; i < 200; i++) {
    const c = randomCode();
    if (!exists.get(travelDate, c)) return c;
  }
  // اليوم شبه ممتلئ: نبحث تسلسلياً عن أول رمز فاضي
  const used = new Set(db.prepare('SELECT code FROM tickets WHERE travel_date = ? AND code IS NOT NULL')
    .all(travelDate).map((r) => r.code));
  for (const l of LETTERS) {
    for (let n = 0; n < 10000; n++) {
      const c = l + String(n).padStart(4, '0');
      if (!used.has(c)) return c;
    }
  }
  throw new Error('no ticket codes left for ' + travelDate);
}

// تنظيف ما يكتبه الكمساري: أحرف صغيرة، أرقام عربية، مسافات
function normalizeCode(input) {
  const s = String(input || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\s-]/g, '')
    .toUpperCase();
  return CODE_RE.test(s) ? s : null;
}

function sign(ticketId, code) {
  return crypto.createHmac('sha256', config.secret).update(`ticket:${ticketId}:${code}`)
    .digest('base64url').slice(0, 12);
}
function qrToken(ticketId, code) {
  return `RH1.${ticketId}.${sign(ticketId, code)}`;
}

module.exports = { LETTERS, CODE_RE, CAPACITY_PER_DAY, randomCode, allocateCode, normalizeCode, qrToken };
