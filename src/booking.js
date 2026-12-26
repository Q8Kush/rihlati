'use strict';
const fs = require('node:fs');
const path = require('node:path');
const db = require('./db');
const config = require('./config');
const codes = require('./codes');
const commerce = require('./commerce');
const tripinfo = require('./tripinfo');
const qr = require('./qr');
const extras = require('./extras');
const seatsRule = require('./seats');
const { bad, notFound, conflict, sudanNow, randomRef, ID_LABELS, paymentRef } = require('./util');

// تحرير المقاعد التي انتهت مهلة دفعها
function expireHolds(now = Date.now()) {
  return db.tx((d) => {
    const ids = d.prepare("SELECT id FROM orders WHERE status = 'held' AND hold_expires_at < ?").all(now).map((r) => r.id);
    if (!ids.length) return 0;
    const upO = d.prepare("UPDATE orders SET status = 'expired' WHERE id = ? AND status = 'held'");
    const upT = d.prepare("UPDATE tickets SET status = 'void' WHERE order_id = ?");
    for (const id of ids) { upO.run(id); upT.run(id); }
    return ids.length;
  });
}

function surchargeFor(companyId, date) {
  return db.get().prepare(`SELECT label, percent FROM surcharges
    WHERE company_id = ? AND starts_on <= ? AND ends_on >= ? ORDER BY id DESC LIMIT 1`).get(companyId, date, date) || null;
}

// السعر النهائي بعد الزيادة أو التخفيض المؤقت، مقرّب لأقرب 100 جنيه
function priceFor(trip) {
  const s = surchargeFor(trip.company_id, trip.depart_date);
  const price = s ? Math.round((trip.base_price * (100 + s.percent)) / 100 / 100) * 100 : trip.base_price;
  return { price: Math.max(100, price), surcharge: s };
}

const TRIP_SELECT = `
  SELECT t.*, c.name AS company_name, c.active AS company_active, c.pay_account AS company_pay_account,
         c.baggage_policy, c.cancel_policy, c.brand_color, c.logo AS company_logo, c.checkin_min, c.flexi_fee AS co_flexi_fee,
         v.kind, v.label AS vehicle_label, v.seat_count, v.id AS vehicle_id_, v.photo AS vehicle_photo, v.plate AS vehicle_plate,
         fc.name AS from_city, tc.name AS to_city
  FROM trips t
  JOIN companies c ON c.id = t.company_id
  JOIN vehicles v ON v.id = t.vehicle_id
  JOIN cities fc ON fc.id = t.from_city_id
  JOIN cities tc ON tc.id = t.to_city_id`;

function getTrip(id) {
  return db.get().prepare(`${TRIP_SELECT} WHERE t.id = ?`).get(id);
}

function takenSeats(tripId) {
  return db.get().prepare("SELECT seat_no FROM tickets WHERE trip_id = ? AND status = 'active' ORDER BY seat_no")
    .all(tripId).map((r) => r.seat_no);
}

// الحجز مفتوح فقط لرحلة قادمة لشركة نشطة: حساب استلام، اشتراك ساري، ومحفظة غير مديونة
function isBookable(trip, status = null) {
  if (!trip || trip.status !== 'scheduled' || trip.depart_at <= sudanNow().dateTime || trip.departed_at) return false; // اتحركت فعلاً حتى لو قبل موعدها
  const st = status || commerce.companyStatus(trip.company_id);
  return Boolean(st && st.bookable);
}

