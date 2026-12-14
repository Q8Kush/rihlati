'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('./helpers');
const { DatabaseSync } = require('node:sqlite');
const codes = require('../src/codes');

function memDb() {
  const d = new DatabaseSync(':memory:');
  d.exec(`CREATE TABLE tickets (id INTEGER PRIMARY KEY, travel_date TEXT, code TEXT);
          CREATE UNIQUE INDEX u ON tickets (travel_date, code) WHERE code IS NOT NULL;`);
  return d;
}

test('صيغة الرمز: حرف واحد بدون I و O ثم 4 أرقام', () => {
  for (let i = 0; i < 5000; i++) {
    const c = codes.randomCode();
    assert.match(c, codes.CODE_RE);
    assert.ok(!c.startsWith('I') && !c.startsWith('O'));
  }
  assert.equal(codes.CAPACITY_PER_DAY, 240000);
});

test('20 ألف رمز في نفس اليوم بدون أي تكرار', () => {
  const d = memDb();
  const ins = d.prepare('INSERT INTO tickets (travel_date, code) VALUES (?, ?)');
  const seen = new Set();
  for (let i = 0; i < 20000; i++) {
    const c = codes.allocateCode(d, '2026-12-18');
    assert.ok(!seen.has(c));
    seen.add(c);
    ins.run('2026-12-18', c);
  }
});

test('نفس الرمز مسموح في يوم مختلف، والقاعدة تمنع التكرار في نفس اليوم', () => {
  const d = memDb();
  d.prepare('INSERT INTO tickets (travel_date, code) VALUES (?, ?)').run('2026-12-18', 'K4827');
  d.prepare('INSERT INTO tickets (travel_date, code) VALUES (?, ?)').run('2026-12-19', 'K4827');
  assert.throws(() => d.prepare('INSERT INTO tickets (travel_date, code) VALUES (?, ?)').run('2026-12-18', 'K4827'));
});

test('عندما يقترب اليوم من الامتلاء يجد الرمز الفاضي الأخير', () => {
  const d = memDb();
  const ins = d.prepare('INSERT INTO tickets (travel_date, code) VALUES (?, ?)');
  d.exec('BEGIN');
  for (const l of codes.LETTERS) for (let n = 0; n < 10000; n++) {
    const c = l + String(n).padStart(4, '0');
    if (c !== 'Z9999') ins.run('2026-12-20', c);
  }
  d.exec('COMMIT');
  assert.equal(codes.allocateCode(d, '2026-12-20'), 'Z9999');
  ins.run('2026-12-20', 'Z9999');
  assert.throws(() => codes.allocateCode(d, '2026-12-20'), /no ticket codes left/);
});

test('تنظيف ما يكتبه الكمساري', () => {
  assert.equal(codes.normalizeCode('k4827'), 'K4827');
  assert.equal(codes.normalizeCode(' K 48-27 '), 'K4827');
  assert.equal(codes.normalizeCode('K٤٨٢٧'), 'K4827');
  assert.equal(codes.normalizeCode('O1234'), null);
  assert.equal(codes.normalizeCode('KK827'), null);
  assert.equal(codes.normalizeCode('K48271'), null);
});

test('توقيع QR مرتبط بالتذكرة والرمز', () => {
  const a = codes.qrToken(10, 'K4827');
  assert.match(a, /^RH1\.10\.[A-Za-z0-9_-]{12}$/);
  assert.notEqual(a, codes.qrToken(11, 'K4827'));
  assert.notEqual(a, codes.qrToken(10, 'K4828'));
});
