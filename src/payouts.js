'use strict';
// مستحقات الشركات من حجوزات «احجز لأهلك»: المسافر دفع لحساب زول سيوبر، ونحن بنحوّل للشركة حق التذاكر
// (كل المبلغ ناقص رسوم الخدمة) أول بأول. الحساب كله من الحجوزات نفسها + سجل التحويلات (لا يُعدّل ولا يُحذف):
//   المستحق الآن = مجموع ما يستحقه كل حجز − مجموع ما اتحوّل فعلاً
// لو حجز اتلغى بعد ما اتحوّل حقه، الفرق بيتخصم تلقائياً من التحويل الجاي.
const db = require('./db');
const { bad, conflict, notFound } = require('./util');

// كم يستحق الحجز الواحد للشركة
function dueOf(o) {
  if (o.collect !== 'platform' || !o.reviewed_at) return 0; // ما اتأكد = فلوسه لسه عندنا أو رجعت للمسافر
  const base = o.total - (o.family_fee || 0);
  if (o.status === 'confirmed') return base;
  if (o.status === 'cancelled') {
    // المسافر طلب الإلغاء والشركة رجعت جزء: الجزء اللي الشركة احتفظت بيه حقها. إلغاء من الشركة/الإدارة: ما تستحق شي
    if (o.initiator === 'passenger' && ['approved', 'refunded'].includes(o.cr_status)) return Math.max(0, base - (o.refund_amount || 0));
    return 0;
  }
  return 0;
}

const ORDERS_SQL = `SELECT o.id, o.ref, o.status, o.collect, o.total, o.family_fee, o.reviewed_at, o.contact_name, t.depart_at, t.company_id,
    fc.name AS from_city, tc.name AS to_city, cr.initiator, cr.status AS cr_status, cr.refund_amount,
    (SELECT COUNT(*) FROM tickets tk WHERE tk.order_id = o.id) AS seats
  FROM orders o JOIN trips t ON t.id = o.trip_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
  LEFT JOIN cancel_requests cr ON cr.order_id = o.id
  WHERE o.collect = 'platform' AND o.reviewed_at IS NOT NULL AND t.company_id = ?`;

// المدفوع لكل حجز من التحويلات السابقة
function paidPerOrder(companyId, d = db.get()) {
  const m = new Map();
  for (const p of d.prepare('SELECT items FROM payouts WHERE company_id = ?').all(companyId)) {
    for (const it of JSON.parse(p.items || '[]')) m.set(it.orderId, (m.get(it.orderId) || 0) + it.amount);
  }
  return m;
}

// كشف الشركة: البنود اللي لسه ما اتسوّت (جديد موجب، أو إلغاء بعد تحويل سالب)
function statement(companyId, d = db.get()) {
  const paid = paidPerOrder(companyId, d);
  const lines = [];
  let dueTotal = 0;
  for (const o of d.prepare(ORDERS_SQL).all(companyId)) {
    const due = dueOf(o);
    dueTotal += due;
    const delta = due - (paid.get(o.id) || 0);
    if (delta !== 0) {
      lines.push({
        orderId: o.id, ref: o.ref, amount: delta, status: o.status, contact: o.contact_name, seats: o.seats,
        route: `${o.from_city} ← ${o.to_city}`, departAt: o.depart_at, confirmedAt: o.reviewed_at,
        kind: delta < 0 ? 'reversal' : (paid.get(o.id) ? 'adjust' : 'new'),
        text: delta < 0 ? 'حجز اتلغى بعد التحويل — يتخصم' : o.status === 'cancelled' ? 'الجزء اللي احتفظت بيه الشركة بعد إلغاء المسافر' : 'حق تذاكر حجز مؤكد',
      });
    }
  }
  const paidTotal = d.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM payouts WHERE company_id = ?').get(companyId).s;
  const owed = lines.reduce((s, l) => s + l.amount, 0);
  return { companyId, owed, dueTotal, paidTotal, lines: lines.sort((a, b) => a.confirmedAt - b.confirmedAt) };
}

