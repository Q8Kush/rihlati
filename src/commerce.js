'use strict';
// أرباح زول سيوبر: محفظة الشركة، العمولة، رسوم «احجز لأهلك»، الاشتراك، التوثيق، والإبراز
const fs = require('node:fs');
const path = require('node:path');
const db = require('./db');
const config = require('./config');
const { bad, notFound, conflict, paymentRef } = require('./util');

const DAY = 86400000;

// الأسعار الافتراضية بالجنيه السوداني (الإدارة تغيّرها من لوحتها)
const DEFAULTS = {
  sar_rate: 2800,            // كم جنيه في الريال
  family_fee_sar: 5,         // رسوم «احجز لأهلك» لكل تذكرة بالريال
  sub_required: 1,           // الاشتراك إلزامي لفتح الحجز
  sub_trial_days: 30,        // أول شهر مجاني للشركة الجديدة
  sub_month: 150000,         // الاشتراك الشهري
  verify_1: 100000,          // التوثيق شهر
  verify_3: 270000,          // 3 أشهر (خصم 10%)
  verify_6: 480000,          // 6 أشهر (خصم 20%)
  promo_7: 60000,            // الإبراز أعلى القائمة أسبوع
  promo_30: 200000,          // شهر
  min_topup: 50000,          // أقل مبلغ شحن
};
Object.setPrototypeOf(DEFAULTS, null); // مفاتيح من المستخدم ما توصل لـ __proto__ أو constructor
const PRICE_KEYS = Object.keys(DEFAULTS);

function pricing() {
  const out = {};
  for (const k of PRICE_KEYS) {
    const v = Number(db.getSetting('price_' + k, ''));
    out[k] = Number.isFinite(v) && db.getSetting('price_' + k, '') !== '' ? v : DEFAULTS[k];
  }
  return out;
}

function setPricing(input) {
  const cur = pricing();
  for (const k of PRICE_KEYS) {
    if (input[k] === undefined) continue;
    const v = Number(input[k]);
    if (!Number.isFinite(v) || v < 0 || v > 1e10) throw bad(`قيمة غير صحيحة: ${k}`);
    if (k === 'sub_required') { cur[k] = v ? 1 : 0; } else if (k === 'family_fee_sar') { cur[k] = Math.round(v * 100) / 100; } else { cur[k] = Math.round(v); }
    db.setSetting('price_' + k, cur[k]);
  }
  return pricing();
}

// رسوم «احجز لأهلك» للتذكرة الواحدة بالجنيه (مقربة لأقرب 100)
function familyFeePerTicket(p = pricing()) {
  return Math.round((p.family_fee_sar * p.sar_rate) / 100) * 100;
}

const PRODUCTS = {
  sub_1: { kind: 'subscription', field: 'subscription_until', days: 30, priceKey: 'sub_month', label: 'الاشتراك الشهري' },
  verify_1: { kind: 'verification', field: 'verified_until', days: 30, priceKey: 'verify_1', label: 'التوثيق — شهر' },
  verify_3: { kind: 'verification', field: 'verified_until', days: 90, priceKey: 'verify_3', label: 'التوثيق — 3 أشهر' },
  verify_6: { kind: 'verification', field: 'verified_until', days: 180, priceKey: 'verify_6', label: 'التوثيق — 6 أشهر' },
  promo_7: { kind: 'promotion', field: 'featured_until', days: 7, priceKey: 'promo_7', label: 'الإبراز أعلى القائمة — أسبوع' },
  promo_30: { kind: 'promotion', field: 'featured_until', days: 30, priceKey: 'promo_30', label: 'الإبراز أعلى القائمة — شهر' },
};
Object.setPrototypeOf(PRODUCTS, null); // مفاتيح من المستخدم ما توصل لـ __proto__ أو constructor

function balance(companyId, d = db.get()) {
  return d.prepare('SELECT COALESCE(SUM(amount), 0) AS b FROM wallet_tx WHERE company_id = ?').get(companyId).b;
}

