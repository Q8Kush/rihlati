'use strict';
// التحليلات والتقارير: كل الأرقام من بيانات حقيقية في قاعدة البيانات، بدون تقدير أو اختلاق
const fs = require('node:fs');
const path = require('node:path');
const db = require('./db');
const config = require('./config');
const booking = require('./booking');
const commerce = require('./commerce');
const tripinfo = require('./tripinfo');
const { bad, sudanNow, addDays, isValidDate } = require('./util');

const OFF = 2 * 3600; // توقيت السودان بالثواني
const LOCAL_DAY = (col) => `date(${col} / 1000 + ${OFF}, 'unixepoch')`;
const dayStart = (date) => Date.parse(date + 'T00:00:00Z') - OFF * 1000;
const dayEnd = (date) => dayStart(date) + 86400000 - 1;

// فترة التقرير: days أو from/to (تاريخ محلي)
function range(query = {}) {
  const today = sudanNow().date;
  let { from, to } = query;
  if (from || to) {
    if (!isValidDate(from) || !isValidDate(to) || to < from) throw bad('الفترة غير صحيحة');
    if ((Date.parse(to) - Date.parse(from)) / 86400000 > 366) throw bad('أقصى فترة سنة واحدة');
  } else {
    const days = [7, 30, 90].includes(Number(query.days)) ? Number(query.days) : 30;
    to = today; from = addDays(today, -(days - 1));
  }
  const len = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  const prevTo = addDays(from, -1), prevFrom = addDays(from, -len);
  return { from, to, len, prevFrom, prevTo, fromMs: dayStart(from), toMs: dayEnd(to), prevFromMs: dayStart(prevFrom), prevToMs: dayEnd(prevTo) };
}
function days(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
const fill = (dates, rows, key = 'v') => { const m = new Map(rows.map((r) => [r.d, r[key]])); return dates.map((d) => ({ d, v: m.get(d) || 0 })); };
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : (a ? 100 : 0));

