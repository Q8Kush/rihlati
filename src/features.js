'use strict';
// مميزات المسافر الجديدة: التذكرة المرنة، نقاط الركوب والنزول، المفقودات، شارة «نخبة زول سيوبر»، وإحداثيات المدن
const db = require('./db');
const codes = require('./codes');
const { bad, notFound, conflict, str, int, sudanNow } = require('./util');

// ---------- إحداثيات المدن (تقريبية) — لتنبيه «قربت توصل» ----------
const CITY_COORDS = {
  'الخرطوم': [15.5007, 32.5599], 'أمدرمان': [15.6445, 32.4777], 'بحري': [15.6400, 32.5300], 'بورتسودان': [19.6175, 37.2164],
  'عطبرة': [17.7022, 33.9864], 'الدامر': [17.5928, 33.9590], 'شندي': [16.6916, 33.4341], 'ود مدني': [14.4012, 33.5199],
  'سنار': [13.5500, 33.6000], 'كوستي': [13.1629, 32.6635], 'ربك': [13.1800, 32.7400], 'القضارف': [14.0350, 35.3833],
  'كسلا': [15.4510, 36.4000], 'دنقلا': [19.1653, 30.4766], 'كريمة': [18.5500, 31.8500], 'مروي': [18.4833, 31.8167],
  'وادي حلفا': [21.8019, 31.3497], 'الأبيض': [13.1833, 30.2167], 'الدمازين': [11.7891, 34.3592],
};
Object.setPrototypeOf(CITY_COORDS, null);
function distanceKm(a, b) {
  const R = 6371, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// المسافة المتبقية للوجهة من آخر موقع للبص (أو null)
function remainingKm(t, loc) {
  const dest = CITY_COORDS[t.to_city];
  if (!dest || !loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) return null;
  return Math.round(distanceKm([loc.lat, loc.lng], dest));
}

const departMs = (dt) => Date.parse(dt + ':00+02:00');

// ---------- شارة «نخبة زول سيوبر»: تقييم عالي + التزام بالمواعيد + إلغاء قليل (آخر 60 يوم) ----------
const ELITE = { minRating: 4.3, minReviews: 5, minOnTime: 0.85, minTrips: 5, maxCancel: 0.1, lateMin: 15 };
let eliteCache = { at: 0, map: new Map() };
function eliteStats(companyId) {
  const since = sudanNow(Date.now() - 60 * 86400000).dateTime;
  const now = sudanNow().dateTime;
  const d = db.get();
  const r = d.prepare('SELECT AVG(rating) AS avg, COUNT(*) AS n FROM reviews WHERE company_id = ? AND hidden = 0').get(companyId);
  const trips = d.prepare(`SELECT depart_at, departed_at, status FROM trips WHERE company_id = ? AND depart_at >= ? AND depart_at <= ?`).all(companyId, since, now);
  const departed = trips.filter((t) => t.departed_at);
  const onTime = departed.filter((t) => t.departed_at - departMs(t.depart_at) <= ELITE.lateMin * 60000).length;
  const cancelled = trips.filter((t) => t.status === 'cancelled').length;
  const s = {
    rating: r.n ? Math.round(r.avg * 10) / 10 : 0, reviews: r.n,
    trips: departed.length, onTimePct: departed.length ? Math.round((onTime / departed.length) * 100) : 0,
    cancelPct: trips.length ? Math.round((cancelled / trips.length) * 100) : 0,
  };
  s.elite = s.reviews >= ELITE.minReviews && s.rating >= ELITE.minRating && s.trips >= ELITE.minTrips
    && s.onTimePct >= ELITE.minOnTime * 100 && s.cancelPct <= ELITE.maxCancel * 100;
  return s;
}
function isElite(companyId) {
  if (Date.now() - eliteCache.at > 10 * 60000) eliteCache = { at: Date.now(), map: new Map() };
  if (!eliteCache.map.has(companyId)) eliteCache.map.set(companyId, eliteStats(companyId).elite);
  return eliteCache.map.get(companyId);
}
const resetEliteCache = () => { eliteCache = { at: 0, map: new Map() }; };

// ---------- نقاط الركوب والنزول ----------
const POINT_KIND = { board: 'ركوب', drop: 'نزول' };
Object.setPrototypeOf(POINT_KIND, null);
const pointRow = (p) => ({ id: p.id, cityId: p.city_id, city: p.city, kind: p.kind, kindText: POINT_KIND[p.kind], name: p.name, offsetMin: p.offset_min, map: p.map_query, active: Boolean(p.active) });

function listPoints(companyId, { all = false } = {}) {
  return db.get().prepare(`SELECT p.*, c.name AS city FROM company_points p JOIN cities c ON c.id = p.city_id
    WHERE p.company_id = ? AND p.deleted = 0 ${all ? '' : 'AND p.active = 1'} ORDER BY c.name, p.kind, p.offset_min, p.id`).all(companyId).map(pointRow);
}
// النقاط المتاحة لرحلة: ركوب في مدينة القيام، ونزول في مدينة الوصول
function pointsForTrip(t) {
  const rows = db.get().prepare(`SELECT p.*, c.name AS city FROM company_points p JOIN cities c ON c.id = p.city_id
    WHERE p.company_id = ? AND p.deleted = 0 AND p.active = 1 AND ((p.kind = 'board' AND p.city_id = ?) OR (p.kind = 'drop' AND p.city_id = ?))
    ORDER BY p.offset_min, p.id`).all(t.company_id, t.from_city_id, t.to_city_id).map(pointRow);
  return { board: rows.filter((p) => p.kind === 'board'), drop: rows.filter((p) => p.kind === 'drop') };
}
function cleanMap(v) {
  if (v === undefined || v === null || v === '') return '';
  const s = String(v).trim();
  // إحداثيات «خط,طول» أو وصف نصي للمكان (يُفتح في بحث الخرائط) — بدون روابط خارجية
  if (/^-?\d{1,2}(\.\d+)?\s*,\s*-?\d{1,3}(\.\d+)?$/.test(s)) return s.replace(/\s+/g, '');
  if (/https?:|www\./i.test(s) || s.length > 120) throw bad('اكتب وصف المكان أو الإحداثيات (مثلاً 15.6,32.5) بدون روابط');
  return s;
}
function parsePoint(body) {
  if (!Object.prototype.hasOwnProperty.call(POINT_KIND, body.kind)) throw bad('اختار نوع النقطة: ركوب أو نزول');
  const cityId = int(body.cityId, 'المدينة', { min: 1 });
  if (!db.get().prepare('SELECT 1 FROM cities WHERE id = ? AND active = 1').get(cityId)) throw bad('المدينة غير موجودة');
  return { kind: body.kind, cityId, name: str(body.name, 'اسم النقطة', { min: 2, max: 60 }), offsetMin: int(body.offsetMin ?? 0, 'الفارق بالدقائق', { min: 0, max: 600 }), map: cleanMap(body.map) };
}
function createPoint(companyId, body) {
  const n = db.get().prepare('SELECT COUNT(*) AS n FROM company_points WHERE company_id = ? AND deleted = 0').get(companyId).n;
  if (n >= 60) throw conflict('أقصى عدد 60 نقطة', 'points_full');
  const p = parsePoint(body);
  const id = Number(db.get().prepare('INSERT INTO company_points (company_id, city_id, kind, name, offset_min, map_query, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(companyId, p.cityId, p.kind, p.name, p.offsetMin, p.map, Date.now()).lastInsertRowid);
  return listPoints(companyId, { all: true }).find((x) => x.id === id);
}
function ownPoint(companyId, id) {
  const p = db.get().prepare('SELECT * FROM company_points WHERE id = ? AND company_id = ? AND deleted = 0').get(id, companyId);
  if (!p) throw notFound('النقطة غير موجودة');
  return p;
}
function updatePoint(companyId, id, body) {
  ownPoint(companyId, id);
  if (body.active !== undefined && Object.keys(body).length === 1) {
    db.get().prepare('UPDATE company_points SET active = ? WHERE id = ?').run(body.active ? 1 : 0, id);
  } else {
    const p = parsePoint(body);
    db.get().prepare('UPDATE company_points SET city_id = ?, kind = ?, name = ?, offset_min = ?, map_query = ? WHERE id = ?').run(p.cityId, p.kind, p.name, p.offsetMin, p.map, id);
  }
  return listPoints(companyId, { all: true }).find((x) => x.id === id);
}
function deletePoint(companyId, id) {
  ownPoint(companyId, id);
  db.get().prepare('UPDATE company_points SET deleted = 1, active = 0 WHERE id = ?').run(id);
  return { ok: true };
}
// يتحقق من اختيار المسافر داخل معاملة الحجز
function pickPoints(trip, boardId, dropId) {
  const out = { board: null, drop: null };
  const q = db.get().prepare('SELECT * FROM company_points WHERE id = ? AND company_id = ? AND kind = ? AND city_id = ? AND active = 1 AND deleted = 0');
  if (boardId !== undefined && boardId !== null && boardId !== '') {
    out.board = q.get(int(boardId, 'نقطة الركوب', { min: 1 }), trip.company_id, 'board', trip.from_city_id);
    if (!out.board) throw conflict('نقطة الركوب دي ما متاحة — حدّث الصفحة', 'bad_point');
  }
  if (dropId !== undefined && dropId !== null && dropId !== '') {
    out.drop = q.get(int(dropId, 'نقطة النزول', { min: 1 }), trip.company_id, 'drop', trip.to_city_id);
    if (!out.drop) throw conflict('نقطة النزول دي ما متاحة — حدّث الصفحة', 'bad_point');
  }
  return out;
}

// ---------- التذكرة المرنة: تغيير الموعد مرة واحدة ----------
const FLEXI_HOURS = 8;
function flexiState(o, t) {
  if (!o.flexi) return { has: false };
  const hoursLeft = (departMs(t.depart_at) - Date.now()) / 3600000;
  const boarded = db.get().prepare('SELECT COUNT(*) AS n FROM tickets WHERE order_id = ? AND boarded_at IS NOT NULL').get(o.id).n;
  const cr = db.get().prepare("SELECT 1 FROM cancel_requests WHERE order_id = ? AND status IN ('pending','approved')").get(o.id);
  let why = '';
  if (o.flexi_used) why = 'غيّرت الموعد قبل كدا (التغيير مرة واحدة)';
  else if (o.status !== 'confirmed') why = 'التغيير متاح بعد تأكيد الحجز';
  else if (t.status === 'cancelled') why = 'الرحلة ملغية';
  else if (boarded || t.departed_at) why = 'الرحلة اتحركت';
  else if (cr) why = 'عندك طلب إلغاء';
  else if (hoursLeft < FLEXI_HOURS) why = `التغيير متاح لحدي ${FLEXI_HOURS} ساعات قبل القيام`;
  return { has: true, used: Boolean(o.flexi_used), canChange: !why, why, deadlineHours: FLEXI_HOURS };
}

function changeOptions(booking, o) {
  const t = booking.getTrip(o.trip_id);
  const st = flexiState(o, t);
  if (!st.canChange) throw conflict(st.why || 'التذكرة مش مرنة', 'cannot_change');
  const n = db.get().prepare('SELECT COUNT(*) AS n FROM tickets WHERE order_id = ?').get(o.id).n;
  const paid = db.get().prepare('SELECT price FROM tickets WHERE order_id = ? LIMIT 1').get(o.id).price;
  const now = sudanNow();
  const rows = db.get().prepare(`SELECT id FROM trips WHERE company_id = ? AND from_city_id = ? AND to_city_id = ? AND id <> ? AND status = 'scheduled'
    AND depart_at > ? AND departed_at IS NULL AND depart_date <= ? ORDER BY depart_at LIMIT 60`)
    .all(t.company_id, t.from_city_id, t.to_city_id, t.id, now.dateTime, require('./util').addDays(now.date, 30));
  const options = [];
  for (const r of rows) {
    const x = booking.getTrip(r.id);
    if (!booking.isBookable(x)) continue;
    const price = booking.priceFor(x).price;
    const left = x.seat_count - booking.takenSeats(x.id).length;
    if (price > paid || left < n) continue;
    options.push({ id: x.id, departAt: x.depart_at, price, seatsLeft: left, vehicle: x.vehicle_label, station: x.station || '' });
  }
  return { options, seats: n, paid };
}

function changeTrip(booking, o, targetId, audit) {
  return db.tx((d) => {
    const fresh = d.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
    const t = booking.getTrip(fresh.trip_id);
    const st = flexiState(fresh, t);
    if (!st.canChange) throw conflict(st.why || 'التذكرة مش مرنة', 'cannot_change');
    const x = booking.getTrip(targetId);
    if (!x || x.id === t.id || x.company_id !== t.company_id || x.from_city_id !== t.from_city_id || x.to_city_id !== t.to_city_id) throw bad('الرحلة دي ما ينفع تنتقل ليها');
    if (!booking.isBookable(x)) throw conflict('الحجز مقفول على الرحلة دي', 'not_bookable');
    const tickets = d.prepare('SELECT * FROM tickets WHERE order_id = ? ORDER BY seat_no').all(fresh.id);
    if (booking.priceFor(x).price > tickets[0].price) throw conflict('سعر الرحلة دي أعلى من اللي دفعته — اختار رحلة بنفس السعر أو أقل', 'price_higher');
    const taken = new Set(booking.takenSeats(x.id));
    // نحاول نحافظ على نفس أرقام المقاعد، وإلا أول مقاعد فاضية
    const want = [];
    for (const k of tickets) if (k.seat_no <= x.seat_count && !taken.has(k.seat_no)) { want.push(k.seat_no); taken.add(k.seat_no); } else want.push(null);
    for (let i = 0; i < want.length; i++) {
      if (want[i] !== null) continue;
      let s = 1; while (s <= x.seat_count && taken.has(s)) s++;
      if (s > x.seat_count) throw conflict('المقاعد خلصت في الرحلة دي', 'full');
      want[i] = s; taken.add(s);
    }
    // رموز جديدة لليوم الجديد (الرمز فريد في يوم السفر)
    const up = d.prepare('UPDATE tickets SET trip_id = ?, seat_no = ?, travel_date = ?, code = NULL, qr_token = NULL WHERE id = ?');
    tickets.forEach((k, i) => up.run(x.id, want[i], x.depart_date, k.id));
    const setCode = d.prepare('UPDATE tickets SET code = ?, qr_token = ? WHERE id = ?');
    for (const k of tickets) { const c = codes.allocateCode(d, x.depart_date); setCode.run(c, codes.qrToken(k.id, c), k.id); }
    d.prepare('UPDATE orders SET trip_id = ?, flexi_used = 1, flexi_from = ? WHERE id = ?').run(x.id, t.depart_at, fresh.id);
    audit(`${fresh.ref}: ${t.depart_at} → ${x.depart_at}`);
    return { ok: true, departAt: x.depart_at, seats: want };
  });
}

// ---------- المفقودات ----------
const LOST_STATUS = { open: 'قيد البحث', found: 'لقيناه', returned: 'اتسلّم', closed: 'ما لقيناه' };
Object.setPrototypeOf(LOST_STATUS, null);
const lostRow = (r) => ({
  id: r.id, source: r.source, description: r.description, seat: r.seat, status: r.status, statusText: LOST_STATUS[r.status],
  reply: r.reply, createdAt: r.created_at, updatedAt: r.updated_at,
  ref: r.ref || null, contactName: r.contact_name || null, contactPhone: r.contact_phone || null,
  trip: r.depart_at ? { departAt: r.depart_at, from: r.from_city, to: r.to_city } : null, reporter: r.reporter || null,
});
function reportLost(booking, o, body) {
  const t = booking.getTrip(o.trip_id);
  if (o.status !== 'confirmed') throw conflict('البلاغ متاح للحجز المؤكد بس', 'not_confirmed');
  if (departMs(t.depart_at) > Date.now() + 3600000) throw conflict('البلاغ بيتفتح لما الرحلة تبدأ', 'too_early');
  if (Date.now() - departMs(t.depart_at) > 30 * 86400000) throw conflict('فات أكتر من 30 يوم على الرحلة', 'too_late');
  const n = db.get().prepare("SELECT COUNT(*) AS n FROM lost_items WHERE order_id = ?").get(o.id).n;
  if (n >= 3) throw conflict('عندك 3 بلاغات على الحجز دا', 'too_many');
  const desc = str(body.description, 'وصف الغرض', { min: 4, max: 300 });
  const seat = db.get().prepare('SELECT GROUP_CONCAT(seat_no) AS s FROM tickets WHERE order_id = ?').get(o.id).s || '';
  const id = Number(db.get().prepare(`INSERT INTO lost_items (company_id, trip_id, order_id, source, description, seat, status, created_at, updated_at)
    VALUES (?, ?, ?, 'passenger', ?, ?, 'open', ?, ?)`).run(t.company_id, t.id, o.id, desc, String(seat), Date.now(), Date.now()).lastInsertRowid);
  return { ok: true, id };
}
function lostForOrder(orderId) {
  return db.get().prepare("SELECT * FROM lost_items WHERE order_id = ? ORDER BY id DESC").all(orderId).map(lostRow)
    .map((x) => ({ id: x.id, description: x.description, status: x.status, statusText: x.statusText, reply: x.reply, createdAt: x.createdAt }));
}
function hostFound(t, userId, body) {
  const desc = str(body.description, 'وصف الغرض', { min: 3, max: 300 });
  const seat = body.seat === undefined || body.seat === null || body.seat === '' ? '' : String(int(body.seat, 'المقعد', { min: 1, max: 200 }));
  const id = Number(db.get().prepare(`INSERT INTO lost_items (company_id, trip_id, source, description, seat, status, reporter_id, created_at, updated_at)
    VALUES (?, ?, 'host', ?, ?, 'found', ?, ?, ?)`).run(t.company_id, t.id, desc, seat, userId, Date.now(), Date.now()).lastInsertRowid);
  return { ok: true, id };
}
function listLost(companyId, status = '') {
  const where = ['l.company_id = ?']; const args = [companyId];
  if (status && Object.prototype.hasOwnProperty.call(LOST_STATUS, status)) { where.push('l.status = ?'); args.push(status); }
  return db.get().prepare(`SELECT l.*, o.ref, o.contact_name, o.contact_phone, t.depart_at, fc.name AS from_city, tc.name AS to_city, u.name AS reporter
    FROM lost_items l JOIN trips t ON t.id = l.trip_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    LEFT JOIN orders o ON o.id = l.order_id LEFT JOIN users u ON u.id = l.reporter_id
    WHERE ${where.join(' AND ')} ORDER BY CASE l.status WHEN 'open' THEN 0 WHEN 'found' THEN 1 ELSE 2 END, l.id DESC LIMIT 200`).all(...args).map(lostRow);
}
function updateLost(companyId, id, body) {
  const r = db.get().prepare('SELECT * FROM lost_items WHERE id = ? AND company_id = ?').get(id, companyId);
  if (!r) throw notFound('البلاغ غير موجود');
  if (!Object.prototype.hasOwnProperty.call(LOST_STATUS, body.status)) throw bad('اختار الحالة');
  const reply = body.reply === undefined ? r.reply : String(body.reply || '').trim().slice(0, 300);
  db.get().prepare('UPDATE lost_items SET status = ?, reply = ?, updated_at = ? WHERE id = ?').run(body.status, reply, Date.now(), id);
  return { ok: true };
}
const openLostCount = (companyId) => db.get().prepare("SELECT COUNT(*) AS n FROM lost_items WHERE company_id = ? AND status IN ('open','found')").get(companyId).n;

module.exports = {
  CITY_COORDS, distanceKm, remainingKm, ELITE, eliteStats, isElite, resetEliteCache,
  listPoints, pointsForTrip, createPoint, updatePoint, deletePoint, pickPoints,
  FLEXI_HOURS, flexiState, changeOptions, changeTrip,
  LOST_STATUS, reportLost, lostForOrder, hostFound, listLost, updateLost, openLostCount,
};
