'use strict';
const db = require('../db');
const auth = require('../auth');
const booking = require('../booking');
const config = require('../config');
const assistant = require('../assistant');
const journey = require('../journey');
const { bad, str, int, phone, loginId, idDoc, isValidDate, sudanNow, addDays, HttpError } = require('../util');

module.exports = function register(r) {
  // فحص الصحة: يتأكد أن قاعدة البيانات تقرأ فعلاً (للمراقبة من Railway)
  r.get('/api/health', () => {
    const ok = db.get().prepare('SELECT 1 AS x').get().x === 1;
    return { ok, time: sudanNow().dateTime, backup: require('../backup').lastBackup() };
  });

  r.get('/api/cities', () => ({
    cities: db.get().prepare('SELECT id, name FROM cities WHERE active = 1 ORDER BY id').all(),
    today: sudanNow().date,
  }));

  r.get('/api/trips', ({ query }) => {
    const from = int(query.from, 'من', { min: 1 });
    const to = int(query.to, 'إلى', { min: 1 });
    if (from === to) throw bad('اختار مدينتين مختلفتين');
    const date = query.date;
    if (!isValidDate(date)) throw bad('التاريخ غير صحيح');
    const today = sudanNow().date;
    if (date < today || date > addDays(today, 60)) throw bad('اختار تاريخاً خلال الشهرين القادمين');
    const trips = booking.searchTrips(from, to, date);
    // ما في رحلة مباشرة؟ نقترح رحلات متصلة بانتظار آمن
    return { trips, connections: trips.some((t) => t.bookable && t.seatsLeft) ? [] : journey.connections(from, to, date) };
  });

  // أقل سعر لكل يوم على المسار (أسبوعين) — يظهر تحت أيام البحث
  r.get('/api/route-prices', ({ query }) => {
    const from = int(query.from, 'من', { min: 1 });
    const to = int(query.to, 'إلى', { min: 1 });
    const now = sudanNow();
    // السعر الفعلي (بعد الزيادة المؤقتة لو في) للرحلات المفتوحة للحجز فقط
    const rows = db.get().prepare(`SELECT t.id FROM trips t JOIN companies c ON c.id = t.company_id
      WHERE t.from_city_id = ? AND t.to_city_id = ? AND t.status = 'scheduled' AND c.active = 1 AND t.depart_at > ? AND t.departed_at IS NULL AND t.depart_date <= ?`)
      .all(from, to, now.dateTime, addDays(now.date, 14));
    const min = new Map();
    for (const r of rows) {
      const t = booking.getTrip(r.id);
      if (!booking.isBookable(t)) continue;
      const p = booking.priceFor(t).price;
      if (!min.has(t.depart_date) || p < min.get(t.depart_date)) min.set(t.depart_date, p);
    }
    return { days: [...min].sort((a, b) => a[0].localeCompare(b[0])).map(([date, minPrice]) => ({ date, minPrice })) };
  });

  r.get('/api/companies/:id/logo', ({ params }) => require('../extras').logoFile(int(params.id, 'الشركة', { min: 1 })));
  // الشركات اللي عندها رحلات على المسار خلال أسبوعين (لاختيار «الحافلة» في البحث)
  r.get('/api/route-companies', ({ query }) => {
    const from = int(query.from, 'من', { min: 1 });
    const to = int(query.to, 'إلى', { min: 1 });
    const now = sudanNow();
    const rows = db.get().prepare(`SELECT t.id FROM trips t JOIN companies c ON c.id = t.company_id
      WHERE t.from_city_id = ? AND t.to_city_id = ? AND t.status = 'scheduled' AND c.active = 1 AND t.depart_at > ? AND t.departed_at IS NULL AND t.depart_date <= ?`)
      .all(from, to, now.dateTime, addDays(now.date, 14));
    const byCo = new Map();
    for (const r of rows) {
      const t = booking.getTrip(r.id);
      if (!booking.isBookable(t)) continue;
      const p = booking.priceFor(t).price;
      const c = byCo.get(t.company_id) || { id: t.company_id, name: t.company_name, color: require('../extras').colorOf(t.brand_color), minPrice: p, trips: 0 };
      c.minPrice = Math.min(c.minPrice, p); c.trips += 1;
      byCo.set(t.company_id, c);
    }
    return { companies: [...byCo.values()].sort((a, b) => a.minPrice - b.minPrice || a.name.localeCompare(b.name)).slice(0, 30) };
  });

  // ---------- مجتمع زول سيوبر ----------
  const community = require('../community');
  r.get('/api/community', ({ query, ip }) => {
    auth.rateLimit('cfeed:' + ip, 120, 10 * 60000);
    return community.feed({ sort: query.sort === 'top' ? 'top' : 'new', kind: query.kind || '', before: query.before, device: query.d || '' });
  });
  r.post('/api/community', ({ body, ip }) => {
    auth.rateLimit('cpost:' + ip, 5, 60 * 60000);
    auth.rateLimit('cpost-d:' + String(body.device || '').slice(0, 64), 4, 60 * 60000);
    return community.createPost(body);
  });
  r.post('/api/community/:id/like', ({ params, body, ip }) => {
    auth.rateLimit('clike:' + ip, 60, 10 * 60000);
    return community.toggleLike(int(params.id, 'المنشور', { min: 1 }), body.device);
  });
  r.get('/api/community/:id/comments', ({ params, ip }) => {
    auth.rateLimit('cfeed:' + ip, 120, 10 * 60000);
    return community.listComments(int(params.id, 'المنشور', { min: 1 }));
  });
  r.post('/api/community/:id/comments', ({ params, body, ip }) => {
    auth.rateLimit('ccomment:' + ip, 15, 60 * 60000);
    return community.addComment(int(params.id, 'المنشور', { min: 1 }), body);
  });

  r.get('/api/vehicles/:id/photo', ({ params }) => require('../fleet').photoFile(int(params.id, 'البص', { min: 1 })));
  r.get('/api/trips/:id', ({ params }) => ({ trip: journey.tripDetails(int(params.id, 'الرحلة', { min: 1 })) }));
  r.get('/api/track/:token', ({ params, ip }) => {
    auth.rateLimit('track:' + ip, 120, 10 * 60000);
    return journey.trackByToken(params.token);
  });

  r.post('/api/orders', ({ body, ip }) => {
    auth.rateLimit('order:' + ip, 20, 10 * 60000);
    const tripId = int(body.tripId, 'الرحلة', { min: 1 });
    const contactName = str(body.contactName, 'اسم صاحب الحجز', { min: 2, max: 80 });
    const contactPhone = phone(body.contactPhone, 'رقم صاحب الحجز');
    if (!Array.isArray(body.passengers) || body.passengers.length < 1) throw bad('اختار مقعداً واحداً على الأقل');
    if (body.passengers.length > config.maxSeatsPerOrder) throw bad(`أقصى عدد في الحجز الواحد ${config.maxSeatsPerOrder} مقاعد`);
    const passengers = body.passengers.map((p, i) => {
      const base = {
        seatNo: int(p && p.seatNo, `مقعد الراكب ${i + 1}`, { min: 1, max: 600 }),
        name: str(p && p.name, `اسم الراكب ${i + 1}`, { min: 2, max: 80 }),
        gender: p && (p.gender === 'f' || p.gender === 'm') ? p.gender : '',
      };
      if (p && p.companion === true) return { ...base, companion: true };
      return { ...base, phone: phone(p && p.phone, `رقم الراكب ${i + 1}`), ...idDoc(p && p.idType, p && p.idNumber, `للراكب ${i + 1}`) };
    });
    // المرافقون (أطفال أو كبار سن بدون إثبات) يأخذون رقم وإثبات أول راكب مسؤول في الحجز
    const guardian = passengers.find((p) => !p.companion);
    if (!guardian) throw bad('لازم راكب واحد على الأقل بإثبات شخصية يكون مسؤولاً عن المرافقين');
    for (const p of passengers) {
      if (p.companion) { p.phone = guardian.phone; p.idType = 'companion'; p.idNumber = guardian.idNumber; }
    }
    const idemKey = typeof body.idempotencyKey === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(body.idempotencyKey) ? body.idempotencyKey : null;
    return booking.createOrder({ tripId, passengers, contactName, contactPhone, forOther: Boolean(body.forOther), idemKey, items: body.items,
      flexi: body.flexi === true, boardPointId: body.boardPointId, dropPointId: body.dropPointId });
  });

  // التذكرة المرنة: الرحلات المتاحة للتغيير، ثم التغيير (مرة واحدة)
  const feat = require('../features');
  r.get('/api/orders/:ref/change-options', ({ params, query, ip }) => {
    auth.rateLimit('flexi:' + ip, 60, 10 * 60000);
    const o = journey.passengerOrder(params.ref, owner(query));
    return feat.changeOptions(booking, o);
  });
  r.post('/api/orders/:ref/change', ({ params, query, body, ip }) => {
    auth.rateLimit('flexichg:' + ip, 10, 60 * 60000);
    const o = journey.passengerOrder(params.ref, owner(query, body));
    return feat.changeTrip(booking, o, int(body.tripId, 'الرحلة', { min: 1 }), (detail) => db.audit(null, 'order.flexi_change', detail));
  });
  // بلاغ غرض مفقود
  r.post('/api/orders/:ref/lost', ({ params, query, body, ip }) => {
    auth.rateLimit('lost:' + ip, 6, 60 * 60000);
    const o = journey.passengerOrder(params.ref, owner(query, body));
    return feat.reportLost(booking, o, body);
  });

  r.post('/api/orders/:ref/receipt', { raw: true }, ({ params, body, req, ip, query }) => {
    auth.rateLimit('receipt:' + ip, 30, 10 * 60000);
    const type = String(req.headers['content-type'] || '').split(';')[0].trim();
    if (!body.length) throw bad('ارفع صورة الإيصال');
    return booking.attachReceipt(String(params.ref).toUpperCase(), body, type, query.txn);
  });

  // حجوزاتي: حالة كل الحجوزات المحفوظة على الجهاز دفعة واحدة (رقم الحجز + الجوال)
  r.post('/api/orders/lookup', ({ body, ip }) => {
    auth.rateLimit('mylookup:' + ip, 40, 10 * 60000);
    const items = Array.isArray(body.items) ? body.items.slice(0, 30) : [];
    booking.expireHolds();
    const d = db.get();
    const out = [];
    for (const it of items) {
      let ph;
      try { ph = phone(it && it.phone, 'الجوال'); } catch { continue; }
      const o = d.prepare(`SELECT o.id, o.ref, o.status, o.total, o.contact_phone, t.depart_at, t.status AS trip_status, t.arrived_at, t.op_status, t.delay_min, t.departed_at,
          c.name AS company, fc.name AS from_city, tc.name AS to_city, (SELECT COUNT(*) FROM tickets WHERE order_id = o.id) AS seats
        FROM orders o JOIN trips t ON t.id = o.trip_id JOIN companies c ON c.id = t.company_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
        WHERE o.ref = ?`).get(String(it.ref || '').toUpperCase().slice(0, 20));
      if (!o) continue;
      const owns = o.contact_phone === ph || d.prepare('SELECT 1 FROM tickets WHERE order_id = ? AND passenger_phone = ?').get(o.id, ph);
      if (!owns) continue;
      out.push({
        ref: o.ref, status: o.status, opStatus: o.trip_status === 'cancelled' ? 'cancelled' : o.op_status, statusText: booking.STATUS_AR[o.status], total: o.total, seats: o.seats, company: o.company,
        from: o.from_city, to: o.to_city, departAt: o.depart_at, tripCancelled: o.trip_status === 'cancelled', arrived: Boolean(o.arrived_at),
        opText: require('../tripinfo').opStatus({ status: o.trip_status, op_status: o.op_status, delay_min: o.delay_min, departed_at: o.departed_at }).text,
      });
    }
    return { orders: out };
  });

  // مسارات شائعة للصفحة الرئيسية: الأكثر حجزاً، مع أقرب رحلة وأقل سعر (بيانات حقيقية)
  r.get('/api/popular', () => {
    const now = sudanNow().dateTime;
    const d = db.get();
    const rows = d.prepare(`SELECT t.from_city_id AS fromId, t.to_city_id AS toId, fc.name AS fromName, tc.name AS toName,
        MIN(t.base_price) AS minPrice, MIN(t.depart_at) AS next, COUNT(DISTINCT t.id) AS trips,
        (SELECT COUNT(*) FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t2 ON t2.id = tk.trip_id
          WHERE t2.from_city_id = t.from_city_id AND t2.to_city_id = t.to_city_id AND o.status = 'confirmed' AND o.created_at > ?) AS booked
      FROM trips t JOIN companies c ON c.id = t.company_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
      WHERE t.status = 'scheduled' AND c.active = 1 AND t.depart_at > ? AND t.departed_at IS NULL AND t.depart_date <= ?
      GROUP BY t.from_city_id, t.to_city_id ORDER BY booked DESC, trips DESC LIMIT 6`).all(Date.now() - 60 * 86400000, now, addDays(sudanNow().date, 14));
    return { routes: rows };
  });

  // إضافات التذكرة: الحالة والتتبع، التقييم، وطلب الإلغاء (برقم الحجز + الجوال)
  const owner = (query, body = {}) => phone(body.phone || query.p, 'رقم الجوال');
  r.get('/api/orders/:ref/extras', ({ params, query, ip }) => {
    auth.rateLimit('lookup:' + ip, 60, 10 * 60000);
    return journey.orderExtras(params.ref, owner(query));
  });
  r.post('/api/orders/:ref/review', ({ params, query, body, ip }) => {
    auth.rateLimit('review:' + ip, 10, 60 * 60000);
    return journey.addReview(params.ref, owner(query, body), body);
  });
  // تغيير المقعد من التذكرة
  r.get('/api/orders/:ref/seats', ({ params, query, ip }) => {
    auth.rateLimit('seatmap:' + ip, 60, 10 * 60000);
    return booking.seatMap(journey.passengerOrder(params.ref, owner(query)));
  });
  r.post('/api/orders/:ref/seat', ({ params, query, body, ip }) => {
    auth.rateLimit('seatchg:' + ip, 20, 60 * 60000);
    const o = journey.passengerOrder(params.ref, owner(query, body));
    return booking.changeSeat(o, int(body.ticketId, 'التذكرة', { min: 1 }), int(body.seat, 'المقعد', { min: 1 }));
  });
  r.post('/api/orders/:ref/cancel-request', ({ params, query, body, ip }) => {
    auth.rateLimit('cancelreq:' + ip, 10, 60 * 60000);
    return journey.requestCancel(params.ref, owner(query, body), body);
  });

  r.get('/api/orders/:ref', ({ params, query, ip }) => {
    auth.rateLimit('lookup:' + ip, 60, 10 * 60000);
    const p = phone(query.phone || '', 'رقم الهاتف');
    return { order: booking.orderForPassenger(String(params.ref).toUpperCase(), p) };
  });

  // ---------- الموظفون الإلكترونيون ----------
  r.post('/api/assistant', async ({ body, ip, user }) => {
    auth.rateLimit('assistant:' + ip, 60, 5 * 60000);
    const message = str(body.message, 'الرسالة', { min: 1, max: 800 });
    const context = body.context && typeof body.context === 'object' && !Array.isArray(body.context) ? body.context : {};
    const audience = user && user.role === 'company' ? 'company' : 'passenger';
    return assistant.reply({ message, context, audience });
  });

  r.post('/api/assistant/handoff', ({ body, ip, user }) => {
    auth.rateLimit('handoff:' + ip, 10, 60 * 60000);
    const name = str(body.name, 'الاسم', { min: 2, max: 80 });
    const p = phone(body.phone, 'رقم الجوال');
    const message = str(body.message, 'الموضوع', { min: 3, max: 1000 });
    const transcript = typeof body.transcript === 'string' ? body.transcript.slice(0, 6000) : '';
    const employee = Object.prototype.hasOwnProperty.call(assistant.EMPLOYEES, body.employee) && !assistant.EMPLOYEES[body.employee].exec ? body.employee : 'sara';
    const audience = user && user.role === 'company' ? 'company' : 'passenger';
    const id = assistant.createTicket({ employee, name: user && user.company_name ? `${name} — ${user.company_name}` : name, phone: p, message, transcript, audience });
    return { id };
  });

  // ---------- الدخول للموظفين ----------
  r.post('/api/auth/login', (ctx) => {
    const p = loginId(ctx.body.phone);
    auth.rateLimit('login-ip:' + ctx.ip, 30, 15 * 60000);
    auth.rateLimit('login-phone:' + p, 8, 15 * 60000);
    const user = auth.login(p, String(ctx.body.password || ''));
    if (!user) {
      // محاولة دخول فاشلة: تُسجَّل بمعرف مخفي جزئياً لمتابعة الأمان
      db.audit(null, 'auth.fail', `${String(p).slice(0, 3)}•••${String(p).slice(-3)} · ${ctx.ip}`);
      throw new HttpError(401, 'رقم الهاتف أو كلمة المرور غير صحيحة', 'bad_credentials');
    }
    if (user.company_id) {
      const c = db.get().prepare('SELECT active FROM companies WHERE id = ?').get(user.company_id);
      if (!c || !c.active) throw new HttpError(403, 'حساب الشركة موقوف، تواصل مع إدارة زول سيوبر', 'company_inactive');
    }
    const s = auth.createSession(user.id, user.role);
    ctx.setCookie = auth.sessionCookie(s.token, s.expires);
    db.audit(user.id, 'auth.login', ctx.ip);
    return { user: { id: user.id, role: user.role, name: user.name } };
  });

  r.post('/api/auth/logout', (ctx) => {
    auth.destroySession(ctx.cookies.rh_session);
    ctx.setCookie = auth.clearCookie();
    return { ok: true };
  });

  // تغيير كلمة المرور لأي حساب موظف. يخرج كل الأجهزة الأخرى.
  r.post('/api/auth/password', (ctx) => {
    if (!ctx.user) throw new HttpError(401, 'سجّل الدخول أولاً', 'unauthenticated');
    auth.rateLimit('pw:' + ctx.user.id, 10, 15 * 60000);
    const row = db.get().prepare('SELECT password_hash FROM users WHERE id = ?').get(ctx.user.id);
    if (!auth.verifyPassword(String(ctx.body.current || ''), row.password_hash)) {
      throw new HttpError(400, 'كلمة المرور الحالية غير صحيحة', 'bad_current');
    }
    const next = String(ctx.body.next || '');
    if (next.length < 10) throw new HttpError(400, 'كلمة المرور الجديدة يجب أن تكون 10 أحرف على الأقل', 'weak_password');
    if (next === String(ctx.body.current)) throw new HttpError(400, 'اختار كلمة مرور مختلفة عن الحالية', 'same_password');
    const hash = auth.hashPassword(next);
    db.tx((d) => {
      d.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, ctx.user.id);
      auth.destroyOtherSessions(ctx.user.id, ctx.cookies.rh_session);
    });
    db.audit(ctx.user.id, 'auth.password', ctx.ip);
    return { ok: true };
  });

  r.get('/api/auth/me', ({ user }) => ({
    user: user ? { id: user.id, role: user.role, name: user.name, company: user.company_name || null } : null,
  }));
};
