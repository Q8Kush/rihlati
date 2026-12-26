'use strict';
// ترتيب المقاعد وقاعدة «جنب السيدة»
// - صفوف من 4 مقاعد (2 + ممر + 2)، والصف الأخير 5 مقاعد متصلة — نفس الرسم في صفحة المقاعد
// - الراجل (أو راكب ما حدد إنه سيدة) ما بيقعد جنب سيدة من حجز تاني، إلا:
//   (أ) لو عائلة: نفس الحجز أو نفس رقم الحاجز
//   (ب) لو ما في مقاعد فاضية تانية بعيدة عن السيدات تكفي
const db = require('./db');
const { conflict } = require('./util');

function layout(count) {
  const cells = [];
  let n = 1;
  while (n <= count) {
    const left = count - n + 1;
    if (left === 5) { for (let i = 0; i < 5; i++) cells.push(n++); break; }
    for (let col = 0; col < 5 && n <= count; col++) cells.push(col === 2 ? null : n++);
  }
  return cells;
}

// الجيران المباشرين (نفس الصف، بدون ممر بينهم)
function neighbors(count) {
  const cells = layout(count);
  const map = new Map();
  for (let i = 0; i < cells.length; i++) {
    const s = cells[i];
    if (s === null) continue;
    const row = Math.floor(i / 5);
    const list = [];
    for (const j of [i - 1, i + 1]) {
      if (j < 0 || j >= cells.length || Math.floor(j / 5) !== row) continue;
      if (cells[j] !== null) list.push(cells[j]);
    }
    map.set(s, list);
  }
  return map;
}

// المقاعد النشطة في الرحلة مع جنس الراكب وصاحب الحجز
function occupants(d, tripId) {
  return d.prepare(`SELECT tk.id, tk.seat_no, tk.gender, tk.order_id, o.contact_phone
    FROM tickets tk JOIN orders o ON o.id = tk.order_id WHERE tk.trip_id = ? AND tk.status = 'active'`).all(tripId);
}

// يتأكد إن المقاعد المطلوبة ما بتخالف القاعدة.
// wanted: [{seat, gender}] ، orderId/contactPhone: الحجز الحالي (للعائلة)، ignoreTicketIds: تذاكر بتتنقل (ما نعدّها في أماكنها القديمة)
function checkLadyRule(d, trip, wanted, { orderId = null, contactPhone = '', ignoreTicketIds = [] } = {}) {
  const nb = neighbors(trip.seat_count);
  const ignore = new Set(ignoreTicketIds);
  const occ = occupants(d, trip.id).filter((o) => !ignore.has(o.id));
  const family = (o) => (orderId && o.order_id === orderId) || (contactPhone && o.contact_phone === contactPhone);
  const foreignWomen = new Set(occ.filter((o) => o.gender === 'f' && !family(o)).map((o) => o.seat_no));
  const blocked = (seat) => (nb.get(seat) || []).some((s) => foreignWomen.has(s));
  const bad = wanted.filter((w) => w.gender !== 'f' && blocked(w.seat));
  if (!bad.length) return;
  // الاستثناء: ما في مقاعد فاضية كفاية بعيدة عن السيدات
  const busy = new Set([...occ.map((o) => o.seat_no), ...wanted.map((w) => w.seat)]);
  let safeFree = 0;
  for (let s = 1; s <= trip.seat_count; s++) if (!busy.has(s) && !blocked(s)) safeFree++;
  if (safeFree < bad.length) return;
  const seats = bad.map((w) => w.seat).join('، ');
  throw conflict(`المقعد ${seats} جنب سيدة، ومخصص للسيدات أو لعائلتها بس. اختار مقعد تاني (لسه في مقاعد فاضية)`, 'lady_seat');
}

// مقاعد جنب سيدة (للرسم في صفحة المقاعد)، بدون أي بيانات شخصية
function nearLadySeats(tripId, seatCount, contactPhone = '') {
  const occ = occupants(db.get(), tripId);
  const women = new Set(occ.filter((o) => o.gender === 'f' && !(contactPhone && o.contact_phone === contactPhone)).map((o) => o.seat_no));
  const taken = new Set(occ.map((o) => o.seat_no));
  const nb = neighbors(seatCount);
  const out = [];
  for (const [s, list] of nb) if (!taken.has(s) && list.some((x) => women.has(x))) out.push(s);
  return out.sort((a, b) => a - b);
}

module.exports = { layout, neighbors, checkLadyRule, nearLadySeats };
