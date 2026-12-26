'use strict';
// المكتب الإلكتروني: الموظفون الإلكترونيون على مكاتبهم، ويحيى المدير التنفيذي فوقهم.
// كل رقم هنا من بيانات حقيقية (سجل الردود، الحجوزات، المحافظ، الدعم) — لا شيء مُختلق أو تمثيلي.
// يحيى للمالك فقط: يقرأ ويلخّص وينبّه ويقترح، لكنه ما بينفّذ أي عملية مالية أو اعتماد من المحادثة.
const db = require('./db');
const commerce = require('./commerce');
const analytics = require('./analytics');
const { norm } = require('./assistant/text');
const llm = require('./assistant/llm');
const { sudanNow, addDays } = require('./util');

const MIN = 60000;
const DESKS = [
  { key: 'yahya', name: 'يحيى', title: 'المدير التنفيذي', color: '#6C4AB6', exec: true },
  { key: 'sara', name: 'سارة', title: 'الاستقبال والدفع ومتابعة الحجز', color: '#00857D' },
  { key: 'omar', name: 'عمر', title: 'الرحلات والتتبع والإلغاء والشكاوى', color: '#0B4FA3' },
  { key: 'noura', name: 'نورة', title: 'احجز لأهلك والمرافقون والتذاكر', color: '#BE185D' },
  { key: 'khalid', name: 'خالد', title: 'خدمة الشركات', color: '#15803D' },
];
const INTENT_AR = {
  greet: 'استقبل عميل', thanks: 'ودّع عميل', trip: 'عرض رحلات متاحة', price: 'جاوب عن الأسعار', seats: 'شرح اختيار المقعد',
  how_book: 'شرح طريقة الحجز', order_status: 'تابع حالة حجز', payment: 'شرح الدفع والإيصال', badges: 'شرح شارات الشركات',
  family: 'ساعد في «احجز لأهلك»', companion: 'شرح حجز المرافقين', id_doc: 'شرح الإثبات المطلوب', ticket_code: 'شرح التذكرة ورمز المضيف',
  app: 'ساعد في تنزيل التطبيق', track: 'شرح تتبع الرحلة', cancel: 'شرح الإلغاء والاسترداد', complaint: 'استلم شكوى', human: 'حوّل عميل للإدارة',
  company: 'جاوب شركة نقل', fallback: 'رد على سؤال عام',
};
Object.setPrototypeOf(INTENT_AR, null);

const dayBounds = (date) => [analytics.dayStart(date), analytics.dayEnd(date)];
const count = (sql, ...a) => db.get().prepare(sql).get(...a).n;
const money = (n) => `${Math.round(n || 0).toLocaleString('en-US')} ج`;
const pctText = (cur, prev) => {
  if (!prev && !cur) return 'زي أمس';
  if (!prev) return 'جديد اليوم';
  const p = Math.round(((cur - prev) / prev) * 100);
  return p === 0 ? 'زي أمس' : p > 0 ? `↑ ${p}% عن أمس` : `↓ ${Math.abs(p)}% عن أمس`;
};

