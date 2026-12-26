'use strict';
// المركز المالي: كل سؤال عن الفلوس في مكان واحد — الملخص وقائمة الدخل، أرصدة الشركات، دفتر الحركات، وسلامة الدفاتر.
// المصدر الوحيد هو دفتر wallet_tx (لا يُعدّل ولا يُحذف) + الحجوزات والشحن. لا تقديرات.
const db = require('./db');
const commerce = require('./commerce');
const analytics = require('./analytics');
const { bad, sudanNow, addDays, isValidDate } = require('./util');

const REVENUE_KINDS = [
  ['subscription', 'الاشتراكات الشهرية'], ['verification', 'التوثيق (العلامة الزرقاء)'], ['promotion', 'الإبراز أعلى القائمة'],
  ['family_fee', 'رسوم خدمة احجز لأهلك'], ['commission', 'عمولة تذاكر (قبل إلغاء العمولة)'],
];
const PRESETS = ['today', 'yesterday', 'week', 'month', 'last_month', 'year'];

// الفترة: اختصار جاهز أو من/إلى. الفترة السابقة بنفس الطول للمقارنة.
function period(q = {}) {
  const today = sudanNow().date;
  let from, to, label;
  if (q.from || q.to) {
    if (!isValidDate(q.from) || !isValidDate(q.to) || q.to < q.from) throw bad('الفترة غير صحيحة');
    if ((Date.parse(q.to) - Date.parse(q.from)) / 86400000 > 366) throw bad('أقصى فترة سنة واحدة');
    ({ from, to } = q); label = `${from} — ${to}`;
  } else {
    const p = PRESETS.includes(q.preset) ? q.preset : 'week';
    const ym = today.slice(0, 7);
    if (p === 'today') { from = to = today; label = 'اليوم'; }
    if (p === 'yesterday') { from = to = addDays(today, -1); label = 'أمس'; }
    if (p === 'week') { from = addDays(today, -6); to = today; label = 'آخر 7 أيام'; }
    if (p === 'month') { from = ym + '-01'; to = today; label = 'هذا الشهر'; }
    if (p === 'last_month') { to = addDays(ym + '-01', -1); from = to.slice(0, 7) + '-01'; label = 'الشهر الماضي'; }
    if (p === 'year') { from = today.slice(0, 4) + '-01-01'; to = today; label = 'هذا العام'; }
  }
  const len = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  const prevTo = addDays(from, -1), prevFrom = addDays(from, -len);
  return { from, to, len, label, prevFrom, prevTo, a: analytics.dayStart(from), b: analytics.dayEnd(to), pa: analytics.dayStart(prevFrom), pb: analytics.dayEnd(prevTo) };
}

function volume(a, b) {
  const d = db.get();
  const o = d.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(total - family_fee), 0) AS sales FROM orders WHERE status = 'confirmed' AND created_at BETWEEN ? AND ?").get(a, b);
  const t = d.prepare("SELECT COUNT(*) AS n FROM tickets tk JOIN orders o ON o.id = tk.order_id WHERE o.status = 'confirmed' AND o.created_at BETWEEN ? AND ?").get(a, b).n;
  const top = d.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(approved_amount), 0) AS s FROM topups WHERE status = 'approved' AND reviewed_at BETWEEN ? AND ?").get(a, b);
  return { orders: o.n, sales: o.sales, tickets: t, avgTicket: t ? Math.round(o.sales / t) : 0, topups: top.n, topupAmount: top.s };
}

