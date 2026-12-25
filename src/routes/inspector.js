'use strict';
const db = require('../db');
const auth = require('../auth');
const fleet = require('../fleet');
const journey = require('../journey');
const tripinfo = require('../tripinfo');
const { bad, notFound, int, sudanNow, addDays, ID_TYPES } = require('../util');

const idLabel = (t) => ID_TYPES[t] || '';

const INS = { role: 'inspector' };

module.exports = function register(r) {
  // رحلات الشركة من أمس حتى بعد غد (رحلات الليل قد تمتد ليومين)
  r.get('/api/inspector/trips', INS, ({ user }) => {
    const today = sudanNow().date;
    const rows = db.get().prepare(`
      SELECT t.id, t.depart_at, t.depart_date, t.station, t.status, t.op_status, t.delay_min, t.departed_at, t.arrived_at, t.duration_min, v.label AS vehicle, v.kind, v.seat_count, fc.name AS from_city, tc.name AS to_city,
        (SELECT COUNT(*) FROM tickets tk JOIN orders o ON o.id = tk.order_id WHERE tk.trip_id = t.id AND tk.status = 'active' AND o.status = 'confirmed') AS confirmed,
        (SELECT COUNT(*) FROM tickets tk WHERE tk.trip_id = t.id AND tk.boarded_at IS NOT NULL) AS boarded
      FROM trips t JOIN vehicles v ON v.id = t.vehicle_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
      WHERE t.company_id = ? AND t.status = 'scheduled' AND t.depart_date BETWEEN ? AND ?
      ORDER BY t.depart_at`).all(user.company_id, addDays(today, -2), addDays(today, 7));
    return {
      today,
      trips: rows.map((t) => ({
        id: t.id, departAt: t.depart_at, station: t.station, vehicle: t.vehicle, kind: t.kind, seatCount: t.seat_count,
        from: t.from_city, to: t.to_city, confirmed: t.confirmed, boarded: t.boarded,
        date: t.depart_date, opStatus: t.op_status, opText: tripinfo.opStatus(t).text, delayMin: t.delay_min,
        departed: Boolean(t.departed_at), arrived: Boolean(t.arrived_at), arriveAt: tripinfo.arrival(t),
      })),
    };
  });

  // قائمة الركاب تُحمّل كاملة للجهاز ليعمل التحقق بدون إنترنت
  r.get('/api/inspector/trips/:id/manifest', INS, ({ user, params }) => {
    const id = int(params.id, 'الرحلة', { min: 1 });
    const t = db.get().prepare(`SELECT t.*, v.label AS vehicle, v.kind, v.seat_count, fc.name AS from_city, tc.name AS to_city
      FROM trips t JOIN vehicles v ON v.id = t.vehicle_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
      WHERE t.id = ? AND t.company_id = ?`).get(id, user.company_id);
    if (!t) throw notFound('الرحلة غير موجودة');
    const tickets = db.get().prepare(`SELECT tk.id, tk.order_id, o.ref, o.board_point, o.drop_point, tk.seat_no, tk.passenger_name, tk.id_type, tk.id_number, tk.code, tk.qr_token, tk.boarded_at
      FROM tickets tk JOIN orders o ON o.id = tk.order_id
      WHERE tk.trip_id = ? AND tk.status = 'active' AND o.status = 'confirmed' ORDER BY tk.seat_no`).all(t.id);
    // طلبات الوجبات والمشروبات: تظهر عند أول مقعد في كل حجز
    const ex = require('../extras');
    const itemsByOrder = new Map();
    for (const k of tickets) if (!itemsByOrder.has(k.order_id)) itemsByOrder.set(k.order_id, { seat: k.seat_no, text: ex.itemsText(ex.orderItems(k.order_id)) });
    return {
      trip: { id: t.id, from: t.from_city, to: t.to_city, departAt: t.depart_at, vehicle: t.vehicle, kind: t.kind, seatCount: t.seat_count, status: t.status, live: journey.liveView(t) },
      downloadedAt: Date.now(),
      tickets: tickets.map((k) => {
        const g = k.id_type === 'companion'
          ? tickets.find((x) => x.order_id === k.order_id && x.id_type !== 'companion')
          : null;
        return {
          id: k.id, seat: k.seat_no, name: k.passenger_name,
          companion: k.id_type === 'companion',
          guardian: g ? `${g.passenger_name} (مقعد ${g.seat_no})` : '',
          idType: g ? idLabel(g.id_type) : idLabel(k.id_type), idNumber: k.id_number,
          code: k.code, qr: k.qr_token, boardedAt: k.boarded_at, ref: k.ref,
          items: itemsByOrder.get(k.order_id).seat === k.seat_no ? itemsByOrder.get(k.order_id).text : '',
          boardPoint: k.board_point || '', dropPoint: k.drop_point || '',
        };
      }),
    };
  });

  // حالة الرحلة والموقع من جوال المضيف
  r.post('/api/inspector/trips/:id/status', INS, ({ user, params, body }) => journey.setStatus(user.company_id, user.id, int(params.id, 'الرحلة', { min: 1 }), body));
  r.post('/api/inspector/trips/:id/location', INS, ({ user, params, body }) => {
    auth.rateLimit('loc:' + user.id, 240, 60 * 60000);
    return journey.pushLocation(user.company_id, int(params.id, 'الرحلة', { min: 1 }), body);
  });
  r.get('/api/inspector/trips/:id/live', INS, ({ user, params }) => {
    const t = db.get().prepare('SELECT * FROM trips WHERE id = ? AND company_id = ?').get(int(params.id, 'الرحلة', { min: 1 }), user.company_id);
    if (!t) throw notFound('الرحلة غير موجودة');
    return journey.liveView(t);
  });

  // بلاغات الرحلة
  // المضيف يسجّل غرض لقاه في البص
  r.post('/api/inspector/trips/:id/found', INS, ({ user, params, body }) => {
    auth.rateLimit('found:' + user.id, 30, 60 * 60000);
    const t = db.get().prepare('SELECT * FROM trips WHERE id = ? AND company_id = ?').get(int(params.id, 'الرحلة', { min: 1 }), user.company_id);
    if (!t) throw notFound('الرحلة غير موجودة');
    return require('../features').hostFound(t, user.id, body);
  });
  r.post('/api/inspector/trips/:id/report', INS, ({ user, params, body }) => {
    auth.rateLimit('report:' + user.id, 30, 60 * 60000);
    return journey.addReport(user.company_id, user.id, int(params.id, 'الرحلة', { min: 1 }), body);
  });
  r.get('/api/inspector/trips/:id/reports', INS, ({ user, params }) => ({ reports: journey.listReports(user.company_id, { tripId: int(params.id, 'الرحلة', { min: 1 }) }) }));

  // التنبيهات: تنبيهات الإدارة + الرحلات اللي اتحركت وفيها ركاب دافعين ما صعدوا
  r.get('/api/inspector/alerts', INS, ({ user }) => fleet.inspectorAlerts(user.company_id));
  r.post('/api/inspector/alerts/:id/ack', INS, ({ user, params }) => fleet.ackAlert(user.company_id, user.id, int(params.id, 'التنبيه', { min: 1 })));

  // مزامنة الصعود: الجهاز يرسل ما سجله (حتى لو كان بدون إنترنت وقتها)
  r.post('/api/inspector/board', INS, ({ user, body }) => {
    const tripId = int(body.tripId, 'الرحلة', { min: 1 });
    if (!Array.isArray(body.items) || body.items.length > 600) throw bad('بيانات غير صالحة');
    const trip = db.get().prepare('SELECT id FROM trips WHERE id = ? AND company_id = ?').get(tripId, user.company_id);
    if (!trip) throw notFound('الرحلة غير موجودة');
    const now = Date.now();
    return db.tx((d) => {
      const find = d.prepare(`SELECT tk.id, tk.boarded_at, tk.boarded_by FROM tickets tk JOIN orders o ON o.id = tk.order_id
        WHERE tk.id = ? AND tk.trip_id = ? AND tk.status = 'active' AND o.status = 'confirmed'`);
      const up = d.prepare('UPDATE tickets SET boarded_at = ?, boarded_by = ? WHERE id = ? AND boarded_at IS NULL');
      const results = body.items.map((it) => {
        const ticketId = Number(it && it.ticketId);
        const k = Number.isInteger(ticketId) ? find.get(ticketId, tripId) : null;
        if (!k) return { ticketId, ok: false, reason: 'invalid' };
        if (k.boarded_at) return { ticketId, ok: k.boarded_by === user.id, reason: 'already', boardedAt: k.boarded_at };
        // نقبل وقت الجهاز إن كان منطقياً (آخر 48 ساعة)، وإلا وقت الخادم
        const at = Number(it.at);
        const when = Number.isFinite(at) && at <= now && at > now - 48 * 3600000 ? at : now;
        up.run(when, user.id, k.id);
        return { ticketId, ok: true, boardedAt: when };
      });
      return { results };
    });
  });
};
