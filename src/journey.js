'use strict';
// تشغيل الرحلة وما بعد البيع: حالة الرحلة، التتبع، مشاركة الرحلة مع الأهل، التقييمات، طلبات الإلغاء، والرحلات المتصلة
const crypto = require('node:crypto');
const db = require('./db');
const booking = require('./booking');
const tripinfo = require('./tripinfo');
const { bad, notFound, conflict, sudanNow } = require('./util');

const STALE_MS = 10 * 60000;          // الموقع أقدم من 10 دقائق = قديم
const MIN_POINT_GAP_MS = 20000;       // نقطة تتبع كل 20 ثانية كحد أقصى
const MIN_CONNECTION_MIN = 60;        // أقل انتظار آمن بين رحلتين متصلتين
const MAX_CONNECTION_MIN = 18 * 60;

function companyTrip(companyId, tripId) {
  const t = db.get().prepare('SELECT * FROM trips WHERE id = ? AND company_id = ?').get(tripId, companyId);
  if (!t) throw notFound('الرحلة غير موجودة');
  return t;
}

// ---------- حالة الرحلة (من المضيف أو إدارة الشركة) ----------
const OPS = ['boarding', 'departed', 'delayed', 'arrived'];
function setStatus(companyId, userId, tripId, body) {
  const status = String(body.status || '');
  if (!OPS.includes(status)) throw bad('حالة غير معروفة');
  return db.tx((d) => {
    const t = companyTrip(companyId, tripId);
    if (t.status === 'cancelled') throw conflict('الرحلة ملغية');
    if (t.arrived_at) throw conflict('الرحلة وصلت وانتهت');
    const now = Date.now();
    let delay = t.delay_min;
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 200) : '';
    if (status === 'boarding' && t.departed_at) throw conflict('الرحلة اتحركت فعلاً');
    if (status === 'arrived' && !t.departed_at) throw conflict('سجّل تحرك الرحلة أولاً');
    if (status === 'delayed') {
      delay = Number(body.delayMin);
      if (!Number.isInteger(delay) || delay < 5 || delay > 24 * 60) throw bad('اكتب مدة التأخير بالدقائق (5 إلى 1440)');
    }
    const departedAt = status === 'departed' && !t.departed_at ? now : t.departed_at;
    const arrivedAt = status === 'arrived' ? now : null;
    d.prepare(`UPDATE trips SET op_status = ?, delay_min = ?, op_note = ?, op_updated_at = ?, departed_at = ?, arrived_at = ? WHERE id = ?`)
      .run(status, delay, note, now, departedAt, arrivedAt, t.id);
    d.prepare('INSERT INTO trip_events (trip_id, status, delay_min, note, user_id, at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(t.id, status, status === 'delayed' ? delay : 0, note, userId, now);
    db.audit(userId, 'trip.status', { tripId: t.id, status, delay });
    return { ok: true, status, delayMin: delay };
  });
}

function events(tripId) {
  return db.get().prepare(`SELECT status, delay_min AS delayMin, note, at FROM trip_events WHERE trip_id = ? ORDER BY id`).all(tripId)
    .map((e) => ({ ...e, text: e.status === 'delayed' ? `تأخير ${e.delayMin} دقيقة` : tripinfo.OP_AR[e.status] }));
}

// ---------- الموقع (GPS من جوال المضيف أثناء الرحلة فقط) ----------
function pushLocation(companyId, tripId, body) {
  const lat = Number(body.lat), lng = Number(body.lng);
  const acc = body.acc === undefined ? null : Number(body.acc);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw bad('موقع غير صحيح');
  const t = companyTrip(companyId, tripId);
  if (!t.departed_at || t.arrived_at || t.status === 'cancelled') throw conflict('مشاركة الموقع متاحة بعد تحرك الرحلة وقبل وصولها فقط', 'not_running');
  const now = Date.now();
  if (t.loc_at && now - t.loc_at < MIN_POINT_GAP_MS) return { ok: true, skipped: true };
  db.get().prepare('INSERT INTO tracking_points (trip_id, lat, lng, acc, at) VALUES (?, ?, ?, ?, ?)').run(t.id, lat, lng, Number.isFinite(acc) ? acc : null, now);
  db.get().prepare('UPDATE trips SET loc_lat = ?, loc_lng = ?, loc_acc = ?, loc_at = ? WHERE id = ?').run(lat, lng, Number.isFinite(acc) ? acc : null, now, t.id);
  return { ok: true };
}