// ---------- أرقام يوم واحد ----------
function dayMetrics(date) {
  const [a, b] = dayBounds(date);
  const rev = commerce.revenue(a, b);
  return {
    bookings: count("SELECT COUNT(*) AS n FROM orders WHERE status = 'confirmed' AND created_at BETWEEN ? AND ?", a, b),
    tickets: count("SELECT COUNT(*) AS n FROM tickets tk JOIN orders o ON o.id = tk.order_id WHERE o.status = 'confirmed' AND o.created_at BETWEEN ? AND ?", a, b),
    sales: db.get().prepare("SELECT COALESCE(SUM(total - family_fee), 0) AS n FROM orders WHERE status = 'confirmed' AND created_at BETWEEN ? AND ?").get(a, b).n,
    revenue: rev.net,
    newPassengers: count(`SELECT COUNT(*) AS n FROM (SELECT tk.passenger_phone, MIN(o.created_at) AS f FROM tickets tk JOIN orders o ON o.id = tk.order_id
      WHERE o.status = 'confirmed' GROUP BY tk.passenger_phone) WHERE f BETWEEN ? AND ?`, a, b),
    cancelled: count("SELECT COUNT(*) AS n FROM cancel_requests WHERE created_at BETWEEN ? AND ?", a, b),
    chats: count('SELECT COUNT(*) AS n FROM ai_log WHERE created_at BETWEEN ? AND ?', a, b),
    handoffs: count('SELECT COUNT(*) AS n FROM support_tickets WHERE created_at BETWEEN ? AND ?', a, b),
    tripsToday: count("SELECT COUNT(*) AS n FROM trips WHERE depart_date = ? AND status = 'scheduled'", date),
  };
}

// ---------- ما يحتاج قرار المالك الآن (مرتّب بالأولوية) ----------
function openItems() {
  const now = Date.now();
  const live = analytics.liveTrips();
  const blocked = db.get().prepare('SELECT id FROM companies WHERE active = 1').all()
    .map((c) => ({ id: c.id, st: commerce.companyStatus(c.id) })).filter((x) => x.st && !x.st.bookable);
  const lowBal = db.get().prepare('SELECT id FROM companies WHERE active = 1').all()
    .filter((c) => { const b = commerce.balance(c.id); return b >= 0 && b < commerce.pricing().min_topup; }).length;
  const items = [
    { key: 'refunds_overdue', prio: 1, who: 'omar', n: count("SELECT COUNT(*) AS n FROM cancel_requests WHERE status = 'approved' AND decided_at < ?", now - 48 * 3600000), text: 'استرداد اتوافق عليه وما اتحوّل للمسافر خلال 48 ساعة', href: '#/cancels?status=approved' },
    { key: 'delayed', prio: 1, who: 'omar', n: live.filter((t) => t.opStatus === 'delayed').length, text: 'رحلة متأخرة الآن', href: '#/trips?status=delayed' },
    { key: 'missing', prio: 1, who: 'omar', n: live.filter((t) => t.departed && t.missing > 0).length, text: 'رحلة اتحركت وفيها ركاب ما صعدوا', href: '#/trips' },
    { key: 'payout_changes', prio: 1, who: 'khalid', n: count("SELECT COUNT(DISTINCT u.company_id) AS n FROM audit_log a JOIN users u ON u.id = a.user_id WHERE a.action = 'company.payment' AND a.at > ?", now - 7 * 86400000), text: 'شركة غيّرت حساب الاستلام هذا الأسبوع — راجعها', href: '#/audit?q=company.payment' },
    { key: 'family_review', prio: 1, who: 'noura', n: count("SELECT COUNT(*) AS n FROM orders WHERE collect = 'platform' AND status = 'pending_review'"), text: 'حجز «احجز لأهلك» دفع لحسابنا وينتظر تأكيدك', href: '#/review' },
    { key: 'family_refunds', prio: 1, who: 'omar', n: count("SELECT COUNT(*) AS n FROM cancel_requests cr JOIN orders o ON o.id = cr.order_id WHERE o.collect = 'platform' AND cr.status = 'approved'"), text: 'استرداد «احجز لأهلك» لازم تحوّله إنت للمسافر', href: '#/cancels?status=approved' },
    { key: 'payouts', prio: 2, who: 'khalid', n: require('./payouts').overview().filter((c) => c.owed > 0).length, text: 'شركة ليها مستحقات «احجز لأهلك» تنتظر التحويل', href: '#/finance?tab=payouts' },
    { key: 'topups', prio: 2, who: 'khalid', n: count("SELECT COUNT(*) AS n FROM topups WHERE status = 'pending'"), text: 'طلب شحن محفظة ينتظر اعتمادك', href: '#/finance?tab=topups' },
    { key: 'support', prio: 2, who: 'sara', n: count("SELECT COUNT(*) AS n FROM support_tickets WHERE status = 'open'"), text: 'رسالة حوّلها الموظفون للإدارة', href: '#/support' },
    { key: 'cancels', prio: 2, who: 'omar', n: count("SELECT COUNT(*) AS n FROM cancel_requests WHERE status = 'pending'"), text: 'طلب إلغاء ينتظر رد الشركة', href: '#/cancels?status=pending' },
    { key: 'review', prio: 2, who: 'sara', n: count("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending_review' AND created_at < ?", now - 2 * 3600000), text: 'إيصال عند الشركة أكثر من ساعتين بدون مراجعة', href: '#/review' },
    { key: 'blocked', prio: 3, who: 'khalid', n: blocked.length, text: 'شركة الحجز مقفول عليها (اشتراك أو رصيد أو حساب)', href: '#/finance?tab=balances' },
    { key: 'low_balance', prio: 3, who: 'khalid', n: lowBal, text: 'شركة رصيدها قرب يخلص', href: '#/finance?tab=balances' },
  ];
  return items.filter((x) => x.n > 0).sort((x, y) => x.prio - y.prio || y.n - x.n);
}

