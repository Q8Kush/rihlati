'use strict';
const db = require('../db');
const auth = require('../auth');
const booking = require('../booking');
const commerce = require('../commerce');
const config = require('../config');
const { bad, notFound, conflict, str, int, phone, isValidDate, sudanNow } = require('../util');

const ADMIN = { role: 'admin' };

// حساب مستحقات كل شركة ليوم سفر محدد
function settlementRows(day) {
  const rows = db.get().prepare(`
    SELECT c.id AS company_id, c.name, c.commission_pct,
           COALESCE(SUM(tk.price), 0) AS gross, COUNT(tk.id) AS tickets
    FROM companies c
    LEFT JOIN trips t ON t.company_id = c.id AND t.depart_date = ?
    LEFT JOIN orders o ON o.trip_id = t.id AND o.status = 'confirmed'
    LEFT JOIN tickets tk ON tk.order_id = o.id AND tk.status = 'active'
    GROUP BY c.id ORDER BY c.name`).all(day);
  const paid = db.get().prepare('SELECT * FROM settlements WHERE day = ?').all(day);
  // (قديم) العمولة المخصومة من المحفظة لحجوزات يوم سفر — قبل إلغاء العمولة
  const ledgerRows = db.get().prepare(`SELECT t.company_id, COALESCE(-SUM(w.amount), 0) AS c FROM wallet_tx w
    JOIN orders o ON o.id = w.ref_id AND w.kind = 'commission' JOIN trips t ON t.id = o.trip_id
    WHERE t.depart_date = ? AND o.status = 'confirmed' GROUP BY t.company_id`).all(day);
  const ledgerMap = new Map(ledgerRows.map((x) => [x.company_id, x.c]));
  const paidMap = new Map(paid.map((p) => [p.company_id, p]));
  return rows.map((r) => {
    const commission = Math.round((r.gross * r.commission_pct) / 100);
    const p = paidMap.get(r.company_id);
    return {
      companyId: r.company_id, company: r.name, commissionPct: r.commission_pct, tickets: r.tickets,
      gross: r.gross, commission, net: r.gross - commission, ledgerCommission: ledgerMap.get(r.company_id) || 0,
      paid: p ? { at: p.paid_at, net: p.net, note: p.note } : null,
    };
  });
}