function liveView(t) {
  const op = tripinfo.opStatus(t);
  const running = Boolean(t.departed_at) && !t.arrived_at && t.status !== 'cancelled';
  const loc = running && t.loc_at ? {
    lat: t.loc_lat, lng: t.loc_lng, acc: t.loc_acc, at: t.loc_at,
    ageMin: Math.floor((Date.now() - t.loc_at) / 60000), stale: Date.now() - t.loc_at > STALE_MS,
  } : null;
  return {
    status: op.key, statusText: op.text, delayMin: t.delay_min || 0, note: t.op_note || '',
    departedAt: t.departed_at, arrivedAt: t.arrived_at, running,
    arriveAt: tripinfo.arrival(t), location: loc, events: events(t.id),
  };
}

// صفحة التتبع العامة: برمز الحجز للمشاركة مع الأهل. بدون أي بيانات شخصية.
function trackByToken(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(token)) throw notFound('رابط التتبع غير صحيح');
  const o = db.get().prepare("SELECT trip_id, status FROM orders WHERE track_token = ?").get(token);
  if (!o || o.status !== 'confirmed') throw notFound('رابط التتبع غير صالح أو الحجز غير مؤكد');
  const t = booking.getTrip(o.trip_id);
  return {
    trip: {
      company: t.company_name, from: t.from_city, to: t.to_city, departAt: t.depart_at, station: t.station,
      kind: t.kind, vehicle: t.vehicle_label, durationMin: t.duration_min || 0, cancelled: t.status === 'cancelled',
    },
    live: liveView(t),
    remainingKm: require('./features').remainingKm(t, liveView(t).location),
  };
}

function trackToken(orderId) {
  const o = db.get().prepare('SELECT track_token FROM orders WHERE id = ?').get(orderId);
  if (o.track_token) return o.track_token;
  const tok = crypto.randomBytes(18).toString('base64url');
  db.get().prepare('UPDATE orders SET track_token = ? WHERE id = ?').run(tok, orderId);
  return tok;
}

// ---------- الحجز من جهة المسافر (برقم الحجز + الجوال) ----------
function passengerOrder(ref, phone) {
  const o = db.get().prepare('SELECT * FROM orders WHERE ref = ?').get(String(ref || '').toUpperCase());
  if (!o) throw notFound('الحجز غير موجود');
  const phones = new Set([o.contact_phone, ...db.get().prepare('SELECT passenger_phone FROM tickets WHERE order_id = ?').all(o.id).map((x) => x.passenger_phone)]);
  if (!phones.has(phone)) throw notFound('الحجز غير موجود');
  return o;
}

// إضافات صفحة التذكرة: التتبع، التقييم، وطلب الإلغاء
function orderExtras(ref, phone) {
  const o = passengerOrder(ref, phone);
  const t = booking.getTrip(o.trip_id);
  const boarded = db.get().prepare('SELECT COUNT(*) AS n FROM tickets WHERE order_id = ? AND boarded_at IS NOT NULL').get(o.id).n;
  const review = db.get().prepare('SELECT rating, comment, reply, created_at AS at FROM reviews WHERE order_id = ?').get(o.id) || null;
  const cr = db.get().prepare('SELECT status, reason, refund_amount AS refundAmount, refund_ref AS refundRef, note, created_at AS at FROM cancel_requests WHERE order_id = ?').get(o.id) || null;
  const confirmed = o.status === 'confirmed';
  const departedOrPast = Boolean(t.departed_at) || t.depart_at <= sudanNow().dateTime;
  return {
    live: confirmed ? liveView(t) : null,
    trackToken: confirmed ? trackToken(o.id) : null,
    policies: { baggage: t.baggage_policy || '', cancel: t.cancel_policy || '' },
    amenities: tripinfo.parseAmenities(t.amenities).map((k) => tripinfo.AMENITIES[k]),
    arriveAt: tripinfo.arrival(t),
    canReview: confirmed && !review && (boarded > 0 || Boolean(t.arrived_at)),
    review,
    cancelRequest: cr,
    lost: require('./features').lostForOrder(o.id),
    canReportLost: confirmed && Date.parse(t.depart_at + ':00+02:00') <= Date.now() + 3600000 && Date.now() - Date.parse(t.depart_at + ':00+02:00') < 30 * 86400000,
    remainingKm: confirmed ? require('./features').remainingKm(t, liveView(t).location) : null,
    canRequestCancel: confirmed && !cr && !boarded && !departedOrPast && t.status !== 'cancelled',
  };
}