// ---------- المكتب ----------
function overview() {
  const today = sudanNow().date;
  const [a] = dayBounds(today);
  const now = Date.now();
  const items = openItems();
  const d = db.get();
  const last = d.prepare('SELECT employee, intent, created_at FROM ai_log WHERE employee = ? ORDER BY id DESC LIMIT 1');
  const emps = DESKS.map((e) => {
    const mine = items.filter((x) => x.who === e.key);
    const open = e.exec ? items.length : mine.reduce((s, x) => s + x.n, 0);
    const todayN = e.exec ? count('SELECT COUNT(*) AS n FROM ai_log WHERE created_at >= ?', a) : count('SELECT COUNT(*) AS n FROM ai_log WHERE employee = ? AND created_at >= ?', e.key, a);
    const week = e.exec ? 0 : count('SELECT COUNT(*) AS n FROM ai_log WHERE employee = ? AND created_at >= ?', e.key, now - 7 * 86400000);
    const l = e.exec ? null : last.get(e.key);
    let state = 'ready';
    if (e.exec) state = items.some((x) => x.prio === 1) ? 'alert' : items.length ? 'waiting' : 'ready';
    else if (l && now - l.created_at < 5 * MIN) state = 'working';
    else if (open) state = 'waiting';
    return {
      key: e.key, name: e.name, title: e.title, color: e.color, exec: Boolean(e.exec), state,
      stateAr: { working: 'بيشتغل الآن', waiting: 'محتاج قرارك', ready: 'جاهز', alert: 'في شي عاجل' }[state],
      today: todayN, week, open,
      lastDone: l ? { text: INTENT_AR[l.intent] || 'رد على عميل', at: l.created_at } : null,
      tasks: mine.slice(0, 3).map((x) => ({ n: x.n, text: x.text, href: x.href })),
    };
  });
  const feed = d.prepare('SELECT employee, intent, audience, handoff, created_at FROM ai_log ORDER BY id DESC LIMIT 14').all()
    .map((r) => ({ who: r.employee, name: (DESKS.find((x) => x.key === r.employee) || {}).name || r.employee, text: INTENT_AR[r.intent] || 'رد على عميل', audience: r.audience, handoff: Boolean(r.handoff), at: r.created_at }));
  return { employees: emps, feed, openItems: items, at: now };
}