function summary(q) {
  const p = period(q);
  const cur = commerce.revenue(p.a, p.b), prev = commerce.revenue(p.pa, p.pb);
  const lines = REVENUE_KINDS.map(([k, label]) => {
    const c = cur.byKind[k] || { total: 0, count: 0 }, pv = prev.byKind[k] || { total: 0, count: 0 };
    return { key: k, label, value: c.total, count: c.count, prev: pv.total, delta: analytics.pct(c.total, pv.total) };
  });
  const gross = lines.reduce((s, x) => s + x.value, 0), prevGross = lines.reduce((s, x) => s + x.prev, 0);
  const vol = volume(p.a, p.b), pvol = volume(p.pa, p.pb);
  const dates = analytics.days(p.from, p.to);
  const d = db.get();
  const series = {
    revenue: analytics.fill(dates, d.prepare(`SELECT ${analytics.LOCAL_DAY('created_at')} AS d, -SUM(amount) AS v FROM wallet_tx WHERE amount < 0 AND kind <> 'adjust' AND created_at BETWEEN ? AND ? GROUP BY d`).all(p.a, p.b)),
    sales: analytics.fill(dates, d.prepare(`SELECT ${analytics.LOCAL_DAY('created_at')} AS d, SUM(total - family_fee) AS v FROM orders WHERE status = 'confirmed' AND created_at BETWEEN ? AND ? GROUP BY d`).all(p.a, p.b)),
  };
  const pending = d.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS s FROM topups WHERE status = 'pending'").get();
  // إيرادات كل شركة في الفترة: مشترياتها من المحفظة + رسوم احجز لأهلك على حجوزاتها، مع مبيعاتها
  const byCompany = d.prepare(`SELECT c.id, c.name,
      COALESCE((SELECT -SUM(amount) FROM wallet_tx w WHERE w.company_id = c.id AND w.amount < 0 AND w.kind IN ('subscription','verification','promotion') AND w.created_at BETWEEN ? AND ?), 0) AS fees,
      COALESCE((SELECT -SUM(amount) FROM wallet_tx w WHERE w.company_id = c.id AND w.kind IN ('commission','family_fee') AND w.created_at BETWEEN ? AND ?), 0) AS legacy,
      COALESCE((SELECT SUM(amount) FROM wallet_tx w WHERE w.company_id = c.id AND w.kind = 'refund' AND w.created_at BETWEEN ? AND ?), 0) AS refunds,
      COALESCE((SELECT SUM(o.family_fee) FROM orders o JOIN trips t ON t.id = o.trip_id LEFT JOIN cancel_requests cr ON cr.order_id = o.id
        WHERE t.company_id = c.id AND o.collect = 'platform' AND o.reviewed_at BETWEEN ? AND ?
          AND (o.status = 'confirmed' OR (o.status = 'cancelled' AND cr.initiator = 'passenger' AND cr.status IN ('approved','refunded')))), 0) AS family,
      COALESCE((SELECT SUM(o.total - o.family_fee) FROM orders o JOIN trips t ON t.id = o.trip_id WHERE t.company_id = c.id AND o.status = 'confirmed' AND o.created_at BETWEEN ? AND ?), 0) AS sales,
      COALESCE((SELECT COUNT(*) FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id WHERE t.company_id = c.id AND o.status = 'confirmed' AND o.created_at BETWEEN ? AND ?), 0) AS tickets
    FROM companies c ORDER BY c.name`).all(p.a, p.b, p.a, p.b, p.a, p.b, p.a, p.b, p.a, p.b, p.a, p.b)
    .map((r) => ({ ...r, net: r.fees + r.family + r.legacy - r.refunds }))
    .filter((r) => r.net || r.sales || r.tickets)
    .sort((x, y) => y.net - x.net);
  return {
    period: { from: p.from, to: p.to, label: p.label, prevFrom: p.prevFrom, prevTo: p.prevTo, preset: q.from ? '' : (PRESETS.includes(q.preset) ? q.preset : 'week') },
    income: {
      lines, gross, prevGross, grossDelta: analytics.pct(gross, prevGross),
      refunds: cur.refunds, prevRefunds: prev.refunds,
      net: cur.net, prevNet: prev.net, netDelta: analytics.pct(cur.net, prev.net),
      adjustments: cur.adjustments,
    },
    volume: { ...vol, prev: pvol, salesDelta: analytics.pct(vol.sales, pvol.sales), ticketsDelta: analytics.pct(vol.tickets, pvol.tickets), takeRate: vol.sales ? Math.round((cur.net / vol.sales) * 1000) / 10 : 0 },
    pendingTopups: { count: pending.n, amount: pending.s },
    series, byCompany,
  };
}

// أرصدة الشركات: الرصيد، متوسط الصرف اليومي (آخر 30 يوم)، والأيام المتبقية قبل ما الرصيد يخلص
function balances() {
  const d = db.get();
  const since = Date.now() - 30 * 86400000;
  const min = commerce.pricing().min_topup;
  return d.prepare('SELECT id, name, active FROM companies ORDER BY name').all().map((c) => {
    const st = commerce.companyStatus(c.id);
    const spend = d.prepare("SELECT COALESCE(-SUM(amount), 0) AS s FROM wallet_tx WHERE company_id = ? AND amount < 0 AND kind <> 'adjust' AND created_at >= ?").get(c.id, since).s;
    const lastTop = d.prepare("SELECT reviewed_at AS at, approved_amount AS amount FROM topups WHERE company_id = ? AND status = 'approved' ORDER BY reviewed_at DESC LIMIT 1").get(c.id);
    const daily = spend / 30;
    const runway = daily > 0 ? Math.floor(Math.max(0, st.balance) / daily) : null;
    const level = st.balance < 0 ? 'neg' : st.balance < min || (runway !== null && runway < 7) ? 'low' : 'ok';
    return {
      id: c.id, name: c.name, active: Boolean(c.active), balance: st.balance, spend30: spend, dailySpend: Math.round(daily), runwayDays: runway, level,
      lastTopup: lastTop || null, verified: st.verified, subscriptionActive: st.subscriptionActive, subscriptionUntil: st.subscriptionUntil,
      bookable: st.bookable, reasons: st.reasons,
    };
  }).sort((x, y) => ({ neg: 0, low: 1, ok: 2 }[x.level] - { neg: 0, low: 1, ok: 2 }[y.level]) || x.balance - y.balance);
}