// ---------- لوحة الإدارة التنفيذية ----------
function adminOverview(query) {
  booking.expireHolds();
  const r = range(query);
  const d = db.get();
  const confirmedIn = (a, b) => d.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total - family_fee), 0) AS gross FROM orders WHERE status = 'confirmed' AND created_at BETWEEN ? AND ?`).get(a, b);
  const ticketsIn = (a, b) => d.prepare(`SELECT COUNT(*) AS n FROM tickets tk JOIN orders o ON o.id = tk.order_id WHERE o.status = 'confirmed' AND o.created_at BETWEEN ? AND ?`).get(a, b).n;
  const paxIn = (a, b) => d.prepare(`SELECT COUNT(DISTINCT tk.passenger_phone) AS n FROM tickets tk JOIN orders o ON o.id = tk.order_id WHERE o.status = 'confirmed' AND o.created_at BETWEEN ? AND ?`).get(a, b).n;
  const cur = confirmedIn(r.fromMs, r.toMs), prev = confirmedIn(r.prevFromMs, r.prevToMs);
  const rev = commerce.revenue(r.fromMs, r.toMs), prevRev = commerce.revenue(r.prevFromMs, r.prevToMs);
  const pax = paxIn(r.fromMs, r.toMs), prevPax = paxIn(r.prevFromMs, r.prevToMs);
  const dates = days(r.from, r.to);
  const rating = d.prepare('SELECT AVG(rating) AS a, COUNT(*) AS n FROM reviews WHERE hidden = 0').get();
  const now = sudanNow().dateTime;

  const series = {
    bookings: fill(dates, d.prepare(`SELECT ${LOCAL_DAY('created_at')} AS d, COUNT(*) AS v FROM orders WHERE status = 'confirmed' AND created_at BETWEEN ? AND ? GROUP BY d`).all(r.fromMs, r.toMs)),
    revenue: fill(dates, d.prepare(`SELECT ${LOCAL_DAY('created_at')} AS d, -SUM(amount) AS v FROM wallet_tx WHERE amount < 0 AND created_at BETWEEN ? AND ? GROUP BY d`).all(r.fromMs, r.toMs)),
    // مسافر جديد = أول تذكرة مؤكدة لرقمه في هذا اليوم
    newPassengers: fill(dates, d.prepare(`SELECT d, COUNT(*) AS v FROM (
        SELECT tk.passenger_phone, MIN(${LOCAL_DAY('o.created_at')}) AS d FROM tickets tk JOIN orders o ON o.id = tk.order_id
        WHERE o.status = 'confirmed' GROUP BY tk.passenger_phone) WHERE d BETWEEN ? AND ? GROUP BY d`).all(r.from, r.to)),
  };
  const byKind = d.prepare(`SELECT v.kind, COUNT(*) AS n FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id JOIN vehicles v ON v.id = t.vehicle_id
    WHERE o.status = 'confirmed' AND o.created_at BETWEEN ? AND ? GROUP BY v.kind`).all(r.fromMs, r.toMs);

  const recent = d.prepare(`SELECT o.ref, o.status, o.total, o.created_at AS at, o.contact_name AS name, c.name AS company, fc.name AS fromCity, tc.name AS toCity, t.depart_at AS departAt,
      (SELECT COUNT(*) FROM tickets WHERE order_id = o.id) AS seats
    FROM orders o JOIN trips t ON t.id = o.trip_id JOIN companies c ON c.id = t.company_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    ORDER BY o.id DESC LIMIT 8`).all().map((x) => ({ ...x, statusText: booking.STATUS_AR[x.status] }));

  // أفضل الخطوط والشركات في الفترة، مع ترتيبها في الفترة السابقة (عشان الأسهم ↑↓)
  const rank = (sql, a, b) => d.prepare(sql).all(a, b);
  const routeSql = `SELECT t.from_city_id || '-' || t.to_city_id AS k, fc.name AS fromCity, tc.name AS toCity, COUNT(tk.id) AS tickets, COALESCE(SUM(tk.price), 0) AS sales
    FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    WHERE o.status = 'confirmed' AND o.created_at BETWEEN ? AND ? GROUP BY k ORDER BY tickets DESC, sales DESC LIMIT 6`;
  const coSql = `SELECT c.id AS k, c.name, COUNT(tk.id) AS tickets, COALESCE(SUM(tk.price), 0) AS sales,
      (SELECT ROUND(AVG(rv.rating), 1) FROM reviews rv WHERE rv.company_id = c.id AND rv.hidden = 0) AS rating
    FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id JOIN companies c ON c.id = t.company_id
    WHERE o.status = 'confirmed' AND o.created_at BETWEEN ? AND ? GROUP BY c.id ORDER BY tickets DESC, sales DESC LIMIT 6`;
  const withRank = (now, before) => { const pr = new Map(before.map((x, i) => [String(x.k), { i: i + 1, tickets: x.tickets }])); return now.map((x, i) => { const p = pr.get(String(x.k)); return { ...x, rank: i + 1, prevRank: p ? p.i : null, delta: pct(x.tickets, p ? p.tickets : 0) }; }); };
  let topRoutes = [], topCompanies = [];
  try {
    topRoutes = withRank(rank(routeSql, r.fromMs, r.toMs), rank(routeSql, r.prevFromMs, r.prevToMs));
    topCompanies = withRank(rank(coSql, r.fromMs, r.toMs), rank(coSql, r.prevFromMs, r.prevToMs));
  } catch (e) { console.error('ranking', e.message); }

  const live = liveTrips();
  const missingTotal = live.filter((t) => t.departed && t.missing > 0).length;
  return {
    range: { from: r.from, to: r.to, len: r.len },
    kpis: {
      passengers: { value: pax, delta: pct(pax, prevPax), total: d.prepare("SELECT COUNT(DISTINCT tk.passenger_phone) AS n FROM tickets tk JOIN orders o ON o.id = tk.order_id WHERE o.status = 'confirmed'").get().n },
      companies: { value: d.prepare('SELECT COUNT(*) AS n FROM companies WHERE active = 1').get().n, verified: d.prepare('SELECT COUNT(*) AS n FROM companies WHERE active = 1 AND verified_until > ?').get(Date.now()).n },
      trips: { value: d.prepare("SELECT COUNT(*) AS n FROM trips WHERE depart_date BETWEEN ? AND ? AND status = 'scheduled'").get(r.from, r.to).n, upcoming: d.prepare("SELECT COUNT(*) AS n FROM trips WHERE status = 'scheduled' AND depart_at > ?").get(now).n },
      bookings: { value: cur.n, delta: pct(cur.n, prev.n), tickets: ticketsIn(r.fromMs, r.toMs) },
      revenue: { value: rev.net, delta: pct(rev.net, prevRev.net) },
      ticketSales: { value: cur.gross },
      activeTrips: { value: live.filter((t) => t.running).length, delayed: live.filter((t) => t.opStatus === 'delayed').length },
      pending: { value: d.prepare("SELECT COUNT(*) AS n FROM orders WHERE status IN ('held','pending_review')").get().n, review: d.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending_review'").get().n },
      cancelled: { value: d.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'cancelled' AND created_at BETWEEN ? AND ?").get(r.fromMs, r.toMs).n },
      satisfaction: { value: rating.n ? Math.round(rating.a * 10) / 10 : 0, count: rating.n },
    },
    series,
    byKind: byKind.map((k) => ({ kind: k.kind, label: k.kind === 'train' ? 'قطارات' : 'بصات', n: k.n })),
    recent,
    topRoutes, topCompanies,
    live: live.slice(0, 12),
    alerts: {
      pendingReview: d.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending_review'").get().n,
      pendingTopups: d.prepare("SELECT COUNT(*) AS n FROM topups WHERE status = 'pending'").get().n,
      openSupport: d.prepare("SELECT COUNT(*) AS n FROM support_tickets WHERE status = 'open'").get().n,
      cancelRequests: d.prepare("SELECT COUNT(*) AS n FROM cancel_requests WHERE status IN ('pending','approved')").get().n,
      companiesWithoutPayment: d.prepare("SELECT COUNT(*) AS n FROM companies WHERE active = 1 AND pay_account = ''").get().n,
      cancelledTripsWithBookings: d.prepare(`SELECT COUNT(DISTINCT t.id) AS n FROM trips t JOIN orders o ON o.trip_id = t.id WHERE t.status = 'cancelled' AND o.status IN ('pending_review','confirmed')`).get().n,
      tripsWithMissing: missingTotal,
      // استرداد اتوافق عليه وما اتحوّل للمسافر خلال 48 ساعة
      refundsOverdue: d.prepare("SELECT COUNT(*) AS n FROM cancel_requests WHERE status = 'approved' AND decided_at < ?").get(Date.now() - 48 * 3600000).n,
      // شركات غيّرت الحساب اللي بيستلم فلوس المسافرين آخر 7 أيام (راجعها: ممكن تكون سرقة حساب)
      payoutChanges: d.prepare("SELECT COUNT(DISTINCT u.company_id) AS n FROM audit_log a JOIN users u ON u.id = a.user_id WHERE a.action = 'company.payment' AND a.at > ?").get(Date.now() - 7 * 86400000).n,
      delayed: live.filter((t) => t.opStatus === 'delayed').length,
    },
  };
}

// الرحلات الجارية واليوم: للتشغيل المباشر
function liveTrips(companyId = null) {
  const d = db.get();
  const today = sudanNow().date;
  const now = sudanNow().dateTime;
  const rows = d.prepare(`SELECT t.*, c.name AS company, v.label AS vehicle, v.kind, v.seat_count, fc.name AS from_city, tc.name AS to_city,
      (SELECT COUNT(*) FROM tickets tk JOIN orders o ON o.id = tk.order_id WHERE tk.trip_id = t.id AND tk.status = 'active' AND o.status = 'confirmed') AS confirmed,
      (SELECT COUNT(*) FROM tickets tk JOIN orders o ON o.id = tk.order_id WHERE tk.trip_id = t.id AND tk.status = 'active' AND o.status = 'confirmed' AND tk.boarded_at IS NOT NULL) AS boarded
    FROM trips t JOIN companies c ON c.id = t.company_id JOIN vehicles v ON v.id = t.vehicle_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    WHERE t.status = 'scheduled' ${companyId ? 'AND t.company_id = ?' : ''}
      AND ((t.departed_at IS NOT NULL AND t.arrived_at IS NULL) OR t.depart_date = ?)
    ORDER BY t.depart_at LIMIT 60`).all(...(companyId ? [companyId, today] : [today]));
  return rows.map((t) => {
    const op = tripinfo.opStatus(t);
    const departed = Boolean(t.departed_at) || t.depart_at <= now;
    return {
      id: t.id, company: t.company, from: t.from_city, to: t.to_city, departAt: t.depart_at, arriveAt: tripinfo.arrival(t),
      vehicle: t.vehicle, kind: t.kind, seatCount: t.seat_count, confirmed: t.confirmed, boarded: t.boarded,
      opStatus: op.key, opText: op.text, delayMin: t.delay_min, running: Boolean(t.departed_at) && !t.arrived_at,
      departed, missing: departed && !t.arrived_at ? t.confirmed - t.boarded : 0,
      hasLocation: Boolean(t.loc_at) && Date.now() - t.loc_at < 10 * 60000,
    };
  });
}

// ---------- إدارة الرحلات (كل الشركات) ----------
const TRIP_STATE = (t, now) => {
  if (t.status === 'cancelled') return ['cancelled', 'ملغية'];
  if (t.arrived_at) return ['completed', 'مكتملة'];
  if (t.op_status === 'delayed') return ['delayed', `متأخرة ${t.delay_min} د`];
  if (t.departed_at) return ['active', 'في الطريق'];
  if (t.depart_at <= now) return ['departed', 'فات موعدها'];
  if (t.op_status === 'boarding') return ['boarding', 'الصعود'];
  return ['scheduled', 'مجدولة'];
};
function listTrips(query = {}, companyId = null) {
  const d = db.get();
  const today = sudanNow().date;
  const from = isValidDate(query.from) ? query.from : today;
  const to = isValidDate(query.to) ? query.to : addDays(from, 6);
  if (to < from) throw bad('الفترة غير صحيحة');
  const args = [from, to];
  let where = 't.depart_date BETWEEN ? AND ?';
  if (companyId) { where += ' AND t.company_id = ?'; args.push(companyId); }
  else if (Number(query.company)) { where += ' AND t.company_id = ?'; args.push(Number(query.company)); }
  if (Number(query.fromCity)) { where += ' AND t.from_city_id = ?'; args.push(Number(query.fromCity)); }
  if (Number(query.toCity)) { where += ' AND t.to_city_id = ?'; args.push(Number(query.toCity)); }
  const now = sudanNow().dateTime;
  const rows = d.prepare(`SELECT t.*, c.name AS company, v.label AS vehicle, v.kind, v.seat_count, v.plate, fc.name AS from_city, tc.name AS to_city,
      (SELECT COUNT(*) FROM tickets tk JOIN orders o ON o.id = tk.order_id WHERE tk.trip_id = t.id AND tk.status = 'active' AND o.status = 'confirmed') AS confirmed,
      (SELECT COUNT(*) FROM tickets tk JOIN orders o ON o.id = tk.order_id WHERE tk.trip_id = t.id AND tk.status = 'active' AND o.status IN ('held','pending_review')) AS pending,
      (SELECT COUNT(*) FROM tickets tk WHERE tk.trip_id = t.id AND tk.status = 'active' AND tk.boarded_at IS NOT NULL) AS boarded
    FROM trips t JOIN companies c ON c.id = t.company_id JOIN vehicles v ON v.id = t.vehicle_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    WHERE ${where} ORDER BY t.depart_at LIMIT 500`).all(...args);
  const status = String(query.status || '');
  const list = rows.map((t) => {
    const [key, text] = TRIP_STATE(t, now);
    return {
      id: t.id, companyId: t.company_id, company: t.company, from: t.from_city, to: t.to_city, departAt: t.depart_at, arriveAt: tripinfo.arrival(t),
      durationMin: t.duration_min, vehicle: t.vehicle, kind: t.kind, plate: t.plate, seatCount: t.seat_count, confirmed: t.confirmed, pending: t.pending, boarded: t.boarded,
      price: booking.priceFor(t).price, station: t.station, state: key, stateText: text,
    };
  }).filter((t) => !status || t.state === status);
  const counts = {};
  for (const t of rows) { const [k] = TRIP_STATE(t, now); counts[k] = (counts[k] || 0) + 1; }
  return { from, to, trips: list, counts };
}

// ---------- دليل المسافرين (من الحجوزات — المسافر ما عنده حساب) ----------
function passengers(query = {}) {
  const d = db.get();
  const q = String(query.q || '').trim().slice(0, 40);
  const digits = q.replace(/\D/g, '').replace(/^0+/, '');
  const rows = d.prepare(`SELECT tk.passenger_phone AS phone, MAX(tk.passenger_name) AS name,
      COUNT(DISTINCT o.id) AS orders, COUNT(tk.id) AS tickets,
      SUM(CASE WHEN tk.boarded_at IS NOT NULL THEN 1 ELSE 0 END) AS trips,
      SUM(CASE WHEN o.status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
      MAX(t.depart_at) AS lastTrip, MIN(o.created_at) AS firstAt, COUNT(DISTINCT t.company_id) AS companies
    FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id
    WHERE tk.id_type <> 'companion' AND o.status IN ('confirmed','cancelled','pending_review')
      ${q ? 'AND (tk.passenger_name LIKE ? OR tk.passenger_phone LIKE ?)' : ''}
    GROUP BY tk.passenger_phone ORDER BY MAX(o.created_at) DESC LIMIT 300`).all(...(q ? [`%${q}%`, `%${digits || q}%`] : []));
  return { passengers: rows, total: d.prepare("SELECT COUNT(DISTINCT passenger_phone) AS n FROM tickets WHERE id_type <> 'companion'").get().n };
}
function passengerDetail(phone) {
  const d = db.get();
  const orders = d.prepare(`SELECT DISTINCT o.id, o.ref, o.status, o.total, o.created_at AS at, c.name AS company, fc.name AS fromCity, tc.name AS toCity, t.depart_at AS departAt,
      (SELECT GROUP_CONCAT(seat_no) FROM tickets WHERE order_id = o.id) AS seats
    FROM orders o JOIN tickets tk ON tk.order_id = o.id JOIN trips t ON t.id = o.trip_id JOIN companies c ON c.id = t.company_id
    JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    WHERE tk.passenger_phone = ? OR o.contact_phone = ? ORDER BY o.id DESC LIMIT 100`).all(phone, phone)
    .map((o) => ({ ...o, statusText: booking.STATUS_AR[o.status] }));
  const reviews = d.prepare(`SELECT r.rating, r.comment, r.created_at AS at, c.name AS company FROM reviews r JOIN orders o ON o.id = r.order_id JOIN companies c ON c.id = r.company_id WHERE o.contact_phone = ? ORDER BY r.id DESC`).all(phone);
  const support = d.prepare(`SELECT id, employee, message, status, created_at AS at FROM support_tickets WHERE phone = ? ORDER BY id DESC LIMIT 20`).all(phone);
  return { phone, orders, reviews, support };
}

// ---------- التقارير ----------
function reports(query = {}, companyId = null) {
  const r = range(query);
  const d = db.get();
  const co = companyId ? 'AND t.company_id = ?' : '';
  const a = (...x) => (companyId ? [...x, companyId] : x);
  const dates = days(r.from, r.to);
  const routes = d.prepare(`SELECT fc.name || ' ← ' || tc.name AS route, COUNT(tk.id) AS tickets, COALESCE(SUM(tk.price), 0) AS sales, COUNT(DISTINCT t.id) AS trips
    FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    WHERE o.status = 'confirmed' AND o.created_at BETWEEN ? AND ? ${co} GROUP BY t.from_city_id, t.to_city_id ORDER BY tickets DESC LIMIT 20`).all(...a(r.fromMs, r.toMs));
  const statuses = d.prepare(`SELECT o.status, COUNT(*) AS n FROM orders o JOIN trips t ON t.id = o.trip_id WHERE o.created_at BETWEEN ? AND ? ${co} GROUP BY o.status`).all(...a(r.fromMs, r.toMs));
  const st = Object.fromEntries(statuses.map((x) => [x.status, x.n]));
  const totalOrders = statuses.reduce((s, x) => s + x.n, 0);
  const daily = {
    tickets: fill(dates, d.prepare(`SELECT ${LOCAL_DAY('o.created_at')} AS d, COUNT(tk.id) AS v FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id
      WHERE o.status = 'confirmed' AND o.created_at BETWEEN ? AND ? ${co} GROUP BY d`).all(...a(r.fromMs, r.toMs))),
    sales: fill(dates, d.prepare(`SELECT ${LOCAL_DAY('o.created_at')} AS d, SUM(tk.price) AS v FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id
      WHERE o.status = 'confirmed' AND o.created_at BETWEEN ? AND ? ${co} GROUP BY d`).all(...a(r.fromMs, r.toMs))),
  };
  const ratingDist = d.prepare(`SELECT r.rating, COUNT(*) AS n FROM reviews r ${companyId ? 'WHERE r.company_id = ? AND' : 'WHERE'} r.hidden = 0 GROUP BY r.rating`).all(...(companyId ? [companyId] : []));
  // أداء الشركات (للإدارة) أو البصات (للشركة)
  const perf = companyId
    ? d.prepare(`SELECT v.label AS name, v.kind, v.seat_count AS seats, COUNT(DISTINCT t.id) AS trips,
          (SELECT COUNT(*) FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t2 ON t2.id = tk.trip_id WHERE t2.vehicle_id = v.id AND o.status = 'confirmed' AND t2.depart_date BETWEEN ? AND ?) AS tickets
        FROM vehicles v LEFT JOIN trips t ON t.vehicle_id = v.id AND t.status = 'scheduled' AND t.depart_date BETWEEN ? AND ?
        WHERE v.company_id = ? AND v.deleted = 0 GROUP BY v.id ORDER BY tickets DESC`).all(r.from, r.to, r.from, r.to, companyId)
      .map((x) => ({ ...x, occupancy: x.trips ? Math.round((x.tickets / (x.trips * x.seats)) * 100) : 0 }))
    : d.prepare(`SELECT c.id, c.name, COUNT(DISTINCT t.id) AS trips, COALESCE(SUM(v.seat_count), 0) AS seatsOffered
        FROM companies c LEFT JOIN trips t ON t.company_id = c.id AND t.status = 'scheduled' AND t.depart_date BETWEEN ? AND ? LEFT JOIN vehicles v ON v.id = t.vehicle_id
        GROUP BY c.id ORDER BY c.name`).all(r.from, r.to).map((c) => {
        const tk = d.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(tk.price), 0) AS s FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id
          WHERE t.company_id = ? AND o.status = 'confirmed' AND o.created_at BETWEEN ? AND ?`).get(c.id, r.fromMs, r.toMs);
        const filled = d.prepare(`SELECT COUNT(*) AS n FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id
          WHERE t.company_id = ? AND o.status = 'confirmed' AND t.status = 'scheduled' AND t.depart_date BETWEEN ? AND ?`).get(c.id, r.from, r.to).n;
        const canc = d.prepare(`SELECT COUNT(*) AS n FROM orders o JOIN trips t ON t.id = o.trip_id WHERE t.company_id = ? AND o.status = 'cancelled' AND o.created_at BETWEEN ? AND ?`).get(c.id, r.fromMs, r.toMs).n;
        const rt = tripinfo.rating(c.id);
        return { ...c, tickets: tk.n, sales: tk.s, occupancy: c.seatsOffered ? Math.round((filled / c.seatsOffered) * 100) : 0, cancelled: canc, rating: rt.avg, ratingCount: rt.count };
      });
  return {
    range: { from: r.from, to: r.to, len: r.len },
    totals: {
      orders: totalOrders, confirmed: st.confirmed || 0, cancelled: st.cancelled || 0, rejected: st.rejected || 0, expired: st.expired || 0,
      cancelRate: totalOrders ? Math.round(((st.cancelled || 0) / totalOrders) * 1000) / 10 : 0,
      tickets: daily.tickets.reduce((s, x) => s + x.v, 0), sales: daily.sales.reduce((s, x) => s + x.v, 0),
    },
    daily, routes, perf,
    ratings: [5, 4, 3, 2, 1].map((n) => ({ stars: n, count: (ratingDist.find((x) => x.rating === n) || {}).n || 0 })),
  };
}