module.exports = function register(r) {
  // ---------- التحليلات والتشغيل ----------
  const analytics = require('../analytics');
  // ---------- المكتب الإلكتروني ويحيى ----------
  const office = require('../office');
  r.get('/api/admin/office', ADMIN, () => office.overview());
  // اسم المالك في التحية: الاسم الأول، وحساب الإدارة العام («الإدارة») يتنادى باسم المالك
  const boss = (u) => { const f = String(u.name || '').trim().split(/\s+/)[0]; return f && !f.startsWith('ال') ? f : 'مجاهد'; };
  r.get('/api/admin/office/report', ADMIN, ({ query, user }) => office.report(isValidDate(query.date) ? query.date : undefined, boss(user)));
  r.post('/api/admin/office/chat', ADMIN, ({ body, user }) => {
    auth.rateLimit('yahya:' + user.id, 60, 10 * 60000);
    return office.chat(str(body.message, 'الرسالة', { max: 600 }), boss(user));
  });
  // ---------- مستحقات الشركات من «احجز لأهلك» ----------
  const payouts = require('../payouts');
  r.get('/api/admin/payouts', ADMIN, () => ({ companies: payouts.overview() }));
  r.get('/api/admin/payouts/:id', ADMIN, ({ params }) => { const id = int(params.id, 'الشركة', { min: 1 }); return { statement: payouts.statement(id), history: payouts.history(id) }; });
  r.post('/api/admin/payouts', ADMIN, ({ body, user }) => payouts.recordPayout(int(body.companyId, 'الشركة', { min: 1 }), user.id, { amount: body.amount, transferRef: body.transferRef, note: body.note }));
  r.post('/api/admin/cancel-requests/:id/refunded', ADMIN, ({ params, body, user }) => require('../journey').markRefunded(null, user.id, int(params.id, 'الطلب', { min: 1 }), body, { admin: true }));
  // ---------- المركز المالي ----------
  const finance = require('../finance');
  r.get('/api/admin/finance/summary', ADMIN, ({ query }) => finance.summary(query));
  r.get('/api/admin/finance/balances', ADMIN, () => ({ companies: finance.balances(), minTopup: commerce.pricing().min_topup }));
  r.get('/api/admin/finance/ledger', ADMIN, ({ query }) => finance.ledger(query));
  r.get('/api/admin/finance/integrity', ADMIN, () => finance.integrity());
  r.get('/api/admin/overview', ADMIN, ({ query }) => analytics.adminOverview(query));
  r.get('/api/admin/trips', ADMIN, ({ query }) => analytics.listTrips(query));
  r.get('/api/admin/trips/:id/board', ADMIN, ({ params }) => {
    const t = db.get().prepare('SELECT company_id FROM trips WHERE id = ?').get(int(params.id, 'الرحلة', { min: 1 }));
    if (!t) throw new (require('../util').HttpError)(404, 'الرحلة غير موجودة');
    return require('../fleet').tripBoard(t.company_id, int(params.id, 'الرحلة', { min: 1 }));
  });
  r.get('/api/admin/passengers', ADMIN, ({ query }) => analytics.passengers(query));
  r.get('/api/admin/passengers/:phone', ADMIN, ({ params }) => analytics.passengerDetail(decodeURIComponent(params.phone)));
  r.get('/api/admin/reports', ADMIN, ({ query }) => analytics.reports(query));
  r.get('/api/admin/export/:type', ADMIN, ({ params, query }) => analytics.exportCsv(params.type, query));
  r.get('/api/admin/audit', ADMIN, ({ query }) => analytics.auditLog(query));
  r.get('/api/admin/system', ADMIN, () => analytics.system());
  r.post('/api/admin/system/backup', ADMIN, ({ user }) => { const b = require('../backup').runBackup(); db.audit(user.id, 'system.backup', b.ok ? 'ok' : 'fail'); return b; });
  r.get('/api/admin/cancel-requests', ADMIN, ({ query }) => ({ requests: analytics.allCancelRequests(['pending', 'approved', 'refunded', 'rejected'].includes(query.status) ? query.status : '') }));

  r.get('/api/admin/dashboard', ADMIN, () => {
    booking.expireHolds();
    const d = db.get();
    const today = sudanNow().date;
    const startOfDay = Date.parse(today + 'T00:00:00Z') - config.tzOffsetMinutes * 60000;
    return {
      today,
      pendingReview: d.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending_review'").get().n,
      confirmedToday: d.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'confirmed' AND reviewed_at >= ?").get(startOfDay).n,
      ticketsToday: d.prepare(`SELECT COUNT(*) AS n FROM tickets tk JOIN orders o ON o.id = tk.order_id
        WHERE o.status = 'confirmed' AND tk.status = 'active' AND tk.travel_date = ?`).get(today).n,
      tripsToday: d.prepare("SELECT COUNT(*) AS n FROM trips WHERE depart_date = ? AND status = 'scheduled'").get(today).n,
      companies: d.prepare('SELECT COUNT(*) AS n FROM companies WHERE active = 1').get().n,
      cancelledTripsWithBookings: d.prepare(`SELECT COUNT(DISTINCT t.id) AS n FROM trips t JOIN orders o ON o.trip_id = t.id
        WHERE t.status = 'cancelled' AND o.status IN ('pending_review','confirmed')`).get().n,
      openSupport: d.prepare("SELECT COUNT(*) AS n FROM support_tickets WHERE status = 'open'").get().n,
      pendingTopups: d.prepare("SELECT COUNT(*) AS n FROM topups WHERE status = 'pending'").get().n,
      companiesWithoutPayment: d.prepare("SELECT COUNT(*) AS n FROM companies WHERE active = 1 AND pay_account = ''").get().n,
    };
  });

  r.get('/api/admin/orders', ADMIN, ({ query }) => ({ orders: booking.listOrders({ status: query.status || '', q: query.q || '' }) }));

  r.get('/api/admin/orders/:id/receipt', ADMIN, ({ params }) => booking.receiptFile(int(params.id, 'الحجز', { min: 1 })));

  r.post('/api/admin/orders/:id/confirm', ADMIN, ({ params, user }) => booking.confirmOrder(int(params.id, 'الحجز', { min: 1 }), user.id));
  r.post('/api/admin/orders/:id/reject', ADMIN, ({ params, body, user }) =>
    booking.rejectOrder(int(params.id, 'الحجز', { min: 1 }), user.id, str(body.reason, 'سبب الرفض', { min: 3, max: 200 })));
  r.post('/api/admin/orders/:id/cancel', ADMIN, ({ params, body, user }) =>
    booking.cancelOrder(int(params.id, 'الحجز', { min: 1 }), user.id, str(body.reason, 'سبب الإلغاء', { min: 3, max: 200 })));

  // ---------- الشركات ----------
  r.get('/api/admin/companies', ADMIN, () => ({
    companies: db.get().prepare(`
      SELECT c.*, (SELECT COUNT(*) FROM vehicles v WHERE v.company_id = c.id AND v.active = 1) AS vehicles,
             (SELECT name || ' · ' || phone FROM users u WHERE u.company_id = c.id AND u.role = 'company' ORDER BY id LIMIT 1) AS owner
      FROM companies c ORDER BY c.name`).all()
      .map((c) => {
        const st = commerce.companyStatus(c.id);
        const rt = require('../tripinfo').rating(c.id);
        const now = sudanNow().dateTime;
        return {
          id: c.id, name: c.name, phone: c.phone, commissionPct: c.commission_pct, active: Boolean(c.active), vehicles: c.vehicles, owner: c.owner, payReady: Boolean(c.pay_account),
          verified: Boolean(st && st.verified), bookable: Boolean(st && st.bookable), reasons: (st && st.reasons) || [], rating: rt.avg, ratingCount: rt.count,
          upcomingTrips: db.get().prepare("SELECT COUNT(*) AS n FROM trips WHERE company_id = ? AND status = 'scheduled' AND depart_at > ?").get(c.id, now).n,
          tickets30: db.get().prepare("SELECT COUNT(*) AS n FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id WHERE t.company_id = ? AND o.status = 'confirmed' AND o.created_at > ?").get(c.id, Date.now() - 30 * 86400000).n,
          hasPolicies: Boolean(c.cancel_policy || c.baggage_policy), createdAt: c.created_at,
        };
      }),
  }));

  r.post('/api/admin/companies', ADMIN, ({ body, user }) => {
    const name = str(body.name, 'اسم الشركة', { min: 2, max: 80 });
    const companyPhone = phone(body.phone, 'هاتف الشركة');
    // لا عمولة على التذاكر — الحقل باقي للتوافق بس، والافتراضي صفر
    const pct = body.commissionPct === undefined ? 0 : Number(body.commissionPct);
    if (!Number.isFinite(pct) || pct < 0 || pct > 50) throw bad('نسبة العمولة بين 0 و 50');
    const ownerName = str(body.ownerName, 'اسم مسؤول الشركة', { min: 2, max: 80 });
    const ownerPhone = phone(body.ownerPhone, 'هاتف مسؤول الشركة');
    const hash = auth.hashPassword(String(body.ownerPassword || ''));
    return db.tx((d) => {
      if (d.prepare('SELECT 1 FROM companies WHERE name = ?').get(name)) throw conflict('توجد شركة بنفس الاسم');
      if (d.prepare('SELECT 1 FROM users WHERE phone = ?').get(ownerPhone)) throw conflict('رقم المسؤول مسجل لحساب آخر');
      const trialDays = commerce.pricing().sub_trial_days;
      const c = d.prepare('INSERT INTO companies (name, phone, commission_pct, subscription_until, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(name, companyPhone, pct, Date.now() + trialDays * 86400000, Date.now());
      d.prepare("INSERT INTO users (role, name, phone, password_hash, company_id, created_at) VALUES ('company', ?, ?, ?, ?, ?)")
        .run(ownerName, ownerPhone, hash, c.lastInsertRowid, Date.now());
      db.audit(user.id, 'company.create', name);
      return { id: Number(c.lastInsertRowid) };
    });
  });

  r.patch('/api/admin/companies/:id', ADMIN, ({ params, body, user }) => {
    const id = int(params.id, 'الشركة', { min: 1 });
    const c = db.get().prepare('SELECT * FROM companies WHERE id = ?').get(id);
    if (!c) throw notFound('الشركة غير موجودة');
    if (body.commissionPct !== undefined) {
      const pct = Number(body.commissionPct);
      if (!Number.isFinite(pct) || pct < 0 || pct > 50) throw bad('نسبة العمولة بين 0 و 50');
      db.get().prepare('UPDATE companies SET commission_pct = ? WHERE id = ?').run(pct, id);
    }
    if (body.active !== undefined) {
      db.get().prepare('UPDATE companies SET active = ? WHERE id = ?').run(body.active ? 1 : 0, id);
      if (!body.active) db.get().prepare('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE company_id = ?)').run(id);
    }
    db.audit(user.id, 'company.update', { id, ...body });
    return { ok: true };
  });

  // ---------- التسويات ----------
  r.get('/api/admin/settlements', ADMIN, ({ query }) => {
    const day = query.day || sudanNow().date;
    if (!isValidDate(day)) throw bad('التاريخ غير صحيح');
    return { day, rows: settlementRows(day) };
  });

  r.post('/api/admin/settlements', ADMIN, ({ body, user }) => {
    const companyId = int(body.companyId, 'الشركة', { min: 1 });
    const day = body.day;
    if (!isValidDate(day)) throw bad('التاريخ غير صحيح');
    if (day > sudanNow().date) throw bad('لا يمكن تسوية يوم لم يأتِ بعد');
    const row = settlementRows(day).find((x) => x.companyId === companyId);
    if (!row) throw notFound('الشركة غير موجودة');
    if (row.paid) throw conflict('تمت تسوية هذا اليوم من قبل');
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 200) : '';
    db.get().prepare(`INSERT INTO settlements (company_id, day, gross, commission, net, paid_at, paid_by, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(companyId, day, row.gross, row.commission, row.net, Date.now(), user.id, note);
    db.audit(user.id, 'settlement.pay', { companyId, day, net: row.net });
    return { ok: true };
  });

  // ---------- الإعدادات ----------
  // ---------- الأسعار وحساب زول سيوبر ----------
  r.get('/api/admin/pricing', ADMIN, () => ({ pricing: commerce.pricing(), defaults: commerce.DEFAULTS, account: commerce.rihlatiAccount(), familyFee: commerce.familyFeePerTicket() }));
  r.put('/api/admin/pricing', ADMIN, ({ body, user }) => {
    const pricing = commerce.setPricing(body.pricing || {});
    if (body.account) {
      const a = body.account;
      db.setSetting('pay_bank', str(a.bank, 'اسم البنك', { min: 2, max: 60 }));
      db.setSetting('pay_account', str(a.account, 'رقم الحساب', { min: 3, max: 40 }));
      db.setSetting('pay_holder', str(a.holder, 'اسم صاحب الحساب', { min: 2, max: 80 }));
      db.setSetting('pay_note', typeof a.note === 'string' ? a.note.trim().slice(0, 200) : '');
    }
    db.audit(user.id, 'pricing.update', body.pricing || {});
    return { pricing, account: commerce.rihlatiAccount(), familyFee: commerce.familyFeePerTicket() };
  });

  // ---------- محافظ الشركات ----------
  r.get('/api/admin/wallets', ADMIN, () => ({
    companies: db.get().prepare('SELECT id, name, commission_pct FROM companies ORDER BY name').all()
      .map((c) => ({ id: c.id, name: c.name, commissionPct: c.commission_pct, ...commerce.companyStatus(c.id) })),
    pendingTopups: db.get().prepare("SELECT COUNT(*) AS n FROM topups WHERE status = 'pending'").get().n,
  }));

  r.get('/api/admin/wallets/:id/tx', ADMIN, ({ params }) => ({
    tx: db.get().prepare('SELECT id, amount, kind, note, created_at AS at FROM wallet_tx WHERE company_id = ? ORDER BY id DESC LIMIT 100')
      .all(int(params.id, 'الشركة', { min: 1 })).map((t) => ({ ...t, kindText: commerce.KIND_AR[t.kind] })),
  }));

  r.post('/api/admin/wallets/:id/adjust', ADMIN, ({ params, body, user }) => {
    const id = int(params.id, 'الشركة', { min: 1 });
    if (!db.get().prepare('SELECT 1 FROM companies WHERE id = ?').get(id)) throw notFound('الشركة غير موجودة');
    const amount = int(body.amount, 'المبلغ', { min: -1e10, max: 1e10 });
    if (amount === 0) throw bad('المبلغ لا يمكن أن يكون صفراً');
    const note = str(body.note, 'السبب', { min: 3, max: 200 });
    db.tx((d) => commerce.addTx(d, id, amount, 'adjust', { note, by: user.id }));
    db.audit(user.id, 'wallet.adjust', { id, amount, note });
    return { balance: commerce.balance(id) };
  });

  r.get('/api/admin/topups', ADMIN, ({ query }) => {
    const status = ['pending', 'approved', 'rejected'].includes(query.status) ? query.status : 'pending';
    return {
      topups: db.get().prepare(`SELECT t.id, t.amount, t.payment_ref AS paymentRef, t.status, t.reject_reason AS rejectReason, t.created_at AS at,
        c.name AS company, c.id AS companyId FROM topups t JOIN companies c ON c.id = t.company_id WHERE t.status = ? ORDER BY t.id ${status === 'pending' ? 'ASC' : 'DESC'} LIMIT 100`).all(status),
    };
  });
  r.get('/api/admin/topups/:id/receipt', ADMIN, ({ params }) => commerce.topupReceipt(int(params.id, 'الطلب', { min: 1 })));
  r.post('/api/admin/topups/:id/approve', ADMIN, ({ params, user, body }) => commerce.reviewTopup(int(params.id, 'الطلب', { min: 1 }), user.id, true, '', body.amount === undefined ? null : body.amount));
  r.post('/api/admin/topups/:id/reject', ADMIN, ({ params, body, user }) =>
    commerce.reviewTopup(int(params.id, 'الطلب', { min: 1 }), user.id, false, str(body.reason, 'سبب الرفض', { min: 3, max: 200 })));

  // ---------- أرباح زول سيوبر ----------
  r.get('/api/admin/revenue', ADMIN, ({ query }) => {
    const to = query.to && isValidDate(query.to) ? query.to : sudanNow().date;
    const from = query.from && isValidDate(query.from) ? query.from : to.slice(0, 8) + '01';
    const ms = (d) => Date.parse(d + 'T00:00:00Z') - config.tzOffsetMinutes * 60000;
    return { from, to, ...commerce.revenue(ms(from), ms(to) + 86400000 - 1) };
  });

  // ---------- رسائل حوّلها الموظفون الإلكترونيون ----------
  // مراقبة التقييمات: إخفاء المسيء أو المزيف
  r.get('/api/admin/reviews', ADMIN, () => ({
    reviews: db.get().prepare(`SELECT r.id, r.rating, r.comment, r.author, r.reply, r.hidden, r.created_at AS at, c.name AS company,
        fc.name AS fromCity, tc.name AS toCity, o.ref
      FROM reviews r JOIN companies c ON c.id = r.company_id JOIN trips t ON t.id = r.trip_id JOIN orders o ON o.id = r.order_id
      JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id ORDER BY r.created_at DESC LIMIT 300`).all()
      .map((x) => ({ ...x, hidden: Boolean(x.hidden) })),
  }));
  r.post('/api/admin/reviews/:id/hide', ADMIN, ({ user, params, body }) => require('../journey').hideReview(user.id, int(params.id, 'التقييم', { min: 1 }), Boolean(body.hidden)));

  // إشراف المجتمع: إخفاء وتثبيت ورد رسمي
  const community = require('../community');
  r.get('/api/admin/community', ADMIN, ({ query }) => community.adminFeed({ status: query.status || 'all' }));
  r.post('/api/admin/community/:id/hide', ADMIN, ({ user, params, body }) => community.setPostFlag(user.id, int(params.id, 'المنشور', { min: 1 }), 'hidden', Boolean(body.hidden)));
  r.post('/api/admin/community/:id/pin', ADMIN, ({ user, params, body }) => community.setPostFlag(user.id, int(params.id, 'المنشور', { min: 1 }), 'pinned', Boolean(body.pinned)));
  r.post('/api/admin/community/:id/reply', ADMIN, ({ user, params, body }) => community.officialReply(user.id, int(params.id, 'المنشور', { min: 1 }), body.body));
  r.post('/api/admin/community/comments/:id/hide', ADMIN, ({ user, params, body }) => community.hideComment(user.id, params.id, Boolean(body.hidden)));

  r.get('/api/admin/support', ADMIN, ({ query }) => ({
    tickets: db.get().prepare(`SELECT id, employee, name, phone, audience, message, transcript, status, created_at AS at FROM support_tickets
      WHERE status = ? ORDER BY id DESC LIMIT 100`).all(query.status === 'closed' ? 'closed' : 'open'),
  }));
  r.post('/api/admin/support/:id/close', ADMIN, ({ params, user }) => {
    const res = db.get().prepare("UPDATE support_tickets SET status = 'closed', closed_at = ? WHERE id = ? AND status = 'open'").run(Date.now(), int(params.id, 'الرسالة', { min: 1 }));
    if (!res.changes) throw notFound('الرسالة غير موجودة');
    db.audit(user.id, 'support.close', params.id);
    return { ok: true };
  });

  r.post('/api/admin/cities', ADMIN, ({ body, user }) => {
    const name = str(body.name, 'اسم المدينة', { min: 2, max: 40 });
    if (db.get().prepare('SELECT 1 FROM cities WHERE name = ?').get(name)) throw conflict('المدينة موجودة');
    db.get().prepare('INSERT INTO cities (name) VALUES (?)').run(name);
    db.audit(user.id, 'city.create', name);
    return { ok: true };
  });
};

module.exports.settlementRows = settlementRows;
