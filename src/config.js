'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const isProd = process.env.NODE_ENV === 'production';
const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
fs.mkdirSync(path.join(dataDir, 'receipts'), { recursive: true });
fs.mkdirSync(path.join(dataDir, 'vehicles'), { recursive: true });

// السر يُستخدم لتوقيع رموز QR. في الإنتاج يجب ضبطه في متغيرات البيئة.
function loadSecret() {
  if (process.env.APP_SECRET) {
    if (process.env.APP_SECRET.length < 32) throw new Error('APP_SECRET must be at least 32 characters');
    return process.env.APP_SECRET;
  }
  if (isProd) throw new Error('APP_SECRET is required in production');
  const file = path.join(dataDir, '.dev-secret');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(file, 'utf8').trim();
}

module.exports = {
  isProd,
  port: Number(process.env.PORT || 3000),
  dataDir,
  dbFile: process.env.DB_FILE || path.join(dataDir, 'rihlati.db'),
  receiptsDir: path.join(dataDir, 'receipts'),
  vehiclesDir: path.join(dataDir, 'vehicles'),
  secret: loadSecret(),
  holdMinutes: Number(process.env.HOLD_MINUTES || 15),
  sessionDays: 30,
  maxReceiptBytes: 5 * 1024 * 1024,
  maxSeatsPerOrder: 6,
  // السودان: UTC+2 طوال السنة بدون توقيت صيفي
  tzOffsetMinutes: 120,
  adminPhone: process.env.ADMIN_PHONE || '',
  adminPassword: process.env.ADMIN_PASSWORD || '',
};