function publicTrip(trip, statusCache = null) {
  const taken = takenSeats(trip.id).length;
  const { price, surcharge } = priceFor(trip);
  let st = statusCache && statusCache.get(trip.company_id);
  if (!st) { st = commerce.companyStatus(trip.company_id); if (statusCache) statusCache.set(trip.company_id, st); }
  let rate = statusCache && statusCache.get('r' + trip.company_id);
  if (!rate) { rate = tripinfo.rating(trip.company_id); if (statusCache) statusCache.set('r' + trip.company_id, rate); }
  const op = tripinfo.opStatus(trip);
  return {
    id: trip.id,
    companyId: trip.company_id,
    company: trip.company_name,
    companyColor: extras.colorOf(trip.brand_color),
    companyLogo: extras.logoUrl(trip.company_id, trip.company_logo),
    checkinMin: trip.checkin_min ?? 60,
    plate: trip.vehicle_plate || '',
    flexiFee: trip.co_flexi_fee || 0,
    elite: require('./features').isElite(trip.company_id),
    rating: rate,
    durationMin: trip.duration_min || 0,
    arriveAt: tripinfo.arrival(trip),
    amenities: tripinfo.parseAmenities(trip.amenities).map((k) => ({ key: k, label: tripinfo.AMENITIES[k] })),
    opStatus: op.key,
    opText: op.text,
    delayMin: trip.delay_min || 0,
    verified: Boolean(st && st.verified),
    featured: Boolean(st && st.featured),
    kind: trip.kind,
    vehicle: trip.vehicle_label,
    photo: trip.vehicle_photo ? `/api/vehicles/${trip.vehicle_id_}/photo?v=${encodeURIComponent(trip.vehicle_photo.slice(-12))}` : '',
    from: trip.from_city,
    to: trip.to_city,
    departAt: trip.depart_at,
    station: trip.station,
    price,
    surcharge: surcharge ? { label: surcharge.label, percent: surcharge.percent } : null,
    seatCount: trip.seat_count,
    seatsLeft: Math.max(0, trip.seat_count - taken),
    bookable: isBookable(trip, st),
    familyFee: commerce.familyFeePerTicket(),
  };
}

function searchTrips(fromId, toId, date) {
  expireHolds();
  const rows = db.get().prepare(`${TRIP_SELECT}
    WHERE t.from_city_id = ? AND t.to_city_id = ? AND t.depart_date = ? AND t.status = 'scheduled' AND c.active = 1
    ORDER BY t.depart_at`).all(fromId, toId, date);
  const cache = new Map();
  // الرحلات المبرزة (إعلان مدفوع) تظهر أولاً، ثم حسب وقت القيام
  return rows.map((t) => publicTrip(t, cache))
    .sort((a, b) => (Number(b.featured && b.bookable) - Number(a.featured && a.bookable)) || a.departAt.localeCompare(b.departAt));
}

function tripWithSeats(id) {
  expireHolds();
  const trip = getTrip(id);
  if (!trip || trip.status !== 'scheduled') throw notFound('الرحلة غير موجودة');
  // مقاعد محجوزة لسيدات (بدون أي بيانات أخرى) عشان المسافرة تختار جنب سيدة
  const women = db.get().prepare("SELECT seat_no FROM tickets WHERE trip_id = ? AND status = 'active' AND gender = 'f'").all(id).map((r) => r.seat_no);
  return { ...publicTrip(trip), taken: takenSeats(id), womenSeats: women, nearLady: seatsRule.nearLadySeats(id, trip.seat_count) };
}

// حساب الشركة الذي يحوّل عليه المسافر
// حساب الدفع للمسافر: حساب الشركة، أو حساب زول سيوبر لحجوزات «احجز لأهلك»
function paymentFor(order, companyId) {
  if (order.collect === 'platform') {
    const a = commerce.rihlatiAccount();
    return { company: 'زول سيوبر', platform: true, bank: a.bank, account: a.account, holder: a.holder, note: a.note };
  }
  return paymentInfo(companyId);
}
function paymentInfo(companyId) {
  const c = db.get().prepare('SELECT name, pay_bank, pay_account, pay_holder, pay_note FROM companies WHERE id = ?').get(companyId);
  if (!c) return { bank: '', account: '', holder: '', note: '', company: '' };
  return { company: c.name, bank: c.pay_bank, account: c.pay_account, holder: c.pay_holder, note: c.pay_note };
}