// دفتر الحركات: كل حركة في محافظ الشركات مع فلترة
function ledger(q = {}) {
  const p = period(q);
  const where = ['w.created_at BETWEEN ? AND ?'];
  const args = [p.a, p.b];
  if (q.company) { where.push('w.company_id = ?'); args.push(Number(q.company) || 0); }
  if (q.kind && commerce.KIND_AR[q.kind]) { where.push('w.kind = ?'); args.push(q.kind); }
  const rows = db.get().prepare(`SELECT w.id, w.amount, w.kind, w.note, w.created_at AS at, c.name AS company, u.name AS by
    FROM wallet_tx w JOIN companies c ON c.id = w.company_id LEFT JOIN users u ON u.id = w.created_by
    WHERE ${where.join(' AND ')} ORDER BY w.id DESC LIMIT 400`).all(...args)
    .map((r) => ({ ...r, kindText: commerce.KIND_AR[r.kind] || r.kind }));
  const totals = rows.reduce((t, r) => (r.amount > 0 ? { ...t, in: t.in + r.amount } : { ...t, out: t.out - r.amount }), { in: 0, out: 0 });
  return { period: { from: p.from, to: p.to, label: p.label }, rows, totals, kinds: commerce.KIND_AR, truncated: rows.length === 400 };
}

