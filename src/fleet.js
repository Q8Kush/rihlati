'use strict';
// البصات والقطارات، لوحة مقاعد الرحلة للشركة، وتنبيهات الركاب الما صعدوا
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const db = require('./db');
const config = require('./config');
const booking = require('./booking');
const { bad, notFound, conflict, str, int, sudanNow, ID_LABELS } = require('./util');

const localDT = (ms) => new Date(ms + 2 * 3600000).toISOString().slice(0, 16); // توقيت السودان UTC+2
const KIND = (k) => (k === 'train' ? 'train' : 'bus');

function vehicleRow(v) {
  return {
    id: v.id, kind: v.kind, label: v.label, plate: v.plate, seatCount: v.seat_count, active: Boolean(v.active),
    photo: v.photo ? `/api/vehicles/${v.id}/photo?v=${encodeURIComponent(v.photo.slice(-12))}` : '',
    upcoming: v.upcoming || 0,
  };
}

function listVehicles(companyId) {
  const now = sudanNow().dateTime;
  return db.get().prepare(`SELECT v.*, (SELECT COUNT(*) FROM trips t WHERE t.vehicle_id = v.id AND t.status = 'scheduled' AND t.depart_at > ?) AS upcoming
    FROM vehicles v WHERE v.company_id = ? AND v.deleted = 0 ORDER BY v.active DESC, v.label`).all(now, companyId).map(vehicleRow);
}

function readFields(body, current = null) {
  const kind = KIND(body.kind !== undefined ? body.kind : current && current.kind);
  const label = str(body.label, kind === 'train' ? 'اسم القطار' : 'رقم أو اسم البص', { min: 1, max: 40 });
  const plate = typeof body.plate === 'string' ? body.plate.trim().replace(/\s+/g, ' ').slice(0, 20) : '';
  if (kind === 'bus' && plate.length < 2) throw bad('اكتب رقم لوحة البص');
  const seatCount = int(body.seatCount, 'عدد الركاب', { min: 4, max: kind === 'train' ? 600 : 80 });
  return { kind, label, plate, seatCount };
}

function ownVehicle(companyId, id) {
  const v = db.get().prepare('SELECT * FROM vehicles WHERE id = ? AND company_id = ? AND deleted = 0').get(id, companyId);
  if (!v) throw notFound('البص غير موجود');
  return v;
}

function labelTaken(companyId, label, exceptId = 0) {
  return Boolean(db.get().prepare('SELECT 1 FROM vehicles WHERE company_id = ? AND label = ? AND id <> ?').get(companyId, label, exceptId));
}

function createVehicle(companyId, body) {
  const f = readFields(body);
  if (labelTaken(companyId, f.label)) throw conflict('عندك بص بنفس الرقم أو الاسم');
  const res = db.get().prepare('INSERT INTO vehicles (company_id, kind, label, plate, seat_count) VALUES (?, ?, ?, ?, ?)')
    .run(companyId, f.kind, f.label, f.plate, f.seatCount);
  return { id: Number(res.lastInsertRowid) };
}

function updateVehicle(companyId, id, body) {
  const v = ownVehicle(companyId, id);
  const f = readFields(body, v);
  if (labelTaken(companyId, f.label, id)) throw conflict('عندك بص بنفس الرقم أو الاسم');
  if (f.seatCount !== v.seat_count) {
    // تقليل المقاعد ممنوع لو في تذاكر محجوزة على مقاعد بره العدد الجديد
    const over = db.get().prepare(`SELECT COUNT(*) AS n FROM tickets tk JOIN trips t ON t.id = tk.trip_id
      WHERE t.vehicle_id = ? AND t.status = 'scheduled' AND t.depart_at > ? AND tk.status = 'active' AND tk.seat_no > ?`).get(id, sudanNow().dateTime, f.seatCount).n;
    if (over) throw conflict(`ما ينفع تقلل المقاعد إلى ${f.seatCount}: في ${over} تذكرة محجوزة على مقاعد أعلى من الرقم دا`);
  }
  db.get().prepare('UPDATE vehicles SET kind = ?, label = ?, plate = ?, seat_count = ? WHERE id = ?').run(f.kind, f.label, f.plate, f.seatCount, id);
  return { ok: true };
}

