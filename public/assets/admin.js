import {
  LOGO, logoTile, logoWhite, ICONS, esc, api, toast, money, dateLabel, timeLabel, addDays, sudanToday, busy, $, $$,
  renderLogin, currentUser, logout, sheet, confirmSheet, menuButton, orderCardHTML, bindOrderCards, mountPasswordForm, companyName, askReason,
  lineChart, barChart, donut, kpi, KICONS, download, vehicleName,
} from './core.js';

const app = document.getElementById('app');
let user;
const NAV = [
  ['الرئيسية', [['', 'لوحة القيادة', 'pulse'], ['office', 'المكتب الإلكتروني', 'office']]],
  ['التشغيل اليومي', [['trips', 'الرحلات', 'bus'], ['orders', 'الحجوزات والتذاكر', 'ticket'], ['review', 'الإيصالات', 'shield'], ['cancels', 'الإلغاء والاسترداد', 'x'], ['support', 'الدعم والرسائل', 'alert']]],
  ['العملاء والشركاء', [['passengers', 'المسافرون', 'users'], ['companies', 'شركات النقل', 'building'], ['reviews', 'التقييمات', 'star'], ['community', 'مجتمع زول سيوبر', 'users']]],
  ['المال', [['finance', 'المركز المالي', 'money'], ['pricing', 'الأسعار والعمولات', 'seat']]],
  ['التقارير', [['reports', 'التقارير والتحليلات', 'chart']]],
  ['النظام', [['audit', 'سجل العمليات والأمان', 'shield'], ['system', 'حالة النظام', 'pulse'], ['settings', 'الإعدادات', 'seat']]],
];
const STATUS = { held: 'في انتظار الدفع', pending_review: 'نراجع الإيصال', confirmed: 'مؤكد', rejected: 'مرفوض', expired: 'انتهت المهلة', cancelled: 'ملغي' };
const STATUS_PILL = { held: 'warn', pending_review: 'info', confirmed: 'ok', rejected: 'err', expired: 'gray', cancelled: 'err' };
let badges = {};
const ico = (k) => (KICONS[k] || '').replace('<svg', '<svg width="18" height="18"');

