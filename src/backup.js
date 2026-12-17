'use strict';
// نسخ احتياطي يومي لقاعدة البيانات داخل مجلد البيانات (الـ Volume)، ونحتفظ بآخر 7 نسخ
const fs = require('node:fs');
const path = require('node:path');
const db = require('./db');
const config = require('./config');

const KEEP = 7;
const dir = () => path.join(config.dataDir, 'backups');
let last = null;

function runBackup() {
  try {
    fs.mkdirSync(dir(), { recursive: true });
    const day = new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 10);
    const file = path.join(dir(), `rihlati-${day}.db`);
    if (fs.existsSync(file)) fs.unlinkSync(file);
    // VACUUM INTO: نسخة متسقة من قاعدة البيانات وهي شغالة
    db.get().exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    const files = fs.readdirSync(dir()).filter((f) => /^rihlati-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
    for (const f of files.slice(0, Math.max(0, files.length - KEEP))) fs.unlinkSync(path.join(dir(), f));
    last = { at: Date.now(), file: path.basename(file), size: fs.statSync(file).size, ok: true };
  } catch (e) {
    last = { at: Date.now(), ok: false, error: String(e.message || e) };
    console.error('backup failed:', e);
  }
  return last;
}

function schedule() {
  setTimeout(runBackup, 60 * 1000).unref();
  setInterval(runBackup, 24 * 3600 * 1000).unref();
}

module.exports = { runBackup, schedule, lastBackup: () => (last ? { at: last.at, ok: last.ok } : null) };