// CSV بترميز UTF-8 مع BOM عشان Excel يقرأ العربي
function toCsv(rows, columns) {
  const esc = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; };
  const lines = [columns.map((c) => esc(c[1])).join(','), ...rows.map((r) => columns.map((c) => esc(typeof c[0] === 'function' ? c[0](r) : r[c[0]])).join(','))];
  return '\ufeff' + lines.join('\r\n');
}
function csvResponse(name, body) {
  return { __raw: true, buffer: Buffer.from(body, 'utf8'), headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' } };
}
function exportCsv(type, query, companyId = null) {
  const r = range(query);
  const tag = `${r.from}_${r.to}`;
  if (type === 'routes') {
    const rep = reports(query, companyId);
    return csvResponse(`rihlati-routes-${tag}.csv`, toCsv(rep.routes, [['route', 'المسار'], ['trips', 'الرحلات'], ['tickets', 'التذاكر'], ['sales', 'المبيعات (ج)']]));
  }
  if (type === 'performance') {
    const rep = reports(query, companyId);
    return csvResponse(`rihlati-performance-${tag}.csv`, companyId
      ? toCsv(rep.perf, [['name', 'البص'], ['seats', 'المقاعد'], ['trips', 'الرحلات'], ['tickets', 'التذاكر'], ['occupancy', 'الامتلاء %']])
      : toCsv(rep.perf, [['name', 'الشركة'], ['trips', 'الرحلات'], ['tickets', 'التذاكر'], ['sales', 'المبيعات (ج)'], ['occupancy', 'الامتلاء %'], ['cancelled', 'حجوزات ملغية'], ['rating', 'التقييم'], ['ratingCount', 'عدد التقييمات']]));
  }
  if (type === 'bookings') {
    const rows = db.get().prepare(`SELECT o.ref, o.status, o.total, o.family_fee, o.commission, o.payment_ref, o.contact_name, o.contact_phone, o.created_at,
        c.name AS company, fc.name AS fromCity, tc.name AS toCity, t.depart_at, (SELECT GROUP_CONCAT(seat_no, ' ') FROM tickets WHERE order_id = o.id) AS seats
      FROM orders o JOIN trips t ON t.id = o.trip_id JOIN companies c ON c.id = t.company_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
      WHERE o.created_at BETWEEN ? AND ? ${companyId ? 'AND t.company_id = ?' : ''} ORDER BY o.id`).all(...(companyId ? [r.fromMs, r.toMs, companyId] : [r.fromMs, r.toMs]));
    return csvResponse(`rihlati-bookings-${tag}.csv`, toCsv(rows, [
      ['ref', 'رقم الحجز'], [(x) => booking.STATUS_AR[x.status], 'الحالة'], ['company', 'الشركة'], [(x) => `${x.fromCity} ← ${x.toCity}`, 'المسار'], ['depart_at', 'القيام'],
      ['seats', 'المقاعد'], ['total', 'المبلغ (ج)'], ['family_fee', 'رسوم احجز لأهلك'], ['commission', 'العمولة'], ['payment_ref', 'رقم العملية'],
      ['contact_name', 'صاحب الحجز'], ['contact_phone', 'الجوال'], [(x) => new Date(x.created_at + OFF * 1000).toISOString().slice(0, 16).replace('T', ' '), 'تاريخ الحجز'],
    ]));
  }
  if (type === 'wallet' && !companyId) {
    const rows = db.get().prepare(`SELECT w.*, c.name AS company FROM wallet_tx w JOIN companies c ON c.id = w.company_id WHERE w.created_at BETWEEN ? AND ? ORDER BY w.id`).all(r.fromMs, r.toMs);
    return csvResponse(`rihlati-wallet-${tag}.csv`, toCsv(rows, [['company', 'الشركة'], [(x) => commerce.KIND_AR[x.kind] || x.kind, 'النوع'], ['amount', 'المبلغ (ج)'], ['note', 'البيان'],
      [(x) => new Date(x.created_at + OFF * 1000).toISOString().slice(0, 16).replace('T', ' '), 'التاريخ']]));
  }
  throw bad('نوع تقرير غير معروف');
}

// ---------- سجل العمليات والأمان ----------
const ACTION_AR = {
  'auth.login': 'تسجيل دخول', 'auth.fail': 'محاولة دخول فاشلة', 'auth.password': 'تغيير كلمة المرور',
  'order.confirm': 'تأكيد حجز', 'order.reject': 'رفض إيصال', 'order.cancel': 'إلغاء حجز', 'trip.cancel': 'إلغاء رحلة', 'trip.status': 'تحديث حالة رحلة',
  'trip.info': 'تعديل معلومات رحلة', 'trip.alert': 'تنبيه المضيف', 'company.create': 'إضافة شركة', 'company.profile': 'تعديل ملف الشركة',
  'cancel_request.approve': 'موافقة على إلغاء', 'cancel_request.reject': 'رفض طلب إلغاء', 'cancel_request.refunded': 'تسجيل استرداد',
  'review.hide': 'إخفاء تقييم', 'trip.report': 'بلاغ من الرحلة',
  'company.payment': 'تغيير حساب الاستلام', 'company.brand': 'تعديل هوية التذكرة', 'company.flexi': 'رسوم التذكرة المرنة', 'order.flexi_change': 'تغيير موعد تذكرة مرنة', 'community.hidden': 'إخفاء منشور', 'community.pinned': 'تثبيت منشور', 'community.reply': 'رد رسمي في المجتمع', 'community.comment_hide': 'إخفاء تعليق', 'wallet.adjust': 'تعديل رصيد يدوي', 'topup.approve': 'اعتماد شحن محفظة', 'topup.reject': 'رفض شحن محفظة',
  'system.backup': 'نسخة احتياطية يدوية', 'surcharge.create': 'زيادة أسعار مؤقتة', 'settlement.paid': 'تسوية', 'pricing.update': 'تعديل الأسعار',
  'purchase.sub_1': 'شراء اشتراك', 'purchase.verify_1': 'شراء توثيق شهر', 'purchase.verify_3': 'شراء توثيق 3 أشهر', 'purchase.verify_6': 'شراء توثيق 6 أشهر',
  'purchase.promo_7': 'شراء إبراز أسبوع', 'purchase.promo_30': 'شراء إبراز شهر',
};
const KEY_AR = { from: 'من', to: 'إلى', ip: 'العنوان', approved: 'المعتمد', companyId: 'الشركة', price: 'السعر', until: 'حتى', note: 'السبب', refunds: 'استردادات', tripId: 'الرحلة', status: 'الحالة', delay: 'التأخير', seats: 'المقاعد', id: 'رقم', amount: 'المبلغ', kind: 'النوع', hidden: 'مخفي', durationMin: 'المدة', ref: 'المرجع' };
function prettyDetail(d) {
  if (!d || d[0] !== '{') return d;
  try {
    const o = JSON.parse(d);
    return Object.entries(o).filter(([, v]) => v !== 0 && v !== '' && v !== null).map(([k, v]) => `${KEY_AR[k] || k}: ${k === 'status' ? (tripinfo.OP_AR[v] || v) : Array.isArray(v) ? v.join('، ') : v}`).join(' · ');
  } catch { return d; }
}
function auditLog(query = {}) {
  const where = [];
  const args = [];
  if (query.kind === 'security') where.push("a.action LIKE 'auth.%'");
  if (query.kind === 'fail') where.push("a.action = 'auth.fail'");
  if (query.q) { where.push('(a.action LIKE ? OR a.detail LIKE ? OR u.name LIKE ?)'); const q = `%${String(query.q).slice(0, 40)}%`; args.push(q, q, q); }
  const rows = db.get().prepare(`SELECT a.id, a.at, a.action, a.detail, u.name AS userName, u.role, c.name AS company
    FROM audit_log a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN companies c ON c.id = u.company_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC LIMIT 300`).all(...args);
  const dayAgo = Date.now() - 86400000;
  return {
    entries: rows.map((r) => ({ ...r, actionText: ACTION_AR[r.action] || r.action, detail: prettyDetail(r.detail) })),
    stats: {
      logins24h: db.get().prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'auth.login' AND at > ?").get(dayAgo).n,
      fails24h: db.get().prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'auth.fail' AND at > ?").get(dayAgo).n,
      activeSessions: db.get().prepare('SELECT COUNT(*) AS n FROM sessions WHERE expires_at > ?').get(Date.now()).n,
    },
  };
}

// ---------- حالة النظام ----------
const started = Date.now();
function system() {
  const d = db.get();
  const size = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
  const dir = path.join(config.dataDir, 'backups');
  let backups = [];
  try { backups = fs.readdirSync(dir).filter((f) => f.endsWith('.db')).sort().reverse().map((f) => ({ file: f, size: size(path.join(dir, f)) })); } catch { /* لا يوجد بعد */ }
  const last = require('./backup').lastBackup();
  const count = (t) => d.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
  const dbOk = d.prepare('SELECT 1 AS x').get().x === 1;
  const integrity = d.prepare('PRAGMA quick_check').get();
  return {
    services: [
      { key: 'api', name: 'خادم التطبيق', ok: true, detail: `يعمل منذ ${Math.floor((Date.now() - started) / 60000)} دقيقة · Node ${process.version}` },
      { key: 'db', name: 'قاعدة البيانات', ok: dbOk && Object.values(integrity)[0] === 'ok', detail: `الحجم ${(size(config.dbFile) / 1048576).toFixed(2)} ميغابايت · الفحص: ${Object.values(integrity)[0]}` },
      { key: 'backup', name: 'النسخ الاحتياطي اليومي', ok: !last || last.ok, warn: !backups.length, warnText: 'في الانتظار', detail: backups.length ? `${backups.length} نسخة · آخرها ${backups[0].file}` : 'أول نسخة بعد دقيقة من تشغيل الخادم' },
      { key: 'storage', name: 'ملفات الإيصالات والصور', ok: fs.existsSync(config.receiptsDir), detail: config.dataDir.startsWith('/data') ? 'على قرص Railway الدائم' : 'محلي' },
      { key: 'ai', name: 'الذكاء الاصطناعي للموظفين', ok: true, warn: !(process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY), detail: process.env.GEMINI_API_KEY ? 'متصل بـ Gemini' : process.env.GROQ_API_KEY ? 'متصل بـ Groq' : 'غير متصل — الموظفون يعملون بالقواعد والبيانات الحية فقط' },
      { key: 'sms', name: 'الرسائل النصية وإشعارات الجوال', ok: false, off: true, detail: 'غير مفعّلة — لا يوجد مزود رسائل مربوط' },
    ],
    counts: { companies: count('companies'), trips: count('trips'), orders: count('orders'), tickets: count('tickets'), reviews: count('reviews'), audit: count('audit_log') },
    pending: {
      receipts: d.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending_review'").get().n,
      topups: d.prepare("SELECT COUNT(*) AS n FROM topups WHERE status = 'pending'").get().n,
      support: d.prepare("SELECT COUNT(*) AS n FROM support_tickets WHERE status = 'open'").get().n,
      cancelRequests: d.prepare("SELECT COUNT(*) AS n FROM cancel_requests WHERE status IN ('pending','approved')").get().n,
      reports: d.prepare("SELECT COUNT(*) AS n FROM trip_reports WHERE status = 'open'").get().n,
    },
    backups: backups.slice(0, 7),
    lastBackup: last,
  };
}

// ---------- طلبات الإلغاء والاسترداد لكل الشركات (متابعة فقط) ----------
function allCancelRequests(status = '') {
  const rows = db.get().prepare(`SELECT cr.id, cr.status, cr.reason, cr.refund_amount AS refundAmount, cr.refund_ref AS refundRef, cr.created_at AS at, cr.decided_at AS decidedAt, cr.refunded_at AS refundedAt,
      o.ref, o.total, o.collect, cr.refund_to AS refundTo, cr.initiator, o.contact_name AS name, o.contact_phone AS phone, c.name AS company, fc.name AS fromCity, tc.name AS toCity, t.depart_at AS departAt
    FROM cancel_requests cr JOIN orders o ON o.id = cr.order_id JOIN trips t ON t.id = o.trip_id JOIN companies c ON c.id = cr.company_id
    JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    ${status ? 'WHERE cr.status = ?' : ''} ORDER BY cr.id DESC LIMIT 300`).all(...(status ? [status] : []));
  return rows.map((x) => ({ ...x, statusText: require('./journey').CR_AR[x.status] }));
}

// ---------- لوحة قيادة الشركة ----------
function companyOverview(companyId, query) {
  booking.expireHolds();
  const r = range(query);
  const d = db.get();
  const now = sudanNow().dateTime;
  const q1 = (sql, ...a) => d.prepare(sql).get(...a);
  const sold = (a, b) => q1(`SELECT COUNT(tk.id) AS n, COALESCE(SUM(tk.price), 0) AS s FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id
    WHERE t.company_id = ? AND o.status = 'confirmed' AND o.created_at BETWEEN ? AND ?`, companyId, a, b);
  const cur = sold(r.fromMs, r.toMs), prev = sold(r.prevFromMs, r.prevToMs);
  const offered = q1(`SELECT COALESCE(SUM(v.seat_count), 0) AS s, COUNT(*) AS n FROM trips t JOIN vehicles v ON v.id = t.vehicle_id WHERE t.company_id = ? AND t.status = 'scheduled' AND t.depart_date BETWEEN ? AND ?`, companyId, r.from, r.to);
  const filled = q1(`SELECT COUNT(*) AS n FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id WHERE t.company_id = ? AND o.status = 'confirmed' AND t.status = 'scheduled' AND t.depart_date BETWEEN ? AND ?`, companyId, r.from, r.to).n;
  const fees = q1(`SELECT COALESCE(-SUM(amount), 0) AS s FROM wallet_tx WHERE company_id = ? AND amount < 0 AND created_at BETWEEN ? AND ?`, companyId, r.fromMs, r.toMs).s;
  const rt = tripinfo.rating(companyId);
  const dates = days(r.from, r.to);
  const upcoming = d.prepare(`SELECT t.id, t.depart_at AS departAt, fc.name AS fromCity, tc.name AS toCity, v.label AS vehicle, v.kind, v.seat_count AS seats,
      (SELECT COUNT(*) FROM tickets tk JOIN orders o ON o.id = tk.order_id WHERE tk.trip_id = t.id AND tk.status = 'active' AND o.status = 'confirmed') AS confirmed
    FROM trips t JOIN vehicles v ON v.id = t.vehicle_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    WHERE t.company_id = ? AND t.status = 'scheduled' AND t.depart_at > ? AND t.departed_at IS NULL ORDER BY t.depart_at LIMIT 6`).all(companyId, now);
  return {
    range: { from: r.from, to: r.to, len: r.len },
    kpis: {
      upcomingTrips: q1("SELECT COUNT(*) AS n FROM trips WHERE company_id = ? AND status = 'scheduled' AND depart_at > ? AND departed_at IS NULL", companyId, now).n,
      completedTrips: q1("SELECT COUNT(*) AS n FROM trips WHERE company_id = ? AND status = 'scheduled' AND depart_date BETWEEN ? AND ? AND (arrived_at IS NOT NULL OR depart_at <= ?)", companyId, r.from, r.to, now).n,
      tickets: { value: cur.n, delta: pct(cur.n, prev.n) },
      sales: { value: cur.s, delta: pct(cur.s, prev.s) },
      occupancy: offered.s ? Math.round((filled / offered.s) * 100) : 0,
      upcomingOccupancy: (() => {
        const today = sudanNow().date;
        const off = q1(`SELECT COALESCE(SUM(v.seat_count), 0) AS s FROM trips t JOIN vehicles v ON v.id = t.vehicle_id WHERE t.company_id = ? AND t.status = 'scheduled' AND t.depart_date BETWEEN ? AND ? AND t.depart_at > ?`, companyId, today, addDays(today, 6), now).s;
        const got = q1(`SELECT COUNT(*) AS n FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id WHERE t.company_id = ? AND o.status = 'confirmed' AND t.status = 'scheduled' AND t.depart_date BETWEEN ? AND ? AND t.depart_at > ?`, companyId, today, addDays(today, 6), now).n;
        return off ? Math.round((got / off) * 100) : 0;
      })(),
      fees,
      rating: rt,
      pendingReceipts: q1("SELECT COUNT(*) AS n FROM orders o JOIN trips t ON t.id = o.trip_id WHERE t.company_id = ? AND o.status = 'pending_review'", companyId).n,
      cancelRequests: q1("SELECT COUNT(*) AS n FROM cancel_requests WHERE company_id = ? AND status IN ('pending','approved')", companyId).n,
      openReports: q1("SELECT COUNT(*) AS n FROM trip_reports WHERE company_id = ? AND status = 'open'", companyId).n,
    },
    series: {
      tickets: fill(dates, d.prepare(`SELECT ${LOCAL_DAY('o.created_at')} AS d, COUNT(tk.id) AS v FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id
        WHERE t.company_id = ? AND o.status = 'confirmed' AND o.created_at BETWEEN ? AND ? GROUP BY d`).all(companyId, r.fromMs, r.toMs)),
      sales: fill(dates, d.prepare(`SELECT ${LOCAL_DAY('o.created_at')} AS d, SUM(tk.price) AS v FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id
        WHERE t.company_id = ? AND o.status = 'confirmed' AND o.created_at BETWEEN ? AND ? GROUP BY d`).all(companyId, r.fromMs, r.toMs)),
    },
    upcoming,
    live: liveTrips(companyId),
  };
}

// مسافرو رحلات الشركة (بيانات التشغيل فقط)
function companyPassengers(companyId, query = {}) {
  const q = String(query.q || '').trim().slice(0, 40);
  const today = sudanNow().date;
  const from = isValidDate(query.from) ? query.from : today;
  const to = isValidDate(query.to) ? query.to : addDays(from, 7);
  const rows = db.get().prepare(`SELECT tk.id, tk.seat_no AS seat, tk.passenger_name AS name, tk.passenger_phone AS phone, tk.id_type AS idType, tk.boarded_at AS boardedAt,
      o.ref, o.status, t.id AS tripId, t.depart_at AS departAt, fc.name AS fromCity, tc.name AS toCity, v.label AS vehicle, v.kind
    FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id JOIN vehicles v ON v.id = t.vehicle_id
    JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    WHERE t.company_id = ? AND tk.status = 'active' AND o.status IN ('confirmed','pending_review') AND t.depart_date BETWEEN ? AND ?
      ${q ? 'AND (tk.passenger_name LIKE ? OR tk.passenger_phone LIKE ? OR o.ref LIKE ?)' : ''}
    ORDER BY t.depart_at, tk.seat_no LIMIT 500`).all(companyId, from, to, ...(q ? [`%${q}%`, `%${q.replace(/\D/g, '').replace(/^0+/, '') || q}%`, `%${q.toUpperCase()}%`] : []));
  return { from, to, passengers: rows.map((x) => ({ ...x, companion: x.idType === 'companion', statusText: booking.STATUS_AR[x.status] })) };
}

module.exports = { LOCAL_DAY, dayStart, dayEnd, days, fill, pct, toCsv, range, adminOverview, liveTrips, listTrips, passengers, passengerDetail, reports, exportCsv, auditLog, system, allCancelRequests, companyOverview, companyPassengers };