function addTx(d, companyId, amount, kind, { refId = null, note = '', by = null } = {}) {
  if (!amount) return;
  d.prepare('INSERT INTO wallet_tx (company_id, amount, kind, ref_id, note, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(companyId, amount, kind, refId, note, Date.now(), by);
}

// حالة الشركة التجارية: هل الحجز مفتوح على رحلاتها؟ ولماذا لا؟
function companyStatus(companyId, d = db.get()) {
  const c = d.prepare('SELECT * FROM companies WHERE id = ?').get(companyId);
  if (!c) return null;
  const now = Date.now();
  const p = pricing();
  const bal = balance(companyId, d);
  const subActive = !p.sub_required || c.subscription_until > now;
  const reasons = [];
  if (!c.active) reasons.push('الشركة موقوفة');
  if (!c.pay_account) reasons.push('لم تكتب الشركة حساب الاستلام');
  if (!subActive) reasons.push('انتهى الاشتراك الشهري');
  if (bal < 0) reasons.push('رصيد المحفظة بالسالب، اشحن المحفظة');
  return {
    balance: bal,
    subscriptionUntil: c.subscription_until,
    subscriptionActive: subActive,
    subscriptionRequired: Boolean(p.sub_required),
    verified: c.verified_until > now,
    verifiedUntil: c.verified_until,
    featured: c.featured_until > now,
    featuredUntil: c.featured_until,
    bookable: reasons.length === 0,
    reasons,
  };
}

// شراء منتج من رصيد المحفظة. المدة تُضاف بعد نهاية المدة الحالية إن كانت سارية.
function purchase(companyId, productKey, userId) {
  const prod = PRODUCTS[productKey];
  if (!prod) throw bad('منتج غير معروف');
  const price = pricing()[prod.priceKey];
  return db.tx((d) => {
    const bal = balance(companyId, d);
    if (price > 0 && bal < price) throw conflict(`الرصيد غير كافٍ. المطلوب ${price.toLocaleString('en-US')} ج ورصيدك ${bal.toLocaleString('en-US')} ج`, 'insufficient_balance');
    const c = d.prepare(`SELECT ${prod.field} AS until FROM companies WHERE id = ?`).get(companyId);
    const start = Math.max(Date.now(), c.until || 0);
    const until = start + prod.days * DAY;
    d.prepare(`UPDATE companies SET ${prod.field} = ? WHERE id = ?`).run(until, companyId);
    if (price > 0) addTx(d, companyId, -price, prod.kind, { note: prod.label, by: userId });
    db.audit(userId, 'purchase.' + productKey, { companyId, price, until });
    return { until, price, balance: balance(companyId, d) };
  });
}

// لا عمولة على التذاكر (قرار المالك، ديسمبر 2026): أرباح زول سيوبر من الاشتراك والتوثيق والإبراز،
// ورسوم خدمة «احجز لأهلك» اللي المسافر بيدفعها لحساب زول سيوبر مباشرة. المحفظة للشراء فقط.
function chargeOrder(d, order) {
  d.prepare('UPDATE orders SET commission = 0 WHERE id = ?').run(order.id);
}

// إلغاء حجز اتخصمت عليه عمولة قديماً (قبل إلغاء العمولة): نرجع بس اللي اتخصم فعلاً من المحفظة
// • إلغاء من الشركة أو الإدارة أو إلغاء الرحلة: يرجع كله.
// • بطلب المسافر: العمولة بنسبة المبلغ المسترد، ورسوم احجز لأهلك ما بترجع (المسافر ما بيستردها).
function chargedFor(d, orderId) {
  const r = d.prepare("SELECT COALESCE(-SUM(CASE WHEN kind = 'commission' THEN amount END), 0) AS c, COALESCE(-SUM(CASE WHEN kind = 'family_fee' THEN amount END), 0) AS f FROM wallet_tx WHERE ref_id = ? AND kind IN ('commission','family_fee')").get(orderId);
  return { commission: r.c, family: r.f };
}
function refundAmounts(order, { refundAmount = null } = {}, charged = { commission: order.commission || 0, family: 0 }) {
  if (refundAmount === null || refundAmount === undefined) return { commission: charged.commission, family: charged.family, total: charged.commission + charged.family };
  const refundable = Math.max(0, order.total - (order.family_fee || 0));
  const ratio = refundable ? Math.min(1, Math.max(0, refundAmount / refundable)) : 0;
  const c = Math.round(charged.commission * ratio);
  return { commission: c, family: 0, total: c };
}
function refundOrder(d, order, companyId, userId, opts = {}) {
  const charged = chargedFor(d, order.id);
  const r = refundAmounts(order, opts, charged);
  if (r.total) addTx(d, companyId, r.total, 'refund', { refId: order.id, note: `إرجاع عمولة حجز ملغي ${order.ref}`, by: userId });
  return r;
}

// ---------- شحن المحفظة ----------
const RECEIPT_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
function looksLikeImage(buf, type) {
  if (type === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8;
  if (type === 'image/png') return buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (type === 'image/webp') return buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
  return false;
}

function requestTopup(companyId, userId, { amount, txn, buf, type }) {
  const p = pricing();
  const amt = Number(amount);
  if (!Number.isInteger(amt) || amt < p.min_topup) throw bad(`أقل مبلغ للشحن ${p.min_topup.toLocaleString('en-US')} ج`);
  if (amt > 1e9) throw bad('المبلغ كبير جداً — تواصل مع الإدارة');
  const ref = paymentRef(txn);
  const ext = RECEIPT_TYPES[type];
  if (!ext || !looksLikeImage(buf, type)) throw bad('ارفع صورة الإيصال بصيغة JPG أو PNG أو WEBP', 'bad_image');
  return db.tx((d) => {
    if (d.prepare("SELECT 1 FROM topups WHERE payment_ref = ? AND status <> 'rejected'").get(ref)) {
      throw conflict('رقم العملية هذا مستخدم من قبل', 'payment_ref_used');
    }
    const file = `topup-${companyId}-${Date.now()}-${require('node:crypto').randomBytes(6).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(config.receiptsDir, file), buf, { mode: 0o600 });
    const r = d.prepare('INSERT INTO topups (company_id, amount, payment_ref, receipt_file, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)')
      .run(companyId, amt, ref, file, Date.now(), userId);
    return { id: Number(r.lastInsertRowid), status: 'pending' };
  });
}

// approvedAmount: لو المبلغ الواصل فعلاً مختلف عن اللي كتبته الشركة، الإدارة تعتمد الواصل فقط
function reviewTopup(topupId, adminId, approve, reason = '', approvedAmount = null) {
  return db.tx((d) => {
    const t = d.prepare('SELECT * FROM topups WHERE id = ?').get(topupId);
    if (!t) throw notFound('طلب الشحن غير موجود');
    if (t.status !== 'pending') throw conflict('تمت مراجعة هذا الطلب من قبل', 'bad_state');
    if (approve) {
      const amount = approvedAmount === null || approvedAmount === undefined || approvedAmount === '' ? t.amount : Number(approvedAmount);
      if (!Number.isInteger(amount) || amount <= 0 || amount > t.amount) throw bad('المبلغ المعتمد لازم يكون أكبر من صفر ولا يزيد عن المطلوب');
      d.prepare("UPDATE topups SET status = 'approved', approved_amount = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?").run(amount, Date.now(), adminId, t.id);
      addTx(d, t.company_id, amount, 'topup', { refId: t.id, note: `شحن — عملية ${t.payment_ref}${amount !== t.amount ? ` (طلب ${t.amount.toLocaleString('en-US')} واعتُمد الواصل)` : ''}`, by: adminId });
    } else {
      d.prepare("UPDATE topups SET status = 'rejected', reject_reason = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?").run(reason, Date.now(), adminId, t.id);
    }
    db.audit(adminId, approve ? 'topup.approve' : 'topup.reject', { id: t.id, amount: t.amount, approved: approve ? (approvedAmount ?? t.amount) : 0 });
    return { ok: true };
  });
}

function topupReceipt(topupId, companyId = null) {
  const t = db.get().prepare('SELECT * FROM topups WHERE id = ?').get(topupId);
  if (!t || (companyId && t.company_id !== companyId)) throw notFound('لا يوجد إيصال');
  const file = path.join(config.receiptsDir, path.basename(t.receipt_file));
  if (!fs.existsSync(file)) throw notFound('ملف الإيصال غير موجود');
  const type = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[path.extname(file).slice(1)] || 'application/octet-stream';
  return { __raw: true, buffer: fs.readFileSync(file), headers: { 'Content-Type': type, 'Cache-Control': 'private, no-store' } };
}

// حساب زول سيوبر الذي تحوّل عليه الشركات لشحن المحافظ
function rihlatiAccount() {
  return {
    bank: db.getSetting('pay_bank', ''), account: db.getSetting('pay_account', ''),
    holder: db.getSetting('pay_holder', ''), note: db.getSetting('pay_note', ''),
  };
}

const KIND_AR = {
  topup: 'شحن', commission: 'عمولة التذاكر', family_fee: 'رسوم احجز لأهلك', subscription: 'اشتراك شهري',
  verification: 'توثيق', promotion: 'إبراز أعلى القائمة', refund: 'إرجاع', adjust: 'تعديل من الإدارة',
};
Object.setPrototypeOf(KIND_AR, null); // مفاتيح من المستخدم ما توصل لـ __proto__ أو constructor
Object.setPrototypeOf(RECEIPT_TYPES, null); // مفاتيح من المستخدم ما توصل لـ __proto__ أو constructor

// رسوم «احجز لأهلك» المحصّلة في حساب زول سيوبر (من الحجوزات نفسها، ما من المحافظ):
// نحسبها يوم تأكيد الحجز، وما بنحسبها لو الشركة أو الإدارة ألغت الحجز (المسافر استرد كل حاجة)
function familyRevenue(fromMs, toMs) {
  return db.get().prepare(`SELECT COALESCE(SUM(o.family_fee), 0) AS total, COUNT(*) AS n FROM orders o LEFT JOIN cancel_requests cr ON cr.order_id = o.id
    WHERE o.collect = 'platform' AND o.family_fee > 0 AND o.reviewed_at BETWEEN ? AND ?
      AND (o.status = 'confirmed' OR (o.status = 'cancelled' AND cr.initiator = 'passenger' AND cr.status IN ('approved','refunded')))`).get(fromMs, toMs);
}

// إيرادات زول سيوبر = مشتريات المحافظ (اشتراك وتوثيق وإبراز) + رسوم احجز لأهلك + أي عمولة قديمة، ناقص ما أُرجع
function revenue(fromMs, toMs) {
  // التعديلات اليدوية من الإدارة ليست إيراداً (تصحيح أو رصيد هدية)، وتُعرض لوحدها
  const rows = db.get().prepare(`SELECT kind, -SUM(amount) AS total, COUNT(*) AS n FROM wallet_tx
    WHERE amount < 0 AND kind <> 'adjust' AND created_at BETWEEN ? AND ? GROUP BY kind`).all(fromMs, toMs);
  const adj = db.get().prepare("SELECT COALESCE(SUM(CASE WHEN amount > 0 THEN amount END), 0) AS plus, COALESCE(-SUM(CASE WHEN amount < 0 THEN amount END), 0) AS minus FROM wallet_tx WHERE kind = 'adjust' AND created_at BETWEEN ? AND ?").get(fromMs, toMs);
  const refunds = db.get().prepare("SELECT COALESCE(SUM(amount), 0) AS r FROM wallet_tx WHERE kind = 'refund' AND created_at BETWEEN ? AND ?").get(fromMs, toMs).r;
  const byKind = Object.fromEntries(rows.map((r) => [r.kind, { total: r.total, count: r.n, label: KIND_AR[r.kind] }]));
  const fam = familyRevenue(fromMs, toMs);
  if (fam.total) {
    const cur = byKind.family_fee || { total: 0, count: 0, label: KIND_AR.family_fee };
    byKind.family_fee = { total: cur.total + fam.total, count: cur.count + fam.n, label: KIND_AR.family_fee };
  }
  const gross = Object.values(byKind).reduce((a, r) => a + r.total, 0);
  return { byKind, refunds, net: gross - refunds, adjustments: { credited: adj.plus, debited: adj.minus } };
}

module.exports = {
  DEFAULTS, PRICE_KEYS, PRODUCTS, KIND_AR, pricing, setPricing, familyFeePerTicket, balance, addTx, companyStatus,
  purchase, chargeOrder, refundOrder, refundAmounts, chargedFor, familyRevenue, requestTopup, reviewTopup, topupReceipt, rihlatiAccount, revenue,
};
