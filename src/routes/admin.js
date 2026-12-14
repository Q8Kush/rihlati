'use strict';
const fs = require('node:fs');
const path = require('node:path');
const db = require('../db');
const auth = require('../auth');
const booking = require('../booking');
const config = require('../config');
const { bad, notFound, conflict, str, int, phone, isValidDate, sudanNow } = require('../util');

const ADMIN = { role: 'admin' };
const ORDER_STATUSES = ['held', 'pending_review', 'confirmed', 'rejected', 'expired', 'cancelled'];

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
  const paidMap = new Map(paid.map((p) => [p.company_id, p]));
  return rows.map((r) => {
    const commission = Math.round((r.gross * r.commission_pct) / 100);
    const p = paidMap.get(r.company_id);
    return {
      companyId: r.company_id, company: r.name, commissionPct: r.commission_pct, tickets: r.tickets,
      gross: r.gross, commission, net: r.gross - commission,
      paid: p ? { at: p.paid_at, net: p.net, note: p.note } : null,
    };
  });
}

module.exports = function register(r) {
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
      paymentConfigured: Boolean(db.getSetting('pay_account')),
    };
  });

  r.get('/api/admin/orders', ADMIN, ({ query }) => {
    booking.expireHolds();
    const where = [];
    const args = [];
    if (query.status) {
      if (!ORDER_STATUSES.includes(query.status)) throw bad('حالة غير معروفة');
      where.push('o.status = ?'); args.push(query.status);
    }
    if (query.q) {
      const q = String(query.q).trim().toUpperCase().slice(0, 40);
      const rawDigits = q.replace(/[^0-9]/g, '');
      const digits = rawDigits.replace(/^0+/, '');
      if (digits.length >= 4 && rawDigits.length === q.replace(/[\s+]/g, '').length) {
        where.push('(o.contact_phone LIKE ? OR EXISTS (SELECT 1 FROM tickets x WHERE x.order_id = o.id AND x.passenger_phone LIKE ?))');
        args.push('%' + digits + '%', '%' + digits + '%');
      } else {
        where.push('(o.ref = ? OR EXISTS (SELECT 1 FROM tickets x WHERE x.order_id = o.id AND x.code = ?))');
        args.push(q, q);
      }
    }
    const rows = db.get().prepare(`
      SELECT o.*, t.depart_at, t.status AS trip_status, c.name AS company, fc.name AS from_city, tc.name AS to_city,
             (SELECT GROUP_CONCAT(seat_no, '، ') FROM tickets WHERE order_id = o.id) AS seats,
             (SELECT GROUP_CONCAT(passenger_name, '، ') FROM tickets WHERE order_id = o.id) AS names
      FROM orders o JOIN trips t ON t.id = o.trip_id JOIN companies c ON c.id = t.company_id
      JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY CASE WHEN o.status = 'pending_review' THEN o.created_at END ASC, o.created_at DESC
      LIMIT 200`).all(...args);
    return {
      orders: rows.map((o) => ({
        id: o.id, ref: o.ref, status: o.status, statusText: booking.STATUS_AR[o.status], total: o.total,
        contactName: o.contact_name, contactPhone: o.contact_phone, forOther: Boolean(o.for_other),
        createdAt: o.created_at, hasReceipt: Boolean(o.receipt_file), rejectReason: o.reject_reason || '',
        company: o.company, from: o.from_city, to: o.to_city, departAt: o.depart_at, tripCancelled: o.trip_status === 'cancelled',
        seats: o.seats, names: o.names,
      })),
    };
  });

  r.get('/api/admin/orders/:id/receipt', ADMIN, ({ params }) => {
    const o = db.get().prepare('SELECT receipt_file FROM orders WHERE id = ?').get(int(params.id, 'الحجز', { min: 1 }));
    if (!o || !o.receipt_file) throw notFound('لا يوجد إيصال');
    const file = path.join(config.receiptsDir, path.basename(o.receipt_file));
    if (!fs.existsSync(file)) throw notFound('ملف الإيصال غير موجود');
    const ext = path.extname(file).slice(1);
    const type = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext] || 'application/octet-stream';
    return { __raw: true, buffer: fs.readFileSync(file), headers: { 'Content-Type': type, 'Cache-Control': 'private, no-store' } };
  });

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
      .map((c) => ({ id: c.id, name: c.name, phone: c.phone, commissionPct: c.commission_pct, active: Boolean(c.active), vehicles: c.vehicles, owner: c.owner })),
  }));

  r.post('/api/admin/companies', ADMIN, ({ body, user }) => {
    const name = str(body.name, 'اسم الشركة', { min: 2, max: 80 });
    const companyPhone = phone(body.phone, 'هاتف الشركة');
    const pct = Number(body.commissionPct);
    if (!Number.isFinite(pct) || pct < 0 || pct > 50) throw bad('نسبة العمولة بين 0 و 50');
    const ownerName = str(body.ownerName, 'اسم مسؤول الشركة', { min: 2, max: 80 });
    const ownerPhone = phone(body.ownerPhone, 'هاتف مسؤول الشركة');
    const hash = auth.hashPassword(String(body.ownerPassword || ''));
    return db.tx((d) => {
      if (d.prepare('SELECT 1 FROM companies WHERE name = ?').get(name)) throw conflict('توجد شركة بنفس الاسم');
      if (d.prepare('SELECT 1 FROM users WHERE phone = ?').get(ownerPhone)) throw conflict('رقم المسؤول مسجل لحساب آخر');
      const c = d.prepare('INSERT INTO companies (name, phone, commission_pct, created_at) VALUES (?, ?, ?, ?)').run(name, companyPhone, pct, Date.now());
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
  r.get('/api/admin/settings', ADMIN, () => booking.paymentInfo());
  r.put('/api/admin/settings', ADMIN, ({ body, user }) => {
    db.setSetting('pay_bank', str(body.bank, 'اسم البنك', { min: 2, max: 60 }));
    db.setSetting('pay_account', str(body.account, 'رقم الحساب', { min: 3, max: 40 }));
    db.setSetting('pay_holder', str(body.holder, 'اسم صاحب الحساب', { min: 2, max: 80 }));
    db.setSetting('pay_note', typeof body.note === 'string' ? body.note.trim().slice(0, 200) : '');
    db.audit(user.id, 'settings.payment', '');
    return booking.paymentInfo();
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
