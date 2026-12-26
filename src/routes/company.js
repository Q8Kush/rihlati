'use strict';
const db = require('../db');
const auth = require('../auth');
const booking = require('../booking');
const commerce = require('../commerce');
const fleet = require('../fleet');
const journey = require('../journey');
const tripinfo = require('../tripinfo');
const extras = require('../extras');
const { ID_LABELS, bad, notFound, conflict, HttpError, str, int, phone, isValidDate, isValidDateTime, sudanNow, addDays } = require('../util');

const CO = { role: 'company' };

function ownTrip(user, id) {
  const t = db.get().prepare('SELECT * FROM trips WHERE id = ? AND company_id = ?').get(id, user.company_id);
  if (!t) throw notFound('الرحلة غير موجودة');
  return t;
}

module.exports = function register(r) {
  r.get('/api/company/summary', CO, ({ user, query }) => {
    booking.expireHolds();
    const day = query.day || sudanNow().date;
    if (!isValidDate(day)) throw bad('التاريخ غير صحيح');
    const d = db.get();
    const trips = d.prepare(`SELECT t.id, t.seat_count FROM (SELECT t.id, v.seat_count FROM trips t JOIN vehicles v ON v.id = t.vehicle_id
      WHERE t.company_id = ? AND t.depart_date = ? AND t.status = 'scheduled') t`).all(user.company_id, day);
    const seats = trips.reduce((a, t) => a + t.seat_count, 0);
    const sold = d.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(tk.price), 0) AS gross FROM tickets tk
      JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id
      WHERE t.company_id = ? AND t.depart_date = ? AND o.status = 'confirmed' AND tk.status = 'active'`).get(user.company_id, day);
    return { day, trips: trips.length, seats, sold: sold.n, gross: sold.gross, fill: seats ? Math.round((sold.n / seats) * 100) : 0 };
  });

  // ---------- البصات والقطارات ----------
  r.get('/api/company/vehicles', CO, ({ user }) => ({ vehicles: fleet.listVehicles(user.company_id) }));
  r.post('/api/company/vehicles', CO, ({ user, body }) => fleet.createVehicle(user.company_id, body));
  r.put('/api/company/vehicles/:id', CO, ({ user, params, body }) => fleet.updateVehicle(user.company_id, int(params.id, 'البص', { min: 1 }), body));
  r.patch('/api/company/vehicles/:id', CO, ({ user, params, body }) => fleet.setActive(user.company_id, int(params.id, 'البص', { min: 1 }), Boolean(body.active)));
  r.delete('/api/company/vehicles/:id', CO, ({ user, params }) => fleet.deleteVehicle(user.company_id, int(params.id, 'البص', { min: 1 })));
  r.post('/api/company/vehicles/:id/photo', { role: 'company', raw: true }, ({ user, params, body, req }) => {
    auth.rateLimit('vphoto:' + user.id, 40, 60 * 60000);
    const type = String(req.headers['content-type'] || '').split(';')[0].trim();
    return fleet.setPhoto(user.company_id, int(params.id, 'البص', { min: 1 }), body, type);
  });

  // ---------- الرحلات ----------
  r.get('/api/company/trips', CO, ({ user, query }) => {
    booking.expireHolds();
    const past = query.view === 'past';
    const today = sudanNow().date;
    const from = query.from || (past ? addDays(today, -14) : addDays(today, -1));
    const to = query.to || (past ? today : addDays(today, 90));
    if (!isValidDate(from) || !isValidDate(to) || to < from) throw bad('الفترة غير صحيحة');
    const rows = db.get().prepare(`
      SELECT t.*, v.label AS vehicle, v.kind, v.seat_count, v.plate, fc.name AS from_city, tc.name AS to_city,
        (SELECT COUNT(*) FROM tickets tk JOIN orders o ON o.id = tk.order_id WHERE tk.trip_id = t.id AND tk.status = 'active' AND o.status = 'confirmed') AS confirmed,
        (SELECT COUNT(*) FROM tickets tk JOIN orders o ON o.id = tk.order_id WHERE tk.trip_id = t.id AND tk.status = 'active' AND o.status IN ('held','pending_review')) AS pending,
        (SELECT COUNT(*) FROM tickets tk WHERE tk.trip_id = t.id AND tk.boarded_at IS NOT NULL) AS boarded
      FROM trips t JOIN vehicles v ON v.id = t.vehicle_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
      WHERE t.company_id = ? AND t.depart_date BETWEEN ? AND ? ORDER BY t.depart_at`).all(user.company_id, from, to);
    const nowDT = sudanNow().dateTime;
    // القادمة: نخفي اللي اتحركت قبل أكتر من 12 ساعة. السابقة: اللي اتحركت فعلاً، الأحدث أولاً
    const list = past
      ? rows.filter((t) => t.depart_at <= nowDT).reverse()
      : rows.filter((t) => t.depart_at > fleet.localDT(Date.now() - 12 * 3600000));
    return {
      from, to, view: past ? 'past' : 'upcoming', now: nowDT,
      trips: list.map((t) => {
        const { price, surcharge } = booking.priceFor(t);
        return {
          id: t.id, fromId: t.from_city_id, toId: t.to_city_id, from: t.from_city, to: t.to_city, departAt: t.depart_at, station: t.station, status: t.status,
          departed: t.depart_at <= nowDT || Boolean(t.departed_at), plate: t.plate,
          vehicle: t.vehicle, kind: t.kind, seatCount: t.seat_count, basePrice: t.base_price, price,
          surcharge: surcharge ? surcharge.percent : 0, confirmed: t.confirmed, pending: t.pending, boarded: t.boarded,
        };
      }),
    };
  });

  r.post('/api/company/trips', CO, ({ user, body }) => {
    const vehicleId = int(body.vehicleId, 'البص', { min: 1 });
    const fromId = int(body.fromCityId, 'من', { min: 1 });
    const toId = int(body.toCityId, 'إلى', { min: 1 });
    if (fromId === toId) throw bad('اختار مدينتين مختلفتين');
    const departAt = body.departAt;
    if (!isValidDateTime(departAt)) throw bad('وقت القيام غير صحيح');
    const basePrice = int(body.basePrice, 'السعر', { min: 100, max: 100000000 });
    const station = typeof body.station === 'string' ? body.station.trim().slice(0, 80) : '';
    const repeatDays = body.repeatDays === undefined ? 0 : int(body.repeatDays, 'التكرار', { min: 0, max: 30 });
    const durationMin = body.durationMin === undefined || body.durationMin === '' ? 0 : int(body.durationMin, 'مدة الرحلة', { min: 0, max: 72 * 60 });
    const amenities = tripinfo.cleanAmenities(body.amenities);
    const d = db.get();
    const v = d.prepare('SELECT * FROM vehicles WHERE id = ? AND company_id = ? AND active = 1 AND deleted = 0').get(vehicleId, user.company_id);
    if (!v) throw notFound('البص غير موجود أو موقوف');
    const cityOk = d.prepare('SELECT COUNT(*) AS n FROM cities WHERE id IN (?, ?) AND active = 1').get(fromId, toId).n === 2;
    if (!cityOk) throw bad('المدينة غير موجودة');
    if (departAt <= sudanNow().dateTime) throw bad('وقت القيام لازم يكون في المستقبل');
    if (departAt.slice(0, 10) > addDays(sudanNow().date, 90)) throw bad('أقصى مدة للجدولة 90 يوماً');
    return db.tx((tx) => {
      const ins = tx.prepare(`INSERT INTO trips (company_id, vehicle_id, from_city_id, to_city_id, depart_at, depart_date, base_price, station, created_at, duration_min, amenities)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      const clash = tx.prepare("SELECT 1 FROM trips WHERE vehicle_id = ? AND depart_date = ? AND status = 'scheduled'");
      const created = [];
      const skipped = [];
      for (let i = 0; i <= repeatDays; i++) {
        const date = addDays(departAt.slice(0, 10), i);
        if (clash.get(vehicleId, date)) { skipped.push(date); continue; }
        const at = date + departAt.slice(10);
        created.push(Number(ins.run(user.company_id, vehicleId, fromId, toId, at, date, basePrice, station, Date.now(), durationMin, amenities).lastInsertRowid));
      }
      if (!created.length) throw conflict('البص عنده رحلة في نفس اليوم');
      return { created, skipped };
    });
  });

  // تعديل معلومات الرحلة (المدة، الخدمات، المحطة) — السعر والوقت ثابتين بعد النشر
  r.put('/api/company/trips/:id/info', CO, ({ user, params, body }) => {
    const t = ownTrip(user, int(params.id, 'الرحلة', { min: 1 }));
    const durationMin = body.durationMin === undefined || body.durationMin === '' ? 0 : int(body.durationMin, 'مدة الرحلة', { min: 0, max: 72 * 60 });
    const station = typeof body.station === 'string' ? body.station.trim().slice(0, 80) : t.station;
    db.get().prepare('UPDATE trips SET duration_min = ?, amenities = ?, station = ? WHERE id = ?').run(durationMin, tripinfo.cleanAmenities(body.amenities), station, t.id);
    db.audit(user.id, 'trip.info', { id: t.id, durationMin });
    return { ok: true };
  });
  r.post('/api/company/trips/:id/status', CO, ({ user, params, body }) => journey.setStatus(user.company_id, user.id, int(params.id, 'الرحلة', { min: 1 }), body));
  r.get('/api/company/amenities', CO, () => ({ amenities: Object.entries(tripinfo.AMENITIES).map(([key, label]) => ({ key, label })) }));

  // ---------- لوحة القيادة والتقارير ----------
  const analytics = require('../analytics');
  r.get('/api/company/overview', CO, ({ user, query }) => analytics.companyOverview(user.company_id, query));
  r.get('/api/company/reports', CO, ({ user, query }) => analytics.reports(query, user.company_id));
  r.get('/api/company/export/:type', CO, ({ user, params, query }) => analytics.exportCsv(params.type, query, user.company_id));
  r.get('/api/company/passengers', CO, ({ user, query }) => analytics.companyPassengers(user.company_id, query));
  r.get('/api/company/incidents', CO, ({ user, query }) => ({ reports: journey.listReports(user.company_id, { status: ['open', 'closed'].includes(query.status) ? query.status : '', tripId: Number(query.trip) || null }) }));
  r.post('/api/company/incidents/:id/close', CO, ({ user, params, body }) => journey.closeReport(user.company_id, user.id, int(params.id, 'البلاغ', { min: 1 }), body.reply));

  // ملف الشركة: نبذة وسياسات الأمتعة والإلغاء (تظهر للمسافر قبل الحجز)
  r.get('/api/company/profile', CO, ({ user }) => {
    const c = db.get().prepare('SELECT name, about, baggage_policy, cancel_policy FROM companies WHERE id = ?').get(user.company_id);
    const fx = db.get().prepare('SELECT flexi_fee FROM companies WHERE id = ?').get(user.company_id).flexi_fee;
    return { name: c.name, about: c.about, baggage: c.baggage_policy, cancel: c.cancel_policy, rating: tripinfo.rating(user.company_id), brand: extras.brandFor(user.company_id), palette: extras.PALETTE, flexiFee: fx };
  });
  // هوية التذكرة: لون الشركة ووقت الحضور قبل القيام، والشعار
  r.put('/api/company/brand', CO, ({ user, body }) => {
    const b = extras.setBrand(user.company_id, { color: body.color, checkinMin: body.checkinMin });
    db.audit(user.id, 'company.brand', '');
    return { brand: b };
  });
  r.post('/api/company/logo', { role: 'company', raw: true }, ({ user, body, req }) => {
    auth.rateLimit('logo:' + user.id, 20, 60 * 60000);
    const type = String(req.headers['content-type'] || '').split(';')[0].trim();
    return { brand: extras.setLogo(user.company_id, body, type) };
  });
  r.delete('/api/company/logo', CO, ({ user }) => ({ brand: extras.removeLogo(user.company_id) }));

  // قائمة الوجبات والمشروبات اللي يطلبها المسافر مع التذكرة
  r.get('/api/company/menu', CO, ({ user }) => ({ items: extras.listMenu(user.company_id, { all: true }), categories: extras.CATEGORIES }));
  r.post('/api/company/menu', CO, ({ user, body }) => extras.createItem(user.company_id, body));
  r.put('/api/company/menu/:id', CO, ({ user, params, body }) => extras.updateItem(user.company_id, int(params.id, 'الصنف', { min: 1 }), body));
  r.delete('/api/company/menu/:id', CO, ({ user, params }) => extras.deleteItem(user.company_id, int(params.id, 'الصنف', { min: 1 })));
  r.put('/api/company/profile', CO, ({ user, body }) => {
    const t = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    db.get().prepare('UPDATE companies SET about = ?, baggage_policy = ?, cancel_policy = ? WHERE id = ?')
      .run(t(body.about, 400), t(body.baggage, 600), t(body.cancel, 800), user.company_id);
    db.audit(user.id, 'company.profile', '');
    return { ok: true };
  });

  // التقييمات
  r.get('/api/company/reviews', CO, ({ user }) => ({ rating: tripinfo.rating(user.company_id), reviews: journey.listReviews(user.company_id, { limit: 100 }) }));
  r.post('/api/company/reviews/:id/reply', CO, ({ user, params, body }) => journey.replyReview(user.company_id, int(params.id, 'التقييم', { min: 1 }), body.reply));

  // طلبات الإلغاء والاسترداد
  r.get('/api/company/cancel-requests', CO, ({ user, query }) => ({ requests: journey.listCancelRequests(user.company_id, ['pending', 'approved', 'refunded', 'rejected'].includes(query.status) ? query.status : '') }));
  r.post('/api/company/cancel-requests/:id/decide', CO, ({ user, params, body }) => journey.decideCancel(user.company_id, user.id, int(params.id, 'الطلب', { min: 1 }), body));
  r.post('/api/company/cancel-requests/:id/refunded', CO, ({ user, params, body }) => journey.markRefunded(user.company_id, user.id, int(params.id, 'الطلب', { min: 1 }), body));

  r.post('/api/company/trips/:id/cancel', CO, ({ user, params }) => {
    const t = ownTrip(user, int(params.id, 'الرحلة', { min: 1 }));
    if (t.status === 'cancelled') return { ok: true, refunds: 0 };
    if (t.departed_at) throw conflict('الرحلة اتحركت فعلاً — ما ينفع تلغيها', 'departed');
    let refunds = 0;
    db.tx((d) => {
      d.prepare("UPDATE trips SET status = 'cancelled' WHERE id = ?").run(t.id);
      const why = 'ألغت الشركة الرحلة';
      // غير المدفوعة: تُلغى فوراً
      for (const o of d.prepare("SELECT id FROM orders WHERE trip_id = ? AND status = 'held'").all(t.id)) {
        d.prepare("UPDATE orders SET status = 'cancelled', reject_reason = ? WHERE id = ?").run(why, o.id);
        d.prepare("UPDATE tickets SET status = 'void' WHERE order_id = ?").run(o.id);
      }
      // المدفوعة (مؤكدة أو إيصالها تحت المراجعة): تُلغى، تُرجع العمولة للمحفظة،
      // ويُفتح لكل مسافر سجل استرداد كامل «موافق عليه» لازم الشركة تسجل فيه رقم التحويل
      for (const o of d.prepare("SELECT * FROM orders WHERE trip_id = ? AND status IN ('confirmed','pending_review')").all(t.id)) {
        if (o.status === 'confirmed') commerce.refundOrder(d, o, t.company_id, user.id);
        d.prepare("UPDATE orders SET status = 'cancelled', reject_reason = ? WHERE id = ?").run(why, o.id);
        d.prepare("UPDATE tickets SET status = 'void' WHERE order_id = ?").run(o.id);
        const full = o.total; // الرحلة اتلغت من الشركة: المسافر يسترد كل اللي دفعه (حتى رسوم احجز لأهلك)
        const ex = d.prepare('SELECT id FROM cancel_requests WHERE order_id = ?').get(o.id);
        if (ex) d.prepare("UPDATE cancel_requests SET status = 'approved', refund_amount = ?, note = ?, initiator = 'company', decided_at = ?, decided_by = ? WHERE id = ? AND status = 'pending'").run(full, why, Date.now(), user.id, ex.id);
        else d.prepare("INSERT INTO cancel_requests (order_id, company_id, reason, refund_to, status, refund_amount, note, initiator, created_at, decided_at, decided_by) VALUES (?, ?, ?, ?, 'approved', ?, ?, 'company', ?, ?, ?)")
          .run(o.id, t.company_id, why, `${o.contact_name} — ${o.contact_phone}`, full, 'استرداد كامل لأن الشركة ألغت الرحلة', Date.now(), Date.now(), user.id);
        refunds++;
      }
      db.audit(user.id, 'trip.cancel', { tripId: t.id, refunds });
    });
    return { ok: true, refunds };
  });

  r.get('/api/company/trips/:id/board', CO, ({ user, params }) => fleet.tripBoard(user.company_id, int(params.id, 'الرحلة', { min: 1 })));
  r.post('/api/company/trips/:id/alert', CO, ({ user, params, body }) => {
    auth.rateLimit('alert:' + user.id, 30, 60 * 60000);
    return fleet.sendAlert(user.company_id, user.id, int(params.id, 'الرحلة', { min: 1 }), body.message);
  });
  r.get('/api/company/alerts', CO, ({ user }) => ({
    missing: fleet.missingTrips(user.company_id),
    cancelPending: db.get().prepare("SELECT COUNT(*) AS n FROM cancel_requests WHERE company_id = ? AND status IN ('pending','approved')").get(user.company_id).n,
    openIncidents: db.get().prepare("SELECT COUNT(*) AS n FROM trip_reports WHERE company_id = ? AND status = 'open'").get(user.company_id).n,
    openLost: require('../features').openLostCount(user.company_id),
  }));

  // نقاط الركوب والنزول
  const feat = require('../features');
  r.get('/api/company/points', CO, ({ user }) => ({ points: feat.listPoints(user.company_id, { all: true }) }));
  r.post('/api/company/points', CO, ({ user, body }) => feat.createPoint(user.company_id, body));
  r.put('/api/company/points/:id', CO, ({ user, params, body }) => feat.updatePoint(user.company_id, int(params.id, 'النقطة', { min: 1 }), body));
  r.delete('/api/company/points/:id', CO, ({ user, params }) => feat.deletePoint(user.company_id, int(params.id, 'النقطة', { min: 1 })));
  // المفقودات
  r.get('/api/company/lost', CO, ({ user, query }) => ({ items: feat.listLost(user.company_id, query.status || ''), statuses: feat.LOST_STATUS }));
  r.put('/api/company/lost/:id', CO, ({ user, params, body }) => feat.updateLost(user.company_id, int(params.id, 'البلاغ', { min: 1 }), body));
  // شارة «نخبة زول سيوبر»: الشروط ووين وصلت الشركة
  r.get('/api/company/elite', CO, ({ user }) => ({ stats: feat.eliteStats(user.company_id), rules: feat.ELITE }));
  // رسوم التذكرة المرنة لكل مقعد (0 = غير متاحة)
  r.put('/api/company/flexi', CO, ({ user, body }) => {
    const fee = int(body.fee, 'رسوم التذكرة المرنة', { min: 0, max: 1000000 });
    db.get().prepare('UPDATE companies SET flexi_fee = ? WHERE id = ?').run(fee, user.company_id);
    db.audit(user.id, 'company.flexi', String(fee));
    return { fee };
  });

  r.get('/api/company/trips/:id/passengers', CO, ({ user, params }) => {
    const t = ownTrip(user, int(params.id, 'الرحلة', { min: 1 }));
    const rows = db.get().prepare(`SELECT tk.seat_no, tk.passenger_name, tk.passenger_phone, tk.id_type, tk.id_number, tk.boarded_at, o.status
      FROM tickets tk JOIN orders o ON o.id = tk.order_id
      WHERE tk.trip_id = ? AND tk.status = 'active' ORDER BY tk.seat_no`).all(t.id);
    return {
      passengers: rows.map((p) => ({
        seatNo: p.seat_no, name: p.passenger_name, phone: p.passenger_phone, idType: ID_LABELS[p.id_type] || '', idNumber: p.id_number,
        status: p.status, statusText: booking.STATUS_AR[p.status], boarded: Boolean(p.boarded_at),
      })),
    };
  });

  // ---------- الزيادات والتخفيضات المؤقتة ----------
  r.get('/api/company/surcharges', CO, ({ user }) => ({
    surcharges: db.get().prepare('SELECT id, label, percent, starts_on AS startsOn, ends_on AS endsOn FROM surcharges WHERE company_id = ? AND ends_on >= ? ORDER BY starts_on')
      .all(user.company_id, sudanNow().date),
  }));

  r.post('/api/company/surcharges', CO, ({ user, body }) => {
    const label = str(body.label, 'اسم الزيادة', { min: 2, max: 60 });
    const percent = int(body.percent, 'النسبة', { min: -50, max: 100 });
    if (percent === 0) throw bad('النسبة لا يمكن أن تكون صفراً');
    if (!isValidDate(body.startsOn) || !isValidDate(body.endsOn)) throw bad('التاريخ غير صحيح');
    if (body.endsOn < body.startsOn) throw bad('تاريخ النهاية قبل البداية');
    if (body.endsOn < sudanNow().date) throw bad('الفترة انتهت فعلاً');
    const res = db.get().prepare('INSERT INTO surcharges (company_id, label, percent, starts_on, ends_on) VALUES (?, ?, ?, ?, ?)')
      .run(user.company_id, label, percent, body.startsOn, body.endsOn);
    db.audit(user.id, 'surcharge.create', { label, percent });
    return { id: Number(res.lastInsertRowid) };
  });

  r.delete('/api/company/surcharges/:id', CO, ({ user, params }) => {
    const res = db.get().prepare('DELETE FROM surcharges WHERE id = ? AND company_id = ?').run(int(params.id, 'الزيادة', { min: 1 }), user.company_id);
    if (!res.changes) throw notFound();
    return { ok: true };
  });

  // ---------- المشرفون ----------
  r.get('/api/company/inspectors', CO, ({ user }) => ({
    inspectors: db.get().prepare("SELECT id, name, phone, active FROM users WHERE company_id = ? AND role = 'inspector' ORDER BY active DESC, name")
      .all(user.company_id).map((u) => ({ ...u, active: Boolean(u.active) })),
  }));

  r.post('/api/company/inspectors', CO, ({ user, body }) => {
    const name = str(body.name, 'اسم المشرف', { min: 2, max: 80 });
    const p = phone(body.phone, 'هاتف المشرف');
    const hash = auth.hashPassword(String(body.password || ''));
    if (db.get().prepare('SELECT 1 FROM users WHERE phone = ?').get(p)) throw conflict('الرقم مسجل لحساب آخر');
    const res = db.get().prepare("INSERT INTO users (role, name, phone, password_hash, company_id, created_at) VALUES ('inspector', ?, ?, ?, ?, ?)")
      .run(name, p, hash, user.company_id, Date.now());
    return { id: Number(res.lastInsertRowid) };
  });

  r.patch('/api/company/inspectors/:id', CO, ({ user, params, body }) => {
    const id = int(params.id, 'المشرف', { min: 1 });
    const res = db.get().prepare("UPDATE users SET active = ? WHERE id = ? AND company_id = ? AND role = 'inspector'").run(body.active ? 1 : 0, id, user.company_id);
    if (!res.changes) throw notFound('المشرف غير موجود');
    if (!body.active) db.get().prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    return { ok: true };
  });

  // ---------- حساب الاستلام ----------
  r.get('/api/company/payment', CO, ({ user }) => booking.paymentInfo(user.company_id));
  r.put('/api/company/payment', CO, ({ user, body, ip }) => {
    // تغيير الحساب اللي بيستلم فلوس المسافرين حساس: يحتاج كلمة المرور الحالية حتى لو الجلسة مسروقة
    auth.rateLimit('payacct:' + user.id, 6, 60 * 60000);
    const row = db.get().prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
    if (!auth.verifyPassword(String(body.password || ''), row.password_hash)) throw new HttpError(403, 'اكتب كلمة المرور الحالية لتأكيد تغيير حساب الاستلام', 'password_required');
    const before = db.get().prepare('SELECT pay_bank, pay_account FROM companies WHERE id = ?').get(user.company_id);
    const bank = str(body.bank, 'اسم البنك', { min: 2, max: 60 });
    const account = str(body.account, 'رقم الحساب', { min: 3, max: 40 });
    const holder = str(body.holder, 'اسم صاحب الحساب', { min: 2, max: 80 });
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 200) : '';
    db.get().prepare('UPDATE companies SET pay_bank = ?, pay_account = ?, pay_holder = ?, pay_note = ? WHERE id = ?')
      .run(bank, account, holder, note, user.company_id);
    const mask = (a) => (a ? `${String(a).slice(0, 2)}•••${String(a).slice(-3)}` : '—');
    if (before.pay_account !== account || before.pay_bank !== bank) {
      db.audit(user.id, 'company.payment', { from: `${before.pay_bank || '—'} ${mask(before.pay_account)}`, to: `${bank} ${mask(account)}`, ip });
    }
    return booking.paymentInfo(user.company_id);
  });

  // ---------- الحجوزات ومراجعة الإيصالات ----------
  r.get('/api/company/orders', CO, ({ user, query }) => ({
    orders: booking.listOrders({
      companyId: user.company_id, status: query.status || '', q: query.q || '',
      tripId: query.trip ? int(query.trip, 'الرحلة', { min: 1 }) : null,
    }),
    pending: db.get().prepare(`SELECT COUNT(*) AS n FROM orders o JOIN trips t ON t.id = o.trip_id
      WHERE t.company_id = ? AND o.status = 'pending_review'`).get(user.company_id).n,
  }));
  r.get('/api/company/orders/:id/receipt', CO, ({ user, params }) => booking.receiptFile(int(params.id, 'الحجز', { min: 1 }), user.company_id));
  r.post('/api/company/orders/:id/confirm', CO, ({ user, params }) => booking.confirmOrder(int(params.id, 'الحجز', { min: 1 }), user.id, user.company_id));
  r.post('/api/company/orders/:id/reject', CO, ({ user, params, body }) =>
    booking.rejectOrder(int(params.id, 'الحجز', { min: 1 }), user.id, str(body.reason, 'سبب الرفض', { min: 3, max: 200 }), user.company_id));
  r.post('/api/company/orders/:id/cancel', CO, ({ user, params, body }) =>
    booking.cancelOrder(int(params.id, 'الحجز', { min: 1 }), user.id, str(body.reason, 'سبب الإلغاء', { min: 3, max: 200 }), user.company_id));

  // مستحقاتي من زول سيوبر (حجوزات «احجز لأهلك» اللي دفعها المسافر لحسابنا)
  r.get('/api/company/payouts', CO, ({ user }) => { const p = require('../payouts'); return { statement: p.statement(user.company_id), history: p.history(user.company_id) }; });

  // ---------- المحفظة والاشتراكات ----------
  r.get('/api/company/wallet', CO, ({ user }) => {
    const p = commerce.pricing();
    return {
      status: commerce.companyStatus(user.company_id),
      products: Object.entries(commerce.PRODUCTS).map(([key, v]) => ({ key, kind: v.kind, label: v.label, days: v.days, price: p[v.priceKey] })),
      familyFee: commerce.familyFeePerTicket(p),
      familyFeeSar: p.family_fee_sar,
      minTopup: p.min_topup,
      account: commerce.rihlatiAccount(),
      tx: db.get().prepare('SELECT id, amount, kind, note, created_at AS at FROM wallet_tx WHERE company_id = ? ORDER BY id DESC LIMIT 60')
        .all(user.company_id).map((t) => ({ ...t, kindText: commerce.KIND_AR[t.kind] })),
      topups: db.get().prepare('SELECT id, amount, payment_ref AS paymentRef, status, reject_reason AS rejectReason, created_at AS at FROM topups WHERE company_id = ? ORDER BY id DESC LIMIT 20')
        .all(user.company_id),
    };
  });

  r.post('/api/company/wallet/topup', { role: 'company', raw: true }, ({ user, body, req, query }) => {
    auth.rateLimit('topup:' + user.id, 20, 60 * 60000);
    const type = String(req.headers['content-type'] || '').split(';')[0].trim();
    return commerce.requestTopup(user.company_id, user.id, { amount: Number(query.amount), txn: query.txn, buf: body, type });
  });

  r.get('/api/company/topups/:id/receipt', CO, ({ user, params }) => commerce.topupReceipt(int(params.id, 'الطلب', { min: 1 }), user.company_id));

  r.post('/api/company/purchase', CO, ({ user, body }) => commerce.purchase(user.company_id, String(body.product || ''), user.id));

  r.get('/api/company/settlements', CO, ({ user }) => ({
    settlements: db.get().prepare('SELECT day, gross, commission, net, paid_at AS paidAt, note FROM settlements WHERE company_id = ? ORDER BY day DESC LIMIT 60')
      .all(user.company_id),
  }));
};