// إنشاء حجز مؤقت. passengers: [{seatNo, name, phone}]
function createOrder({ tripId, passengers, contactName, contactPhone, forOther, idemKey = null, items: rawItems = null, flexi = false, boardPointId = null, dropPointId = null }) {
  expireHolds();
  return db.tx((d) => {
    // منع التكرار: نفس المفتاح (إعادة إرسال بسبب انقطاع النت) يرجّع نفس الحجز بدل حجز جديد
    if (idemKey) {
      const prev = d.prepare('SELECT * FROM orders WHERE idem_key = ?').get(idemKey);
      if (prev) {
        if (prev.trip_id !== tripId) throw conflict('مفتاح الطلب مستخدم لحجز آخر', 'idem_mismatch');
        const p = d.prepare('SELECT price FROM tickets WHERE order_id = ? LIMIT 1').get(prev.id);
        return { ref: prev.ref, holdExpiresAt: prev.hold_expires_at, total: prev.total, price: p ? p.price : 0, familyFee: prev.family_fee || 0, replayed: true, status: prev.status };
      }
    }
    const trip = getTrip(tripId);
    if (!trip) throw notFound('الرحلة غير موجودة');
    if (!isBookable(trip)) throw conflict('الحجز مقفول لهذه الرحلة', 'not_bookable');
    const seats = passengers.map((p) => p.seatNo);
    if (new Set(seats).size !== seats.length) throw bad('مقعد مكرر في نفس الحجز');
    for (const s of seats) if (s < 1 || s > trip.seat_count) throw bad(`رقم المقعد ${s} غير موجود في هذا ${trip.kind === 'train' ? 'القطار' : 'البص'}`);
    const busy = d.prepare("SELECT seat_no FROM tickets WHERE trip_id = ? AND status = 'active' AND seat_no = ?");
    const taken = seats.filter((s) => busy.get(trip.id, s));
    if (taken.length) throw conflict(`المقعد ${taken.join('، ')} اتحجز قبل شوية، اختار مقعد تاني`, 'seat_taken');
    // مقعد جنب سيدة: للسيدات أو عائلتها، إلا لو المقاعد التانية خلصت
    seatsRule.checkLadyRule(d, trip, passengers.map((p) => ({ seat: p.seatNo, gender: p.gender || '' })), { contactPhone });

    const { price } = priceFor(trip);
    // «احجز لأهلك»: رسوم خدمة على كل تذكرة تُضاف للمبلغ، وتذهب لمحفظة زول سيوبر عند التأكيد
    const familyFee = forOther ? commerce.familyFeePerTicket() * passengers.length : 0;
    // الوجبات والمشروبات: أسعار الشركة وقت الحجز، تُدفع مع التذكرة لنفس حساب الشركة (بدون عمولة)
    const menu = extras.priceItems(d, trip.company_id, rawItems);
    // التذكرة المرنة (تغيير الموعد مرة واحدة) — رسومها للشركة مثل التذكرة
    const flexiFee = flexi && trip.co_flexi_fee > 0 ? trip.co_flexi_fee * passengers.length : 0;
    const pts = require('./features').pickPoints(trip, boardPointId, dropPointId);
    const total = price * passengers.length + familyFee + menu.total + flexiFee;
    // «احجز لأهلك»: المسافر بيدفع لحساب زول سيوبر، والإدارة بتأكد وبتحوّل حق التذاكر للشركة
    const collect = forOther ? 'platform' : 'company';
    if (forOther && !commerce.rihlatiAccount().account) throw conflict('خدمة «احجز لأهلك» مش متاحة حالياً — احجز عادي أو جرّب بعدين', 'family_unavailable');
    const ref = randomRef(10);
    const now = Date.now();
    const holdUntil = now + config.holdMinutes * 60000;
    const o = d.prepare(`INSERT INTO orders (ref, trip_id, contact_name, contact_phone, for_other, total, family_fee, items_total, status, hold_expires_at, created_at, idem_key, collect)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'held', ?, ?, ?, ?)`)
      .run(ref, trip.id, contactName, contactPhone, forOther ? 1 : 0, total, familyFee, menu.total, holdUntil, now, idemKey, collect);
    extras.saveItems(d, Number(o.lastInsertRowid), menu.items);
    d.prepare('UPDATE orders SET flexi = ?, flexi_fee = ?, board_point = ?, board_offset = ?, board_map = ?, drop_point = ? WHERE id = ?')
      .run(flexiFee ? 1 : 0, flexiFee, pts.board ? pts.board.name : '', pts.board ? pts.board.offset_min : 0, pts.board ? pts.board.map_query : '', pts.drop ? pts.drop.name : '', Number(o.lastInsertRowid));
    const ins = d.prepare(`INSERT INTO tickets (order_id, trip_id, seat_no, passenger_name, passenger_phone, id_type, id_number, price, travel_date, gender)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const p of passengers) ins.run(o.lastInsertRowid, trip.id, p.seatNo, p.name, p.phone, p.idType, p.idNumber, price, trip.depart_date, p.gender || '');
    return { ref, holdExpiresAt: holdUntil, total, price, familyFee, itemsTotal: menu.total, flexiFee };
  });
}

const RECEIPT_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
function looksLikeImage(buf, type) {
  if (type === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8;
  if (type === 'image/png') return buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (type === 'image/webp') return buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
  return false;
}

function attachReceipt(ref, buf, type, rawPaymentRef) {
  expireHolds();
  const txn = paymentRef(rawPaymentRef);
  const ext = RECEIPT_TYPES[type];
  if (!ext || !looksLikeImage(buf, type)) throw bad('ارفع صورة الإيصال بصيغة JPG أو PNG أو WEBP', 'bad_image');
  return db.tx((d) => {
    const order = d.prepare('SELECT o.*, t.company_id FROM orders o JOIN trips t ON t.id = o.trip_id WHERE o.ref = ?').get(ref);
    if (!order) throw notFound('الحجز غير موجود');
    if (order.status === 'expired') throw conflict('انتهت مهلة الحجز، احجز من جديد', 'expired');
    if (!['held', 'pending_review'].includes(order.status)) throw conflict('لا يمكن تعديل هذا الحجز', 'bad_state');
    // نفس رقم العملية لا يُستخدم لحجزين عند نفس الشركة
    const dup = d.prepare(`SELECT 1 FROM orders o JOIN trips t ON t.id = o.trip_id
      WHERE o.payment_ref = ? AND o.id <> ? AND t.company_id = ? AND o.status IN ('pending_review','confirmed')`).get(txn, order.id, order.company_id);
    if (dup) throw conflict('رقم العملية هذا مستخدم في حجز آخر', 'payment_ref_used');
    const file = `${order.ref}-${Date.now()}.${ext}`;
    fs.writeFileSync(path.join(config.receiptsDir, file), buf, { mode: 0o600 });
    d.prepare("UPDATE orders SET receipt_file = ?, payment_ref = ?, status = 'pending_review', hold_expires_at = NULL WHERE id = ?")
      .run(file, txn, order.id);
    return { status: 'pending_review' };
  });
}

// للتأكد أن الحجز يخص الشركة قبل أن تراجعه
function orderCompany(d, orderId) {
  const r = d.prepare('SELECT t.company_id FROM orders o JOIN trips t ON t.id = o.trip_id WHERE o.id = ?').get(orderId);
  return r ? r.company_id : null;
}

function confirmOrder(orderId, adminId, companyId = null) {
  return db.tx((d) => {
    const order = d.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order || (companyId && orderCompany(d, orderId) !== companyId)) throw notFound('الحجز غير موجود');
    if (order.status !== 'pending_review') throw conflict('هذا الحجز ليس في انتظار المراجعة', 'bad_state');
    if (companyId && order.collect === 'platform') throw conflict('الدفع في الحجز دا لحساب زول سيوبر («احجز لأهلك») — الإدارة هي البتراجع الإيصال وتأكد', 'platform_collect');
    const tripStatus = d.prepare('SELECT status FROM trips WHERE id = ?').get(order.trip_id).status;
    if (tripStatus !== 'scheduled') throw conflict('الرحلة ملغية، ارفض الحجز وأرجع المبلغ', 'trip_cancelled');
    const tickets = d.prepare("SELECT * FROM tickets WHERE order_id = ? AND status = 'active'").all(order.id);
    const up = d.prepare('UPDATE tickets SET code = ?, qr_token = ? WHERE id = ?');
    for (const t of tickets) {
      const code = codes.allocateCode(d, t.travel_date);
      up.run(code, codes.qrToken(t.id, code), t.id);
    }
    d.prepare("UPDATE orders SET status = 'confirmed', reviewed_at = ?, reviewed_by = ? WHERE id = ?").run(Date.now(), adminId, order.id);
    commerce.chargeOrder(d, order);
    db.audit(adminId, 'order.confirm', order.ref);
    return { ref: order.ref };
  });
}

function rejectOrder(orderId, adminId, reason, companyId = null) {
  return db.tx((d) => {
    const order = d.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order || (companyId && orderCompany(d, orderId) !== companyId)) throw notFound('الحجز غير موجود');
    if (!['pending_review', 'held'].includes(order.status)) throw conflict('لا يمكن رفض هذا الحجز', 'bad_state');
    if (companyId && order.collect === 'platform') throw conflict('الدفع في الحجز دا لحساب زول سيوبر — الإدارة هي البتراجع الإيصال', 'platform_collect');
    d.prepare("UPDATE orders SET status = 'rejected', reject_reason = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?")
      .run(reason, Date.now(), adminId, order.id);
    d.prepare("UPDATE tickets SET status = 'void' WHERE order_id = ?").run(order.id);
    db.audit(adminId, 'order.reject', `${order.ref}: ${reason}`);
    return { ref: order.ref };
  });
}

// إلغاء حجز مؤكد (استرجاع المبلغ للمسافر يتم بتحويل من الشركة ويتسجل رقمه)
// opts.refundAmount: لو الإلغاء بطلب المسافر — المبلغ اللي الشركة وافقت ترجعه (العمولة ترجع بنفس النسبة)
// بدونه (إلغاء من الشركة أو الإدارة): المسافر حقه كامل، ويتفتح له سجل استرداد «موافق عليه» لازم الشركة تقفله برقم التحويل
function cancelOrder(orderId, adminId, reason, companyId = null, opts = {}) {
  return db.tx((d) => {
    const order = d.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order || (companyId && orderCompany(d, orderId) !== companyId)) throw notFound('الحجز غير موجود');
    if (order.status !== 'confirmed') throw conflict('الإلغاء متاح للحجوزات المؤكدة فقط', 'bad_state');
    const boarded = d.prepare('SELECT COUNT(*) AS n FROM tickets WHERE order_id = ? AND boarded_at IS NOT NULL').get(order.id).n;
    if (boarded) throw conflict('راكب من هذا الحجز صعد البص فعلاً', 'boarded');
    // الشركة ما تقدر تلغي حجز بعد تحرك الرحلة (عشان ما تسترجع العمولة على رحلة اتنفذت). الإدارة تقدر عند الضرورة
    if (companyId && !opts.allowAfterDeparture) {
      const t = d.prepare('SELECT depart_at, departed_at FROM trips WHERE id = ?').get(order.trip_id);
      if (t.departed_at || t.depart_at <= sudanNow().dateTime) throw conflict('الرحلة اتحركت — الإلغاء بعد التحرك من إدارة زول سيوبر فقط', 'departed');
    }
    const byPassenger = opts.refundAmount !== null && opts.refundAmount !== undefined;
    d.prepare("UPDATE orders SET status = 'cancelled', reject_reason = ? WHERE id = ?").run(reason, order.id);
    d.prepare("UPDATE tickets SET status = 'void' WHERE order_id = ?").run(order.id);
    const coId = orderCompany(d, order.id);
    commerce.refundOrder(d, order, coId, adminId, byPassenger ? { refundAmount: opts.refundAmount } : {});
    if (!byPassenger) {
      // حق المسافر كامل (التذاكر + الوجبات + رسوم احجز لأهلك) لأن الإلغاء ما كان منه
      const ex = d.prepare('SELECT id, status FROM cancel_requests WHERE order_id = ?').get(order.id);
      const note = companyId ? 'ألغت الشركة الحجز — استرداد كامل' : 'ألغت إدارة زول سيوبر الحجز — استرداد كامل';
      if (ex && ex.status === 'pending') {
        d.prepare("UPDATE cancel_requests SET status = 'approved', refund_amount = ?, note = ?, initiator = ?, decided_at = ?, decided_by = ? WHERE id = ?")
          .run(order.total, note, companyId ? 'company' : 'admin', Date.now(), adminId, ex.id);
      } else if (!ex) {
        d.prepare(`INSERT INTO cancel_requests (order_id, company_id, reason, refund_to, status, refund_amount, note, initiator, created_at, decided_at, decided_by)
          VALUES (?, ?, ?, ?, 'approved', ?, ?, ?, ?, ?, ?)`).run(order.id, coId, reason, `${order.contact_name} — ${order.contact_phone}`, order.total, note, companyId ? 'company' : 'admin', Date.now(), Date.now(), adminId);
      }
    }
    db.audit(adminId, 'order.cancel', `${order.ref}: ${reason}`);
    return { ref: order.ref };
  });
}

const ORDER_STATUSES = ['held', 'pending_review', 'confirmed', 'rejected', 'expired', 'cancelled'];

// كل حجز مع ركابه، لمراجعة الدفع. companyId يحصر النتائج في شركة واحدة.
function listOrders({ companyId = null, status = '', q = '', tripId = null } = {}) {
  expireHolds();
  const where = [];
  const args = [];
  if (companyId) { where.push('t.company_id = ?'); args.push(companyId); }
  if (tripId) { where.push('t.id = ?'); args.push(tripId); }
  if (status) {
    if (!ORDER_STATUSES.includes(status)) throw bad('حالة غير معروفة');
    where.push('o.status = ?'); args.push(status);
  }
  if (q) {
    const s = String(q).trim().toUpperCase().slice(0, 40);
    const rawDigits = s.replace(/[^0-9]/g, '');
    const digits = rawDigits.replace(/^0+/, '');
    const phoneLike = digits.length >= 4 && rawDigits.length === s.replace(/[\s+]/g, '').length;
    where.push(`(o.ref = ? OR o.payment_ref = ? OR EXISTS (SELECT 1 FROM tickets x WHERE x.order_id = o.id AND (x.code = ? OR x.id_number = ?))
      ${phoneLike ? 'OR o.contact_phone LIKE ? OR EXISTS (SELECT 1 FROM tickets x WHERE x.order_id = o.id AND x.passenger_phone LIKE ?)' : ''})`);
    args.push(s, s, s, s);
    if (phoneLike) args.push('%' + digits + '%', '%' + digits + '%');
  }
  const rows = db.get().prepare(`
    SELECT o.*, t.depart_at, t.station, t.status AS trip_status, c.name AS company, v.label AS vehicle, v.kind,
           fc.name AS from_city, tc.name AS to_city
    FROM orders o JOIN trips t ON t.id = o.trip_id JOIN companies c ON c.id = t.company_id
    JOIN vehicles v ON v.id = t.vehicle_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY CASE o.status WHEN 'pending_review' THEN 0 WHEN 'held' THEN 1 ELSE 2 END,
             CASE WHEN o.status = 'pending_review' THEN o.created_at END ASC, o.created_at DESC
    LIMIT 200`).all(...args);
  const tk = db.get().prepare('SELECT * FROM tickets WHERE order_id = ? ORDER BY seat_no');
  return rows.map((o) => {
    const tickets = tk.all(o.id);
    const guardian = tickets.find((t) => t.id_type !== 'companion');
    return {
      id: o.id, ref: o.ref, status: o.status, statusText: STATUS_AR[o.status], total: o.total,
      contactName: o.contact_name, contactPhone: o.contact_phone, forOther: Boolean(o.for_other),
      createdAt: o.created_at, holdExpiresAt: o.hold_expires_at, hasReceipt: Boolean(o.receipt_file),
      paymentRef: o.payment_ref || '', rejectReason: o.reject_reason || '', reviewedAt: o.reviewed_at,
      familyFee: o.family_fee || 0, commission: o.commission || 0, collect: o.collect || 'company',
      items: extras.orderItems(o.id), itemsTotal: o.items_total || 0,
      flexiFee: o.flexi_fee || 0, changedFrom: o.flexi_from || '', boardPoint: o.board_point || '', dropPoint: o.drop_point || '',
      company: o.company, from: o.from_city, to: o.to_city, departAt: o.depart_at, station: o.station,
      vehicle: o.vehicle, kind: o.kind, tripCancelled: o.trip_status === 'cancelled',
      seats: tickets.map((t) => t.seat_no).join('، '), names: tickets.map((t) => t.passenger_name).join('، '),
      passengers: tickets.map((t) => ({
        seatNo: t.seat_no, name: t.passenger_name, phone: t.passenger_phone, price: t.price,
        companion: t.id_type === 'companion',
        guardian: t.id_type === 'companion' && guardian ? guardian.passenger_name : '',
        idType: t.id_type === 'companion' ? (guardian ? ID_LABELS[guardian.id_type] : '') : (ID_LABELS[t.id_type] || ''),
        idNumber: t.id_number, code: o.status === 'confirmed' ? t.code : null, boarded: Boolean(t.boarded_at),
        void: t.status === 'void',
      })),
    };
  });
}

function receiptFile(orderId, companyId = null) {
  const d = db.get();
  const o = d.prepare('SELECT o.receipt_file, t.company_id FROM orders o JOIN trips t ON t.id = o.trip_id WHERE o.id = ?').get(orderId);
  if (!o || (companyId && o.company_id !== companyId) || !o.receipt_file) throw notFound('لا يوجد إيصال');
  const file = path.join(config.receiptsDir, path.basename(o.receipt_file));
  if (!fs.existsSync(file)) throw notFound('ملف الإيصال غير موجود');
  const ext = path.extname(file).slice(1);
  const type = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext] || 'application/octet-stream';
  return { __raw: true, buffer: fs.readFileSync(file), headers: { 'Content-Type': type, 'Cache-Control': 'private, no-store' } };
}

const STATUS_AR = {
  held: 'في انتظار الدفع',
  pending_review: 'نراجع الإيصال',
  confirmed: 'مؤكد',
  rejected: 'مرفوض',
  expired: 'انتهت المهلة',
  cancelled: 'ملغي',
};
Object.setPrototypeOf(STATUS_AR, null); // مفاتيح من المستخدم ما توصل لـ __proto__ أو constructor
Object.setPrototypeOf(RECEIPT_TYPES, null); // مفاتيح من المستخدم ما توصل لـ __proto__ أو constructor

function orderForPassenger(ref, phone) {
  expireHolds();
  const order = db.get().prepare('SELECT * FROM orders WHERE ref = ?').get(ref);
  if (!order) throw notFound('الحجز غير موجود');
  const tickets = db.get().prepare('SELECT * FROM tickets WHERE order_id = ? ORDER BY seat_no').all(order.id);
  const phones = new Set([order.contact_phone, ...tickets.map((t) => t.passenger_phone)]);
  if (!phones.has(phone)) throw notFound('الحجز غير موجود');
  const trip = getTrip(order.trip_id);
  const confirmed = order.status === 'confirmed';
  return {
    ref: order.ref,
    status: order.status,
    statusText: STATUS_AR[order.status],
    rejectReason: order.reject_reason || '',
    total: order.total,
    holdExpiresAt: order.hold_expires_at,
    hasReceipt: Boolean(order.receipt_file),
    trip: {
      company: trip.company_name, kind: trip.kind, vehicle: trip.vehicle_label,
      from: trip.from_city, to: trip.to_city, departAt: trip.depart_at, station: trip.station,
      cancelled: trip.status === 'cancelled',
      verified: Boolean(commerce.companyStatus(trip.company_id)?.verified),
      color: extras.colorOf(trip.brand_color), logo: extras.logoUrl(trip.company_id, trip.company_logo),
      checkinMin: trip.checkin_min ?? 60, plate: trip.vehicle_plate || '',
      photo: trip.vehicle_photo ? `/api/vehicles/${trip.vehicle_id_}/photo?v=${encodeURIComponent(trip.vehicle_photo.slice(-12))}` : '',
    },
    items: extras.orderItems(order.id),
    itemsTotal: order.items_total || 0,
    flexi: require('./features').flexiState(order, trip), flexiFee: order.flexi_fee || 0, changedFrom: order.flexi_from || '',
    boardPoint: order.board_point ? { name: order.board_point, offsetMin: order.board_offset, map: order.board_map } : null,
    dropPoint: order.drop_point || '',
    paymentRef: order.payment_ref || '',
    familyFee: order.family_fee || 0,
    payment: order.status === 'held' ? paymentFor(order, trip.company_id) : null,
    collect: order.collect || 'company',
    canChangeSeat: ['held', 'pending_review', 'confirmed'].includes(order.status) && trip.status === 'scheduled' && !trip.departed_at && trip.depart_at > sudanNow().dateTime,
    tickets: tickets.map((t) => ({
      id: t.id,
      seatNo: t.seat_no,
      name: t.passenger_name,
      phone: t.passenger_phone,
      idText: t.id_type === 'companion' ? 'مرافق (بإثبات المسؤول عنه)' : t.id_type ? `${ID_LABELS[t.id_type]} ••••${t.id_number.slice(-3)}` : '',
      price: t.price,
      code: confirmed ? t.code : null,
      qrSvg: confirmed && t.qr_token ? qr.toSvg(t.qr_token) : null,
      boarded: Boolean(t.boarded_at),
      lady: t.gender === 'f',
    })),
  };
}

// تغيير المقعد من صفحة التذكرة: قبل القيام، لتذكرة ما صعد راكبها، لمقعد فاضي، مع قاعدة «جنب السيدة»
function seatMap(order) {
  expireHolds();
  const trip = getTrip(order.trip_id);
  if (!trip || trip.status !== 'scheduled') throw notFound('الرحلة غير موجودة');
  const occ = db.get().prepare(`SELECT tk.seat_no, tk.gender, tk.order_id, o.contact_phone FROM tickets tk JOIN orders o ON o.id = tk.order_id
    WHERE tk.trip_id = ? AND tk.status = 'active'`).all(trip.id);
  const fam = (o) => o.order_id === order.id || o.contact_phone === order.contact_phone;
  return {
    seatCount: trip.seat_count, kind: trip.kind, vehicle: trip.vehicle_label,
    taken: occ.filter((o) => o.order_id !== order.id).map((o) => o.seat_no),
    womenSeats: occ.filter((o) => o.gender === 'f' && !fam(o)).map((o) => o.seat_no),
    nearLady: seatsRule.nearLadySeats(trip.id, trip.seat_count, order.contact_phone),
    mine: occ.filter((o) => o.order_id === order.id).map((o) => o.seat_no),
  };
}

function changeSeat(order, ticketId, newSeat) {
  return db.tx((d) => {
    const o = d.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
    if (!['held', 'pending_review', 'confirmed'].includes(o.status)) throw conflict('ما بتقدر تغيّر المقعد في الحجز دا', 'bad_state');
    const trip = getTrip(o.trip_id);
    if (!trip || trip.status !== 'scheduled' || trip.departed_at || trip.depart_at <= sudanNow().dateTime) throw conflict('الرحلة اتحركت أو اتقفلت، ما بتقدر تغيّر المقعد', 'departed');
    const tk = d.prepare("SELECT * FROM tickets WHERE id = ? AND order_id = ? AND status = 'active'").get(ticketId, o.id);
    if (!tk) throw notFound('التذكرة غير موجودة');
    if (tk.boarded_at) throw conflict('الراكب صعد خلاص، ما بتقدر تغيّر المقعد', 'boarded');
    if (newSeat < 1 || newSeat > trip.seat_count) throw bad(`رقم المقعد ${newSeat} غير موجود`);
    if (newSeat === tk.seat_no) return { ok: true, seatNo: newSeat, unchanged: true };
    if (d.prepare("SELECT 1 FROM tickets WHERE trip_id = ? AND status = 'active' AND seat_no = ?").get(trip.id, newSeat)) {
      throw conflict(`المقعد ${newSeat} محجوز، اختار مقعد فاضي`, 'seat_taken');
    }
    seatsRule.checkLadyRule(d, trip, [{ seat: newSeat, gender: tk.gender || '' }], { orderId: o.id, contactPhone: o.contact_phone, ignoreTicketIds: [tk.id] });
    // لو في سيدة غريبة كانت راضية تقعد جنب نفس الحجز، نقل راجل لجنبها ممنوع بالقاعدة أعلاه؛ ونقل سيدة مسموح دائماً
    d.prepare('UPDATE tickets SET seat_no = ? WHERE id = ?').run(newSeat, tk.id);
    db.audit(null, 'ticket.seat_change', `${o.ref}: ${tk.seat_no} → ${newSeat}`);
    return { ok: true, seatNo: newSeat, from: tk.seat_no };
  });
}

module.exports = {
  RECEIPT_TYPES, looksLikeImage,
  expireHolds, priceFor, surchargeFor, getTrip, takenSeats, isBookable, publicTrip, searchTrips, tripWithSeats,
  paymentInfo, paymentFor, listOrders, receiptFile, ORDER_STATUSES, createOrder, attachReceipt, confirmOrder, rejectOrder, cancelOrder, orderForPassenger, STATUS_AR, seatMap, changeSeat,
};