// ---------- تقرير يحيى اليومي ----------
function report(date = sudanNow().date, boss = 'مجاهد') {
  const cur = dayMetrics(date), prev = dayMetrics(addDays(date, -1));
  const items = openItems();
  const [a, b] = dayBounds(date);
  const team = DESKS.filter((e) => !e.exec).map((e) => ({
    key: e.key, name: e.name, title: e.title,
    handled: count('SELECT COUNT(*) AS n FROM ai_log WHERE employee = ? AND created_at BETWEEN ? AND ?', e.key, a, b),
    handoffs: count('SELECT COUNT(*) AS n FROM ai_log WHERE employee = ? AND handoff = 1 AND created_at BETWEEN ? AND ?', e.key, a, b),
  }));
  const topRoutes = db.get().prepare(`SELECT fc.name AS fromCity, tc.name AS toCity, COUNT(tk.id) AS tickets FROM tickets tk JOIN orders o ON o.id = tk.order_id
    JOIN trips t ON t.id = tk.trip_id JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id
    WHERE o.status = 'confirmed' AND o.created_at BETWEEN ? AND ? GROUP BY t.from_city_id, t.to_city_id ORDER BY tickets DESC LIMIT 3`).all(a - 6 * 86400000, b);
  const metrics = [
    ['bookings', 'حجوزات مؤكدة', cur.bookings, prev.bookings, false],
    ['tickets', 'تذاكر', cur.tickets, prev.tickets, false],
    ['revenue', 'إيرادات زول سيوبر', cur.revenue, prev.revenue, true],
    ['sales', 'مبيعات التذاكر للشركات', cur.sales, prev.sales, true],
    ['newPassengers', 'مسافرون جدد', cur.newPassengers, prev.newPassengers, false],
    ['chats', 'محادثات الموظفين', cur.chats, prev.chats, false],
    ['cancelled', 'طلبات إلغاء', cur.cancelled, prev.cancelled, false],
  ].map(([key, label, v, p, isMoney]) => ({ key, label, value: v, prev: p, money: isMoney, delta: analytics.pct(v, p) }));

  // توصيات يحيى: قواعد واضحة من الأرقام — كل توصية معاها سببها والرابط
  const recs = [];
  const urgent = items.filter((x) => x.prio === 1);
  if (urgent.length) recs.push(`ابدأ بالعاجل: ${urgent.map((x) => `${x.n} ${x.text}`).join('، ')}.`);
  const topups = items.find((x) => x.key === 'topups');
  if (topups) recs.push(`اعتمد ${topups.n} طلب شحن بعد ما تتأكد من كشف الحساب — الشركات محتاجة الرصيد عشان الحجز يفضل مفتوح.`);
  const blocked = items.find((x) => x.key === 'blocked');
  if (blocked) recs.push(`${blocked.n} شركة الحجز مقفول عليها — خالد جاهز يوضح ليهم السبب، راجع «أرصدة الشركات».`);
  if (cur.bookings < prev.bookings && prev.bookings >= 3) recs.push('الحجوزات أقل من أمس — راجع الرحلات المتاحة الليلة وبكرة، وممكن تشجع الشركات على الإبراز.');
  if (cur.handoffs > 0) recs.push(`${cur.handoffs} عميل طلب يكلّم الإدارة اليوم — ردودهم في «الدعم».`);
  if (!recs.length) recs.push('كل شي ماشي تمام ومافي حاجة معلقة عليك. 👌');

  const head = `${new Date(Date.now() + 2 * 3600000).getUTCHours() < 12 ? 'صباح الخير' : 'مساء الخير'} يا ${boss}. دا ملخص يوم ${date}: ${cur.bookings} حجز مؤكد (${pctText(cur.bookings, prev.bookings)})، وإيرادات ${money(cur.revenue)} (${pctText(cur.revenue, prev.revenue)})، و${cur.tripsToday} رحلة مجدولة اليوم.`;
  return { date, headline: head, metrics, openItems: items, team, topRoutes, recommendations: recs };
}