// سلامة الدفاتر: فحوصات تلقائية تكشف أي فرق بين الحجوزات والشحن والدفتر
function integrity() {
  const d = db.get();
  const ids = (sql, ...a) => d.prepare(sql).all(...a);
  const checks = [];
  const add = (key, label, rows, detail, href, level = 'err') => checks.push({ key, label, ok: rows.length === 0, n: rows.length, level, detail, sample: rows.slice(0, 5), href });
  add('commission_missing', 'الحجوزات القديمة (قبل إلغاء العمولة): كل حجز مؤكد اتسجلت عمولته',
    ids(`SELECT o.ref FROM orders o WHERE o.status = 'confirmed' AND o.commission > 0
      AND NOT EXISTS (SELECT 1 FROM wallet_tx w WHERE w.ref_id = o.id AND w.kind = 'commission')`), 'حجز مؤكد عمولته ما اتسجلت في الدفتر', '#/orders?status=confirmed');
  add('commission_amount', 'الحجوزات القديمة: مبلغ العمولة في الدفتر = المسجّل في الحجز',
    ids(`SELECT o.ref FROM orders o JOIN wallet_tx w ON w.ref_id = o.id AND w.kind = 'commission'
      WHERE o.status = 'confirmed' GROUP BY o.id HAVING -SUM(w.amount) <> MAX(o.commission)`), 'حجز عمولته في الدفتر مختلفة عن الحجز', '#/orders?status=confirmed');
  // كل حجز ملغي بعد التأكيد: المُرجع للشركة = المتوقع بالضبط (كامل لو الإلغاء من الشركة/الإدارة، وبنسبة المسترد لو من المسافر)
  const refundRows = ids(`SELECT o.id, o.ref, o.total, o.family_fee, o.commission, cr.initiator, cr.refund_amount, cr.status AS crStatus,
      COALESCE((SELECT SUM(w.amount) FROM wallet_tx w WHERE w.ref_id = o.id AND w.kind = 'refund'), 0) AS got
    FROM orders o LEFT JOIN cancel_requests cr ON cr.order_id = o.id
    WHERE o.status = 'cancelled' AND EXISTS (SELECT 1 FROM wallet_tx w WHERE w.ref_id = o.id AND w.kind = 'commission')`);
  const wrong = refundRows.filter((o) => {
    const byPassenger = o.initiator === 'passenger' && ['approved', 'refunded'].includes(o.crStatus);
    const exp = commerce.refundAmounts(o, byPassenger ? { refundAmount: o.refund_amount } : {}, commerce.chargedFor(d, o.id)).total;
    return exp !== o.got;
  }).map((o) => ({ ref: o.ref }));
  add('refund_exact', 'كل حجز ملغي: العمولة المُرجعة للشركة مضبوطة (لا زيادة ولا نقصان)', wrong, 'حجز ملغي مبلغ الإرجاع فيه مختلف عن المتوقع', '#/orders?status=cancelled');
  const po = require('./payouts').integrity();
  add('payouts_sum', 'كل تحويل للشركات مبلغه = مجموع حجوزاته', po.sumMismatch, 'تحويل مبلغه مختلف عن بنوده', '#/finance?tab=payouts');
  add('payouts_over', 'ما في حجز «احجز لأهلك» اتحوّل للشركة أكتر من حقه', po.overpaid, 'حجز اتحوّل أكتر من حقه', '#/finance?tab=payouts');
  add('platform_confirm', 'حجوزات «احجز لأهلك» أكدتها الإدارة بس (الفلوس في حسابنا)',
    ids(`SELECT o.ref FROM orders o JOIN users u ON u.id = o.reviewed_by WHERE o.collect = 'platform' AND o.reviewed_at IS NOT NULL AND u.role <> 'admin'`), 'حجز أهل أكدته جهة غير الإدارة', '#/orders');
  add('refund_owed', 'كل حجز ألغته الشركة أو الإدارة اتفتح للمسافر فيه استرداد كامل',
    ids(`SELECT o.ref FROM orders o JOIN wallet_tx w ON w.ref_id = o.id AND w.kind = 'commission'
      LEFT JOIN cancel_requests cr ON cr.order_id = o.id WHERE o.status = 'cancelled' AND cr.id IS NULL`), 'حجز ملغي ما عنده سجل استرداد للمسافر', '#/cancels', 'warn');
  add('topup_missing', 'كل شحن معتمد اتضاف للرصيد بنفس المبلغ',
    ids(`SELECT t.payment_ref AS ref FROM topups t WHERE t.status = 'approved'
      AND NOT EXISTS (SELECT 1 FROM wallet_tx w WHERE w.ref_id = t.id AND w.kind = 'topup' AND w.amount = t.approved_amount)`), 'شحن معتمد مبلغه في الدفتر مختلف أو ناقص', '#/finance?tab=topups');
  add('topup_dup', 'ما في شحن اتضاف للرصيد مرتين',
    ids(`SELECT ref_id AS ref FROM wallet_tx WHERE kind = 'topup' GROUP BY ref_id HAVING COUNT(*) > 1`), 'شحن اتسجل أكثر من مرة', '#/finance?tab=ledger&kind=topup');
  const trig = ids("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name IN ('wallet_tx_no_update','wallet_tx_no_delete','audit_no_update','audit_no_delete')").map((x) => x.name);
  checks.push({ key: 'append_only', label: 'الدفتر وسجل العمليات محميين من التعديل والحذف', ok: trig.length === 4, n: 4 - trig.length, level: 'err', detail: 'حماية ناقصة على الدفتر', sample: [], href: '#/system' });
  add('stale_topups', 'ما في طلب شحن منتظر أكثر من 48 ساعة',
    ids("SELECT payment_ref AS ref FROM topups WHERE status = 'pending' AND created_at < ?", Date.now() - 48 * 3600000), 'طلب شحن قديم ينتظر اعتمادك', '#/finance?tab=topups', 'warn');
  add('negative', 'ما في شركة رصيدها بالسالب',
    ids('SELECT c.name AS ref FROM companies c WHERE (SELECT COALESCE(SUM(amount), 0) FROM wallet_tx w WHERE w.company_id = c.id) < 0'), 'شركة رصيدها بالسالب (الحجز مقفول عليها)', '#/finance?tab=balances', 'warn');
  const known = Object.keys(commerce.KIND_AR);
  add('unknown_kind', 'كل حركات الدفتر أنواعها معروفة',
    ids(`SELECT DISTINCT kind AS ref FROM wallet_tx WHERE kind NOT IN (${known.map(() => '?').join(',')})`, ...known), 'نوع حركة غير معروف', '#/finance?tab=ledger');
  const totals = d.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS s FROM wallet_tx').get();
  return { checks, ok: checks.every((c) => c.ok || c.level === 'warn'), ledger: { entries: totals.n, sumBalances: totals.s }, at: Date.now() };
}

module.exports = { period, summary, balances, ledger, integrity, REVENUE_KINDS };