function shell(active, title, body, actions = '', sub = '') {
  app.innerHTML = `<div class="mobile-bar">${menuButton()}<b>${esc(title)}</b></div>
    <div class="drawer-backdrop" data-drawer-close></div>
    <div class="shell">
    <nav class="side" aria-label="أقسام الإدارة">
      <span class="brand">${logoWhite('admin')}<span>زول سيوبر<small style="display:block;font-size:11px;font-weight:500;opacity:.65">لوحة الإدارة</small></span></span>
      ${NAV.map(([g, items]) => `<span class="nav-group">${g}</span>${items.map(([k, l, i]) => `<a href="#/${k}" ${k === active ? 'aria-current="page"' : ''}>${ico(i)}${l}${badges[k] ? `<span class="count">${badges[k]}</span>` : ''}</a>`).join('')}`).join('')}
      <span class="grow"></span>
      <a href="#" data-logout>${ICONS.logout.replace('<svg', '<svg width="18" height="18"')}خروج</a>
    </nav>
    <section class="content"><div class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="toolbar">${actions}</div></div>${body}</section>
  </div>`;
  $('[data-logout]', app).addEventListener('click', (e) => { e.preventDefault(); logout(); });
}
const loading = (a, t) => shell(a, t, '<div class="kpis">' + '<div class="skeleton"></div>'.repeat(4) + '</div><div class="skeleton" style="min-height:240px"></div>');
async function guard(fn) {
  try { await fn(); } catch (e) {
    if (e.status === 401) { location.reload(); return; }
    const c = $('.content', app);
    if (c) { c.insertAdjacentHTML('beforeend', `<div class="alert err" role="alert">${esc(e.message)} <button class="btn soft sm" data-retry>إعادة المحاولة</button></div>`); const rb = c.querySelector('[data-retry]:last-of-type'); if (rb) rb.addEventListener('click', () => route()); } else toast(e.message, 'err');
  }
}
const pill = (cls, text) => `<span class="pill ${cls}">${esc(text)}</span>`;
const tsDate = (ms) => new Date(ms + 2 * 3600000).toISOString().slice(0, 10);
const tsTime = (ms) => new Date(ms).toLocaleTimeString('ar-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
const rangeSeg = (base, q) => { const d = q.days || '30'; return `<div class="seg" role="group" aria-label="الفترة">${[['7', '7 أيام'], ['30', '30 يوم'], ['90', '90 يوم']].map(([k, l]) => `<a href="#/${base}?days=${k}" ${d === k && !q.from ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</div>`; };
const DATA_NOTE = '<span class="data-note">● كل الأرقام من بيانات المنصة الفعلية — لا تقديرات</span>';
async function refreshBadges() {
  try {
    const d = await api('GET', '/api/admin/dashboard');
    badges = { review: d.pendingReview, support: d.openSupport, wallets: d.pendingTopups, finance: d.pendingTopups };
    const c = await api('GET', '/api/admin/cancel-requests?status=pending');
    badges.cancels = c.requests.length;
  } catch { /* */ }
}

// ---------- لوحة القيادة التنفيذية ----------
async function viewHome(q) {
  loading('', 'لوحة القيادة');
  const [o, off] = await Promise.all([api('GET', `/api/admin/overview?days=${q.days || 30}`), api('GET', '/api/admin/office').catch(() => ({ openItems: [] }))]);
  const k = o.kpis, al = o.alerts;
  badges = { ...badges, review: al.pendingReview, support: al.openSupport, wallets: al.pendingTopups, finance: al.pendingTopups, cancels: al.cancelRequests };
  shell('', 'لوحة القيادة', `
    <section class="panel decisions-panel"><header><h2>قرارات تنتظرك</h2><a class="btn soft sm" href="#/office">المكتب الإلكتروني ←</a></header>${decisionsTable(off.openItems || [])}</section>
    <div class="kpis">
      ${kpi({ label: 'المسافرون في الفترة', value: k.passengers.value.toLocaleString('en-US'), delta: k.passengers.delta, sub: `${k.passengers.total} إجمالاً`, icon: KICONS.users, href: '#/passengers' })}
      ${kpi({ label: 'الحجوزات المؤكدة', value: k.bookings.value.toLocaleString('en-US'), delta: k.bookings.delta, sub: `${k.bookings.tickets} تذكرة`, icon: KICONS.ticket, href: '#/orders' })}
      ${kpi({ label: 'إيرادات زول سيوبر', value: money(k.revenue.value), delta: k.revenue.delta, sub: 'عمولات ورسوم واشتراكات', icon: KICONS.money, tone: 'good', href: '#/finance' })}
      ${kpi({ label: 'مبيعات التذاكر (للشركات)', value: money(k.ticketSales.value), sub: 'تُدفع مباشرة لشركات النقل', icon: KICONS.money })}
      ${kpi({ label: 'شركات النقل', value: k.companies.value, sub: `${k.companies.verified} موثقة`, icon: KICONS.building, href: '#/companies' })}
      ${kpi({ label: 'الرحلات في الفترة', value: k.trips.value, sub: `${k.trips.upcoming} رحلة قادمة`, icon: KICONS.bus, href: '#/trips' })}
      ${kpi({ label: 'رحلات في الطريق الآن', value: k.activeTrips.value, sub: k.activeTrips.delayed ? `${k.activeTrips.delayed} متأخرة` : 'لا تأخير', icon: KICONS.route, tone: k.activeTrips.delayed ? 'bad' : '', href: '#/trips' })}
      ${kpi({ label: 'حجوزات معلقة', value: k.pending.value, sub: `${k.pending.review} إيصال تحت المراجعة`, icon: KICONS.clock, tone: k.pending.review ? 'warn' : '', href: '#/review' })}
      ${kpi({ label: 'حجوزات ملغية', value: k.cancelled.value, sub: 'في الفترة', icon: KICONS.x, href: '#/cancels' })}
      ${kpi({ label: 'رضا العملاء', value: k.satisfaction.count ? `${k.satisfaction.value}<small style="font-size:14px;color:var(--muted)"> / 5</small>` : '—', sub: `${k.satisfaction.count} تقييم`, icon: KICONS.star, href: '#/reviews' })}
    </div>
    <div class="cols">
      <section class="panel span-8"><header><h2>اتجاه الحجوزات</h2><span class="legend"><span><i style="background:#6C4AB6"></i>حجوزات مؤكدة</span></span></header>
        ${lineChart([{ name: 'الحجوزات', color: '#6C4AB6', data: o.series.bookings }])}</section>
      <section class="panel span-4"><header><h2>حسب وسيلة النقل</h2><span class="muted">تذاكر مؤكدة</span></header>
        ${donut(o.byKind.length ? o.byKind.map((x) => ({ name: x.label, v: x.n, color: x.kind === 'train' ? '#E0A800' : '#6C4AB6' })) : [{ name: 'بصات', v: 0, color: '#6C4AB6' }], { label: 'تذكرة' })}</section>
      <section class="panel span-6"><header><h2>إيرادات زول سيوبر اليومية</h2><span class="muted">عمولات ورسوم من محافظ الشركات</span></header>
        ${barChart(o.series.revenue, { color: '#E0A800', money: true })}</section>
      <section class="panel span-6"><header><h2>نمو المسافرين</h2><span class="muted">أرقام جديدة حجزت لأول مرة</span></header>
        ${lineChart([{ name: 'مسافرون جدد', color: '#0F9D94', data: o.series.newPassengers }])}</section>
      <section class="panel span-6"><header><h2>أفضل الخطوط</h2><span class="muted">بعدد التذاكر · السهم = التغيّر في الترتيب</span></header>
        ${o.topRoutes && o.topRoutes.length ? `<div class="table-wrap"><table class="rank"><thead><tr><th>#</th><th>الخط</th><th>تذاكر</th><th>المبيعات</th><th>التغيير</th></tr></thead><tbody>
        ${o.topRoutes.map((x) => `<tr><td><b>${x.rank}</b> ${rankMove(x)}</td><td>${esc(x.fromCity)} ← ${esc(x.toCity)}</td><td class="num">${nf(x.tickets)}</td><td class="num">${money(x.sales)}</td><td>${arrow(x.delta)}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty">مافي تذاكر في الفترة</div>'}</section>
      <section class="panel span-6"><header><h2>ترتيب شركات النقل</h2><span class="muted">بعدد التذاكر في الفترة</span></header>
        ${o.topCompanies && o.topCompanies.length ? `<div class="table-wrap"><table class="rank"><thead><tr><th>#</th><th>الشركة</th><th>تذاكر</th><th>المبيعات</th><th>التقييم</th><th>التغيير</th></tr></thead><tbody>
        ${o.topCompanies.map((x) => `<tr><td><b>${x.rank}</b> ${rankMove(x)}</td><td>${esc(x.name)}</td><td class="num">${nf(x.tickets)}</td><td class="num">${money(x.sales)}</td><td>${x.rating ? `★ ${x.rating}` : '<span class="muted">—</span>'}</td><td>${arrow(x.delta)}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty">مافي تذاكر في الفترة</div>'}</section>
      <section class="panel span-7"><header><h2>أحدث الحجوزات</h2><a class="btn soft sm" href="#/orders">الكل</a></header>
        ${o.recent.length ? `<div class="table-wrap"><table><thead><tr><th>الحجز</th><th>المسار</th><th>الشركة</th><th>المبلغ</th><th>الحالة</th></tr></thead><tbody>
        ${o.recent.map((x) => `<tr><td><b dir="ltr">${esc(x.ref)}</b><div class="muted">${esc(x.name)} · ${x.seats} مقعد</div></td><td>${esc(x.fromCity)} ← ${esc(x.toCity)}<div class="muted">${esc(dateLabel(x.departAt.slice(0, 10), false))} ${esc(timeLabel(x.departAt))}</div></td><td>${esc(x.company)}</td><td>${money(x.total)}</td><td>${pill(STATUS_PILL[x.status], x.statusText)}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty">لا توجد حجوزات بعد</div>'}</section>
      <section class="panel span-5"><header><h2>التشغيل المباشر</h2><span class="muted">رحلات اليوم والجارية</span></header>
        ${o.live.length ? `<div class="list">${o.live.map((t) => `<a href="#/trip/${t.id}" style="text-decoration:none;color:inherit">
          <span class="grow"><b>${esc(t.from)} ← ${esc(t.to)}</b><span class="muted" style="display:block">${esc(timeLabel(t.departAt))} · ${esc(t.company)} · صعد ${t.boarded}/${t.confirmed}</span></span>
          ${t.missing && t.departed ? pill('err', `${t.missing} ما صعد`) : ''}${pill(t.opStatus === 'delayed' ? 'err' : t.running ? 'ok' : t.opStatus === 'arrived' ? 'gray' : 'info', t.opText)}</a>`).join('')}</div>` : '<div class="empty">ما في رحلات اليوم</div>'}</section>
    </div>
    ${DATA_NOTE}`, rangeSeg('', q), `${esc(dateLabel(o.range.from, false))} — ${esc(dateLabel(o.range.to, false))} · مقارنة بالفترة السابقة`);
}

// ---------- إدارة الرحلات ----------
const TRIP_TABS = [['', 'الكل'], ['scheduled', 'مجدولة'], ['boarding', 'الصعود'], ['active', 'في الطريق'], ['delayed', 'متأخرة'], ['completed', 'مكتملة'], ['cancelled', 'ملغية']];
const TRIP_PILL = { scheduled: 'info', boarding: 'warn', active: 'ok', delayed: 'err', completed: 'gray', cancelled: 'err', departed: 'gray' };
let citiesCache = null;
async function viewTrips(q) {
  loading('trips', 'الرحلات');
  const [data, cos, cities] = await Promise.all([
    api('GET', `/api/admin/trips?${new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([, v]) => v)))}`),
    api('GET', '/api/admin/companies'), citiesCache || api('GET', '/api/cities')]);
  citiesCache = cities;
  const link = (extra) => `#/trips?${new URLSearchParams(Object.fromEntries(Object.entries({ ...q, ...extra }).filter(([, v]) => v)))}`;
  shell('trips', 'الرحلات', `
    <form class="toolbar panel" data-f style="padding:12px">
      <label class="field">من تاريخ<input class="input" type="date" name="from" value="${data.from}"></label>
      <label class="field">إلى<input class="input" type="date" name="to" value="${data.to}"></label>
      <label class="field">الشركة<select class="input" name="company"><option value="">كل الشركات</option>${cos.companies.map((c) => `<option value="${c.id}" ${String(c.id) === q.company ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label class="field">من مدينة<select class="input" name="fromCity"><option value="">الكل</option>${cities.cities.map((c) => `<option value="${c.id}" ${String(c.id) === q.fromCity ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label class="field">إلى مدينة<select class="input" name="toCity"><option value="">الكل</option>${cities.cities.map((c) => `<option value="${c.id}" ${String(c.id) === q.toCity ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <button class="btn" type="submit" style="align-self:flex-end">عرض</button>
    </form>
    <div class="seg" role="group" aria-label="حالة الرحلة">${TRIP_TABS.map(([k, l]) => `<a href="${link({ status: k })}" ${(q.status || '') === k ? 'aria-current="page"' : ''}>${l}${k && data.counts[k] ? ` (${data.counts[k]})` : ''}</a>`).join('')}</div>
    ${data.trips.length ? `<div class="table-wrap"><table><thead><tr><th>الرحلة</th><th>الشركة والمركبة</th><th>القيام ← الوصول</th><th>المقاعد</th><th>السعر</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${data.trips.map((t) => `<tr><td><b>${esc(t.from)} ← ${esc(t.to)}</b><div class="muted">${esc(t.station || '—')}</div></td>
      <td>${esc(t.company)}<div class="muted">${esc(vehicleName(t.kind, t.vehicle))}${t.plate ? ` · ${esc(t.plate)}` : ''}</div></td>
      <td>${esc(dateLabel(t.departAt.slice(0, 10), false))} · ${esc(timeLabel(t.departAt))}<div class="muted">${t.arriveAt ? `الوصول ${esc(timeLabel(t.arriveAt))}` : 'المدة غير محددة'}</div></td>
      <td><div class="row" style="gap:6px"><div class="bar" style="width:70px"><span style="width:${Math.round((t.confirmed / t.seatCount) * 100)}%"></span></div><b>${t.confirmed}/${t.seatCount}</b></div><div class="muted">${t.pending ? `${t.pending} معلّق · ` : ''}صعد ${t.boarded}</div></td>
      <td>${money(t.price)}</td><td>${pill(TRIP_PILL[t.state] || 'gray', t.stateText)}</td>
      <td><a class="btn soft sm" href="#/trip/${t.id}">المقاعد</a></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="panel empty">لا توجد رحلات بهذه الشروط</div>'}
    <span class="data-note">إنشاء الرحلات وتعديلها من لوحة كل شركة، لأن الشركة هي المسؤولة عن جدولها وأسعارها. من هنا تتابع وتراقب كل الشركات.</span>`, '', `${data.trips.length} رحلة · ${esc(dateLabel(data.from, false))} — ${esc(dateLabel(data.to, false))}`);
  $('[data-f]', app).addEventListener('submit', (e) => {
    e.preventDefault(); const f = e.currentTarget;
    location.hash = link({ from: f.from.value, to: f.to.value, company: f.company.value, fromCity: f.fromCity.value, toCity: f.toCity.value });
  });
}

// ---------- مقاعد الرحلة (عرض فقط) ----------
const SEAT_AR = { free: 'فاضي', unpaid: 'محجوز وما دفع', review: 'تحت المراجعة', paid: 'دفع', boarded: 'صعد' };
function seatCells(count) {
  const cells = []; let n = 1;
  while (n <= count) { const left = count - n + 1; if (left === 5) { for (let i = 0; i < 5; i++) cells.push(n++); break; } for (let c = 0; c < 5 && n <= count; c++) cells.push(c === 2 ? null : n++); }
  return cells;
}
async function viewTrip(id) {
  loading('trips', 'مقاعد الرحلة');
  const b = await api('GET', `/api/admin/trips/${id}/board`);
  const t = b.trip;
  const by = new Map(b.seats.map((x) => [x.seat, x]));
  shell('trips', `${t.from} ← ${t.to}`, `
    <div class="legend5">${['free', 'unpaid', 'review', 'paid', 'boarded'].map((k) => `<div><i class="dot ${k}"></i>${SEAT_AR[k]}<b>${b.counts[k]}</b></div>`).join('')}</div>
    <div class="board-wrap">
      <div class="board"><div class="bus-front"><span>الأمام</span><span>${esc(vehicleName(t.kind, t.vehicle))} · ${t.seatCount} مقعد</span></div>
        <div class="bgrid">${seatCells(t.seatCount).map((n) => { if (n === null) return '<span></span>'; const x = by.get(n); const st = x ? x.state : 'free'; return `<button type="button" class="bseat ${st} ${x && x.missing ? 'missing' : ''}" data-seat="${n}" aria-label="مقعد ${n}: ${SEAT_AR[st]}">${n}</button>`; }).join('')}</div></div>
      <div class="col">
        <div class="panel"><div class="facts">
          <div class="fact"><span>الحالة</span><b>${esc(t.live.statusText)}</b></div>
          <div class="fact"><span>القيام</span><b>${esc(dateLabel(t.departAt.slice(0, 10), false))} ${esc(timeLabel(t.departAt))}</b></div>
          <div class="fact"><span>الوصول المتوقع</span><b>${t.live.arriveAt ? esc(timeLabel(t.live.arriveAt)) : '—'}</b></div>
          <div class="fact"><span>السعر</span><b>${money(t.price)}</b></div>
          ${t.plate ? `<div class="fact"><span>اللوحة</span><b>${esc(t.plate)}</b></div>` : ''}
          ${t.live.location ? `<div class="fact"><span>آخر موقع</span><b><a target="_blank" rel="noopener" href="https://www.google.com/maps?q=${t.live.location.lat},${t.live.location.lng}">${t.live.location.stale ? 'قديم — ' : ''}قبل ${t.live.location.ageMin} د</a></b></div>` : ''}
        </div></div>
        ${b.missing.length ? `<div class="alert err">اتحركت والمقاعد ${b.missing.join('، ')} ما صعد ركابها.</div>` : ''}
        <div class="panel"><header><h2>سجل الحالة</h2></header>${t.live.events.length ? `<div class="list">${t.live.events.map((e) => `<div><span class="grow">${esc(e.text)}${e.note ? ` — ${esc(e.note)}` : ''}</span><span class="muted">${tsTime(e.at)}</span></div>`).join('')}</div>` : '<span class="muted">ما في تحديثات بعد</span>'}</div>
      </div>
    </div>`, '<a class="btn soft sm" href="#/trips">← كل الرحلات</a>', `${esc(t.vehicle)} · ${b.seats.length} حجز من ${t.seatCount}`);
  $$('.bseat', app).forEach((el) => el.addEventListener('click', () => {
    const x = by.get(Number(el.dataset.seat)); if (!x) return;
    sheet(`<div class="row between"><h2>مقعد ${x.seat} — ${esc(x.name)}</h2><button class="icon-btn light" data-close aria-label="إغلاق">${ICONS.close}</button></div>
      <div class="facts"><div class="fact"><span>الحالة</span><b>${esc(SEAT_AR[x.state])}</b></div><div class="fact"><span>الجوال</span><b dir="ltr">${esc(x.phone)}</b></div>
      <div class="fact"><span>رقم الحجز</span><b dir="ltr">${esc(x.ref)}</b></div><div class="fact"><span>رقم العملية</span><b dir="ltr">${esc(x.paymentRef || '—')}</b></div>
      <div class="fact"><span>الإثبات</span><b>${esc(x.idType)}</b></div><div class="fact"><span>السعر</span><b>${money(x.price)}</b></div></div>
      <a class="btn soft" href="#/orders?q=${encodeURIComponent(x.ref)}" data-close>افتح الحجز</a>`);
  }));
}

// ---------- المسافرون ----------
async function viewPassengers(q) {
  loading('passengers', 'المسافرون');
  const d = await api('GET', `/api/admin/passengers${q.q ? `?q=${encodeURIComponent(q.q)}` : ''}`);
  shell('passengers', 'المسافرون', `
    <form class="toolbar" data-s><input class="input grow" name="q" value="${esc(q.q || '')}" placeholder="ابحث بالاسم أو رقم الجوال" style="min-width:240px"><button class="btn" type="submit">بحث</button></form>
    <div class="alert info">المسافر في زول سيوبر ما محتاج حساب: بيحجز بجواله وإثباته. الدليل دا مبني من الحجوزات المؤكدة والملغية، والمرافقون بدون إثبات ما بيظهروا لوحدهم.</div>
    ${d.passengers.length ? `<div class="table-wrap"><table><thead><tr><th>المسافر</th><th>الحجوزات</th><th>رحلات ركبها</th><th>ملغية</th><th>آخر رحلة</th><th>الشركات</th><th></th></tr></thead><tbody>
    ${d.passengers.map((p) => `<tr><td><b>${esc(p.name)}</b><div class="muted" dir="ltr" style="text-align:right">${esc(p.phone)}</div></td><td>${p.orders}</td><td>${p.trips}</td><td>${p.cancelled ? pill('err', p.cancelled) : '0'}</td>
      <td>${p.lastTrip ? esc(dateLabel(p.lastTrip.slice(0, 10), false)) : '—'}</td><td>${p.companies}</td><td><button class="btn soft sm" data-p="${esc(p.phone)}" data-n="${esc(p.name)}">الملف</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="panel empty">لا يوجد مسافرون مطابقون</div>'}`, '', `${d.total} مسافر مسجل في الحجوزات`);
  $('[data-s]', app).addEventListener('submit', (e) => { e.preventDefault(); location.hash = `#/passengers?q=${encodeURIComponent(e.currentTarget.q.value.trim())}`; });
  $$('[data-p]', app).forEach((b) => b.addEventListener('click', () => guard(async () => {
    const p = await api('GET', `/api/admin/passengers/${encodeURIComponent(b.dataset.p)}`);
    sheet(`<div class="row between"><h2>${esc(b.dataset.n)}</h2><button class="icon-btn light" data-close aria-label="إغلاق">${ICONS.close}</button></div>
      <div class="row wrap"><span class="pill info" dir="ltr">${esc(p.phone)}</span><a class="btn soft sm" target="_blank" rel="noopener" href="https://wa.me/${esc(p.phone.replace(/\D/g, ''))}">واتساب</a></div>
      <h3 style="margin:0">سجل الحجوزات (${p.orders.length})</h3>
      <div class="list">${p.orders.map((o) => `<a href="#/orders?q=${encodeURIComponent(o.ref)}" data-close style="text-decoration:none;color:inherit"><span class="grow"><b>${esc(o.fromCity)} ← ${esc(o.toCity)}</b><span class="muted" style="display:block">${esc(dateLabel(o.departAt.slice(0, 10), false))} · ${esc(o.company)} · مقاعد ${esc(o.seats || '')} · <span dir="ltr">${esc(o.ref)}</span></span></span>${pill(STATUS_PILL[o.status], o.statusText)}</a>`).join('') || '<span class="muted">لا يوجد</span>'}</div>
      ${p.reviews.length ? `<h3 style="margin:0">تقييماته</h3>${p.reviews.map((r) => `<div class="small">${'★'.repeat(r.rating)} — ${esc(r.company)}${r.comment ? `: ${esc(r.comment)}` : ''}</div>`).join('')}` : ''}
      ${p.support.length ? `<h3 style="margin:0">رسائل الدعم</h3>${p.support.map((s2) => `<div class="small">${pill(s2.status === 'open' ? 'warn' : 'gray', s2.status === 'open' ? 'مفتوحة' : 'مغلقة')} ${esc(s2.message)}</div>`).join('')}` : ''}`);
  })));
}

// ---------- الإلغاء والاسترداد ----------
const CR_PILL = { pending: 'warn', approved: 'info', refunded: 'ok', rejected: 'err' };
async function viewCancels(q) {
  loading('cancels', 'الإلغاء والاسترداد');
  const st = q.status || '';
  const { requests } = await api('GET', `/api/admin/cancel-requests${st ? `?status=${st}` : ''}`);
  const mine = requests.filter((x) => x.collect === 'platform' && x.status === 'approved');
  shell('cancels', 'الإلغاء والاسترداد', `
    <div class="alert info">الحجوزات العادية: الشركة توافق وترجع المبلغ للمسافر (الفلوس دُفعت ليها). حجوزات «احجز لأهلك»: الشركة تقرر المبلغ، وإنت البتحوّله للمسافر لأن الفلوس في حساب زول سيوبر.</div>
    ${mine.length ? `<section class="panel decisions-panel"><header><h2>استرداد «احجز لأهلك» — دورك تحوّله (${mine.length})</h2></header>
      <div class="table-wrap"><table><thead><tr><th>الحجز</th><th>الشركة</th><th>المبلغ</th><th>يرجع على</th><th></th></tr></thead><tbody>
      ${mine.map((x) => `<tr><td><b dir="ltr">${esc(x.ref)}</b><div class="muted">${esc(x.name)} · <span dir="ltr">${esc(x.phone)}</span></div></td><td>${esc(x.company)}</td><td><b>${money(x.refundAmount)}</b></td><td class="small">${esc(x.refundTo || '')}</td>
        <td><button class="btn sm" data-arefund="${x.id}" data-amt="${x.refundAmount}" data-name="${esc(x.name)}">حوّلت — سجّل رقم التحويل</button></td></tr>`).join('')}
      </tbody></table></div></section>` : ''}
    <div class="seg">${[['', 'الكل'], ['pending', 'جديدة'], ['approved', 'تنتظر التحويل'], ['refunded', 'اترجعت'], ['rejected', 'مرفوضة']].map(([k, l]) => `<a href="#/cancels?status=${k}" ${st === k ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</div>
    ${requests.length ? `<div class="table-wrap"><table><thead><tr><th>الحجز</th><th>الشركة</th><th>الرحلة</th><th>السبب</th><th>المسترد</th><th>بيحوّله</th><th>الحالة</th><th>المدة</th></tr></thead><tbody>
    ${requests.map((x) => `<tr><td><b dir="ltr">${esc(x.ref)}</b><div class="muted">${esc(x.name)}</div></td><td>${esc(x.company)}</td><td>${esc(x.fromCity)} ← ${esc(x.toCity)}<div class="muted">${esc(dateLabel(x.departAt.slice(0, 10), false))}</div></td>
      <td style="white-space:normal;max-width:220px">${esc(x.reason)}</td><td>${x.status === 'approved' || x.status === 'refunded' ? money(x.refundAmount) : '—'}${x.refundRef ? `<div class="muted" dir="ltr">${esc(x.refundRef)}</div>` : ''}</td>
      <td>${x.collect === 'platform' ? pill('info', 'زول سيوبر') : '<span class="muted small">الشركة</span>'}</td>
      <td>${pill(CR_PILL[x.status], x.statusText)}</td><td class="muted">${x.refundedAt ? `${Math.max(1, Math.round((x.refundedAt - x.at) / 3600000))} ساعة` : `منذ ${Math.max(1, Math.round((Date.now() - x.at) / 3600000))} ساعة`}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="panel empty">لا توجد طلبات</div>'}`);
  $$('[data-arefund]', app).forEach((b) => b.addEventListener('click', () => {
    const s = sheet(`<h2>استرداد ${money(b.dataset.amt)} لـ ${esc(b.dataset.name)}</h2>
      <div class="alert info">حوّل المبلغ للمسافر من حساب زول سيوبر، واكتب رقم العملية هنا. بيظهر للمسافر في تذكرته.</div>
      <label class="field">رقم عملية التحويل<input class="input ltr" name="ref" maxlength="60" required></label>
      <div class="alert err" hidden></div><div class="row"><button class="btn grow" data-ok>تسجيل</button><button class="btn soft" data-close>رجوع</button></div>`);
    $('[data-ok]', s.el).addEventListener('click', async (ev) => {
      const err = $('.alert.err', s.el); err.hidden = true; busy(ev.currentTarget, true);
      try { await api('POST', `/api/admin/cancel-requests/${b.dataset.arefund}/refunded`, { refundRef: $('[name=ref]', s.el).value }); s.close(); toast('اتسجل الاسترداد'); route(); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; busy(ev.currentTarget, false); }
    });
  }));
}

// ---------- التقارير والتحليلات ----------
async function viewReports(q) {
  loading('reports', 'التقارير والتحليلات');
  const qs = q.from ? `from=${q.from}&to=${q.to}` : `days=${q.days || 30}`;
  const r = await api('GET', `/api/admin/reports?${qs}`);
  const t = r.totals;
  const maxRoute = Math.max(1, ...r.routes.map((x) => x.tickets));
  const totalRatings = r.ratings.reduce((a, x) => a + x.count, 0);
  shell('reports', 'التقارير والتحليلات', `
    <form class="toolbar" data-range><label class="field">من<input class="input" type="date" name="from" value="${r.range.from}"></label><label class="field">إلى<input class="input" type="date" name="to" value="${r.range.to}"></label><button class="btn soft" type="submit" style="align-self:flex-end">عرض الفترة</button></form>
    <div class="kpis">
      ${kpi({ label: 'التذاكر المؤكدة', value: t.tickets.toLocaleString('en-US'), icon: KICONS.ticket })}
      ${kpi({ label: 'مبيعات التذاكر', value: money(t.sales), sub: 'للشركات مباشرة', icon: KICONS.money })}
      ${kpi({ label: 'كل الحجوزات', value: t.orders, sub: `${t.confirmed} مؤكدة`, icon: KICONS.route })}
      ${kpi({ label: 'نسبة الإلغاء', value: `${t.cancelRate}%`, sub: `${t.cancelled} ملغي · ${t.rejected} مرفوض · ${t.expired} انتهت مهلته`, icon: KICONS.x, tone: t.cancelRate > 10 ? 'bad' : '' })}
    </div>
    <div class="cols">
      <section class="panel span-8"><header><h2>التذاكر والمبيعات يومياً</h2><span class="legend"><span><i style="background:#6C4AB6"></i>تذاكر</span></span></header>${lineChart([{ name: 'تذاكر', color: '#6C4AB6', data: r.daily.tickets }])}</section>
      <section class="panel span-4"><header><h2>توزيع التقييمات</h2><span class="muted">${totalRatings} تقييم</span></header>
        <div class="stack">${r.ratings.map((x) => `<div class="hbar"><span>${'★'.repeat(x.stars)}</span><span class="track"><span style="width:${totalRatings ? (x.count / totalRatings) * 100 : 0}%;background:var(--gold)"></span></span><b>${x.count}</b></div>`).join('')}</div></section>
      <section class="panel span-5"><header><h2>المسارات الأكثر طلباً</h2><button class="btn soft sm" data-csv="routes">${ico('download')}CSV</button></header>
        ${r.routes.length ? `<div class="stack">${r.routes.slice(0, 10).map((x) => `<div class="hbar"><span>${esc(x.route)}</span><span class="track"><span style="width:${(x.tickets / maxRoute) * 100}%"></span></span><b>${x.tickets}</b></div>`).join('')}</div>` : '<div class="empty">لا توجد بيانات</div>'}</section>
      <section class="panel span-7"><header><h2>أداء شركات النقل</h2><button class="btn soft sm" data-csv="performance">${ico('download')}CSV</button></header>
        <div class="table-wrap"><table><thead><tr><th>الشركة</th><th>رحلات</th><th>تذاكر</th><th>المبيعات</th><th>الامتلاء</th><th>ملغية</th><th>التقييم</th></tr></thead><tbody>
        ${r.perf.map((c) => `<tr><td><b>${esc(c.name)}</b></td><td>${c.trips}</td><td>${c.tickets}</td><td>${money(c.sales)}</td><td><div class="row" style="gap:6px"><div class="bar" style="width:60px"><span style="width:${c.occupancy}%"></span></div>${c.occupancy}%</div></td><td>${c.cancelled}</td><td>${c.ratingCount ? `★ ${c.rating} <span class="muted">(${c.ratingCount})</span>` : '—'}</td></tr>`).join('')}
        </tbody></table></div></section>
    </div>
    <section class="panel"><header><h2>تصدير البيانات</h2><span class="muted">ملفات CSV تفتح في Excel بالعربي</span></header>
      <div class="toolbar">
        <button class="btn soft" data-csv="bookings">${ico('download')}كل الحجوزات</button>
        <button class="btn soft" data-csv="routes">${ico('download')}المسارات</button>
        <button class="btn soft" data-csv="performance">${ico('download')}أداء الشركات</button>
        <button class="btn soft" data-csv="wallet">${ico('download')}حركة المحافظ والإيرادات</button>
      </div></section>
    ${DATA_NOTE}`, rangeSeg('reports', q), `${esc(dateLabel(r.range.from, false))} — ${esc(dateLabel(r.range.to, false))}`);
  $('[data-range]', app).addEventListener('submit', (e) => { e.preventDefault(); const f = e.currentTarget; location.hash = `#/reports?from=${f.from.value}&to=${f.to.value}`; });
  $$('[data-csv]', app).forEach((b) => b.addEventListener('click', () => guard(async () => { busy(b, true); try { await download(`/api/admin/export/${b.dataset.csv}?${qs}`, `${b.dataset.csv}.csv`); } finally { busy(b, false); } })));
}

// ---------- سجل العمليات والأمان ----------
async function viewAudit(q) {
  loading('audit', 'سجل العمليات والأمان');
  const k = q.kind || '';
  const d = await api('GET', `/api/admin/audit?${new URLSearchParams({ kind: k, q: q.q || '' })}`);
  const ROLE = { admin: 'إدارة', company: 'شركة', inspector: 'مضيف' };
  shell('audit', 'سجل العمليات والأمان', `
    <div class="kpis">
      ${kpi({ label: 'تسجيلات دخول (24 ساعة)', value: d.stats.logins24h, icon: KICONS.users })}
      ${kpi({ label: 'محاولات دخول فاشلة (24 ساعة)', value: d.stats.fails24h, icon: KICONS.alert, tone: d.stats.fails24h > 10 ? 'bad' : d.stats.fails24h ? 'warn' : '' })}
      ${kpi({ label: 'جلسات نشطة', value: d.stats.activeSessions, icon: KICONS.shield })}
    </div>
    <div class="toolbar"><div class="seg">${[['', 'كل العمليات'], ['security', 'الدخول والأمان'], ['fail', 'المحاولات الفاشلة']].map(([v, l]) => `<a href="#/audit?kind=${v}" ${k === v ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</div>
      <form data-s class="toolbar grow"><input class="input grow" name="q" value="${esc(q.q || '')}" placeholder="بحث في السجل"><button class="btn soft" type="submit">بحث</button></form></div>
    ${d.entries.length ? `<div class="table-wrap"><table><thead><tr><th>الوقت</th><th>العملية</th><th>المستخدم</th><th>التفاصيل</th></tr></thead><tbody>
    ${d.entries.map((e) => `<tr><td>${esc(dateLabel(tsDate(e.at), false))} <span class="muted">${tsTime(e.at)}</span></td><td>${e.action === 'auth.fail' ? pill('err', e.actionText) : esc(e.actionText)}</td>
      <td>${e.userName ? `${esc(e.userName)} <span class="muted">${esc(ROLE[e.role] || '')}${e.company ? ' · ' + esc(e.company) : ''}</span>` : '<span class="muted">—</span>'}</td>
      <td style="white-space:normal;max-width:360px" class="muted" dir="auto">${esc(String(e.detail).slice(0, 160))}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="panel empty">لا توجد سجلات</div>'}
    <span class="data-note">السجل للقراءة فقط ولا يمكن تعديله. آخر 300 عملية.</span>`);
  $('[data-s]', app).addEventListener('submit', (e) => { e.preventDefault(); location.hash = `#/audit?kind=${k}&q=${encodeURIComponent(e.currentTarget.q.value.trim())}`; });
}

// ---------- حالة النظام ----------
async function viewSystem() {
  loading('system', 'حالة النظام');
  const s = await api('GET', '/api/admin/system');
  const P = s.pending;
  shell('system', 'حالة النظام', `
    <div class="cols">
      <section class="panel span-7"><header><h2>الخدمات</h2></header>
        <div class="list">${s.services.map((x) => `<div><span class="grow"><b>${esc(x.name)}</b><span class="muted" style="display:block">${esc(x.detail)}</span></span>${x.off ? pill('gray', 'غير مفعّلة') : x.warn ? pill('warn', x.warnText || 'تعمل جزئياً') : x.ok ? pill('ok', 'تعمل') : pill('err', 'مشكلة')}</div>`).join('')}</div></section>
      <section class="panel span-5"><header><h2>مهام تنتظر</h2></header>
        <div class="list">
          <a href="#/review" style="color:inherit;text-decoration:none"><span class="grow">إيصالات تنتظر الشركات</span><b>${P.receipts}</b></a>
          <a href="#/wallets" style="color:inherit;text-decoration:none"><span class="grow">طلبات شحن محافظ</span><b>${P.topups}</b></a>
          <a href="#/support" style="color:inherit;text-decoration:none"><span class="grow">رسائل دعم مفتوحة</span><b>${P.support}</b></a>
          <a href="#/cancels" style="color:inherit;text-decoration:none"><span class="grow">طلبات إلغاء مفتوحة</span><b>${P.cancelRequests}</b></a>
          <div><span class="grow">بلاغات رحلات مفتوحة عند الشركات</span><b>${P.reports}</b></div>
        </div></section>
      <section class="panel span-7"><header><h2>النسخ الاحتياطية</h2><button class="btn soft sm" data-backup>نسخة احتياطية الآن</button></header>
        ${s.backups.length ? `<div class="list">${s.backups.map((b) => `<div><span class="grow" dir="ltr" style="text-align:right">${esc(b.file)}</span><span class="muted">${(b.size / 1024).toFixed(0)} KB</span></div>`).join('')}</div>` : '<span class="muted">ما في نسخ بعد</span>'}
        <span class="data-note">نسخة يومية تلقائية على قرص Railway الدائم، ونحتفظ بآخر 7 أيام.</span></section>
      <section class="panel span-5"><header><h2>حجم البيانات</h2></header>
        <div class="facts">${[['companies', 'شركات'], ['trips', 'رحلات'], ['orders', 'حجوزات'], ['tickets', 'تذاكر'], ['reviews', 'تقييمات'], ['audit', 'سجلات']].map(([k2, l]) => `<div class="fact"><span>${l}</span><b>${s.counts[k2].toLocaleString('en-US')}</b></div>`).join('')}</div></section>
    </div>`);
  $('[data-backup]', app).addEventListener('click', (e) => guard(async () => { busy(e.currentTarget, true); const b = await api('POST', '/api/admin/system/backup'); toast(b.ok ? 'تمت النسخة الاحتياطية' : 'فشلت النسخة', b.ok ? '' : 'err'); route(); }));
}

// ---------- مراجعة الإيصالات ----------
async function viewReview() {
  loading('review', 'الإيصالات');
  const { orders } = await api('GET', '/api/admin/orders?status=pending_review');
  badges.review = orders.length;
  const mine = orders.filter((o) => o.collect === 'platform'), theirs = orders.filter((o) => o.collect !== 'platform');
  shell('review', `إيصالات تنتظر المراجعة (${orders.length})`,
    `<h2 class="section-title">«احجز لأهلك» — دورك إنت تراجعها (${mine.length})</h2>
    <div class="alert info">المغترب حوّل لحساب زول سيوبر. اتأكد من كشف حسابنا إن رقم العملية والمبلغ وصلوا، بعدها أكّد الحجز — وحق التذاكر بيدخل في مستحقات الشركة للتحويل اليومي.</div>
    ${mine.length ? mine.map((o) => orderCardHTML(o, { showCompany: true, admin: true })).join('') : '<div class="all-clear">✓ ما في حجوزات أهل تنتظرك</div>'}
    <h2 class="section-title">إيصالات عند الشركات (${theirs.length})</h2>
    <div class="alert info">كل شركة تراجع إيصالات حجوزاتها العادية من لوحتها (الفلوس في حسابها). هنا تراقب، وتقدر تتدخل عند الحاجة.</div>
    ${theirs.length ? theirs.map((o) => orderCardHTML(o, { showCompany: true, admin: true })).join('') : '<div class="card empty">ما في إيصالات تنتظر</div>'}`,
    '<button class="btn soft sm" data-refresh>تحديث</button>');
  $('[data-refresh]', app).addEventListener('click', () => route());
  bindOrderCards(app, '/api/admin', route);
}

// ---------- كل الحجوزات ----------
async function viewOrders(q) {
  loading('orders', 'كل الحجوزات');
  const params = new URLSearchParams();
  if (q.status) params.set('status', q.status);
  if (q.q) params.set('q', q.q);
  const { orders } = await api('GET', `/api/admin/orders?${params}`);
  shell('orders', 'كل الحجوزات', `
    <form class="row wrap" data-filter>
      <input class="input grow" name="q" value="${esc(q.q || '')}" placeholder="رقم العملية، رقم الحجز، رمز المضيف، الإثبات أو الهاتف" style="min-width:220px">
      <select class="input" name="status" style="width:auto"><option value="">كل الحالات</option>${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${q.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <button class="btn" type="submit">بحث</button>
    </form>
    ${orders.length ? orders.map((o) => orderCardHTML(o, { showCompany: true, admin: true })).join('') : '<div class="card empty">لا توجد نتائج</div>'}`);
  $('[data-filter]', app).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const p = new URLSearchParams();
    if (f.q.value.trim()) p.set('q', f.q.value.trim());
    if (f.status.value) p.set('status', f.status.value);
    location.hash = `#/orders?${p}`;
  });
  bindOrderCards(app, '/api/admin', route);
}

// ---------- الأسعار وحساب زول سيوبر ----------
async function viewPricing() {
  loading('pricing', 'الأسعار وحساب زول سيوبر');
  const { pricing: p, account: a, familyFee } = await api('GET', '/api/admin/pricing');
  const num = (k, label, hint = '') => `<label class="field">${label}<input class="input ltr" name="${k}" inputmode="decimal" value="${p[k]}">${hint ? `<span class="muted small">${hint}</span>` : ''}</label>`;
  shell('pricing', 'الأسعار وحساب زول سيوبر', `
    <form class="stack" data-pricing novalidate style="max-width:760px">
      <div class="card"><h2>حساب زول سيوبر</h2><span class="muted small">بتحوّل عليه الشركات لشحن المحافظ، والمغتربين في «احجز لأهلك». لو فاضي، «احجز لأهلك» بتكون مقفولة.</span>
        <div class="grid2"><label class="field">اسم البنك<input class="input" name="bank" value="${esc(a.bank)}"></label>
        <label class="field">رقم الحساب<input class="input ltr" name="account" value="${esc(a.account)}"></label></div>
        <label class="field">اسم صاحب الحساب<input class="input" name="holder" value="${esc(a.holder)}"></label>
        <label class="field">ملاحظة تظهر مع الحساب (اختياري)<input class="input" name="note" value="${esc(a.note)}" maxlength="200"></label></div>
      <div class="card"><h2>«احجز لأهلك» وسعر الريال</h2>
        <div class="grid2">${num('family_fee_sar', 'الرسوم لكل تذكرة (ريال)')}${num('sar_rate', 'سعر الريال بالجنيه', 'حدّثه كلما تغير سعر الصرف')}</div>
        <span class="muted small">الرسوم الحالية لكل تذكرة: <b>${money(familyFee)}</b>. بيدفعها المغترب لحساب زول سيوبر — وما في عمولة على التذاكر.</span></div>
      <div class="card"><h2>الاشتراك الشهري للشركات</h2>
        <label class="switch"><span><b class="small" style="display:block">الاشتراك إلزامي لفتح الحجز</b><span class="muted small">إذا أوقفته يبقى الحجز مفتوحاً لكل الشركات بدون اشتراك</span></span><input type="checkbox" name="sub_required" ${p.sub_required ? 'checked' : ''}></label>
        <div class="grid2">${num('sub_month', 'سعر الشهر (جنيه)')}${num('sub_trial_days', 'أيام مجانية للشركة الجديدة')}</div></div>
      <div class="card"><h2>التوثيق (العلامة الزرقاء) ${ICONS.verified}</h2>
        <div class="grid3">${num('verify_1', 'شهر (جنيه)')}${num('verify_3', '3 أشهر (جنيه)')}${num('verify_6', '6 أشهر (جنيه)')}</div></div>
      <div class="card"><h2>الإبراز أعلى القائمة (إعلان)</h2>
        <div class="grid2">${num('promo_7', 'أسبوع (جنيه)')}${num('promo_30', 'شهر (جنيه)')}</div></div>
      <div class="card"><h2>المحفظة</h2><div class="grid2">${num('min_topup', 'أقل مبلغ للشحن (جنيه)')}</div></div>
      <div class="alert err" hidden></div>
      <button class="btn big" type="submit">حفظ الأسعار</button>
    </form>`);
  const f = $('[data-pricing]', app);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.alert.err', f); err.hidden = true;
    const keys = ['family_fee_sar', 'sar_rate', 'sub_month', 'sub_trial_days', 'verify_1', 'verify_3', 'verify_6', 'promo_7', 'promo_30', 'min_topup'];
    const pricing = Object.fromEntries(keys.map((k) => [k, Number(String(f[k].value).replace(/[^\d.]/g, ''))]));
    pricing.sub_required = f.sub_required.checked ? 1 : 0;
    const body = { pricing };
    if (f.account.value.trim()) body.account = { bank: f.bank.value, account: f.account.value, holder: f.holder.value, note: f.note.value };
    try { await api('PUT', '/api/admin/pricing', body); toast('تم حفظ الأسعار'); route(); }
    catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });
}

// ---------- إشراف مجتمع زول سيوبر ----------
async function viewCommunity(q) {
  loading('community', 'مجتمع زول سيوبر');
  const status = ['visible', 'hidden'].includes(q.status) ? q.status : 'all';
  const { posts } = await api('GET', `/api/admin/community?status=${status}`);
  const when = (ms) => new Date(ms + 2 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
  shell('community', 'مجتمع زول سيوبر', `
    <span class="muted small">اقتراحات وآراء المسافرين. ثبّت المفيد، ردّ رسمياً باسم «فريق زول سيوبر»، وأخفِ المسيء أو اللي فيه أرقام وبيانات شخصية.</span>
    <nav class="seg">${[['all', 'الكل'], ['visible', 'الظاهرة'], ['hidden', 'المخفية']].map(([k, l]) => `<a href="#/community?status=${k}" ${k === status ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
    ${posts.length ? posts.map((p) => `<article class="card ${p.hidden ? 'muted' : ''}" data-p="${p.id}">
      <div class="row between wrap"><b>${esc(p.author)}</b><span class="row"><span class="badge">${esc(p.kindText)}</span>${p.pinned ? '<span class="badge sun">مثبّت</span>' : ''}${p.hidden ? '<span class="badge gray">مخفي</span>' : ''}</span></div>
      <p style="margin:0;white-space:pre-line">${esc(p.body)}</p>
      <span class="muted small">${esc(when(p.createdAt))} · ❤️ ${p.likes} · 💬 ${p.comments}</span>
      ${p.allComments.length ? `<div class="stack" style="gap:6px">${p.allComments.map((c) => `<div class="row between wrap" style="background:var(--bg);border-radius:10px;padding:6px 10px">
        <span class="small ${c.hidden ? 'muted' : ''}"><b>${esc(c.author)}${c.official ? ' ✓' : ''}:</b> ${esc(c.body)}</span>
        <button class="btn ${c.hidden ? '' : 'danger'} sm" data-chide="${c.id}" data-to="${c.hidden ? 0 : 1}">${c.hidden ? 'إظهار' : 'إخفاء'}</button></div>`).join('')}</div>` : ''}
      <div class="row wrap">
        <button class="btn sm" data-reply>رد رسمي</button>
        <button class="btn soft sm" data-pin data-to="${p.pinned ? 0 : 1}">${p.pinned ? 'إلغاء التثبيت' : 'تثبيت'}</button>
        <button class="btn ${p.hidden ? '' : 'danger'} sm" data-hide data-to="${p.hidden ? 0 : 1}">${p.hidden ? 'إظهار' : 'إخفاء'}</button>
      </div>
    </article>`).join('') : '<div class="card empty">ما في منشورات</div>'}`);
  $$('[data-p]', app).forEach((card) => {
    const id = card.dataset.p;
    $('[data-hide]', card).addEventListener('click', (e) => guard(async () => { await api('POST', `/api/admin/community/${id}/hide`, { hidden: e.currentTarget.dataset.to === '1' }); toast('تم'); route(); }));
    $('[data-pin]', card).addEventListener('click', (e) => guard(async () => { await api('POST', `/api/admin/community/${id}/pin`, { pinned: e.currentTarget.dataset.to === '1' }); toast('تم'); route(); }));
    $('[data-reply]', card).addEventListener('click', () => {
      const sh = sheet(`<h2>رد فريق زول سيوبر</h2><span class="muted small">الرد بيظهر تحت المنشور باسم «فريق زول سيوبر» لكل المسافرين.</span>
        <label class="field">الرد<textarea class="input" name="body" maxlength="600" rows="4"></textarea></label>
        <div class="alert err" hidden></div><div class="row"><button class="btn grow" data-ok>نشر الرد</button><button class="btn soft" data-close>رجوع</button></div>`);
      sh.el.querySelector('[data-ok]').addEventListener('click', async () => {
        try { await api('POST', `/api/admin/community/${id}/reply`, { body: sh.el.querySelector('[name=body]').value }); sh.close(); toast('اتنشر الرد'); route(); }
        catch (ex) { const er = sh.el.querySelector('.alert'); er.textContent = ex.message; er.hidden = false; }
      });
    });
  });
  $$('[data-chide]', app).forEach((b) => b.addEventListener('click', () => guard(async () => { await api('POST', `/api/admin/community/comments/${b.dataset.chide}/hide`, { hidden: b.dataset.to === '1' }); toast('تم'); route(); })));
}

// ---------- مراقبة التقييمات ----------
async function viewReviews() {
  loading('reviews', 'التقييمات');
  const { reviews } = await api('GET', '/api/admin/reviews');
  shell('reviews', 'تقييمات المسافرين', `
    <span class="muted small">كل تقييم مربوط بحجز حقيقي ركب صاحبه. أخفِ التقييم المسيء أو اللي فيه بيانات شخصية — الإخفاء بيشيله من البحث ومن متوسط الشركة.</span>
    ${reviews.length ? reviews.map((v) => `<article class="card ${v.hidden ? 'muted' : ''}">
      <div class="row between wrap"><b>${esc(v.company)}</b><span class="stars">${'★'.repeat(v.rating)}<span class="off">${'★'.repeat(5 - v.rating)}</span></span></div>
      ${v.comment ? `<p style="margin:0">${esc(v.comment)}</p>` : ''}
      <span class="muted small">${esc(v.author || 'مسافر')} · ${esc(v.fromCity)} ← ${esc(v.toCity)} · حجز <span dir="ltr">${esc(v.ref)}</span></span>
      ${v.reply ? `<span class="small">رد الشركة: ${esc(v.reply)}</span>` : ''}
      <div class="row"><button class="btn ${v.hidden ? '' : 'danger'} sm" data-hide="${v.id}" data-to="${v.hidden ? 0 : 1}">${v.hidden ? 'إظهار' : 'إخفاء'}</button>${v.hidden ? '<span class="badge gray">مخفي</span>' : ''}</div>
    </article>`).join('') : '<div class="card empty">لسه ما في تقييمات</div>'}`);
  $$('[data-hide]', app).forEach((b) => b.addEventListener('click', () => guard(async () => {
    await api('POST', `/api/admin/reviews/${b.dataset.hide}/hide`, { hidden: b.dataset.to === '1' }); toast('تم'); route();
  })));
}

// ---------- رسائل الدعم ----------
const EMP_NAME = { sara: 'سارة', omar: 'عمر', noura: 'نورة', yahya: 'يحيى', khalid: 'خالد', somaya: 'سارة', samia: 'نورة' };
async function viewSupport(q) {
  loading('support', 'رسائل الدعم');
  const status = q.status === 'closed' ? 'closed' : 'open';
  const { tickets } = await api('GET', `/api/admin/support?status=${status}`);
  shell('support', 'رسائل حوّلها الموظفون الإلكترونيون', `
    <nav class="status-tabs"><a href="#/support" ${status === 'open' ? 'aria-current="page"' : ''}>مفتوحة</a><a href="#/support?status=closed" ${status === 'closed' ? 'aria-current="page"' : ''}>مغلقة</a></nav>
    ${tickets.length ? tickets.map((t) => `<article class="order-card ${status === 'open' ? 'pending' : ''}">
      <div class="row between wrap"><b>${esc(t.name)}</b><span class="badge">${t.audience === 'company' ? 'شركة' : 'مسافر'} · عبر ${esc(EMP_NAME[t.employee] || t.employee)}</span></div>
      <div class="facts"><div class="fact"><span>الجوال</span><b dir="ltr" style="text-align:right">${esc(t.phone)}</b></div>
        <div class="fact"><span>التاريخ</span><b>${esc(dateLabel(new Date(t.at + 2 * 3600000).toISOString().slice(0, 10), false))}</b></div></div>
      <div class="alert info" style="white-space:pre-line">${esc(t.message)}</div>
      ${t.transcript ? `<details><summary class="small" style="cursor:pointer">المحادثة كاملة</summary><div class="muted small" style="white-space:pre-line;margin-top:6px">${esc(t.transcript)}</div></details>` : ''}
      <div class="row wrap"><a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/${esc(String(t.phone).replace(/\D/g, ''))}">رد على واتساب</a>
        ${status === 'open' ? `<button class="btn soft sm" data-close-ticket="${t.id}">تم الحل — أغلق</button>` : ''}</div>
    </article>`).join('') : '<div class="card empty">لا توجد رسائل</div>'}`);
  $$('[data-close-ticket]', app).forEach((b) => b.addEventListener('click', () => guard(async () => {
    await api('POST', `/api/admin/support/${b.dataset.closeTicket}/close`); toast('تم الإغلاق'); route();
  })));
}

// ---------- الشركات ----------
async function viewCompanies() {
  loading('companies', 'الشركات');
  const { companies } = await api('GET', '/api/admin/companies');
  const act = companies.filter((c) => c.active);
  shell('companies', 'شركات النقل', `
    <div class="kpis">
      ${kpi({ label: 'شركات نشطة', value: act.length, sub: `${companies.length - act.length} موقوفة`, icon: KICONS.building })}
      ${kpi({ label: 'موثقة', value: companies.filter((c) => c.verified).length, icon: KICONS.shield, tone: 'good' })}
      ${kpi({ label: 'الحجز مفتوح', value: act.filter((c) => c.bookable).length, sub: `${act.filter((c) => !c.bookable).length} مقفول`, icon: KICONS.ticket, tone: act.some((c) => !c.bookable) ? 'warn' : '' })}
      ${kpi({ label: 'تذاكر آخر 30 يوم', value: companies.reduce((a, c) => a + c.tickets30, 0), icon: KICONS.route })}
    </div>
    ${companies.length ? `<div class="table-wrap"><table>
    <thead><tr><th>الشركة</th><th>المسؤول</th><th>الأسطول والرحلات</th><th>الأداء</th><th>الجاهزية</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${companies.map((c) => `<tr><td>${companyName(c.name, c.verified)}<div class="muted" dir="ltr" style="text-align:right">${esc(c.phone)}</div></td><td style="white-space:normal">${esc(String(c.owner || '').split(' · ')[0])}<div class="muted" dir="ltr" style="text-align:right">${esc(String(c.owner || '').split(' · ')[1] || '')}</div></td>
      <td>${c.vehicles} مركبة<div class="muted">${c.upcomingTrips} رحلة قادمة</div></td>
      <td>${c.tickets30} تذكرة/30 يوم<div class="muted">${c.ratingCount ? `★ ${c.rating} (${c.ratingCount})` : 'بدون تقييم'}</div></td>
      <td>${c.bookable ? pill('ok', 'الحجز مفتوح') : `<span title="${esc(c.reasons.join('، '))}">${pill('warn', 'مقفول')}</span>`}<div class="muted">${c.payReady ? 'حساب الاستلام ✓' : 'حساب الاستلام ناقص'} · ${c.hasPolicies ? 'السياسات ✓' : 'بدون سياسات'}</div></td>
      <td>${c.active ? pill('ok', 'نشطة') : pill('gray', 'موقوفة')}</td>
      <td><div class="row">
      <button class="btn ${c.active ? 'danger' : 'soft'} sm" data-toggle="${c.id}" data-on="${c.active ? 0 : 1}">${c.active ? 'إيقاف' : 'تفعيل'}</button></div></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="panel empty">ما في شركات بعد. أضف أول شركة.</div>'}`, '<button class="btn sm" data-new>+ شركة جديدة</button>');
  $('[data-new]', app).addEventListener('click', newCompany);
  $$('[data-toggle]', app).forEach((b) => b.addEventListener('click', () => guard(async () => {
    const on = b.dataset.on === '1';
    if (!on && !(await confirmSheet('إيقاف الشركة؟ تختفي رحلاتها من البحث ولا يستطيع موظفوها الدخول.', 'إيقاف', true))) return;
    await api('PATCH', `/api/admin/companies/${b.dataset.toggle}`, { active: on }); route();
  })));
}

function newCompany() {
  const s = sheet(`<div class="row between"><h2>شركة جديدة</h2><button class="icon-btn light" data-close aria-label="إغلاق">${ICONS.close}</button></div>
    <form class="stack" novalidate>
      <label class="field">اسم الشركة<input class="input" name="name" required></label>
      <label class="field">هاتف الشركة<input class="input ltr" name="phone" type="tel" required></label>
      <div class="alert info">ما في عمولة على التذاكر: الشركة بتدفع الاشتراك الشهري (أول شهر مجاني) وتشتري التوثيق والإبراز من محفظتها.</div>
      <h3 style="margin:4px 0 0">حساب مسؤول الشركة</h3>
      <div class="grid2"><label class="field">الاسم<input class="input" name="ownerName" required></label>
      <label class="field">رقم الهاتف (للدخول)<input class="input ltr" name="ownerPhone" type="tel" required></label></div>
      <label class="field">كلمة المرور (8 أحرف على الأقل)<input class="input" name="ownerPassword" type="text" autocomplete="new-password" required></label>
      <div class="alert err" hidden></div>
      <button class="btn big" type="submit">إنشاء الشركة</button>
    </form>`);
  const f = $('form', s.el);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.alert', f); err.hidden = true;
    const btn = $('button[type=submit]', f); busy(btn, true);
    try {
      await api('POST', '/api/admin/companies', {
        name: f.name.value, phone: f.phone.value,
        ownerName: f.ownerName.value, ownerPhone: f.ownerPhone.value, ownerPassword: f.ownerPassword.value,
      });
      s.close(); toast('تم إنشاء الشركة. أرسل للمسؤول رابط /company مع رقمه وكلمة المرور'); route();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { busy(btn, false); }
  });
}

// ---------- الإعدادات ----------
function viewSettings() {
  shell('settings', 'الإعدادات', `
    <div data-password></div>
    <div class="alert info" style="max-width:640px">حسابات الاستلام تكتبها كل شركة من لوحتها: المسافر يحوّل لحساب الشركة مباشرة، وفي «احجز لأهلك» يحوّل لحساب زول سيوبر وإنت تحوّل للشركة.</div>
    <form class="card" style="max-width:640px" data-city novalidate>
      <h2>إضافة مدينة</h2>
      <div class="row"><input class="input grow" name="name" placeholder="اسم المدينة" maxlength="40" required><button class="btn" type="submit">إضافة</button></div>
      <div class="alert err" hidden></div>
    </form>`);
  mountPasswordForm($('[data-password]', app));
  const cf = $('[data-city]', app);
  cf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.alert', cf); err.hidden = true;
    try { await api('POST', '/api/admin/cities', { name: cf.name.value }); toast('تمت إضافة المدينة'); cf.reset(); }
    catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });
}

// ---------- أدوات مشتركة للصفحات الجديدة ----------
const nf = (n) => Math.round(n || 0).toLocaleString('en-US');
const arrow = (d, { invert = false } = {}) => {
  if (d === null || d === undefined) return '<span class="delta flat">—</span>';
  const good = invert ? d < 0 : d > 0;
  if (d === 0) return '<span class="delta flat" dir="ltr">● 0%</span>';
  return `<span class="delta ${good ? 'up' : 'down'}" dir="ltr">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}%</span>`;
};
const rankMove = (x) => {
  if (!x.prevRank) return '<span class="rank-move new" title="جديد في الترتيب">جديد</span>';
  const m = x.prevRank - x.rank;
  if (!m) return '<span class="rank-move same" title="نفس الترتيب">●</span>';
  return `<span class="rank-move ${m > 0 ? 'up' : 'down'}" title="${m > 0 ? 'طلع' : 'نزل'} ${Math.abs(m)}">${m > 0 ? '▲' : '▼'}${Math.abs(m)}</span>`;
};
const PRIO = { 1: ['err', 'عاجل'], 2: ['warn', 'اليوم'], 3: ['info', 'متابعة'] };
const timeAgo = (ms) => {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (m < 1) return 'الآن';
  if (m < 60) return `قبل ${m} د`;
  const h = Math.round(m / 60);
  return h < 24 ? `قبل ${h} س` : `قبل ${Math.round(h / 24)} يوم`;
};
const decisionsTable = (items) => items.length ? `<div class="table-wrap"><table class="decisions"><thead><tr><th>الأولوية</th><th>الموضوع</th><th>العدد</th><th>المسؤول</th><th></th></tr></thead><tbody>
  ${items.map((x) => `<tr class="prio-${x.prio}"><td>${pill(PRIO[x.prio][0], PRIO[x.prio][1])}</td><td>${esc(x.text)}</td><td><b class="num">${x.n}</b></td>
    <td><span class="who"><span class="avatar av-${esc(x.who)}">${esc((EMP_NAME[x.who] || '؟')[0])}</span>${esc(EMP_NAME[x.who] || '')}</span></td>
    <td><a class="btn soft sm" href="${esc(x.href)}">افتح <span aria-hidden="true">←</span></a></td></tr>`).join('')}
  </tbody></table></div>` : '<div class="all-clear">✓ مافي أي حاجة معلّقة عليك — كل شي ماشي.</div>';

// ---------- المكتب الإلكتروني ----------
const STATE_CLS = { working: 'working', waiting: 'waiting', ready: 'ready', alert: 'alert' };
const khClock = () => new Date().toLocaleTimeString('ar-u-nu-latn', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Africa/Khartoum' });
let officeTimer = null, officeLive = null;
function deskHTML(e) {
  const bubble = e.exec
    ? (e.open ? `بيتابع ${e.open} ${e.open === 1 ? 'موضوع' : 'مواضيع'} محتاجة قرارك` : 'كل الفريق شغال تمام')
    : e.state === 'working' && e.lastDone ? `بيشتغل: ${e.lastDone.text}` : e.tasks[0] ? `${e.tasks[0].n} ${e.tasks[0].text}` : e.lastDone ? `آخر شغل: ${e.lastDone.text}` : 'جاهز لأي عميل';
  return `<a class="desk s-${STATE_CLS[e.state] || 'ready'}${e.exec ? ' exec' : ''}" href="${e.exec ? '#/office' : `#/support`}" style="--c:${esc(e.color)}" data-key="${esc(e.key)}">
    <div class="d-bubble" data-f="bubble">${esc(bubble)}</div>
    <div class="d-scene" aria-hidden="true">
      <div class="d-monitor"><div class="d-screen"><i></i><i></i><i></i><i></i></div><div class="d-stand"></div></div>
      <div class="d-person"><span class="d-head">${esc(e.name[0])}</span><span class="d-body"></span></div>
      <div class="d-desk"></div>
    </div>
    <div class="d-plate"><b>${esc(e.name)}</b><small>${esc(e.title)}</small></div>
    <div class="d-drawers">
      <div><span>${e.exec ? 'ردود الفريق اليوم' : 'أنجز اليوم'}</span><b class="num" data-f="today">${nf(e.today)}</b></div>
      <div><span>${e.exec ? 'تنتظر قرارك' : 'محتاج قرارك'}</span><b class="num" data-f="open">${nf(e.open)}</b></div>
      ${e.exec ? '' : `<div><span>هذا الأسبوع</span><b class="num" data-f="week">${nf(e.week)}</b></div>`}
    </div>
    <div class="d-tag"><span class="dot"></span><span data-f="state">${esc(e.stateAr)}</span></div>
  </a>`;
}
function feedHTML(feed) {
  if (!feed.length) return '<span class="muted">أول ما الموظفين يردوا على عميل، شغلهم بيظهر هنا مباشرة.</span>';
  return feed.map((f) => `<span class="tk"><b class="av-text-${esc(f.who)}">${esc(f.name)}</b> ${esc(f.text)}${f.audience === 'company' ? ' (شركة)' : ''}${f.handoff ? ' ← حوّل للإدارة' : ''} <small>${timeAgo(f.at)}</small></span>`).join('');
}
async function viewOffice() {
  loading('office', 'المكتب الإلكتروني');
  const [o, rep] = await Promise.all([api('GET', '/api/admin/office'), api('GET', '/api/admin/office/report')]);
  const exec = o.employees.find((e) => e.exec);
  const team = o.employees.filter((e) => !e.exec);
  const board = (emps) => `<span>بيشتغلوا الآن <b class="num">${emps.filter((e) => e.state === 'working').length}</b></span><span>جاهزين <b class="num">${emps.filter((e) => e.state === 'ready').length}</b></span><span>محتاجين قرارك <b class="num">${o.openItems.length}</b></span><span>ردود اليوم <b class="num">${nf(exec ? exec.today : 0)}</b></span>`;
  shell('office', 'المكتب الإلكتروني', `
    <section class="office" aria-label="المكتب الإلكتروني">
      <div class="o-wall">
        <div class="o-sign"><b>زول سيوبر</b><small>المكتب الإلكتروني · ${o.employees.length} موظفين</small></div>
        <div class="o-board" data-board>${board(o.employees)}</div>
        <div class="o-clock"><b class="num" data-clock>${khClock()}</b><small>توقيت الخرطوم</small></div>
      </div>
      <div class="o-floor">
        <div class="o-exec">${exec ? deskHTML(exec) : ''}<span class="o-exec-label">مكتب المدير التنفيذي</span></div>
        <div class="o-desks" data-desks>${team.map(deskHTML).join('')}</div>
      </div>
      <div class="o-ticker"><span class="live"><span class="dot"></span>مباشر</span><div class="tk-track" data-feed>${feedHTML(o.feed)}</div></div>
    </section>

    <div class="cols">
      <section class="panel span-7 yahya-report">
        <header><h2><span class="avatar av-yahya">ي</span> تقرير يحيى اليومي</h2><span class="muted">${esc(dateLabel(rep.date, false))}</span></header>
        <p class="yr-head">${esc(rep.headline)}</p>
        <div class="table-wrap"><table class="metrics"><thead><tr><th>المؤشر</th><th>اليوم</th><th>أمس</th><th>التغيير</th></tr></thead><tbody>
          ${rep.metrics.map((m) => `<tr><td>${esc(m.label)}</td><td><b class="num">${m.money ? money(m.value) : nf(m.value)}</b></td><td class="muted num">${m.money ? money(m.prev) : nf(m.prev)}</td><td>${arrow(m.delta, { invert: m.key === 'cancelled' })}</td></tr>`).join('')}
        </tbody></table></div>
        <h3 class="sub-h">توصيات يحيى</h3>
        <ol class="recs">${rep.recommendations.map((r) => `<li>${esc(r)}</li>`).join('')}</ol>
        <h3 class="sub-h">قرارات تنتظرك</h3>
        ${decisionsTable(rep.openItems)}
        <h3 class="sub-h">شغل الفريق اليوم</h3>
        <div class="table-wrap"><table><thead><tr><th>الموظف</th><th>القسم</th><th>ردود</th><th>حوّل للإدارة</th></tr></thead><tbody>
          ${rep.team.map((e) => `<tr><td><span class="who"><span class="avatar av-${esc(e.key)}">${esc(e.name[0])}</span>${esc(e.name)}</span></td><td class="muted">${esc(e.title)}</td><td><b class="num">${nf(e.handled)}</b></td><td class="num">${nf(e.handoffs)}</td></tr>`).join('')}
        </tbody></table></div>
      </section>
      <section class="panel span-5 yahya-chat">
        <header><h2>اسأل يحيى</h2><span class="muted">للمالك فقط · ما بينفّذ عمليات مالية</span></header>
        <div class="yc-log" data-ylog aria-live="polite"></div>
        <div class="yc-sugg" data-ysugg></div>
        <form class="chat-form" data-yform novalidate><input class="input" name="m" maxlength="600" autocomplete="off" placeholder="مثلاً: شنو المطلوب مني اليوم؟" aria-label="رسالتك ليحيى"><button class="btn" type="submit">إرسال</button></form>
      </section>
    </div>`, '<button class="btn soft sm" data-orefresh>تحديث</button>', 'الموظفون الإلكترونيون شغالين ٢٤ ساعة — كل رقم هنا من شغلهم الفعلي');

  // يحيى: محادثة محفوظة في الجلسة
  const KEY = 'rh_yahya';
  let log; try { log = JSON.parse(sessionStorage.getItem(KEY)) || []; } catch { log = []; }
  const ylog = $('[data-ylog]', app), sugg = $('[data-ysugg]', app), form = $('[data-yform]', app);
  const SUG = ['التقرير اليومي', 'شنو المطلوب مني؟', 'الإيرادات الأسبوع', 'حالة الشركات', 'أكثر الخطوط', 'شغل الفريق اليوم'];
  const paint = () => {
    ylog.innerHTML = log.map((m) => m.me ? `<div class="msg me"><div class="bubble">${esc(m.text)}</div></div>`
      : `<div class="msg bot"><span class="avatar av-yahya">ي</span><div><div class="who">يحيى</div><div class="bubble">${esc(m.text)}</div>${m.actions && m.actions.length ? `<div class="chat-actions">${m.actions.map((a) => `<a href="${esc(a.href)}">${esc(a.label)}</a>`).join('')}</div>` : ''}</div></div>`).join('');
    ylog.scrollTop = ylog.scrollHeight;
  };
  sugg.innerHTML = SUG.map((s) => `<button type="button" class="chip" data-s="${esc(s)}">${esc(s)}</button>`).join('');
  const ask = async (text) => {
    if (!text.trim()) return;
    log.push({ me: true, text }); paint();
    try { const r = await api('POST', '/api/admin/office/chat', { message: text }); log.push({ text: r.text, actions: r.actions }); }
    catch (e) { log.push({ text: e.message }); }
    log = log.slice(-30); try { sessionStorage.setItem(KEY, JSON.stringify(log)); } catch { /* */ }
    paint();
  };
  if (!log.length) log.push({ text: `أهلاً يا ${((f) => (f && !f.startsWith('ال') ? f : 'مجاهد'))(String(user.name || '').trim().split(/\s+/)[0])}، أنا يحيى. اسألني عن الوضع اليوم، الإيرادات، الشركات، أو أي حاجة محتاجة قرارك.` });
  paint();
  sugg.addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (b) ask(b.dataset.s); });
  form.addEventListener('submit', (e) => { e.preventDefault(); const v = form.m.value; form.m.value = ''; ask(v); });
  $('[data-orefresh]', app).addEventListener('click', () => route());

  // تحديث حي بدون إعادة رسم الصفحة كلها
  clearInterval(officeTimer); clearInterval(officeLive);
  officeTimer = setInterval(() => {
    const c = $('[data-clock]', app);
    if (!c) { clearInterval(officeTimer); return; }
    c.textContent = khClock();
  }, 1000);
  officeLive = setInterval(async () => {
    const desks = $('[data-desks]', app);
    if (!desks) { clearInterval(officeLive); return; }
    if (document.hidden) return;
    try {
      const n = await api('GET', '/api/admin/office');
      const all = n.employees;
      $('[data-board]', app).innerHTML = board(all);
      const ex = all.find((e) => e.exec);
      const execBox = $('.o-exec', app);
      if (ex && execBox) execBox.innerHTML = deskHTML(ex) + '<span class="o-exec-label">مكتب المدير التنفيذي</span>';
      desks.innerHTML = all.filter((e) => !e.exec).map(deskHTML).join('');
      $('[data-feed]', app).innerHTML = feedHTML(n.feed);
    } catch { /* الشبكة: نحاول المرة الجاية */ }
  }, 8000);
}

// ---------- المركز المالي ----------
const FIN_TABS = [['overview', 'الملخص وقائمة الدخل', 'chart'], ['topups', 'طلبات الشحن', 'upload'], ['balances', 'أرصدة الشركات', 'building'], ['payouts', 'مستحقات الشركات', 'calendar'], ['ledger', 'دفتر الحركات', 'book'], ['integrity', 'سلامة الدفاتر', 'shield']];
const FIN_PRESETS = [['today', 'اليوم'], ['yesterday', 'أمس'], ['week', 'آخر 7 أيام'], ['month', 'هذا الشهر'], ['last_month', 'الشهر الماضي'], ['year', 'هذا العام']];
const finQS = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== null)).toString();
function finShell(tab, q, body, { period = true, sub = '' } = {}) {
  const preset = q.from ? '' : (q.preset || (tab === 'ledger' ? 'month' : 'week'));
  const tabs = `<nav class="fin-tabs" aria-label="أقسام المركز المالي">${FIN_TABS.map(([k, l, i]) => `<a href="#/finance?${finQS({ tab: k, preset: q.preset, from: q.from, to: q.to })}" ${k === tab ? 'aria-current="page"' : ''}>${ico(i)}${l}${k === 'topups' && badges.wallets ? `<span class="count">${badges.wallets}</span>` : ''}</a>`).join('')}</nav>`;
  const bar = period ? `<form class="fin-period" data-fperiod>
      <div class="seg" role="group" aria-label="الفترة">${FIN_PRESETS.map(([k, l]) => `<a href="#/finance?${finQS({ tab, preset: k, company: q.company, kind: q.kind })}" ${preset === k ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</div>
      <span class="grow"></span>
      <label class="small muted">من</label><input class="input" type="date" name="from" value="${esc(q.from || '')}">
      <label class="small muted">إلى</label><input class="input" type="date" name="to" value="${esc(q.to || '')}">
      <button class="btn soft sm" type="submit">عرض</button>
    </form>` : '';
  shell('finance', 'المركز المالي', `${tabs}${bar}${body}`, '', sub || 'كل الأرقام من دفتر المحافظ (لا يُعدّل ولا يُحذف) — قيمة التذاكر تُدفع للشركات مباشرة');
  const f = $('[data-fperiod]', app);
  if (f) f.addEventListener('submit', (e) => { e.preventDefault(); if (!f.from.value || !f.to.value) { toast('اختار التاريخين'); return; } location.hash = `#/finance?${finQS({ tab, from: f.from.value, to: f.to.value, company: q.company, kind: q.kind })}`; });
}
async function viewFinance(q) {
  const tab = FIN_TABS.some(([k]) => k === q.tab) ? q.tab : 'overview';
  loading('finance', 'المركز المالي');
  if (tab === 'overview') return finOverview(q);
  if (tab === 'topups') return finTopups(q);
  if (tab === 'balances') return finBalances(q);
  if (tab === 'payouts') return finPayouts(q);
  if (tab === 'ledger') return finLedger(q);
  return finIntegrity(q);
}
async function finOverview(q) {
  const s = await api('GET', `/api/admin/finance/summary?${finQS({ preset: q.preset, from: q.from, to: q.to })}`);
  const I = s.income, V = s.volume;
  const maxCo = Math.max(1, ...s.byCompany.map((c) => c.net));
  finShell('overview', q, `
    <div class="kpis">
      ${kpi({ label: 'صافي إيرادات زول سيوبر', value: money(I.net), delta: I.netDelta, sub: `${esc(s.period.label)} · مقارنة بالفترة السابقة`, icon: KICONS.money, tone: 'good' })}
      ${kpi({ label: 'مبيعات التذاكر (للشركات)', value: money(V.sales), delta: V.salesDelta, sub: `${nf(V.orders)} حجز · متوسط التذكرة ${money(V.avgTicket)}`, icon: KICONS.ticket })}
      ${kpi({ label: 'التذاكر المؤكدة', value: nf(V.tickets), delta: V.ticketsDelta, sub: `نسبة إيرادنا من المبيعات ${V.takeRate}%`, icon: KICONS.bus })}
      ${kpi({ label: 'شحن المحافظ المعتمد', value: money(V.topupAmount), sub: `${nf(V.topups)} عملية · ${s.pendingTopups.count ? `${s.pendingTopups.count} تنتظر (${money(s.pendingTopups.amount)})` : 'مافي شحن معلق'}`, icon: KICONS.upload, tone: s.pendingTopups.count ? 'warn' : '', href: '#/finance?tab=topups' })}
    </div>
    <div class="cols">
      <section class="panel span-7"><header><h2>قائمة الدخل</h2><span class="muted">${esc(s.period.from)} ← ${esc(s.period.to)} · السابقة ${esc(s.period.prevFrom)} ← ${esc(s.period.prevTo)}</span></header>
        <div class="table-wrap"><table class="income"><thead><tr><th>البند</th><th>عمليات</th><th>الفترة الحالية</th><th>الفترة السابقة</th><th>التغيير</th></tr></thead><tbody>
          ${I.lines.map((l) => `<tr><td>${esc(l.label)}</td><td class="num muted">${nf(l.count)}</td><td class="num">${money(l.value)}</td><td class="num muted">${money(l.prev)}</td><td>${arrow(l.delta)}</td></tr>`).join('')}
          <tr class="subtotal"><td>إجمالي الإيرادات</td><td></td><td class="num">${money(I.gross)}</td><td class="num muted">${money(I.prevGross)}</td><td>${arrow(I.grossDelta)}</td></tr>
          <tr><td>ناقص: مبالغ رجعت للشركات (حجوزات قديمة ملغية)</td><td></td><td class="num money-out"><span dir="ltr">−${money(I.refunds)}</span></td><td class="num muted"><span dir="ltr">−${money(I.prevRefunds)}</span></td><td></td></tr>
          <tr class="total"><td>صافي الإيرادات</td><td></td><td class="num">${money(I.net)}</td><td class="num muted">${money(I.prevNet)}</td><td>${arrow(I.netDelta)}</td></tr>
        </tbody></table></div>
        ${I.adjustments.credited || I.adjustments.debited ? `<p class="muted small">تعديلات يدوية من الإدارة (خارج الإيرادات): +${money(I.adjustments.credited)} / −${money(I.adjustments.debited)}</p>` : ''}
        <div class="row wrap" style="margin-top:10px"><button class="btn soft sm" data-fcsv>${ico('download')}تصدير حركة الفترة CSV</button></div>
      </section>
      <section class="panel span-5"><header><h2>الإيرادات اليومية</h2><span class="muted">من محافظ الشركات</span></header>${barChart(s.series.revenue, { color: '#6C4AB6', money: true })}
        <header style="margin-top:14px"><h2>مبيعات التذاكر اليومية</h2></header>${lineChart([{ name: 'المبيعات', color: '#E0A800', data: s.series.sales }])}</section>
      <section class="panel span-12"><header><h2>الإيرادات حسب الشركة</h2><span class="muted">مرتبة من الأعلى</span></header>
        ${s.byCompany.length ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>الشركة</th><th>تذاكر</th><th>مبيعاتها</th><th>اشتراك وتوثيق وإبراز</th><th>رسوم احجز لأهلك</th><th>مُرجع</th><th>صافي لنا</th><th style="width:22%">الحصة</th></tr></thead><tbody>
        ${s.byCompany.map((c, i) => `<tr><td class="muted">${i + 1}</td><td><b>${esc(c.name)}</b></td><td class="num">${nf(c.tickets)}</td><td class="num">${money(c.sales)}</td><td class="num">${money(c.fees)}</td><td class="num">${money(c.family + (c.legacy || 0))}</td><td class="num ${c.refunds ? 'money-out' : 'muted'}">${c.refunds ? `<span dir="ltr">−${money(c.refunds)}</span>` : '—'}</td><td class="num"><b>${money(c.net)}</b></td>
          <td><div class="bar"><span style="width:${Math.max(2, Math.round((c.net / maxCo) * 100))}%"></span></div></td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty">مافي إيرادات في الفترة دي</div>'}</section>
    </div>`);
  $('[data-fcsv]', app).addEventListener('click', (e) => guard(async () => { busy(e.currentTarget, true); try { await download(`/api/admin/export/wallet?from=${s.period.from}&to=${s.period.to}`, `wallet-${s.period.from}-${s.period.to}.csv`); } finally { busy(e.currentTarget, false); } }));
}
async function finTopups(q) {
  const tops = await api('GET', '/api/admin/topups?status=pending');
  const total = tops.topups.reduce((a, t) => a + t.amount, 0);
  finShell('topups', q, `
    <div class="status-grid"><div class="stat ${tops.topups.length ? 'alertish' : ''}"><span>طلبات تنتظر الاعتماد</span><b>${tops.topups.length}</b></div><div class="stat"><span>مجموع المبالغ المطلوبة</span><b>${money(total)}</b></div></div>
    <div class="alert info">قبل الاعتماد: افتح كشف حساب زول سيوبر واتأكد إن رقم العملية والمبلغ وصلوا فعلاً. لو الواصل أقل من المطلوب، اعتمد الواصل بس.</div>
    ${tops.topups.length ? `<div class="table-wrap"><table><thead><tr><th>الشركة</th><th>رقم العملية</th><th>المبلغ</th><th>التاريخ</th><th>الإيصال</th><th></th></tr></thead><tbody>
      ${tops.topups.map((t) => `<tr data-topup="${t.id}"><td><b>${esc(t.company)}</b></td><td><b dir="ltr">${esc(t.paymentRef)}</b></td><td class="num">${money(t.amount)}</td><td>${esc(dateLabel(tsDate(t.at), false))} <span class="muted small">${esc(tsTime(t.at))}</span></td>
        <td><button class="btn soft sm" data-show>عرض الإيصال</button></td>
        <td><div class="row"><button class="btn sm" data-approve>اعتماد</button><button class="btn danger sm" data-reject>رفض</button></div></td></tr>
        <tr class="receipt-row" hidden data-imgrow="${t.id}"><td colspan="6"><div data-img></div></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="all-clear">✓ مافي طلبات شحن معلقة</div>'}`, { period: false });
  $$('[data-topup]', app).forEach((row) => {
    const id = row.dataset.topup;
    const t = tops.topups.find((x) => String(x.id) === String(id));
    $('[data-show]', row).addEventListener('click', async () => {
      const r = $(`[data-imgrow="${id}"]`, app); r.hidden = !r.hidden; if (r.hidden) return;
      const box = $('[data-img]', r); box.innerHTML = '<div class="spinner"></div>';
      try { const blob = await api('GET', `/api/admin/topups/${id}/receipt`, undefined, { blob: true }); box.innerHTML = `<img class="receipt-img" alt="صورة إيصال الشحن" src="${URL.createObjectURL(blob)}">`; }
      catch (e) { box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
    });
    $('[data-approve]', row).addEventListener('click', () => {
      const s = sheet(`<h2>اعتماد شحن ${esc(t.company)}</h2>
        <div class="alert info">اتأكد من كشف حساب زول سيوبر إن العملية <b dir="ltr">${esc(t.paymentRef)}</b> وصلت فعلاً قبل الاعتماد.</div>
        <label class="field">المبلغ الواصل فعلاً (ج)<input class="input ltr" name="amount" inputmode="numeric" value="${t.amount}"></label>
        <span class="muted small">المطلوب ${money(t.amount)}. لو الواصل أقل، اكتب الواصل فقط.</span>
        <div class="alert err" hidden></div>
        <div class="row"><button class="btn grow" data-ok>اعتماد وإضافة للرصيد</button><button class="btn soft" data-close>رجوع</button></div>`);
      s.el.querySelector('[data-ok]').addEventListener('click', async (ev) => {
        const err = s.el.querySelector('.alert.err'); err.hidden = true; busy(ev.currentTarget, true);
        try {
          const amount = Number(String(s.el.querySelector('[name=amount]').value).replace(/[^\d]/g, ''));
          await api('POST', `/api/admin/topups/${id}/approve`, { amount }); s.close(); toast(`أُضيف ${money(amount)} لرصيد الشركة`); await refreshBadges(); route();
        } catch (ex) { err.textContent = ex.message; err.hidden = false; busy(ev.currentTarget, false); }
      });
    });
    $('[data-reject]', row).addEventListener('click', () => askReason('سبب رفض طلب الشحن', ['المبلغ لم يصل', 'الإيصال غير واضح', 'رقم العملية غير صحيح'],
      async (reason) => { await api('POST', `/api/admin/topups/${id}/reject`, { reason }); toast('تم الرفض'); await refreshBadges(); route(); }));
  });
}
async function finBalances(q) {
  const { companies, minTopup } = await api('GET', '/api/admin/finance/balances');
  const sum = companies.reduce((a, c) => a + c.balance, 0);
  const LV = { neg: ['err', 'بالسالب'], low: ['warn', 'قرب يخلص'], ok: ['ok', 'كافي'] };
  finShell('balances', q, `
    <div class="status-grid">
      <div class="stat"><span>مجموع أرصدة الشركات</span><b>${money(sum)}</b><span>أموال مدفوعة مقدماً</span></div>
      <div class="stat ${companies.some((c) => c.level === 'neg') ? 'alertish' : ''}"><span>رصيد بالسالب</span><b>${companies.filter((c) => c.level === 'neg').length}</b></div>
      <div class="stat"><span>رصيد قرب يخلص</span><b>${companies.filter((c) => c.level === 'low').length}</b><span>أقل من ${money(minTopup)} أو أقل من 7 أيام</span></div>
      <div class="stat"><span>الحجز مقفول</span><b>${companies.filter((c) => !c.bookable).length}</b></div>
    </div>
    <div class="table-wrap"><table><thead><tr><th>الشركة</th><th>الرصيد</th><th>الحالة</th><th>صرف 30 يوم</th><th>متوسط يومي</th><th>يكفي لـ</th><th>آخر شحن</th><th>الاشتراك</th><th>الحجز</th><th></th></tr></thead><tbody>
    ${companies.map((c) => `<tr><td>${companyName(c.name, c.verified)}</td>
      <td class="num"><b class="${c.balance < 0 ? 'money-out' : ''}">${money(c.balance)}</b></td>
      <td>${pill(LV[c.level][0], LV[c.level][1])}</td>
      <td class="num">${money(c.spend30)}</td><td class="num muted">${money(c.dailySpend)}</td>
      <td class="num">${c.runwayDays === null ? '<span class="muted">—</span>' : `${c.runwayDays} يوم`}</td>
      <td>${c.lastTopup ? `${money(c.lastTopup.amount)} <span class="muted small">${esc(dateLabel(tsDate(c.lastTopup.at), false))}</span>` : '<span class="muted">لم تشحن</span>'}</td>
      <td>${c.subscriptionActive ? `<span class="badge ok">حتى ${esc(dateLabel(tsDate(c.subscriptionUntil), false))}</span>` : '<span class="badge err">منتهي</span>'}</td>
      <td>${c.bookable ? '<span class="badge ok">مفتوح</span>' : `<span class="badge sun" title="${esc(c.reasons.join('، '))}">مقفول</span>`}</td>
      <td><div class="row"><a class="btn soft sm" href="#/finance?tab=ledger&preset=year&company=${c.id}">الحركة</a><button class="btn soft sm" data-adjust="${c.id}" data-name="${esc(c.name)}">تعديل</button></div></td></tr>`).join('')}
    </tbody></table></div>`, { period: false });
  $$('[data-adjust]', app).forEach((b) => b.addEventListener('click', () => {
    const s = sheet(`<h2>تعديل رصيد ${esc(b.dataset.name)}</h2>
      <div class="alert info">التعديل اليدوي ما بيتحسب إيراد، وبيتسجل في الدفتر وسجل العمليات باسمك.</div>
      <label class="field">المبلغ (موجب للإضافة، سالب للخصم)<input class="input ltr" name="amount" inputmode="numeric" placeholder="مثال: 500000 أو -20000"></label>
      <label class="field">السبب<input class="input" name="note" maxlength="200" placeholder="مثال: رصيد ترحيبي"></label>
      <div class="alert err" hidden></div><div class="row"><button class="btn grow" data-ok>حفظ</button><button class="btn soft" data-close>رجوع</button></div>`);
    $('[data-ok]', s.el).addEventListener('click', async () => {
      try { await api('POST', `/api/admin/wallets/${b.dataset.adjust}/adjust`, { amount: Number($('[name=amount]', s.el).value), note: $('[name=note]', s.el).value }); s.close(); toast('تم التعديل'); route(); }
      catch (ex) { const e = $('.alert.err', s.el); e.textContent = ex.message; e.hidden = false; }
    });
  }));
}
async function finPayouts(q) {
  const { companies } = await api('GET', '/api/admin/payouts');
  const owed = companies.filter((c) => c.owed > 0);
  const total = owed.reduce((a, c) => a + c.owed, 0);
  finShell('payouts', q, `
    <div class="alert info">في «احجز لأهلك» المغترب بيدفع لحساب زول سيوبر. بعد ما تأكد الحجز، حق التذاكر (كل المبلغ ناقص رسوم الخدمة) بيبقى مستحق للشركة. حوّل لكل شركة يومياً وسجّل رقم التحويل — ولو حجز اتلغى بعد التحويل، الفرق بيتخصم تلقائياً من التحويل الجاي.</div>
    <div class="status-grid">
      <div class="stat ${owed.length ? 'alertish' : ''}"><span>لازم يتحوّل للشركات الآن</span><b>${money(total)}</b><span>${owed.length} شركة</span></div>
      <div class="stat"><span>اتحوّل للشركات حتى الآن</span><b>${money(companies.reduce((a, c) => a + c.paidTotal, 0))}</b></div>
      ${companies.some((c) => c.owed < 0) ? `<div class="stat"><span>شركات عليها مبلغ (إلغاء بعد التحويل)</span><b class="money-out">${companies.filter((c) => c.owed < 0).length}</b><span>بيتخصم تلقائياً</span></div>` : ''}
    </div>
    ${companies.length ? `<div class="table-wrap"><table><thead><tr><th>الشركة</th><th>المستحق الآن</th><th>حجوزات</th><th>حساب الاستلام</th><th>آخر تحويل</th><th></th></tr></thead><tbody>
      ${companies.map((c) => `<tr><td><b>${esc(c.name)}</b></td>
        <td><b class="num ${c.owed < 0 ? 'money-out' : c.owed > 0 ? 'money-in' : ''}">${c.owed < 0 ? '−' : ''}${money(Math.abs(c.owed))}</b>${c.owed < 0 ? '<div class="muted small">عليها — يتخصم</div>' : ''}</td>
        <td class="num">${c.lines}</td>
        <td class="small">${c.account.account ? `${esc(c.account.bank)} · <b dir="ltr">${esc(c.account.account)}</b><div class="muted">${esc(c.account.holder)}</div>` : '<span class="badge err">ما كتبت حساب</span>'}</td>
        <td class="small">${c.last ? `${money(c.last.amount)} <span class="muted">${esc(dateLabel(tsDate(c.last.at), false))}</span>` : '<span class="muted">—</span>'}</td>
        <td><button class="btn ${c.owed > 0 ? '' : 'soft'} sm" data-pay="${c.id}">${c.owed > 0 ? 'الكشف والتحويل' : 'الكشف'}</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="all-clear">✓ لسه ما في حجوزات «احجز لأهلك» مؤكدة</div>'}`, { period: false, sub: 'حق تذاكر «احجز لأهلك» — زول سيوبر بتحصّله وبتحوّله للشركات' });
  $$('[data-pay]', app).forEach((b) => b.addEventListener('click', () => guard(async () => {
    const c = companies.find((x) => String(x.id) === b.dataset.pay);
    const { statement: st, history } = await api('GET', `/api/admin/payouts/${c.id}`);
    const sh = sheet(`<div class="row between"><h2>كشف ${esc(c.name)}</h2><button class="icon-btn light" data-close aria-label="إغلاق">${ICONS.close}</button></div>
      ${st.lines.length ? `<div class="table-wrap"><table><thead><tr><th>الحجز</th><th>الرحلة</th><th>البيان</th><th>المبلغ</th></tr></thead><tbody>
        ${st.lines.map((l) => `<tr><td><b dir="ltr">${esc(l.ref)}</b><div class="muted small">${esc(l.contact)} · ${l.seats} مقعد</div></td><td class="small">${esc(l.route)}<div class="muted">${esc(dateLabel(l.departAt.slice(0, 10), false))}</div></td><td class="small">${esc(l.text)}</td>
          <td><b class="${l.amount < 0 ? 'money-out' : 'money-in'}" dir="ltr">${l.amount < 0 ? '−' : '+'}${nf(Math.abs(l.amount))}</b></td></tr>`).join('')}
        <tr class="total"><td colspan="3"><b>الصافي</b></td><td><b dir="ltr">${st.owed < 0 ? '−' : ''}${nf(Math.abs(st.owed))}</b></td></tr>
      </tbody></table></div>` : '<div class="empty">ما في بنود معلقة</div>'}
      ${st.owed > 0 ? `<div class="alert info" style="flex-direction:column;align-items:stretch"><span>حوّل <b>${money(st.owed)}</b> للحساب دا، بعدها سجّل رقم العملية:</span>${c.account.account ? `<span><b dir="ltr">${esc(c.account.account)}</b></span><span class="small">${esc(c.account.bank)} — ${esc(c.account.holder)}</span>` : '<span>الشركة ما كتبت حساب الاستلام لسه — كلّمهم</span>'}</div>
        <label class="field">رقم عملية التحويل<input class="input ltr" name="ref" maxlength="60"></label>
        <label class="field">ملاحظة (اختياري)<input class="input" name="note" maxlength="200"></label>
        <div class="alert err" hidden></div>
        <button class="btn block" data-ok>تم التحويل — سجّل</button>` : st.owed < 0 ? '<div class="alert warn">الشركة عليها المبلغ دا (حجوزات اتلغت بعد التحويل) — بيتخصم تلقائياً من مستحقاتها الجاية.</div>' : ''}
      ${history.length ? `<h3 class="sub-h">التحويلات السابقة</h3><div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>المبلغ</th><th>حجوزات</th><th>رقم التحويل</th><th>بواسطة</th></tr></thead><tbody>
        ${history.map((h) => `<tr><td>${esc(dateLabel(tsDate(h.at), false))}</td><td>${money(h.amount)}</td><td>${h.count}</td><td dir="ltr">${esc(h.transferRef)}</td><td class="muted small">${esc(h.by || '')}</td></tr>`).join('')}
      </tbody></table></div>` : ''}`);
    const ok = $('[data-ok]', sh.el);
    if (ok) ok.addEventListener('click', async () => {
      const err = $('.alert.err', sh.el); err.hidden = true; busy(ok, true);
      try { await api('POST', '/api/admin/payouts', { companyId: c.id, amount: st.owed, transferRef: $('[name=ref]', sh.el).value, note: $('[name=note]', sh.el).value }); sh.close(); toast(`اتسجل تحويل ${money(st.owed)} لـ ${c.name}`); route(); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; busy(ok, false); }
    });
  })));
}
async function finLedger(q) {
  const [L, cos] = await Promise.all([
    api('GET', `/api/admin/finance/ledger?${finQS({ preset: q.preset || (q.from ? '' : 'month'), from: q.from, to: q.to, company: q.company, kind: q.kind })}`),
    api('GET', '/api/admin/finance/balances'),
  ]);
  finShell('ledger', { ...q, preset: q.preset || (q.from ? '' : 'month') }, `
    <form class="row wrap fin-filters" data-lf>
      <select class="input" name="company" aria-label="الشركة"><option value="">كل الشركات</option>${cos.companies.map((c) => `<option value="${c.id}" ${String(q.company) === String(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <select class="input" name="kind" aria-label="نوع الحركة"><option value="">كل الأنواع</option>${Object.entries(L.kinds).map(([k, v]) => `<option value="${k}" ${q.kind === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
      <button class="btn soft sm" type="submit">تصفية</button>
    </form>
    <div class="status-grid"><div class="stat"><span>داخل للمحافظ</span><b class="money-in">+${money(L.totals.in)}</b></div><div class="stat"><span>خارج من المحافظ</span><b class="money-out">−${money(L.totals.out)}</b></div><div class="stat"><span>عدد الحركات</span><b>${L.rows.length}${L.truncated ? '+' : ''}</b><span>${esc(L.period.label)}</span></div></div>
    ${L.rows.length ? `<div class="table-wrap"><table class="ledger"><thead><tr><th>#</th><th>التاريخ</th><th>الشركة</th><th>النوع</th><th>التفاصيل</th><th>بواسطة</th><th>المبلغ</th></tr></thead><tbody>
      ${L.rows.map((r) => `<tr><td class="muted num">${r.id}</td><td>${esc(dateLabel(tsDate(r.at), false))} <span class="muted small">${esc(tsTime(r.at))}</span></td><td>${esc(r.company)}</td><td>${pill(r.amount > 0 ? 'ok' : r.kind === 'adjust' ? 'warn' : 'info', r.kindText)}</td><td class="small">${esc(r.note)}</td><td class="muted small">${esc(r.by || 'النظام')}</td>
        <td class="num"><b class="${r.amount > 0 ? 'money-in' : 'money-out'}" dir="ltr">${r.amount > 0 ? '+' : '−'}${nf(Math.abs(r.amount))}</b></td></tr>`).join('')}
    </tbody></table></div>${L.truncated ? '<p class="muted small">بيظهر آخر 400 حركة — ضيّق الفترة أو صدّر CSV من الملخص.</p>' : ''}` : '<div class="empty">مافي حركات بالتصفية دي</div>'}`);
  $('[data-lf]', app).addEventListener('submit', (e) => { e.preventDefault(); const f = e.currentTarget; location.hash = `#/finance?${finQS({ tab: 'ledger', preset: q.preset, from: q.from, to: q.to, company: f.company.value, kind: f.kind.value })}`; });
}
async function finIntegrity(q) {
  const r = await api('GET', '/api/admin/finance/integrity');
  const bad = r.checks.filter((c) => !c.ok);
  finShell('integrity', q, `
    <div class="integrity-head ${r.ok ? 'ok' : 'err'}">${r.ok ? `${ico('check')}<div><b>الدفاتر سليمة</b><span>كل الفحوصات الأساسية ناجحة${bad.length ? ` · ${bad.length} تنبيه للمتابعة` : ''}</span></div>` : `${ico('alert')}<div><b>في فروقات محتاجة مراجعة</b><span>${bad.filter((c) => c.level === 'err').length} فحص فشل</span></div>`}
      <span class="grow"></span><span class="muted small">${nf(r.ledger.entries)} حركة في الدفتر · آخر فحص ${esc(tsTime(r.at))}</span></div>
    <div class="checks">${r.checks.map((c) => `<div class="check ${c.ok ? 'ok' : c.level}">
      <span class="c-ico">${c.ok ? ico('check') : ico('alert')}</span>
      <div class="grow"><b>${esc(c.label)}</b>${c.ok ? '<span class="muted small">سليم ✓</span>' : `<span class="small">${c.n} — ${esc(c.detail)}${c.sample.length ? `: ${c.sample.map((x) => `<bdi>${esc(x.ref)}</bdi>`).join('، ')}` : ''}</span>`}</div>
      ${c.ok ? '' : `<a class="btn soft sm" href="${esc(c.href)}">افتح ←</a>`}</div>`).join('')}</div>
    <button class="btn soft sm" data-recheck style="margin-top:12px">إعادة الفحص</button>`, { period: false, sub: 'فحوصات تلقائية بتطابق الحجوزات والشحن مع دفتر المحافظ' });
  $('[data-recheck]', app).addEventListener('click', () => route());
}

function route() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  if (path.startsWith('trip/')) { guard(() => viewTrip(Number(path.slice(5)))); return; }
  const views = { '': () => viewHome(q), trips: () => viewTrips(q), passengers: () => viewPassengers(q), cancels: () => viewCancels(q), reports: () => viewReports(q), audit: () => viewAudit(q), system: viewSystem, reviews: viewReviews, community: () => viewCommunity(q), support: () => viewSupport(q), office: viewOffice, finance: () => viewFinance(q), wallets: () => viewFinance({ ...q, tab: 'overview' }), pricing: viewPricing, review: viewReview, orders: () => viewOrders(q), companies: viewCompanies, settlements: () => viewFinance({ ...q, tab: 'payouts' }), settings: viewSettings };
  guard(views[path] || (() => viewHome(q)));
}

(async () => {
  user = await currentUser();
  if (!user || user.role !== 'admin') {
    app.className = 'app';
    renderLogin(app, { role: 'admin', title: 'دخول الإدارة', allowEmail: true, logo: logoTile('admin'), onSuccess: () => location.reload() });
    return;
  }
  await refreshBadges();
  setInterval(() => { if (!document.hidden) refreshBadges(); }, 120000);
  window.addEventListener('hashchange', route);
  route();
})();
