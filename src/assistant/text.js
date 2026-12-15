'use strict';
// تجهيز النص العربي (والسوداني الدارج) للفهم: توحيد الحروف وإزالة التشكيل واستخراج المدن والتواريخ والأرقام
const { sudanNow, addDays } = require('../util');

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[ً-ْٰـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[؟?!.,،؛;:"'()«»\-_/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// أسماء المدن كما يكتبها الناس
const CITY_ALIASES = {
  'الخرطوم': ['الخرطوم', 'خرطوم', 'الخرتوم'],
  'أمدرمان': ['امدرمان', 'ام درمان', 'امضرمان'],
  'بحري': ['بحري', 'الخرطوم بحري'],
  'بورتسودان': ['بورتسودان', 'بورت سودان', 'بورسودان', 'بور سودان', 'بورت', 'بورتسودا'],
  'عطبرة': ['عطبره', 'عطبرا', 'عطبرة'],
  'الدامر': ['الدامر', 'دامر'],
  'شندي': ['شندي'],
  'ود مدني': ['ود مدني', 'ودمدني', 'واد مدني', 'مدني'],
  'سنار': ['سنار'],
  'كوستي': ['كوستي'],
  'ربك': ['ربك'],
  'القضارف': ['القضارف', 'قضارف'],
  'كسلا': ['كسلا'],
  'دنقلا': ['دنقلا', 'دنقله'],
  'كريمة': ['كريمه', 'كريمة'],
  'مروي': ['مروي'],
  'وادي حلفا': ['وادي حلفا', 'حلفا'],
  'الأبيض': ['الابيض', 'ابيض'],
  'الدمازين': ['الدمازين', 'دمازين'],
};

// يجد المدن المذكورة وترتيبها، ويحدد «من» و«إلى» حسب الكلمات حولها
function findCities(text, cities) {
  let t = ' ' + norm(text) + ' ';
  const known = new Map(cities.map((c) => [c.name, c.id]));
  const patterns = [];
  for (const c of cities) {
    const aliases = new Set([norm(c.name), ...(CITY_ALIASES[c.name] || []).map(norm)]);
    for (const a of aliases) if (a.length >= 3) patterns.push({ alias: a, name: c.name, id: c.id });
  }
  // الأطول أولاً حتى لا تُقرأ «الخرطوم بحري» كمدينتين
  patterns.sort((a, b) => b.alias.length - a.alias.length);
  const found = [];
  for (const p of patterns) {
    let idx = t.indexOf(p.alias);
    while (idx !== -1) {
      const before = t.slice(Math.max(0, idx - 6), idx);
      const after = t[idx + p.alias.length] || ' ';
      // نتأكد أن الاسم ليس جزءاً من كلمة أخرى (نسمح بـ ل/لل/بال/وال قبله)
      const prevChar = t[idx - 1];
      const okStart = prevChar === ' ' || /(^|\s)(ل|لل|ال|بال|وال|و|ب|ف|من)$/.test(t.slice(Math.max(0, idx - 4), idx));
      const okEnd = after === ' ' || after === undefined;
      if (okStart && okEnd && !found.some((f) => idx < f.end && idx + p.alias.length > f.start)) {
        let role = null;
        const prevWords = t.slice(Math.max(0, idx - 16), idx);
        if (/(^|\s)من\s*$/.test(prevWords) || /(^|\s)من\s?(ال)?$/.test(prevWords)) role = 'from';
        else if (/(^|\s)(الي|لي|ل|لل|حتي|علي)\s*$/.test(prevWords) || /(^|\s)(ل|لل)$/.test(before.trim().slice(-2))
          || /(ماشي|امشي|نمشي|مسافر|اسافر|نسافر|راجع|راجعين|طالع|اطلع|داخل)\s*(لي|ل|الي)?\s*$/.test(prevWords)) role = 'to';
        found.push({ name: p.name, id: known.get(p.name), start: idx, end: idx + p.alias.length, role });
      }
      idx = t.indexOf(p.alias, idx + p.alias.length);
    }
  }
  found.sort((a, b) => a.start - b.start);
  const uniq = [];
  for (const f of found) if (!uniq.some((u) => u.id === f.id)) uniq.push(f);
  let from = uniq.find((f) => f.role === 'from') || null;
  let to = uniq.find((f) => f.role === 'to' && f !== from) || null;
  const rest = uniq.filter((f) => f !== from && f !== to);
  if (!from && !to && rest.length >= 2) { from = rest[0]; to = rest[1]; }
  else if (from && !to && rest.length) to = rest[0];
  else if (!from && to && rest.length) from = rest[0];
  else if (!from && !to && rest.length === 1) to = rest[0]; // «عايز بورتسودان» = الوجهة
  return { from: from ? { id: from.id, name: from.name } : null, to: to ? { id: to.id, name: to.name } : null, count: uniq.length };
}

const WEEKDAYS = [['الاحد', 'احد'], ['الاتنين', 'الاثنين', 'اتنين', 'اثنين'], ['التلات', 'الثلاثاء', 'الثلاث', 'تلات'], ['الاربعاء', 'الاربعا', 'اربعاء', 'اربعا'],
  ['الخميس', 'خميس'], ['الجمعه', 'جمعه'], ['السبت', 'سبت']];

function findDate(text) {
  const t = ' ' + norm(text) + ' ';
  const today = sudanNow().date;
  if (/\sبعد\s?(بكره|بكرا|بكرة|باكر|غدا)\s/.test(t)) return { date: addDays(today, 2), label: 'بعد بكرة' };
  if (/\s(بكره|بكرا|بكرة|باكر|باكرا|غدا|غدوه|بكير بكره)\s/.test(t)) return { date: addDays(today, 1), label: 'بكرة' };
  if (/\s(اليوم|الليله|الليلة|هسه|هسع|هسي|النهارده|الان)\s/.test(t)) return { date: today, label: 'اليوم' };
  const m = t.match(/\s(\d{1,2})\s?[/\-.]\s?(\d{1,2})(?:\s?[/\-.]\s?(\d{2,4}))?\s/) || t.match(/\s(\d{1,2})\/(\d{1,2})\s/);
  if (m) {
    const day = Number(m[1]); const month = Number(m[2]);
    let year = Number(today.slice(0, 4));
    if (m[3]) year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      let d = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (!m[3] && d < today) d = `${year + 1}${d.slice(4)}`;
      return { date: d, label: d };
    }
  }
  const todayIdx = new Date(today + 'T00:00:00Z').getUTCDay();
  for (let i = 0; i < 7; i++) {
    if (WEEKDAYS[i].some((w) => t.includes(' ' + w + ' ') || t.includes(' يوم ' + w + ' '))) {
      const diff = (i - todayIdx + 7) % 7;
      return { date: addDays(today, diff), label: WEEKDAYS[i][0] };
    }
  }
  return null;
}

// رقم الحجز: 10 خانات من أحرف كبيرة وأرقام
function findRef(text) {
  const m = String(text || '').toUpperCase().match(/\b[A-HJ-NP-Z2-9]{10}\b/);
  return m ? m[0] : null;
}

function findPhone(text) {
  // نحذف رقم الحجز أولاً حتى لا تلتصق أرقامه بالجوال، ونجمع الأرقام المفصولة بمسافات فقط
  let t = norm(text);
  const ref = findRef(text);
  if (ref) t = t.replace(new RegExp(ref, 'ig'), ' ');
  const s = t.replace(/(\d)[\s-]+(?=\d)/g, '$1');
  const m = s.match(/(\+|00)?(?<![A-Za-z\d])\d{9,15}(?!\d)/);
  return m ? m[0] : null;
}

function findCount(text) {
  const t = ' ' + norm(text) + ' ';
  const words = { 'واحد': 1, 'واحده': 1, 'اتنين': 2, 'اثنين': 2, 'تلاته': 3, 'ثلاثه': 3, 'اربعه': 4, 'خمسه': 5, 'سته': 6 };
  const m = t.match(/\s(\d)\s?(تذاكر|تذكره|مقاعد|مقعد|ركاب|اشخاص|نفر|انفار)\s/);
  if (m) return Number(m[1]);
  for (const [w, n] of Object.entries(words)) if (new RegExp(`\\s${w}\\s(تذاكر|تذكره|مقاعد|ركاب|اشخاص|انفار)\\s`).test(t)) return n;
  return null;
}

module.exports = { norm, findCities, findDate, findRef, findPhone, findCount, CITY_ALIASES };
