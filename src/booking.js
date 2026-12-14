'use strict';
const fs = require('node:fs');
const path = require('node:path');
const db = require('./db');
const config = require('./config');
const codes = require('./codes');
const qr = require('./qr');
const { bad, notFound, conflict, sudanNow, randomRef, ID_LABELS } = require('./util');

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
  SELECT t.*, c.name AS company_name, c.active AS company_active,
         v.kind, v.label AS vehicle_label, v.seat_count,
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

function isBookable(trip) {
  return trip && trip.status === 'scheduled' && trip.company_active === 1 && trip.depart_at > sudanNow().dateTime;
}

function publicTrip(trip) {
  const taken = takenSeats(trip.id).length;
  const { price, surcharge } = priceFor(trip);
  return {
    id: trip.id,
    company: trip.company_name,
    kind: trip.kind,
    vehicle: trip.vehicle_label,
    from: trip.from_city,
    to: trip.to_city,
    departAt: trip.depart_at,
    station: trip.station,
    price,
    surcharge: surcharge ? { label: surcharge.label, percent: surcharge.percent } : null,
    seatCount: trip.seat_count,
    seatsLeft: Math.max(0, trip.seat_count - taken),
    bookable: isBookable(trip),
  };
}

function searchTrips(fromId, toId, date) {
  expireHolds();
  const rows = db.get().prepare(`${TRIP_SELECT}
    WHERE t.from_city_id = ? AND t.to_city_id = ? AND t.depart_date = ? AND t.status = 'scheduled' AND c.active = 1
    ORDER BY t.depart_at`).all(fromId, toId, date);
  return rows.map(publicTrip);
}

function tripWithSeats(id) {
  expireHolds();
  const trip = getTrip(id);
  if (!trip || trip.status !== 'scheduled') throw notFound('الرحلة غير موجودة');
  return { ...publicTrip(trip), taken: takenSeats(id) };
}

function paymentInfo() {
  return {
    bank: db.getSetting('pay_bank', ''),
    account: db.getSetting('pay_account', ''),
    holder: db.getSetting('pay_holder', ''),
    note: db.getSetting('pay_note', ''),
  };
}

