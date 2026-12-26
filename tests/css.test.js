// يتأكد إن ملفات التصميم سليمة: كل قوس مفتوح مقفول (قوس ناقص واحد بيكسّر كل التصميم الجاي بعده)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '..', 'public', 'assets');
for (const f of readdirSync(dir).filter((x) => x.endsWith('.css'))) {
  test(`أقواس ${f} متوازنة`, () => {
    const s = readFileSync(path.join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"\n]*"|'[^'\n]*'/g, '""');
    let d = 0, line = 1;
    for (const ch of s) { if (ch === '\n') line++; if (ch === '{') d++; if (ch === '}') { d--; assert.ok(d >= 0, `قوس زايد في سطر ${line}`); } }
    assert.equal(d, 0, 'في قوس مفتوح ما اتقفل');
  });
}