function setActive(companyId, id, active) {
  ownVehicle(companyId, id);
  db.get().prepare('UPDATE vehicles SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
  return { ok: true };
}

function deleteVehicle(companyId, id) {
  const v = ownVehicle(companyId, id);
  const upcoming = db.get().prepare("SELECT COUNT(*) AS n FROM trips WHERE vehicle_id = ? AND status = 'scheduled' AND depart_at > ?").get(id, sudanNow().dateTime).n;
  if (upcoming) throw conflict(`البص عنده ${upcoming} رحلة جاية. ألغِ الرحلات أو غيّرها أولاً، أو اضغط «إيقاف» بدل الحذف`);
  // حذف منطقي: الرحلات والتذاكر القديمة تبقى سليمة، والاسم يتحرر لبص جديد
  db.get().prepare("UPDATE vehicles SET deleted = 1, active = 0, label = label || ' #' || id WHERE id = ?").run(id);
  if (v.photo) { try { fs.unlinkSync(path.join(config.vehiclesDir, path.basename(v.photo))); } catch { /* */ } }
  db.get().prepare("UPDATE vehicles SET photo = '' WHERE id = ?").run(id);
  return { ok: true };
}

function setPhoto(companyId, id, buf, type) {
  const v = ownVehicle(companyId, id);
  const ext = booking.RECEIPT_TYPES[type];
  if (!ext || !buf || !buf.length || !booking.looksLikeImage(buf, type)) throw bad('ارفع صورة البص بصيغة JPG أو PNG أو WEBP', 'bad_image');
  const file = `${id}-${crypto.randomBytes(8).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(config.vehiclesDir, file), buf, { mode: 0o600 });
  db.get().prepare('UPDATE vehicles SET photo = ? WHERE id = ?').run(file, id);
  if (v.photo) { try { fs.unlinkSync(path.join(config.vehiclesDir, path.basename(v.photo))); } catch { /* */ } }
  return vehicleRow({ ...v, photo: file });
}

// صورة البص عامة: تظهر للمسافر وقت الحجز
function photoFile(id) {
  const v = db.get().prepare('SELECT photo FROM vehicles WHERE id = ?').get(id);
  if (!v || !v.photo) throw notFound('لا توجد صورة');
  const file = path.join(config.vehiclesDir, path.basename(v.photo));
  if (!fs.existsSync(file)) throw notFound('لا توجد صورة');
  const ext = path.extname(file).slice(1);
  const type = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext];
  return { __raw: true, buffer: fs.readFileSync(file), headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' } };
}

// ---------- لوحة الرحلة: كل مقعد بلونه ----------
// red: محجوز وما دفع · yellow: الإيصال وصل وتحت المراجعة · blue: دفع وتأكد · green: صعد (الكمساري مسح التذكرة)
const SEAT_STATE = { held: 'unpaid', pending_review: 'review', confirmed: 'paid' };

function tripBoard(companyId, tripId) {
  booking.expireHolds();
  const d = db.get();
  const t = d.prepare(`SELECT t.*, v.label AS vehicle, v.kind, v.seat_count, v.plate, v.photo, v.id AS vid, fc.name AS from_city, tc.name AS to_city
    FROM trips t JOIN vehicles v ON v.id = t.vehicle_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    WHERE t.id = ? AND t.company_id = ?`).get(tripId, companyId);
  if (!t) throw notFound('الرحلة غير موجودة');
  const rows = d.prepare(`SELECT tk.id, tk.order_id, tk.seat_no, tk.passenger_name, tk.passenger_phone, tk.id_type, tk.id_number, tk.price, tk.code, tk.boarded_at,
      o.ref, o.status, o.payment_ref, o.receipt_file, o.contact_name, o.contact_phone, o.for_other, o.created_at, o.hold_expires_at,
      u.name AS boarded_by
    FROM tickets tk JOIN orders o ON o.id = tk.order_id LEFT JOIN users u ON u.id = tk.boarded_by
    WHERE tk.trip_id = ? AND tk.status = 'active' ORDER BY tk.seat_no`).all(t.id);
  const departed = t.status === 'scheduled' && (t.depart_at <= sudanNow().dateTime || Boolean(t.departed_at));
  const seats = rows.map((k) => {
    const guardian = k.id_type === 'companion' ? rows.find((x) => x.order_id === k.order_id && x.id_type !== 'companion') : null;
    const state = k.status === 'confirmed' && k.boarded_at ? 'boarded' : SEAT_STATE[k.status];
    return {
      seat: k.seat_no, state, name: k.passenger_name, phone: k.passenger_phone,
      companion: k.id_type === 'companion', guardian: guardian ? `${guardian.passenger_name} (مقعد ${guardian.seat_no})` : '',
      idType: k.id_type === 'companion' ? 'مرافق بدون إثبات' : (ID_LABELS[k.id_type] || ''), idNumber: k.id_number,
      price: k.price, code: k.status === 'confirmed' ? k.code : '', boardedAt: k.boarded_at, boardedBy: k.boarded_by || '',
      orderId: k.order_id, ref: k.ref, orderStatus: k.status, statusText: booking.STATUS_AR[k.status],
      paymentRef: k.payment_ref || '', hasReceipt: Boolean(k.receipt_file), contactName: k.contact_name, contactPhone: k.contact_phone,
      forOther: Boolean(k.for_other), bookedAt: k.created_at, holdExpiresAt: k.status === 'held' ? k.hold_expires_at : null,
      missing: departed && k.status === 'confirmed' && !k.boarded_at,
    };
  });
  const count = (s) => seats.filter((x) => x.state === s).length;
  const lastAlert = d.prepare('SELECT created_at AS at, ack_at AS ackAt FROM trip_alerts WHERE trip_id = ? ORDER BY id DESC LIMIT 1').get(t.id) || null;
  return {
    trip: {
      id: t.id, fromId: t.from_city_id, from: t.from_city, to: t.to_city, departAt: t.depart_at, station: t.station, status: t.status,
      vehicle: t.vehicle, kind: t.kind, plate: t.plate, seatCount: t.seat_count,
      photo: t.photo ? `/api/vehicles/${t.vid}/photo?v=${encodeURIComponent(t.photo.slice(-12))}` : '',
      price: booking.priceFor(t).price, departed,
      durationMin: t.duration_min || 0, amenities: require('./tripinfo').parseAmenities(t.amenities),
      live: require('./journey').liveView(t),
    },
    counts: { free: t.seat_count - seats.length, unpaid: count('unpaid'), review: count('review'), paid: count('paid'), boarded: count('boarded') },
    missing: seats.filter((s) => s.missing).map((s) => s.seat),
    lastAlert,
    seats,
  };
}

// الرحلات اللي اتحركت (آخر 12 ساعة) وفيها ركاب دافعين وما صعدوا
function missingTrips(companyId) {
  const now = Date.now();
  return db.get().prepare(`SELECT t.id, t.depart_at, v.label AS vehicle, v.kind, fc.name AS from_city, tc.name AS to_city,
      (SELECT GROUP_CONCAT(tk.seat_no) FROM tickets tk JOIN orders o ON o.id = tk.order_id
        WHERE tk.trip_id = t.id AND tk.status = 'active' AND o.status = 'confirmed' AND tk.boarded_at IS NULL) AS seats,
      (SELECT MAX(a.created_at) FROM trip_alerts a WHERE a.trip_id = t.id) AS alerted_at
    FROM trips t JOIN vehicles v ON v.id = t.vehicle_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    WHERE t.company_id = ? AND t.status = 'scheduled' AND (t.depart_at <= ? OR t.departed_at IS NOT NULL) AND t.depart_at > ? AND t.arrived_at IS NULL
    ORDER BY t.depart_at DESC`).all(companyId, localDT(now), localDT(now - 12 * 3600000))
    .filter((r) => r.seats)
    .map((r) => ({
      tripId: r.id, departAt: r.depart_at, vehicle: r.vehicle, kind: r.kind, from: r.from_city, to: r.to_city,
      seats: String(r.seats).split(',').map(Number).sort((a, b) => a - b), alertedAt: r.alerted_at || null,
    }));
}

function sendAlert(companyId, userId, tripId, message) {
  const b = tripBoard(companyId, tripId);
  if (!b.trip.departed) throw bad('التنبيه بيتفتح بعد وقت تحرك الرحلة');
  if (!b.missing.length) throw bad('كل الركاب الدافعين صعدوا ✓');
  const recent = db.get().prepare('SELECT 1 FROM trip_alerts WHERE trip_id = ? AND created_at > ?').get(tripId, Date.now() - 60000);
  if (recent) throw conflict('أرسلت تنبيه قبل أقل من دقيقة');
  const msg = typeof message === 'string' ? message.trim().slice(0, 300) : '';
  db.get().prepare('INSERT INTO trip_alerts (trip_id, company_id, seats, message, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(tripId, companyId, b.missing.join(','), msg, userId, Date.now());
  db.audit(userId, 'trip.alert', { tripId, seats: b.missing });
  return { ok: true, seats: b.missing };
}

// للكمساري: تنبيهات الإدارة المفتوحة + الرحلات اللي اتحركت وفيها مقاعد ما صعدت
function inspectorAlerts(companyId) {
  const fromCompany = db.get().prepare(`SELECT a.id, a.trip_id AS tripId, a.seats, a.message, a.created_at AS at, u.name AS byName,
      t.depart_at AS departAt, fc.name AS fromCity, tc.name AS toCity, v.label AS vehicle, v.kind
    FROM trip_alerts a JOIN trips t ON t.id = a.trip_id JOIN vehicles v ON v.id = t.vehicle_id
    JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id LEFT JOIN users u ON u.id = a.created_by
    WHERE a.company_id = ? AND a.ack_at IS NULL AND a.created_at > ? ORDER BY a.id DESC`).all(companyId, Date.now() - 24 * 3600000)
    .map((a) => ({ ...a, seats: a.seats ? a.seats.split(',').map(Number) : [] }));
  return { company: fromCompany, departed: missingTrips(companyId) };
}

function ackAlert(companyId, userId, id) {
  const res = db.get().prepare('UPDATE trip_alerts SET ack_at = ?, ack_by = ? WHERE id = ? AND company_id = ? AND ack_at IS NULL').run(Date.now(), userId, id, companyId);
  if (!res.changes) throw notFound('التنبيه غير موجود');
  return { ok: true };
}

module.exports = {
  listVehicles, createVehicle, updateVehicle, setActive, deleteVehicle, setPhoto, photoFile,
  tripBoard, missingTrips, sendAlert, inspectorAlerts, ackAlert, localDT,
};