function history(companyId, limit = 30) {
  return db.get().prepare(`SELECT p.id, p.amount, p.transfer_ref AS transferRef, p.note, p.created_at AS at, u.name AS by, p.items
    FROM payouts p LEFT JOIN users u ON u.id = p.created_by WHERE p.company_id = ? ORDER BY p.id DESC LIMIT ?`).all(companyId, limit)
    .map((p) => ({ ...p, count: JSON.parse(p.items || '[]').length, items: undefined }));
}

// ملخص كل الشركات للإدارة
function overview() {
  const d = db.get();
  return d.prepare("SELECT id, name, pay_bank, pay_account, pay_holder FROM companies ORDER BY name").all().map((c) => {
    const st = statement(c.id, d);
    const last = d.prepare('SELECT amount, created_at AS at, transfer_ref AS transferRef FROM payouts WHERE company_id = ? ORDER BY id DESC LIMIT 1').get(c.id) || null;
    return { id: c.id, name: c.name, account: { bank: c.pay_bank, account: c.pay_account, holder: c.pay_holder }, owed: st.owed, lines: st.lines.length, paidTotal: st.paidTotal, last };
  }).filter((c) => c.owed !== 0 || c.paidTotal > 0 || c.lines > 0)
    .sort((a, b) => b.owed - a.owed);
}

// تسجيل تحويل: المبلغ لازم يطابق الكشف الحالي بالضبط (عشان ما يتحوّل مبلغ قديم أو يتكرر)
function recordPayout(companyId, adminId, { amount, transferRef, note = '' }) {
  const ref = typeof transferRef === 'string' ? transferRef.trim().slice(0, 60) : '';
  if (ref.length < 3) throw bad('اكتب رقم عملية التحويل للشركة');
  return db.tx((d) => {
    if (!d.prepare('SELECT 1 FROM companies WHERE id = ?').get(companyId)) throw notFound('الشركة غير موجودة');
    if (d.prepare('SELECT 1 FROM payouts WHERE transfer_ref = ?').get(ref)) throw conflict('رقم العملية دا مسجّل لتحويل قبل كدا', 'transfer_ref_used');
    const st = statement(companyId, d);
    if (st.owed <= 0) throw conflict(st.owed < 0 ? 'الشركة عليها مبلغ لزول سيوبر (إلغاءات بعد التحويل) — بيتخصم من التحويلات الجاية' : 'ما في مستحقات للتحويل', 'nothing_owed');
    if (Number(amount) !== st.owed) throw conflict(`المستحق اتغيّر وبقى ${st.owed.toLocaleString('en-US')} ج — حدّث الصفحة وراجع قبل التحويل`, 'amount_changed');
    const items = st.lines.map((l) => ({ orderId: l.orderId, ref: l.ref, amount: l.amount }));
    const r = d.prepare('INSERT INTO payouts (company_id, amount, items, transfer_ref, note, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(companyId, st.owed, JSON.stringify(items), ref, String(note || '').trim().slice(0, 200), Date.now(), adminId);
    db.audit(adminId, 'payout.record', { companyId, amount: st.owed, ref, orders: items.length });
    return { id: Number(r.lastInsertRowid), amount: st.owed, orders: items.length };
  });
}

// فحص: كل تحويل مبلغه = مجموع بنوده، وما في حجز اتحوّل أكتر من حقه
function integrity() {
  const d = db.get();
  const bad = [];
  for (const p of d.prepare('SELECT id, company_id, amount, items, transfer_ref FROM payouts').all()) {
    const sum = JSON.parse(p.items || '[]').reduce((s, i) => s + i.amount, 0);
    if (sum !== p.amount) bad.push({ ref: p.transfer_ref });
  }
  const over = [];
  for (const c of d.prepare('SELECT DISTINCT company_id FROM payouts').all()) {
    const paid = paidPerOrder(c.company_id, d);
    for (const o of d.prepare(ORDERS_SQL).all(c.company_id)) if ((paid.get(o.id) || 0) > o.total - (o.family_fee || 0)) over.push({ ref: o.ref });
  }
  return { sumMismatch: bad, overpaid: over };
}

module.exports = { dueOf, statement, history, overview, recordPayout, integrity };