// ---------- محادثة المالك مع يحيى ----------
const has = (t, ...ks) => ks.some((k) => t.includes(norm(k)));
function period(t) {
  const today = sudanNow().date;
  if (has(t, 'امس', 'أمس')) return { from: addDays(today, -1), to: addDays(today, -1), label: 'أمس' };
  if (has(t, 'الشهر', 'شهر', '30 يوم')) return { from: addDays(today, -29), to: today, label: 'آخر 30 يوم' };
  if (has(t, 'الاسبوع', 'اسبوع', '7 ايام')) return { from: addDays(today, -6), to: today, label: 'آخر 7 أيام' };
  return { from: today, to: today, label: 'اليوم' };
}
const SUGGEST = ['التقرير اليومي', 'شنو المطلوب مني؟', 'الإيرادات الأسبوع', 'حالة الشركات', 'أكثر الخطوط', 'شغل الفريق اليوم'];

async function chat(message, boss = 'مجاهد') {
  const raw = String(message || '').slice(0, 600);
  const t = norm(raw);
  const out = (text, actions = []) => ({ employee: { key: 'yahya', name: 'يحيى', role: 'المدير التنفيذي' }, text, actions, suggestions: SUGGEST });
  if (!t.trim()) return out(`اكتب سؤالك يا ${boss}.`);
  if (has(t, 'شكرا', 'مشكور', 'تسلم')) return out(`العفو يا ${boss}، أنا هنا طول الوقت. 🙏`);
  if (has(t, 'منو انت', 'من انت', 'شنو شغلك', 'تقدر تعمل شنو', 'عرفني')) {
    return out('أنا يحيى، المدير التنفيذي الإلكتروني لزول سيوبر. بتابع شغل سارة وعمر ونورة وخالد، وبجهّز ليك التقرير اليومي، وبنبهك على أي حاجة محتاجة قرارك (شحن، استرداد، تأخير، شركات مقفولة). ما بنفّذ عمليات مالية من المحادثة — القرار دائماً عندك.');
  }
  if (has(t, 'المطلوب', 'معلق', 'المعلقه', 'محتاج قراري', 'اعمل شنو', 'مهامي', 'العاجل', 'تنبيهات')) {
    const items = openItems();
    if (!items.length) return out('مافي حاجة معلقة عليك هسه — كل شي ماشي. 👌');
    return out(`عندك ${items.length} ${items.length === 1 ? 'موضوع' : 'مواضيع'}، مرتبة بالأولوية:\n${items.map((x, i) => `${i + 1}. ${x.n} ${x.text}${x.prio === 1 ? ' (عاجل)' : ''}`).join('\n')}`, items.slice(0, 4).map((x) => ({ label: x.text.split(' ').slice(0, 3).join(' '), href: x.href })));
  }
  if (has(t, 'تقرير', 'ملخص', 'الوضع', 'كيف اليوم', 'صباح الخير', 'مساء الخير', 'السلام عليكم', 'اهلا')) {
    const r = report(undefined, boss);
    return out(`${r.headline}\n\n${r.recommendations.map((x) => '• ' + x).join('\n')}`, [{ label: 'التقرير الكامل', href: '#/office' }]);
  }
  if (has(t, 'ايراد', 'الايرادات', 'الارباح', 'ارباح', 'دخل', 'عموله', 'العمولات', 'فلوس')) {
    const p = period(t);
    const rev = commerce.revenue(analytics.dayStart(p.from), analytics.dayEnd(p.to));
    const lines = Object.values(rev.byKind).map((k) => `• ${k.label}: ${money(k.total)} (${k.count} عملية)`);
    return out(`إيرادات زول سيوبر ${p.label}: ${money(rev.net)} صافي.\n${lines.join('\n') || 'مافي حركة في الفترة دي.'}${rev.refunds ? `\n• مُرجع للشركات: ${money(rev.refunds)}` : ''}`, [{ label: 'المركز المالي', href: '#/finance' }]);
  }
  if (has(t, 'حجز', 'حجوزات', 'تذاكر', 'مبيعات')) {
    const p = period(t);
    const a = analytics.dayStart(p.from), b = analytics.dayEnd(p.to);
    const n = count("SELECT COUNT(*) AS n FROM orders WHERE status = 'confirmed' AND created_at BETWEEN ? AND ?", a, b);
    const tk = count("SELECT COUNT(*) AS n FROM tickets tk JOIN orders o ON o.id = tk.order_id WHERE o.status = 'confirmed' AND o.created_at BETWEEN ? AND ?", a, b);
    const pend = count("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending_review'");
    return out(`${p.label}: ${n} حجز مؤكد فيها ${tk} تذكرة. وفي ${pend} إيصال عند الشركات ينتظر المراجعة هسه.`, [{ label: 'الحجوزات', href: '#/orders' }]);
  }
  if (has(t, 'شركه', 'الشركات', 'شركات')) {
    const cos = db.get().prepare('SELECT id, name FROM companies WHERE active = 1').all().map((c) => ({ ...c, st: commerce.companyStatus(c.id) }));
    const blocked = cos.filter((c) => !c.st.bookable);
    const wk = analytics.dayStart(addDays(sudanNow().date, -6));
    const top = db.get().prepare(`SELECT c.name, COUNT(tk.id) AS n FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id JOIN companies c ON c.id = t.company_id
      WHERE o.status = 'confirmed' AND o.created_at >= ? GROUP BY c.id ORDER BY n DESC LIMIT 3`).all(wk);
    return out(`عندنا ${cos.length} شركة شغالة، منها ${cos.filter((c) => c.st.verified).length} موثقة.\n${blocked.length ? `الحجز مقفول على ${blocked.length}:\n${blocked.map((c) => `• ${c.name}: ${c.st.reasons.join('، ')}`).join('\n')}` : 'كل الشركات الحجز مفتوح عليها ✓'}${top.length ? `\nالأكثر مبيعاً الأسبوع دا: ${top.map((x) => `${x.name} (${x.n})`).join('، ')}.` : ''}`, [{ label: 'شركات النقل', href: '#/companies' }, { label: 'أرصدة الشركات', href: '#/finance?tab=balances' }]);
  }
  if (has(t, 'خط', 'الخطوط', 'مسار', 'المسارات', 'مدن', 'وجهات')) {
    const wk = analytics.dayStart(addDays(sudanNow().date, -29));
    const r = db.get().prepare(`SELECT fc.name AS f, tc.name AS tt, COUNT(tk.id) AS n FROM tickets tk JOIN orders o ON o.id = tk.order_id JOIN trips t ON t.id = tk.trip_id
      JOIN cities fc ON fc.id = t.from_city_id JOIN cities tc ON tc.id = t.to_city_id WHERE o.status = 'confirmed' AND o.created_at >= ? GROUP BY t.from_city_id, t.to_city_id ORDER BY n DESC LIMIT 5`).all(wk);
    return out(r.length ? `أكثر الخطوط آخر 30 يوم:\n${r.map((x, i) => `${i + 1}. ${x.f} ← ${x.tt}: ${x.n} تذكرة`).join('\n')}` : 'لسه مافي تذاكر مؤكدة آخر 30 يوم.', [{ label: 'التقارير', href: '#/reports' }]);
  }
  if (has(t, 'متاخر', 'تاخير', 'التاخير', 'الرحلات الان', 'في الطريق')) {
    const live = analytics.liveTrips();
    const del = live.filter((x) => x.opStatus === 'delayed');
    return out(`${live.filter((x) => x.running).length} رحلة في الطريق الآن${del.length ? `، و${del.length} متأخرة:\n${del.map((x) => `• ${x.from} ← ${x.to} (${x.company}) ${x.opText}`).join('\n')}` : '، ومافي تأخير. ✓'}`, [{ label: 'الرحلات', href: '#/trips' }]);
  }
  if (has(t, 'شحن', 'المحافظ', 'محفظه', 'رصيد')) {
    const n = count("SELECT COUNT(*) AS n FROM topups WHERE status = 'pending'");
    const sum = db.get().prepare("SELECT COALESCE(SUM(amount),0) AS s FROM topups WHERE status = 'pending'").get().s;
    return out(n ? `في ${n} طلب شحن بمجموع ${money(sum)} ينتظر اعتمادك. اتأكد من كشف الحساب إن المبالغ وصلت قبل الاعتماد.` : 'مافي طلبات شحن معلقة.', [{ label: 'طلبات الشحن', href: '#/finance?tab=topups' }]);
  }
  if (has(t, 'الغاء', 'استرداد', 'استرجاع')) {
    const pend = count("SELECT COUNT(*) AS n FROM cancel_requests WHERE status = 'pending'");
    const appr = count("SELECT COUNT(*) AS n FROM cancel_requests WHERE status = 'approved'");
    return out(`طلبات الإلغاء: ${pend} تنتظر رد الشركة، و${appr} اتوافق عليها وتنتظر تحويل المبلغ للمسافر.`, [{ label: 'الإلغاء والاسترداد', href: '#/cancels' }]);
  }
  if (has(t, 'شكوي', 'شكاوي', 'الدعم', 'العملاء', 'رسائل')) {
    const open = db.get().prepare("SELECT name, message FROM support_tickets WHERE status = 'open' ORDER BY id DESC LIMIT 3").all();
    return out(open.length ? `في ${count("SELECT COUNT(*) AS n FROM support_tickets WHERE status = 'open'")} رسالة مفتوحة. آخرها:\n${open.map((x) => `• ${x.name || 'عميل'}: ${x.message.slice(0, 80)}`).join('\n')}` : 'مافي رسائل دعم مفتوحة. ✓', [{ label: 'الدعم', href: '#/support' }]);
  }
  if (has(t, 'الفريق', 'الموظفين', 'سارة', 'عمر', 'نوره', 'خالد', 'شغلهم')) {
    const r = report(undefined, boss);
    return out(`شغل الفريق اليوم:\n${r.team.map((e) => `• ${e.name} (${e.title}): ${e.handled} رد${e.handoffs ? `، حوّل ${e.handoffs} للإدارة` : ''}`).join('\n')}`, [{ label: 'المكتب الإلكتروني', href: '#/office' }]);
  }
  // سؤال ما معروف: الذكاء الاصطناعي (لو مفعّل) مع ملخص الأرقام، وإلا نطلب التوضيح — بدون تخمين
  const r = report(undefined, boss);
  const ai = await llm.answer({
    message: raw,
    system: `أنت يحيى، المدير التنفيذي الإلكتروني لـ«زول سيوبر» (تطبيق حجز تذاكر البصات والقطارات بين مدن السودان). بتكلم المالك ${boss} بلهجة سودانية مهذبة ومختصرة.
جاوب فقط من الأرقام دي، ولا تخمن رقم مش موجود، ولا توعد بتنفيذ أي عملية (اعتماد شحن أو استرداد أو تعديل) — القرار عند المالك من لوحة الإدارة.
الأرقام: ${JSON.stringify({ metrics: r.metrics.map((m) => `${m.label}: اليوم ${m.value}، أمس ${m.prev}`), openItems: r.openItems.map((x) => `${x.n} ${x.text}`), team: r.team.map((e) => `${e.name}: ${e.handled} رد`) })}`,
  }).catch(() => null);
  if (ai) return out(ai);
  return out(`ما فهمت قصدك بالضبط يا ${boss}. اسألني عن التقرير اليومي، أو الإيرادات، أو الحجوزات، أو الشركات، أو الخطوط، أو المطلوب منك — أو اختار من الأزرار تحت.`);
}

module.exports = { overview, report, chat, openItems, DESKS };