// إنشاء حجز مؤقت. passengers: [{seatNo, name, phone}]
function createOrder({ tripId, passengers, contactName, contactPhone, forOther }) {
  expireHolds();
  return db.tx((d) => {
    const trip = getTrip(tripId);
    if (!trip) throw notFound('الرحلة غير موجودة');
    if (!isBookable(trip)) throw conflict('الحجز مقفول لهذه الرحلة', 'not_bookable');
    const seats = passengers.map((p) => p.seatNo);
    if (new Set(seats).size !== seats.length) throw bad('مقعد مكرر في نفس الحجز');
    for (const s of seats) if (s < 1 || s > trip.seat_count) throw bad(`رقم المقعد ${s} غير موجود في هذا ${trip.kind === 'train' ? 'القطار' : 'البص'}`);
    const busy = d.prepare("SELECT seat_no FROM tickets WHERE trip_id = ? AND status = 'active' AND seat_no = ?");
    const taken = seats.filter((s) => busy.get(trip.id, s));
    if (taken.length) throw conflict(`المقعد ${taken.join('، ')} اتحجز قبل شوية، اختار مقعد تاني`, 'seat_taken');

    const { price } = priceFor(trip);
    const ref = randomRef(10);
    const now = Date.now();
    const holdUntil = now + config.holdMinutes * 60000;
    const o = d.prepare(`INSERT INTO orders (ref, trip_id, contact_name, contact_phone, for_other, total, status, hold_expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'held', ?, ?)`)
      .run(ref, trip.id, contactName, contactPhone, forOther ? 1 : 0, price * passengers.length, holdUntil, now);
    const ins = d.prepare(`INSERT INTO tickets (order_id, trip_id, seat_no, passenger_name, passenger_phone, id_type, id_number, price, travel_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const p of passengers) ins.run(o.lastInsertRowid, trip.id, p.seatNo, p.name, p.phone, p.idType, p.idNumber, price, trip.depart_date);
    return { ref, holdExpiresAt: holdUntil, total: price * passengers.length, price };
  });
}

const RECEIPT_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
function looksLikeImage(buf, type) {
  if (type === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8;
  if (type === 'image/png') return buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (type === 'image/webp') return buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
  return false;
}

function attachReceipt(ref, buf, type) {
  expireHolds();
  const ext = RECEIPT_TYPES[type];
  if (!ext || !looksLikeImage(buf, type)) throw bad('ارفع صورة الإيصال بصيغة JPG أو PNG أو WEBP', 'bad_image');
  return db.tx((d) => {
    const order = d.prepare('SELECT * FROM orders WHERE ref = ?').get(ref);
    if (!order) throw notFound('الحجز غير موجود');
    if (order.status === 'expired') throw conflict('انتهت مهلة الحجز، احجز من جديد', 'expired');
    if (!['held', 'pending_review'].includes(order.status)) throw conflict('لا يمكن تعديل هذا الحجز', 'bad_state');
    const file = `${order.ref}-${Date.now()}.${ext}`;
    fs.writeFileSync(path.join(config.receiptsDir, file), buf, { mode: 0o600 });
    d.prepare("UPDATE orders SET receipt_file = ?, status = 'pending_review', hold_expires_at = NULL WHERE id = ?").run(file, order.id);
    return { status: 'pending_review' };
  });
}

function confirmOrder(orderId, adminId) {
  return db.tx((d) => {
    const order = d.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order) throw notFound('الحجز غير موجود');
    if (order.status !== 'pending_review') throw conflict('هذا الحجز ليس في انتظار المراجعة', 'bad_state');
    const tripStatus = d.prepare('SELECT status FROM trips WHERE id = ?').get(order.trip_id).status;
    if (tripStatus !== 'scheduled') throw conflict('الرحلة ملغية، ارفض الحجز وأرجع المبلغ', 'trip_cancelled');
    const tickets = d.prepare("SELECT * FROM tickets WHERE order_id = ? AND status = 'active'").all(order.id);
    const up = d.prepare('UPDATE tickets SET code = ?, qr_token = ? WHERE id = ?');
    for (const t of tickets) {
      const code = codes.allocateCode(d, t.travel_date);
      up.run(code, codes.qrToken(t.id, code), t.id);
    }
    d.prepare("UPDATE orders SET status = 'confirmed', reviewed_at = ?, reviewed_by = ? WHERE id = ?").run(Date.now(), adminId, order.id);
    db.audit(adminId, 'order.confirm', order.ref);
    return { ref: order.ref };
  });
}

function rejectOrder(orderId, adminId, reason) {
  return db.tx((d) => {
    const order = d.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order) throw notFound('الحجز غير موجود');
    if (!['pending_review', 'held'].includes(order.status)) throw conflict('لا يمكن رفض هذا الحجز', 'bad_state');
    d.prepare("UPDATE orders SET status = 'rejected', reject_reason = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?")
      .run(reason, Date.now(), adminId, order.id);
    d.prepare("UPDATE tickets SET status = 'void' WHERE order_id = ?").run(order.id);
    db.audit(adminId, 'order.reject', `${order.ref}: ${reason}`);
    return { ref: order.ref };
  });
}

// إلغاء حجز مؤكد (استرجاع المبلغ يتم يدوياً خارج النظام)
function cancelOrder(orderId, adminId, reason) {
  return db.tx((d) => {
    const order = d.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order) throw notFound('الحجز غير موجود');
    if (order.status !== 'confirmed') throw conflict('الإلغاء متاح للحجوزات المؤكدة فقط', 'bad_state');
    const boarded = d.prepare('SELECT COUNT(*) AS n FROM tickets WHERE order_id = ? AND boarded_at IS NOT NULL').get(order.id).n;
    if (boarded) throw conflict('راكب من هذا الحجز صعد البص فعلاً', 'boarded');
    d.prepare("UPDATE orders SET status = 'cancelled', reject_reason = ? WHERE id = ?").run(reason, order.id);
    d.prepare("UPDATE tickets SET status = 'void' WHERE order_id = ?").run(order.id);
    db.audit(adminId, 'order.cancel', `${order.ref}: ${reason}`);
    return { ref: order.ref };
  });
}

const STATUS_AR = {
  held: 'في انتظار الدفع',
  pending_review: 'نراجع الإيصال',
  confirmed: 'مؤكد',
  rejected: 'مرفوض',
  expired: 'انتهت المهلة',
  cancelled: 'ملغي',
};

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
    },
    payment: order.status === 'held' ? paymentInfo() : null,
    tickets: tickets.map((t) => ({
      seatNo: t.seat_no,
      name: t.passenger_name,
      phone: t.passenger_phone,
      idText: t.id_type === 'companion' ? 'مرافق (بإثبات المسؤول عنه)' : t.id_type ? `${ID_LABELS[t.id_type]} ••••${t.id_number.slice(-3)}` : '',
      price: t.price,
      code: confirmed ? t.code : null,
      qrSvg: confirmed && t.qr_token ? qr.toSvg(t.qr_token) : null,
      boarded: Boolean(t.boarded_at),
    })),
  };
}

module.exports = {
  expireHolds, priceFor, surchargeFor, getTrip, takenSeats, isBookable, publicTrip, searchTrips, tripWithSeats,
  paymentInfo, createOrder, attachReceipt, confirmOrder, rejectOrder, cancelOrder, orderForPassenger, STATUS_AR,
};