// ---------- التقييمات ----------
function addReview(ref, phone, body) {
  const o = passengerOrder(ref, phone);
  const ex = orderExtras(ref, phone);
  if (!ex.canReview) throw conflict(ex.review ? 'قيّمت الرحلة دي قبل كدا' : 'التقييم بيتفتح بعد ما تركب الرحلة', 'cannot_review');
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw bad('اختار تقييم من 1 إلى 5 نجوم');
  const comment = typeof body.comment === 'string' ? body.comment.trim().replace(/\s+/g, ' ').slice(0, 500) : '';
  const t = booking.getTrip(o.trip_id);
  const author = String(o.contact_name || '').trim().split(/\s+/)[0].slice(0, 30);
  db.get().prepare('INSERT INTO reviews (order_id, trip_id, company_id, rating, comment, author, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(o.id, t.id, t.company_id, rating, comment, author, Date.now());
  return { ok: true };
}

function listReviews(companyId, { limit = 20, includeHidden = false } = {}) {
  const rows = db.get().prepare(`SELECT r.id, r.rating, r.comment, r.author, r.reply, r.hidden, r.created_at AS at, fc.name AS fromCity, tc.name AS toCity
    FROM reviews r JOIN trips t ON t.id = r.trip_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    WHERE r.company_id = ? ${includeHidden ? '' : 'AND r.hidden = 0'} ORDER BY r.created_at DESC LIMIT ?`).all(companyId, limit);
  return rows.map((r) => ({ ...r, hidden: Boolean(r.hidden) }));
}

function replyReview(companyId, id, reply) {
  const text = typeof reply === 'string' ? reply.trim().slice(0, 400) : '';
  const res = db.get().prepare('UPDATE reviews SET reply = ? WHERE id = ? AND company_id = ?').run(text, id, companyId);
  if (!res.changes) throw notFound('التقييم غير موجود');
  return { ok: true };
}

function hideReview(adminId, id, hidden) {
  const res = db.get().prepare('UPDATE reviews SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id);
  if (!res.changes) throw notFound('التقييم غير موجود');
  db.audit(adminId, 'review.hide', { id, hidden });
  return { ok: true };
}

// ---------- طلبات الإلغاء والاسترداد ----------
// زول سيوبر تدير الطلب وتوثّقه، والشركة ترجع الفلوس للمسافر مباشرة
const CR_AR = { pending: 'تحت المراجعة', approved: 'اتوافق عليه — الشركة بترجع المبلغ', refunded: 'المبلغ اترجع', rejected: 'مرفوض' };

function requestCancel(ref, phone, body) {
  const o = passengerOrder(ref, phone);
  const ex = orderExtras(ref, phone);
  if (!ex.canRequestCancel) throw conflict(ex.cancelRequest ? 'في طلب إلغاء سابق للحجز دا' : 'طلب الإلغاء متاح للحجز المؤكد قبل تحرك الرحلة فقط', 'cannot_cancel');
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
  if (reason.length < 3) throw bad('اكتب سبب الإلغاء');
  const refundTo = typeof body.refundTo === 'string' ? body.refundTo.trim().slice(0, 120) : '';
  if (refundTo.length < 4) throw bad('اكتب الحساب أو الرقم اللي ترجع عليه الفلوس');
  const t = booking.getTrip(o.trip_id);
  db.get().prepare('INSERT INTO cancel_requests (order_id, company_id, reason, refund_to, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(o.id, t.company_id, reason, refundTo, Date.now());
  return { ok: true, status: 'pending' };
}

function listCancelRequests(companyId, status = '') {
  const where = ['cr.company_id = ?'];
  const args = [companyId];
  if (status) { where.push('cr.status = ?'); args.push(status); }
  return db.get().prepare(`SELECT cr.*, o.ref, o.total, o.family_fee, o.collect, o.contact_name, o.contact_phone, o.payment_ref, o.status AS order_status,
      t.depart_at, fc.name AS from_city, tc.name AS to_city,
      (SELECT GROUP_CONCAT(seat_no) FROM tickets WHERE order_id = o.id) AS seats
    FROM cancel_requests cr JOIN orders o ON o.id = cr.order_id JOIN trips t ON t.id = o.trip_id
    JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    WHERE ${where.join(' AND ')} ORDER BY CASE cr.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, cr.created_at DESC LIMIT 200`).all(...args)
    .map((r) => ({
      id: r.id, ref: r.ref, status: r.status, statusText: CR_AR[r.status], reason: r.reason, refundTo: r.refund_to,
      ticketsTotal: r.total - (r.family_fee || 0), refundAmount: r.refund_amount, refundRef: r.refund_ref, note: r.note,
      contactName: r.contact_name, contactPhone: r.contact_phone, paymentRef: r.payment_ref || '',
      route: `${r.from_city} ← ${r.to_city}`, departAt: r.depart_at, seats: String(r.seats || '').split(',').filter(Boolean).map(Number),
      at: r.created_at, platform: r.collect === 'platform', initiator: r.initiator,
    }));
}

function ownRequest(companyId, id) {
  const r = db.get().prepare('SELECT * FROM cancel_requests WHERE id = ? AND company_id = ?').get(id, companyId);
  if (!r) throw notFound('الطلب غير موجود');
  return r;
}

function decideCancel(companyId, userId, id, body) {
  return db.tx(() => {
  const r = ownRequest(companyId, id);
  if (r.status !== 'pending') throw conflict('الطلب اتعامل معاه قبل كدا');
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '';
  if (body.approve) {
    const o = db.get().prepare('SELECT total, family_fee FROM orders WHERE id = ?').get(r.order_id);
    const max = o.total - (o.family_fee || 0);
    const amount = Number(body.refundAmount);
    if (!Number.isInteger(amount) || amount < 0 || amount > max) throw bad(`مبلغ الاسترداد لازم يكون بين 0 و ${max}`);
    // إلغاء الحجز يحرر المقاعد، والعمولة ترجع للمحفظة بنسبة المبلغ اللي اترد للمسافر
    // الطلب نفسه اتقدم قبل التحرك، فالموافقة مسموحة حتى لو الرحلة اتحركت بعده
    booking.cancelOrder(r.order_id, userId, `طلب إلغاء من المسافر: ${r.reason}`, companyId, { allowAfterDeparture: true, refundAmount: amount });
    db.get().prepare("UPDATE cancel_requests SET status = 'approved', refund_amount = ?, note = ?, decided_at = ?, decided_by = ? WHERE id = ?")
      .run(amount, note, Date.now(), userId, id);
    if (amount === 0) db.get().prepare("UPDATE cancel_requests SET status = 'refunded', refunded_at = ? WHERE id = ?").run(Date.now(), id);
    db.audit(userId, 'cancel_request.approve', { id, amount });
  } else {
    if (note.length < 3) throw bad('اكتب سبب الرفض للمسافر');
    db.get().prepare("UPDATE cancel_requests SET status = 'rejected', note = ?, decided_at = ?, decided_by = ? WHERE id = ?").run(note, Date.now(), userId, id);
    db.audit(userId, 'cancel_request.reject', { id });
  }
  return { ok: true };
  });
}

// تسجيل تحويل الاسترداد للمسافر. حجوزات «احجز لأهلك» فلوسها عند زول سيوبر، فالإدارة هي البتسجّل التحويل
function markRefunded(companyId, userId, id, body, { admin = false } = {}) {
  const r = admin ? db.get().prepare('SELECT * FROM cancel_requests WHERE id = ?').get(id) : ownRequest(companyId, id);
  if (!r) throw notFound('الطلب غير موجود');
  const collect = db.get().prepare('SELECT collect FROM orders WHERE id = ?').get(r.order_id).collect;
  if (!admin && collect === 'platform') throw conflict('المبلغ في الحجز دا عند زول سيوبر («احجز لأهلك») — الإدارة هي البتحوّله للمسافر', 'platform_collect');
  if (admin && collect !== 'platform') throw conflict('الحجز دا الشركة هي البتحوّل استرداده', 'company_collect');
  if (r.status !== 'approved') throw conflict('الطلب لازم يكون موافق عليه أولاً');
  const ref = typeof body.refundRef === 'string' ? body.refundRef.trim().slice(0, 60) : '';
  if (ref.length < 3) throw bad('اكتب رقم عملية التحويل للمسافر');
  db.get().prepare("UPDATE cancel_requests SET status = 'refunded', refund_ref = ?, refunded_at = ? WHERE id = ?").run(ref, Date.now(), id);
  db.audit(userId, 'cancel_request.refunded', { id, ref, by: admin ? 'admin' : 'company' });
  return { ok: true };
}

// ---------- تفاصيل الرحلة للمسافر ----------
function tripDetails(id) {
  const base = booking.tripWithSeats(id);
  const t = booking.getTrip(id);
  return {
    ...base,
    policies: { baggage: t.baggage_policy || '', cancel: t.cancel_policy || '' },
    menu: require('./extras').listMenu(t.company_id),
    points: require('./features').pointsForTrip(t),
    eliteStats: require('./features').eliteStats(t.company_id),
    reviews: listReviews(t.company_id, { limit: 5 }).map(({ hidden, ...r }) => r),
  };
}

// ---------- الرحلات المتصلة: لو ما في رحلة مباشرة ----------
function connections(fromId, toId, date) {
  booking.expireHolds();
  const d = db.get();
  const first = d.prepare(`SELECT t.* FROM trips t JOIN companies c ON c.id = t.company_id
    WHERE t.from_city_id = ? AND t.to_city_id <> ? AND t.depart_date = ? AND t.status = 'scheduled' AND c.active = 1 AND t.duration_min > 0`).all(fromId, toId, date);
  const out = [];
  const cache = new Map();
  for (const a of first) {
    const arr = tripinfo.arrival(a);
    const earliest = tripinfo.addMinutes(arr, MIN_CONNECTION_MIN);
    const latest = tripinfo.addMinutes(arr, MAX_CONNECTION_MIN);
    const seconds = d.prepare(`SELECT t.id FROM trips t JOIN companies c ON c.id = t.company_id
      WHERE t.from_city_id = ? AND t.to_city_id = ? AND t.status = 'scheduled' AND c.active = 1 AND t.depart_at BETWEEN ? AND ?
      ORDER BY t.depart_at LIMIT 3`).all(a.to_city_id, toId, earliest, latest);
    for (const b of seconds) {
      const A = booking.publicTrip(booking.getTrip(a.id), cache);
      const B = booking.publicTrip(booking.getTrip(b.id), cache);
      if (!A.bookable || !B.bookable || !A.seatsLeft || !B.seatsLeft) continue;
      const waitMin = Math.round((Date.parse(B.departAt + ':00Z') - Date.parse(A.arriveAt + ':00Z')) / 60000);
      out.push({ via: A.to, legs: [A, B], waitMin, total: A.price + B.price, arriveAt: B.arriveAt, departAt: A.departAt });
    }
  }
  return out.sort((x, y) => (x.arriveAt || '9').localeCompare(y.arriveAt || '9') || x.total - y.total).slice(0, 5);
}

module.exports = {
  setStatus, pushLocation, liveView, trackByToken, orderExtras, passengerOrder, addReview, listReviews, replyReview, hideReview,
  requestCancel, listCancelRequests, decideCancel, markRefunded, tripDetails, connections, CR_AR,
};
Object.setPrototypeOf(CR_AR, null); // مفاتيح من المستخدم ما توصل لـ __proto__ أو constructor

// ---------- بلاغات الرحلة (المضيف ← الشركة) ----------
const REPORT_KINDS = { passenger: 'مشكلة راكب', vehicle: 'عطل في البص', safety: 'حادث أو سلامة', delay: 'تأخير', other: 'أخرى' };
Object.setPrototypeOf(REPORT_KINDS, null); // مفاتيح من المستخدم ما توصل لـ __proto__ أو constructor
function addReport(companyId, userId, tripId, body) {
  const kind = String(body.kind || '');
  if (!REPORT_KINDS[kind]) throw bad('اختار نوع البلاغ');
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 600) : '';
  if (note.length < 3) throw bad('اكتب تفاصيل البلاغ');
  companyTrip(companyId, tripId);
  const id = db.get().prepare('INSERT INTO trip_reports (trip_id, company_id, user_id, kind, note, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(tripId, companyId, userId, kind, note, Date.now()).lastInsertRowid;
  db.audit(userId, 'trip.report', { tripId, kind });
  return { id: Number(id) };
}
function listReports(companyId, { tripId = null, status = '' } = {}) {
  const where = ['r.company_id = ?'];
  const args = [companyId];
  if (tripId) { where.push('r.trip_id = ?'); args.push(tripId); }
  if (status) { where.push('r.status = ?'); args.push(status); }
  return db.get().prepare(`SELECT r.id, r.trip_id AS tripId, r.kind, r.note, r.status, r.reply, r.created_at AS at, r.closed_at AS closedAt, u.name AS byName,
      fc.name AS fromCity, tc.name AS toCity, t.depart_at AS departAt
    FROM trip_reports r JOIN trips t ON t.id = r.trip_id LEFT JOIN users u ON u.id = r.user_id
    JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    WHERE ${where.join(' AND ')} ORDER BY r.status = 'closed', r.id DESC LIMIT 200`).all(...args)
    .map((r) => ({ ...r, kindText: REPORT_KINDS[r.kind] }));
}
function closeReport(companyId, userId, id, reply) {
  const res = db.get().prepare("UPDATE trip_reports SET status = 'closed', closed_at = ?, closed_by = ?, reply = ? WHERE id = ? AND company_id = ? AND status = 'open'")
    .run(Date.now(), userId, typeof reply === 'string' ? reply.trim().slice(0, 300) : '', id, companyId);
  if (!res.changes) throw notFound('البلاغ غير موجود أو مغلق');
  return { ok: true };
}
Object.assign(module.exports, { REPORT_KINDS, addReport, listReports, closeReport });
