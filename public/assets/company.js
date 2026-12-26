import {
  LOGO, logoTile, logoWhite, ICONS, esc, api, toast, money, dateLabel, timeLabel, addDays, sudanToday, sudanNowDT, busy, $, $$,
  renderLogin, currentUser, logout, sheet, confirmSheet, mountPasswordForm,
  tabbarHTML, TICONS, orderCardHTML, bindOrderCards, mountPaymentForm, companyName, mountChat, vehicleName,
  lineChart, barChart, kpi, KICONS, download,
} from './core.js';

const app = document.getElementById('app');
let user;
let cities = [];
let pendingCount = 0;
let payReady = true;
let bookStatus = null;
let missing = []; // رحلات اتحركت وفيها ركاب دافعين ما صعدوا
let boardTimer = null;
const KIND_AR = (k) => (k === 'train' ? 'قطار' : 'بص');
const routeName = (t) => `${t.from} ← ${t.to}`;

function alertBar(active) {
  const list = missing.filter((m) => active !== `trip/${m.tripId}`); // صفحة الرحلة عندها تنبيهها الخاص
  if (!list.length) return '';
  return list.map((m) => `<div class="alert-bar" role="alert"><span aria-hidden="true">⚠️</span>
    <span class="grow">رحلة <b>${esc(routeName(m))}</b> (${esc(timeLabel(m.departAt))}) اتحركت، و${m.seats.length === 1 ? 'مقعد' : 'المقاعد'} <b>${m.seats.join('، ')}</b> ${m.seats.length === 1 ? 'راكبه دافع وما صعد' : 'ركابها دافعين وما صعدوا'}.
      ${m.alertedAt ? '<span class="small">تم تنبيه المضيف.</span>' : 'المضيف اتنبّه تلقائياً في تطبيقه.'}</span>
    <a class="btn sm" href="#/trip/${m.tripId}">افتح الرحلة</a></div>`).join('');
}

// فحص دوري للرحلات المتحركة: تنبيه بالصوت والإشعار عند ظهور مقعد جديد ما صعد
const seenAlerts = new Set();
async function pollMissing(first = false) {
  try {
    const r = await api('GET', '/api/company/alerts');
    const fresh = r.missing.filter((m) => !seenAlerts.has(`${m.tripId}:${m.seats.join(',')}`));
    r.missing.forEach((m) => seenAlerts.add(`${m.tripId}:${m.seats.join(',')}`));
    const changed = JSON.stringify(r.missing) !== JSON.stringify(missing);
    missing = r.missing;
    if (r.openIncidents !== openIncidents) { const isNew = r.openIncidents > openIncidents && !first; openIncidents = r.openIncidents; if (isNew) toast('📋 بلاغ جديد من مضيف — راجع بلاغات الرحلات'); }
    if (r.openLost !== undefined && r.openLost !== openLost) { const isNew = r.openLost > openLost && !first; openLost = r.openLost; if (isNew) toast('🧳 بلاغ مفقودات جديد'); }
    if (r.cancelPending !== cancelPending) { cancelPending = r.cancelPending; if (!first && !document.querySelector('.sheet-backdrop')) route(); }
    if (!first && fresh.length) notify(fresh);
    if (changed && !first && !location.hash.startsWith('#/new') && !document.querySelector('.sheet-backdrop')) route();
  } catch { /* بدون نت: نحاول المرة الجاية */ }
}
function notify(list) {
  const m = list[0];
  const text = `رحلة ${routeName(m)}: المقاعد ${m.seats.join('، ')} ما صعدوا بعد التحرك`;
  toast('⚠️ ' + text, 'err');
  try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch { /* */ }
  try {
    if ('Notification' in window && Notification.permission === 'granted') new Notification('زول سيوبر — ركاب ما صعدوا', { body: text, tag: 'rh-missing-' + m.tripId, icon: '/icons/icon-192.png' });
  } catch { /* */ }
}

const NAV = [
  ['نظرة عامة', [['', 'لوحة القيادة', 'pulse'], ['reports', 'التقارير والأداء', 'route']]],
  ['التشغيل', [['trips', 'الرحلات', 'bus'], ['new', 'رحلة جديدة', 'clock'], ['orders', 'الحجوزات والإيصالات', 'ticket'], ['passengers', 'المسافرون', 'users'], ['incidents', 'بلاغات الرحلات', 'alert'], ['cancels', 'طلبات الإلغاء', 'x'], ['lost', 'المفقودات', 'alert'], ['points', 'نقاط الركوب والنزول', 'route'], ['menu', 'الوجبات والمشروبات', 'ticket']]],
  ['الأسطول والفريق', [['vehicles', 'البصات والقطارات', 'seat'], ['inspectors', 'المشرفون', 'shield'], ['prices', 'الأسعار المؤقتة', 'money']]],
  ['الحساب', [['profile', 'هوية التذكرة والسياسات', 'building'], ['reviews', 'التقييمات', 'star'], ['wallet', 'المحفظة والاشتراك', 'money'], ['payouts', 'مستحقاتي من زول سيوبر', 'building'], ['account', 'حساب الاستلام وكلمة المرور', 'shield'], ['help', 'الدعم — خالد', 'users']]],
];
let openIncidents = 0;
let openLost = 0;
const navIco = (k) => (KICONS[k] || '').replace('<svg', '<svg width="18" height="18"');
const pill = (cls, text) => `<span class="pill ${cls}">${esc(text)}</span>`;
let cancelPending = 0;
const AMEN = [['ac', 'تكييف'], ['wifi', 'واي فاي'], ['usb', 'شاحن جوال'], ['water', 'مياه'], ['meal', 'وجبة'], ['wc', 'حمّام'], ['tv', 'شاشة'], ['recline', 'مقاعد مريحة']];
const amenFields = (sel = []) => `<fieldset class="amen-pick"><legend>الخدمات في الرحلة</legend>${AMEN.map(([k, l]) => `<label><input type="checkbox" name="amen" value="${k}" ${sel.includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</fieldset>`;
const durFields = (min = 0) => `<div class="grid2"><label class="field">مدة الرحلة — ساعات<input class="input ltr" name="durH" inputmode="numeric" value="${min ? Math.floor(min / 60) : ''}" placeholder="5"></label>
  <label class="field">ودقائق<input class="input ltr" name="durM" inputmode="numeric" value="${min ? min % 60 : ''}" placeholder="30"></label></div>`;
const readDur = (f) => { const h = Number(f.durH.value || 0), m = Number(f.durM.value || 0); return Number.isFinite(h) && Number.isFinite(m) ? Math.round(h * 60 + m) : 0; };
const readAmen = (f) => [...f.querySelectorAll('[name=amen]:checked')].map((x) => x.value);
const durText = (m) => { if (!m) return 'غير محددة'; const h = Math.floor(m / 60), mm = m % 60; return [h ? `${h} ساعة` : '', mm ? `${mm} دقيقة` : ''].filter(Boolean).join(' و'); };

// الشريط السفلي للشركة: أهم الأقسام، والباقي كله في «كل الأقسام»
const TAB_OF = (active) => (active === '' ? 'home' : ['trips', 'new', 'orders'].includes(active) ? active : String(active).startsWith('trip/') ? 'trips' : 'more');
function coTabs() {
  const moreBadge = cancelPending + openIncidents + openLost;
  return [
    { key: 'home', href: '#/', label: 'الرئيسية', icon: TICONS.home },
    { key: 'trips', href: '#/trips', label: 'رحلاتنا', icon: TICONS.trips },
    { key: 'new', href: '#/new', label: 'رحلة جديدة', icon: TICONS.plus },
    { key: 'orders', href: '#/orders?status=pending_review', label: 'الحجوزات', icon: TICONS.orders, badge: pendingCount },
    { key: 'more', href: '#/more', label: 'كل الأقسام', icon: TICONS.grid, badge: moreBadge },
  ];
}
function shell(active, title, body, actions = '', sub = '') {
  app.innerHTML = `<header class="co-top">
      <span class="brand">${logoWhite('company')}<span>${companyName(user.company || 'زول سيوبر', bookStatus && bookStatus.verified)}</span></span>
      <span class="grow"></span>
      ${pendingCount ? `<a class="badge sun" href="#/orders?status=pending_review">${pendingCount} إيصال</a>` : ''}
      <button type="button" class="icon-btn" data-logout aria-label="خروج" title="خروج">${ICONS.logout}</button>
    </header>
    <section class="content co-content"><div class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="toolbar">${actions}</div></div>
      ${alertBar(active)}
      ${bookStatus && !bookStatus.bookable && active !== 'wallet' ? `<div class="alert warn">الحجز مقفول على رحلاتك: ${esc(bookStatus.reasons.join('، '))}. <a href="#/${!payReady ? 'account' : 'wallet'}">عالج الآن</a></div>` : ''}
      ${body}</section>
    ${tabbarHTML(coTabs(), TAB_OF(active), { wide: true })}`;
  $('[data-logout]', app).addEventListener('click', (e) => { e.preventDefault(); logout(); });
}
// كل أقسام الشركة في صفحة واحدة (بدل القائمة الجانبية القديمة)
function viewMore() {
  const counts = { orders: pendingCount, cancels: cancelPending, incidents: openIncidents, lost: openLost };
  shell('more', 'كل الأقسام', NAV.map(([g, items]) => `<section class="card"><h2>${g}</h2><div class="hub">
    ${items.map(([k, l, i]) => `<a class="hub-item" href="#/${k}"><span class="hub-ic">${navIco(i)}</span><span>${l}</span>${counts[k] ? `<span class="count">${counts[k]}</span>` : ''}</a>`).join('')}
  </div></section>`).join('') + '<button class="btn soft block" data-logout2>خروج من الحساب</button>');
  $('[data-logout2]', app).addEventListener('click', () => logout());
}
const loading = (a, t) => shell(a, t, '<div class="kpis">' + '<div class="skeleton"></div>'.repeat(4) + '</div><div class="skeleton" style="min-height:220px"></div>');
const cityOptions = (sel) => cities.map((c) => `<option value="${c.id}" ${c.id === Number(sel) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');

async function guard(fn) {
  try { await fn(); } catch (e) {
    if (e.status === 401) { location.reload(); return; }
    const c = $('.content', app);
    if (c) c.insertAdjacentHTML('beforeend', `<div class="alert err">${esc(e.message)}</div>`);
    else toast(e.message, 'err');
  }
}

// ---------- الرحلات: قسم لكل مدينة تحرّك ----------
async function viewTrips(q) {
  loading('trips', 'الرحلات');
  const past = q.view === 'past';
  const [sum, list] = await Promise.all([api('GET', `/api/company/summary?day=${sudanToday()}`), api('GET', `/api/company/trips${past ? '?view=past' : ''}`)]);
  // المدن اللي الشركة شغالة منها، مرتبة بالرحلة الأقرب
  const byCity = new Map();
  for (const t of list.trips) {
    if (!byCity.has(t.fromId)) byCity.set(t.fromId, { id: t.fromId, name: t.from, trips: [] });
    byCity.get(t.fromId).trips.push(t);
  }
  const groups = [...byCity.values()];
  const sel = groups.find((g) => String(g.id) === q.city) || groups[0];
  const qs = (extra) => `#/trips?${new URLSearchParams({ ...(past ? { view: 'past' } : {}), ...extra })}`;
  const alertIds = new Set(missing.map((m) => m.tripId));
  const card = (t) => {
    const fill = Math.round((t.confirmed / t.seatCount) * 100);
    return `<a class="ctrip-card ${t.status === 'cancelled' ? 'cancelled' : ''} ${alertIds.has(t.id) ? 'alerting' : ''}" href="#/trip/${t.id}">
      <div class="row between"><span class="t-time">${esc(timeLabel(t.departAt))}</span>
        ${t.status === 'cancelled' ? '<span class="badge err">ملغية</span>' : alertIds.has(t.id) ? '<span class="badge err">ركاب ما صعدوا</span>' : t.departed ? '<span class="badge ok">اتحركت</span>' : t.pending ? `<span class="badge sun">${t.pending} قيد الدفع</span>` : ''}</div>
      <span class="t-route">${esc(routeName(t))}</span>
      <span class="t-meta">${esc(vehicleName(t.kind, t.vehicle))}${t.plate ? ` · لوحة ${esc(t.plate)}` : ''}${t.station ? ` · ${esc(t.station)}` : ''}</span>
      <div class="row"><div class="bar grow"><span style="width:${fill}%"></span></div><b class="small">${t.confirmed}/${t.seatCount}</b></div>
      <div class="row between"><span class="mini-counts"><span><i class="dot paid"></i>${t.confirmed - t.boarded} دافع</span><span><i class="dot boarded"></i>${t.boarded} صعد</span>${t.pending ? `<span><i class="dot review"></i>${t.pending} معلّق</span>` : ''}</span>
        <b class="small">${money(t.price)}${t.surcharge ? ` <span class="badge sun">${t.surcharge > 0 ? '+' : ''}${t.surcharge}%</span>` : ''}</b></div>
    </a>`;
  };
  let body = '';
  if (sel) {
    let lastDay = '';
    body = sel.trips.map((t) => {
      const d = t.departAt.slice(0, 10);
      const head = d !== lastDay ? `<h3 class="day-sep" style="grid-column:1/-1">${esc(dateLabel(d))}</h3>` : '';
      lastDay = d;
      return head + card(t);
    }).join('');
  }
  shell('trips', 'الرحلات', `
    <div class="grid4">
      <div class="stat"><span>رحلات اليوم</span><b>${sum.trips}</b></div>
      <div class="stat"><span>مقاعد مباعة اليوم</span><b>${sum.sold}</b></div>
      <div class="stat"><span>نسبة الامتلاء</span><b>${sum.fill}%</b></div>
      <div class="stat"><span>مبيعات اليوم</span><b>${money(sum.gross)}</b></div>
    </div>
    <div class="row between wrap">
      <nav class="status-tabs"><a href="#/trips" ${past ? '' : 'aria-current="page"'}>القادمة</a><a href="#/trips?view=past" ${past ? 'aria-current="page"' : ''}>السابقة (14 يوم)</a></nav>
      <a class="btn sm" href="#/new${sel ? `?from=${sel.id}` : ''}">+ رحلة جديدة</a>
    </div>
    ${groups.length ? `
      <div class="chips city-tabs" role="tablist" aria-label="مدن التحرك">${groups.map((g) => `<a class="chip" role="tab" href="${qs({ city: g.id })}" aria-pressed="${g === sel}" aria-selected="${g === sel}"><b>${esc(g.name)}</b><small>${g.trips.length} رحلة</small></a>`).join('')}</div>
      <h2 class="section-title">رحلات متحركة من ${esc(sel.name)} ${past ? '' : '— الأقرب أولاً'}</h2>
      <div class="ctrip-cards">${body}</div>`
    : `<div class="card empty">${past ? 'ما في رحلات سابقة في آخر 14 يوم' : 'ما في رحلات جاية. أضف رحلة جديدة وبتظهر هنا تحت مدينة التحرك.'}</div>`}
  `);
}

// ---------- تفاصيل الرحلة: رسم المقاعد بالألوان ----------
const STATE_AR = { free: 'فاضي', unpaid: 'محجوز وما دفع', review: 'الإيصال تحت المراجعة', paid: 'دفع (مؤكد)', boarded: 'صعد الباص' };
function seatCells(count) {
  const cells = [];
  let n = 1;
  while (n <= count) {
    const left = count - n + 1;
    if (left === 5) { for (let i = 0; i < 5; i++) cells.push(n++); break; }
    for (let col = 0; col < 5 && n <= count; col++) cells.push(col === 2 ? null : n++);
  }
  return cells;
}

async function viewTrip(id) {
  const [b, inc] = await Promise.all([api('GET', `/api/company/trips/${id}/board`), api('GET', `/api/company/incidents?trip=${id}`)]);
  const t = b.trip;
  const bySeat = new Map(b.seats.map((s) => [s.seat, s]));
  const departedMissing = t.departed && b.missing.length;
  shell(`trip/${id}`, `${routeName(t)} · ${timeLabel(t.departAt)}`, `
    <div class="row wrap"><a class="btn soft sm" href="#/trips?city=${t.fromId}">← رجوع للرحلات</a>
      <span class="badge">${esc(dateLabel(t.departAt.slice(0, 10)))}</span>
      ${t.status === 'cancelled' ? '<span class="badge err">ملغية</span>' : t.departed ? '<span class="badge ok">اتحركت</span>' : ''}
      <span class="muted small" data-updated>يتحدّث تلقائياً كل 20 ثانية</span></div>
    ${departedMissing ? `<div class="alert-bar" role="alert"><span aria-hidden="true">⚠️</span><span class="grow">الباص اتحرك و${b.missing.length === 1 ? 'المقعد' : 'المقاعد'} <b>${b.missing.join('، ')}</b> ما صعد. المضيف وصله تنبيه تلقائي في التطبيق${b.lastAlert ? `، وآخر تنبيه من الإدارة ${new Date(b.lastAlert.at).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' })}${b.lastAlert.ackAt ? ' (استلمه ✓)' : ' (لسه ما استلمه)'}` : ''}.</span>
      <button class="btn danger sm" data-alert>نبّه المضيف الآن</button></div>` : ''}
    <div class="legend5">
      <div><i class="dot free"></i>فاضي<b>${b.counts.free}</b></div>
      <div><i class="dot unpaid"></i>ما دفع<b>${b.counts.unpaid}</b></div>
      <div><i class="dot review"></i>تحت المراجعة<b>${b.counts.review}</b></div>
      <div><i class="dot paid"></i>دفع<b>${b.counts.paid}</b></div>
      <div><i class="dot boarded"></i>صعد<b>${b.counts.boarded}</b></div>
    </div>
    <div class="board-wrap">
      <div class="board" aria-label="رسم مقاعد ${esc(KIND_AR(t.kind))}">
        <div class="bus-front"><span>الأمام · السوّاق</span><span>${esc(vehicleName(t.kind, t.vehicle))} · ${t.seatCount} مقعد</span></div>
        <div class="bgrid">${seatCells(t.seatCount).map((n) => {
          if (n === null) return '<span class="aisle" aria-hidden="true"></span>';
          const s = bySeat.get(n);
          const st = s ? s.state : 'free';
          return `<button type="button" class="bseat ${st} ${s && s.missing ? 'missing' : ''}" data-seat="${n}" ${s ? '' : 'tabindex="-1"'} aria-label="مقعد ${n}: ${STATE_AR[st]}${s ? ' — ' + esc(s.name) : ''}">${n}</button>`;
        }).join('')}</div>
      </div>
      <div class="col">
        ${t.photo ? `<img class="vphoto" src="${esc(t.photo)}" alt="صورة ${esc(t.vehicle)}">` : ''}
        <div class="card">
          <div class="facts">
            <div class="fact"><span>الخط</span><b>${esc(routeName(t))}</b></div>
            <div class="fact"><span>القيام</span><b>${esc(timeLabel(t.departAt))} · ${esc(dateLabel(t.departAt.slice(0, 10), false))}</b></div>
            <div class="fact"><span>${esc(KIND_AR(t.kind))}</span><b>${esc(t.vehicle)}</b></div>
            ${t.plate ? `<div class="fact"><span>اللوحة</span><b><span class="plate">${esc(t.plate)}</span></b></div>` : ''}
            ${t.station ? `<div class="fact"><span>المحطة</span><b>${esc(t.station)}</b></div>` : ''}
            <div class="fact"><span>سعر التذكرة</span><b>${money(t.price)}</b></div>
            <div class="fact"><span>التذاكر المحجوزة</span><b>${b.seats.length} من ${t.seatCount}</b></div>
            <div class="fact"><span>المدفوع</span><b>${b.counts.paid + b.counts.boarded} تذكرة</b></div>
          </div>
          <span class="muted small">اضغط على أي مقعد ملوّن عشان تشوف بيانات الراكب.</span>
        </div>
        <div class="card">
          <div class="row between"><b>حالة الرحلة</b><span class="badge ${t.live.status === 'delayed' ? 'err' : t.live.status === 'arrived' ? 'gray' : t.live.departedAt ? 'ok' : t.live.status === 'boarding' ? 'sun' : ''}">${esc(t.live.statusText)}</span></div>
          <div class="facts">
            <div class="fact"><span>المدة المتوقعة</span><b>${esc(durText(t.durationMin))}</b></div>
            <div class="fact"><span>الوصول المتوقع</span><b>${t.live.arriveAt ? esc(timeLabel(t.live.arriveAt)) : '—'}</b></div>
          </div>
          ${t.live.location ? `<div class="row wrap small"><span>${t.live.location.stale ? '⚠️ آخر موقع قبل ' + t.live.location.ageMin + ' دقيقة' : '📍 الموقع مباشر (قبل ' + t.live.location.ageMin + ' د)'}</span><a class="btn sm soft" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${t.live.location.lat},${t.live.location.lng}">الخريطة</a></div>` : ''}
          ${t.live.note ? `<span class="muted small">ملاحظة: ${esc(t.live.note)}</span>` : ''}
          ${t.status === 'scheduled' && t.live.status !== 'arrived' ? `<div class="row wrap">
            ${!t.live.departedAt ? '<button class="btn soft sm" data-op="boarding">بدأ الصعود</button><button class="btn sm" data-op="departed">تحركت</button>' : '<button class="btn sm" data-op="arrived">وصلت</button>'}
            <button class="btn soft sm" data-op="delayed">تأخير</button></div>
            <span class="muted small">المضيف بيحدّث الحالة من تطبيقه ويرسل الموقع. تقدر تحدّثها من هنا لو ما قدر.</span>` : ''}
          ${t.amenities.length ? `<span class="small">الخدمات: ${t.amenities.map((k) => esc((AMEN.find((a) => a[0] === k) || [k, k])[1])).join('، ')}</span>` : ''}
          <button class="btn soft sm" data-info>تعديل المدة والخدمات والمحطة</button>
        </div>
        ${inc.reports.length ? `<div class="card"><b>بلاغات المضيف (${inc.reports.length})</b>${inc.reports.map((x) => `<div class="small">${pill(REPORT_PILL[x.kind], x.kindText)} ${esc(x.note)} ${x.status === 'open' ? '<a href="#/incidents">إدارة</a>' : pill('gray', 'مغلق')}</div>`).join('')}</div>` : ''}
        <div class="row wrap"><a class="btn soft sm" href="#/orders?trip=${t.id}">كل حجوزات الرحلة والإيصالات</a>
          ${t.status === 'scheduled' && !t.departed ? '<button class="btn danger sm" data-cancel>إلغاء الرحلة</button>' : ''}</div>
      </div>
    </div>`);
  $$('.bseat', app).forEach((el) => el.addEventListener('click', () => { const s = bySeat.get(Number(el.dataset.seat)); if (s) seatSheet(s, t); }));
  const al = $('[data-alert]', app);
  if (al) al.addEventListener('click', () => guard(async () => {
    busy(al, true);
    try { const r = await api('POST', `/api/company/trips/${id}/alert`, {}); toast(`وصل التنبيه للمضيف: المقاعد ${r.seats.join('، ')}`); route(); } finally { busy(al, false); }
  }));
  $$('[data-op]', app).forEach((b) => b.addEventListener('click', () => guard(async () => {
    const status = b.dataset.op;
    let body = { status };
    if (status === 'delayed') {
      const v = await new Promise((resolve) => {
        const sh = sheet(`<h2>تأخير الرحلة</h2><label class="field">التأخير بالدقائق<input class="input ltr" name="min" inputmode="numeric" placeholder="30"></label>
          <label class="field">السبب (بيظهر للركاب)<input class="input" name="note" maxlength="200"></label>
          <div class="row"><button class="btn grow" data-ok>إرسال</button><button class="btn soft" data-close>رجوع</button></div>`);
        sh.el.querySelector('[data-close]').addEventListener('click', () => resolve(null));
        sh.el.querySelector('[data-ok]').addEventListener('click', () => { const m = Number(sh.el.querySelector('[name=min]').value); sh.close(); resolve({ delayMin: m, note: sh.el.querySelector('[name=note]').value }); });
      });
      if (!v) return;
      body = { ...body, ...v };
    }
    if (status === 'arrived' && !(await confirmSheet('تأكيد وصول الرحلة؟ بيقيف التتبع.', 'نعم، وصلت'))) return;
    await api('POST', `/api/company/trips/${id}/status`, body);
    toast('تم تحديث حالة الرحلة'); route();
  })));
  const info = $('[data-info]', app);
  if (info) info.addEventListener('click', () => {
    const sh = sheet(`<div class="row between"><h2>معلومات الرحلة</h2><button class="icon-btn light" data-close aria-label="إغلاق">${ICONS.close}</button></div>
      <form novalidate class="stack">${durFields(t.durationMin)}<label class="field">محطة القيام<input class="input" name="station" maxlength="80" value="${esc(t.station || '')}"></label>${amenFields(t.amenities)}
      <div class="alert err" hidden></div><div class="row"><button class="btn grow" type="submit">حفظ</button><button class="btn soft" type="button" data-close>رجوع</button></div></form>`);
    const f = sh.el.querySelector('form');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = f.querySelector('.alert'); err.hidden = true;
      try { await api('PUT', `/api/company/trips/${id}/info`, { durationMin: readDur(f), station: f.station.value, amenities: readAmen(f) }); sh.close(); toast('تم الحفظ'); route(); } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    });
  });
  const cancel = $('[data-cancel]', app);
  if (cancel) cancel.addEventListener('click', () => guard(async () => {
    if (!(await confirmSheet('إلغاء الرحلة؟ الحجوزات غير المدفوعة تُلغى فوراً، وكل مسافر دفع بيتفتح ليه «استرداد كامل» في طلبات الإلغاء — لازم تحوّل ليه المبلغ وتسجل رقم التحويل. (حجوزات «احجز لأهلك» زول سيوبر بترجع فلوسها للمسافر.)', 'نعم، ألغِ الرحلة', true))) return;
    const res = await api('POST', `/api/company/trips/${id}/cancel`);
    toast(res.refunds ? `اتلغت الرحلة — عندك ${res.refunds} استرداد لازم تحوّله من «طلبات الإلغاء»` : 'تم إلغاء الرحلة'); route();
  }));
  // تحديث تلقائي: لما المضيف يمسح التذكرة يتحول المقعد أخضر براه
  clearInterval(boardTimer);
  boardTimer = setInterval(() => {
    if (location.hash !== `#/trip/${id}`) { clearInterval(boardTimer); return; }
    if (document.querySelector('.sheet-backdrop') || document.hidden) return;
    guard(() => viewTrip(id));
  }, 20000);
}

function seatSheet(s, t) {
  const color = { unpaid: 'err', review: 'sun', paid: '', boarded: 'ok' }[s.state];
  const wa = (p) => `https://wa.me/${String(p).replace(/\D/g, '')}`;
  sheet(`<div class="row between"><h2>مقعد ${s.seat} — ${esc(s.name)}</h2><button class="icon-btn light" data-close aria-label="إغلاق">${ICONS.close}</button></div>
    <div class="row wrap"><span class="badge ${color}">${esc(STATE_AR[s.state])}</span>${s.missing ? '<span class="badge err">ما صعد والباص اتحرك</span>' : ''}${s.companion ? '<span class="badge gray">مرافق</span>' : ''}</div>
    <div class="facts">
      <div class="fact"><span>الاسم</span><b>${esc(s.name)}</b></div>
      <div class="fact"><span>الجوال</span><b dir="ltr" style="text-align:right">${esc(s.phone)}</b></div>
      <div class="fact"><span>الإثبات</span><b>${esc(s.idType)}${s.idNumber && !s.companion ? ` <span dir="ltr">${esc(s.idNumber)}</span>` : ''}</b></div>
      ${s.guardian ? `<div class="fact"><span>مرافق مع</span><b>${esc(s.guardian)}</b></div>` : ''}
      <div class="fact"><span>الدفع</span><b>${s.state === 'unpaid' ? 'ما دفع' : s.state === 'review' ? 'رفع إيصال — راجعه' : 'دفع ✓'}</b></div>
      <div class="fact"><span>سعر التذكرة</span><b>${money(s.price)}</b></div>
      <div class="fact"><span>رقم الحجز</span><b dir="ltr" style="text-align:right">${esc(s.ref)}</b></div>
      ${s.paymentRef ? `<div class="fact"><span>رقم العملية</span><b dir="ltr" style="text-align:right">${esc(s.paymentRef)}</b></div>` : ''}
      ${s.code ? `<div class="fact"><span>رمز المضيف</span><b dir="ltr" style="text-align:right">${esc(s.code)}</b></div>` : ''}
      ${s.boardedAt ? `<div class="fact"><span>صعد</span><b>${new Date(s.boardedAt).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' })}${s.boardedBy ? ` · ${esc(s.boardedBy)}` : ''}</b></div>` : ''}
      ${s.holdExpiresAt ? `<div class="fact"><span>مهلة الدفع تنتهي</span><b>${new Date(s.holdExpiresAt).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' })}</b></div>` : ''}
      ${s.forOther ? `<div class="fact"><span>حجز له</span><b>${esc(s.contactName)} · <span dir="ltr">${esc(s.contactPhone)}</span></b></div>` : ''}
    </div>
    <div class="row wrap">
      <a class="btn sm" href="tel:${esc(s.phone)}">اتصل بالراكب</a>
      <a class="btn soft sm" target="_blank" rel="noopener" href="${wa(s.phone)}">واتساب</a>
      <a class="btn soft sm" href="#/orders?trip=${t.id}&q=${encodeURIComponent(s.ref)}" data-close>${s.state === 'review' ? 'راجع الإيصال وأكّد' : 'افتح الحجز'}</a>
    </div>`);
}

// ---------- الحجوزات والإيصالات ----------
const TABS = [['pending_review', 'تنتظر المراجعة'], ['confirmed', 'مؤكدة'], ['held', 'لم يدفع بعد'], ['rejected', 'مرفوضة'], ['', 'الكل']];
async function viewOrders(q) {
  loading('orders', 'الحجوزات والإيصالات');
  const status = q.status === undefined && !q.trip && !q.q ? 'pending_review' : (q.status || '');
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (q.q) params.set('q', q.q);
  if (q.trip) params.set('trip', q.trip);
  const { orders, pending } = await api('GET', `/api/company/orders?${params}`);
  pendingCount = pending;
  shell('orders', 'الحجوزات والإيصالات', `
    <nav class="status-tabs" aria-label="حالة الحجز">${TABS.map(([k, l]) => `<a href="#/orders?status=${k}" ${k === status && !q.trip ? 'aria-current="page"' : ''}>${l}${k === 'pending_review' && pending ? ` <span class="badge sun">${pending}</span>` : ''}</a>`).join('')}</nav>
    <form class="row" data-search><input class="input grow" name="q" value="${esc(q.q || '')}" placeholder="رقم العملية، رقم الحجز، رمز المضيف، الإثبات أو الهاتف"><button class="btn" type="submit">بحث</button></form>
    ${q.trip ? '<div class="alert info">حجوزات رحلة واحدة. <a href="#/orders">عرض كل الحجوزات</a></div>' : ''}
    ${orders.length ? orders.map((o) => orderCardHTML(o)).join('') : `<div class="card empty">${status === 'pending_review' ? 'ما في إيصالات تنتظر المراجعة' : 'لا توجد حجوزات'}</div>`}`);
  $('[data-search]', app).addEventListener('submit', (e) => {
    e.preventDefault();
    const v = e.currentTarget.q.value.trim();
    location.hash = v ? `#/orders?q=${encodeURIComponent(v)}` : '#/orders';
  });
  bindOrderCards(app, '/api/company', route);
}

// ---------- المحفظة والاشتراك ----------
const until = (ms) => new Date(ms + 2 * 3600000).toISOString().slice(0, 10);
async function viewWallet() {
  loading('wallet', 'المحفظة والاشتراك');
  const w = await api('GET', '/api/company/wallet');
  const st = w.status;
  bookStatus = st;
  const byKind = (k) => w.products.filter((p) => p.kind === k);
  const productCard = (p, best = false) => `<div class="product ${best ? 'best' : ''}">
      <b>${esc(p.label)}</b><span class="price">${money(p.price)}</span>
      ${best ? '<span class="badge sun">الأوفر</span>' : ''}
      <button class="btn sm" data-buy="${p.key}" data-label="${esc(p.label)}" data-price="${p.price}">شراء من الرصيد</button></div>`;
  shell('wallet', 'المحفظة والاشتراك', `
    ${!st.bookable ? `<div class="alert warn">الحجز مقفول على رحلاتك: ${esc(st.reasons.join('، '))}</div>` : ''}
    <section class="wallet-card" aria-label="بطاقة المحفظة">
      <div class="wc-top"><span class="wc-brand">${logoWhite('company')}<span>زول سيوبر<small>محفظة الشركة</small></span></span><span class="wc-chip" aria-hidden="true"></span></div>
      <div class="wc-name">${esc(user.company || 'شركتك')}${st.verified ? ' <span class="wc-verified" title="موثّقة">✓</span>' : ''}</div>
      <div class="wc-label">الرصيد المتاح للشراء</div>
      <div class="wc-balance ${st.balance < 0 ? 'neg' : ''}"><bdi>${Number(st.balance).toLocaleString('en-US')}</bdi> <small>ج.س</small></div>
      <div class="wc-tags">
        <span class="${st.subscriptionActive ? 'on' : 'off'}">الاشتراك ${st.subscriptionActive ? (st.subscriptionUntil ? 'حتى ' + esc(dateLabel(until(st.subscriptionUntil), false)) : 'ساري') : 'منتهي'}</span>
        <span class="${st.verified ? 'on' : 'off'}">${st.verified ? 'موثّقة حتى ' + esc(dateLabel(until(st.verifiedUntil), false)) : 'غير موثّقة'}</span>
        <span class="${st.featured ? 'on' : 'off'}">${st.featured ? 'مميّزة حتى ' + esc(dateLabel(until(st.featuredUntil), false)) : 'بدون إبراز'}</span>
      </div>
      <div class="wc-actions"><a class="btn" href="#/wallet" data-jump="[data-topup]">اشحن الرصيد</a><a class="btn soft" href="#/wallet" data-jump="[data-products]">اشترِ من الرصيد</a></div>
    </section>

    <div class="card">
      <h2>كيف تعمل المحفظة؟</h2>
      <ol class="muted wallet-how">
        <li><b>ما في عمولة على التذاكر:</b> كل فلوس التذاكر ليك، والمسافر بيحوّلها لحسابك مباشرة.</li>
        <li>المحفظة رصيد مقدّم بتشتري منه الاشتراك الشهري والتوثيق (العلامة الزرقاء) والإبراز أعلى القائمة — ما في أي خصم تلقائي على حجوزاتك.</li>
        <li>بتشحنها بتحويل لحساب زول سيوبر، والإدارة بتعتمد المبلغ الواصل وبيظهر في رصيدك.</li>
        <li><b>«احجز لأهلك»:</b> المغترب بيدفع لحساب زول سيوبر، والإدارة بتأكد الحجز، وبنحوّل ليك حق التذاكر كامل يومياً — تتابعه في <a href="#/payouts">مستحقاتي من زول سيوبر</a>.</li>
        <li>كل شراء أو شحن بيظهر في «حركة المحفظة» تحت.</li>
      </ol>
    </div>

    <form class="card" data-topup novalidate>
      <h2>اشحن المحفظة</h2>
      ${w.account.account ? `<div class="copy-box" style="background:var(--primary-soft);border-radius:10px;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;gap:8px">
        <div><span class="muted small">حوّل لحساب زول سيوبر · ${esc(w.account.bank)}</span><b style="display:block;direction:ltr;text-align:right;font-size:16px">${esc(w.account.account)}</b><span class="muted small">${esc(w.account.holder)}</span></div></div>`
        : '<div class="alert err">حساب زول سيوبر للشحن غير مضبوط بعد، تواصل مع الإدارة</div>'}
      <div class="grid2">
        <label class="field">المبلغ المحوّل (جنيه)<input class="input ltr" name="amount" inputmode="numeric" placeholder="أقل مبلغ ${w.minTopup.toLocaleString('en-US')}" required></label>
        <label class="field">رقم العملية<input class="input ltr" name="txn" autocomplete="off" autocapitalize="characters" required></label>
      </div>
      <label class="field">صورة الإيصال<input class="input" type="file" name="receipt" accept="image/*" required style="padding-top:10px"></label>
      <div class="alert err" hidden></div>
      <button class="btn" type="submit">أرسل طلب الشحن</button>
      <span class="muted small">تراجع الإدارة الطلب، وبعد الموافقة يُضاف المبلغ لرصيدك.</span>
    </form>

    <h2 class="section-title" data-products>الاشتراك الشهري</h2>
    <div class="grid3">${byKind('subscription').map((p) => productCard(p)).join('')}</div>
    <h2 class="section-title">التوثيق ${companyName('', true)} <span class="muted small">علامة زرقاء بجانب اسم شركتك تزيد ثقة المسافرين</span></h2>
    <div class="grid3">${byKind('verification').map((p, i, a) => productCard(p, i === a.length - 1)).join('')}</div>
    <h2 class="section-title">الإبراز أعلى القائمة <span class="muted small">رحلاتك تظهر أولاً في نتائج البحث بعلامة «مميّزة»</span></h2>
    <div class="grid3">${byKind('promotion').map((p, i, a) => productCard(p, i === a.length - 1)).join('')}</div>

    ${w.topups.length ? `<h2 class="section-title">طلبات الشحن</h2><div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>المبلغ</th><th>رقم العملية</th><th>الحالة</th></tr></thead><tbody>
      ${w.topups.map((t) => `<tr><td>${esc(dateLabel(until(t.at), false))}</td><td>${money(t.amount)}</td><td dir="ltr">${esc(t.paymentRef)}</td>
      <td>${t.status === 'pending' ? '<span class="badge sun">قيد المراجعة</span>' : t.status === 'approved' ? '<span class="badge ok">أُضيف</span>' : `<span class="badge err">مرفوض</span> <span class="muted small">${esc(t.rejectReason)}</span>`}</td></tr>`).join('')}
    </tbody></table></div>` : ''}
    <h2 class="section-title">حركة المحفظة</h2>
    ${w.tx.length ? `<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>النوع</th><th>التفاصيل</th><th>المبلغ</th></tr></thead><tbody>
      ${w.tx.map((t) => `<tr><td>${esc(dateLabel(until(t.at), false))}</td><td>${esc(t.kindText)}</td><td>${esc(t.note)}</td>
      <td><span class="${t.amount > 0 ? 'money-in' : 'money-out'}">${t.amount > 0 ? '+' : ''}${Number(t.amount).toLocaleString('en-US')}</span></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">لا توجد حركة بعد</div>'}`);

  $$('[data-jump]', app).forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); const t = $(b.dataset.jump, app); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
  const f = $('[data-topup]', app);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.alert.err', f); err.hidden = true;
    const file = f.receipt.files[0];
    const amount = Number(String(f.amount.value).replace(/[^\d]/g, ''));
    if (!file) { err.textContent = 'ارفع صورة الإيصال'; err.hidden = false; return; }
    const btn = $('button[type=submit]', f); busy(btn, true, 'نرسل الطلب…');
    try {
      await api('POST', `/api/company/wallet/topup?amount=${amount}&txn=${encodeURIComponent(f.txn.value.trim())}`, file);
      toast('وصل طلب الشحن، تراجعه الإدارة');
      route();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; busy(btn, false); }
  });
  $$('[data-buy]', app).forEach((b) => b.addEventListener('click', () => guard(async () => {
    if (!(await confirmSheet(`شراء «${b.dataset.label}» بمبلغ ${money(b.dataset.price)} من رصيد المحفظة؟`, 'نعم، اشترِ'))) return;
    await api('POST', '/api/company/purchase', { product: b.dataset.buy });
    toast('تم الشراء والتفعيل');
    route();
  })));
}

// ---------- الدعم ----------
function viewHelp() {
  shell('help', 'الدعم — خالد', '<div data-chat style="max-width:720px"></div>');
  mountChat($('[data-chat]', app), { audience: 'company', storeKey: 'rh_chat_co' });
}

// ---------- رحلة جديدة ----------
async function viewNew(q = {}) {
  loading('new', 'رحلة جديدة');
  const { vehicles } = await api('GET', '/api/company/vehicles');
  const active = vehicles.filter((v) => v.active);
  if (!active.length) {
    shell('new', 'رحلة جديدة', '<div class="card"><div class="alert warn">أضف بصاً أولاً قبل جدولة الرحلات.</div><a class="btn" href="#/vehicles">إضافة بص</a></div>');
    return;
  }
  const tomorrow = addDays(sudanToday(), 1);
  shell('new', 'رحلة جديدة', `
    <form class="card" style="max-width:640px" novalidate>
      <div class="grid2">
        <label class="field">من<select class="input" name="from">${cityOptions(q.from || cities.find((c) => c.name === 'الخرطوم')?.id)}</select></label>
        <label class="field">إلى<select class="input" name="to">${cityOptions(cities.find((c) => c.name === 'بورتسودان')?.id)}</select></label>
      </div>
      <div class="grid2">
        <label class="field">تاريخ القيام<input class="input" type="date" name="date" min="${sudanToday()}" max="${addDays(sudanToday(), 90)}" value="${tomorrow}" required></label>
        <label class="field">وقت القيام<input class="input" type="time" name="time" value="06:00" required></label>
      </div>
      <div class="grid2">
        <label class="field">البص<select class="input" name="vehicle">${active.map((v) => `<option value="${v.id}">${esc(vehicleName(v.kind, v.label))}${v.plate ? ` (${esc(v.plate)})` : ''} · ${v.seatCount} مقعد</option>`).join('')}</select></label>
        <label class="field">سعر التذكرة (جنيه)<input class="input ltr" name="price" inputmode="numeric" placeholder="مثال: 175000" required></label>
      </div>
      <label class="field">محطة القيام<input class="input" name="station" placeholder="مثال: الميناء البري" maxlength="80"></label>
      ${durFields()}
      <span class="muted small" style="margin-top:-6px">المدة بتحسب وقت الوصول المتوقع للمسافر، وبتسمح باقتراح رحلاتك كرحلات متصلة.</span>
      ${amenFields(['ac'])}
      <label class="field">كرّر الرحلة يومياً<select class="input" name="repeat">
        <option value="0">لا، رحلة واحدة</option>${[6, 13, 29].map((n) => `<option value="${n}">لمدة ${n + 1} يوماً</option>`).join('')}</select></label>
      <div class="alert err" hidden></div>
      <button class="btn big" type="submit">حفظ الرحلة</button>
    </form>`);
  const form = $('form', app);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.alert', form); err.hidden = true;
    const btn = $('button[type=submit]', form);
    busy(btn, true);
    try {
      const price = Number(String(form.price.value).replace(/[^\d]/g, ''));
      const r = await api('POST', '/api/company/trips', {
        vehicleId: Number(form.vehicle.value), fromCityId: Number(form.from.value), toCityId: Number(form.to.value),
        departAt: `${form.date.value}T${form.time.value}`, basePrice: price, station: form.station.value, repeatDays: Number(form.repeat.value), durationMin: readDur(form), amenities: readAmen(form),
      });
      toast(r.skipped.length ? `حُفظت ${r.created.length} رحلة، وتُركت ${r.skipped.length} أيام لأن البص مشغول` : `تم حفظ ${r.created.length === 1 ? 'الرحلة' : r.created.length + ' رحلات'}`);
      location.hash = `#/trips?city=${form.from.value}`;
    } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { busy(btn, false); }
  });
}

// ---------- البصات والقطارات ----------
const BUS_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="3" width="18" height="14" rx="3"/><path d="M3 11h18M7 17v3M17 17v3"/><circle cx="7.5" cy="14" r="1"/><circle cx="16.5" cy="14" r="1"/></svg>';
async function compressImage(file) {
  if (!file.type.startsWith('image/')) throw new Error('اختار صورة (JPG أو PNG)');
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('ما قدرنا نقرأ الصورة'))), 'image/jpeg', 0.82));
}
const vehicleFields = (v = {}) => `
  <div class="grid2">
    <label class="field">النوع<select class="input" name="kind"><option value="bus" ${v.kind !== 'train' ? 'selected' : ''}>بص</option><option value="train" ${v.kind === 'train' ? 'selected' : ''}>قطار</option></select></label>
    <label class="field">الرقم أو الاسم<input class="input" name="label" maxlength="40" placeholder="بص 12 أو الصفوة VIP" value="${esc(v.label || '')}" required></label>
    <label class="field">رقم لوحة البص<input class="input" name="plate" maxlength="20" placeholder="خ 4521" value="${esc(v.plate || '')}"></label>
    <label class="field">عدد الركاب<input class="input ltr" name="seats" inputmode="numeric" value="${v.seatCount || 49}" required></label>
  </div>
  <label class="field">صورة البص <span class="muted small">(بتظهر للمسافر وهو بيحجز)</span>
    <div class="photo-pick">${v.photo ? `<img src="${esc(v.photo)}" alt="">` : ''}<input class="input" type="file" name="photo" accept="image/*"></div></label>`;

async function saveVehicle(form, id = null) {
  const data = { kind: form.kind.value, label: form.label.value, plate: form.plate.value, seatCount: Number(form.seats.value) };
  const r = id ? await api('PUT', `/api/company/vehicles/${id}`, data) : await api('POST', '/api/company/vehicles', data);
  const vid = id || r.id;
  const f = form.photo.files[0];
  if (f) await api('POST', `/api/company/vehicles/${vid}/photo`, await compressImage(f));
}

async function viewVehicles() {
  loading('vehicles', 'البصات والقطارات');
  const { vehicles } = await api('GET', '/api/company/vehicles');
  shell('vehicles', 'البصات والقطارات', `
    <form class="card" style="max-width:720px" novalidate data-add>
      <h2>إضافة بص أو قطار</h2>
      ${vehicleFields()}
      <div class="alert err" hidden></div>
      <button class="btn" type="submit">إضافة</button>
    </form>
    ${vehicles.length ? `<div class="veh-cards">${vehicles.map((v) => `
      <article class="veh-card ${v.active ? '' : 'off'}">
        ${v.photo ? `<img class="vphoto" src="${esc(v.photo)}" alt="صورة ${esc(v.label)}" loading="lazy">` : `<div class="noimg">${BUS_SVG}<span>ما في صورة</span></div>`}
        <div class="body">
          <div class="row between"><b>${esc(vehicleName(v.kind, v.label))}</b>${v.active ? '<span class="badge ok">شغال</span>' : '<span class="badge gray">موقوف</span>'}</div>
          <div class="row wrap small">${v.plate ? `<span class="plate">${esc(v.plate)}</span>` : ''}<span>${v.seatCount} راكب</span>${v.upcoming ? `<span class="muted">· ${v.upcoming} رحلة جاية</span>` : ''}</div>
          <div class="row wrap">
            <button class="btn soft sm" data-toggle="${v.id}" data-on="${v.active ? 0 : 1}">${v.active ? 'إيقاف' : 'تشغيل'}</button>
            <button class="btn soft sm" data-edit="${v.id}">تعديل</button>
            <button class="btn danger sm" data-del="${v.id}">حذف</button>
          </div>
        </div>
      </article>`).join('')}</div>` : '<div class="card empty">ما في بصات بعد. أضف أول بص بصورته.</div>'}`);
  const form = $('[data-add]', app);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.alert', form); err.hidden = true;
    const btn = form.querySelector('button[type=submit]'); busy(btn, true);
    try { await saveVehicle(form); toast('تمت الإضافة'); route(); } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { busy(btn, false); }
  });
  $$('[data-toggle]', app).forEach((b) => b.addEventListener('click', () => guard(async () => {
    await api('PATCH', `/api/company/vehicles/${b.dataset.toggle}`, { active: b.dataset.on === '1' });
    toast(b.dataset.on === '1' ? 'البص شغال' : 'البص موقوف — ما بيظهر في الرحلات الجديدة'); route();
  })));
  $$('[data-del]', app).forEach((b) => b.addEventListener('click', () => guard(async () => {
    const v = vehicles.find((x) => x.id === Number(b.dataset.del));
    if (!(await confirmSheet(`حذف ${vehicleName(v.kind, v.label)}؟ الرحلات القديمة بتفضل محفوظة.`, 'نعم، احذف', true))) return;
    await api('DELETE', `/api/company/vehicles/${v.id}`); toast('تم الحذف'); route();
  })));
  $$('[data-edit]', app).forEach((b) => b.addEventListener('click', () => {
    const v = vehicles.find((x) => x.id === Number(b.dataset.edit));
    const s = sheet(`<div class="row between"><h2>تعديل ${esc(v.label)}</h2><button class="icon-btn light" data-close aria-label="إغلاق">${ICONS.close}</button></div>
      <form novalidate>${vehicleFields(v)}<div class="alert err" hidden></div>
      <div class="row"><button class="btn grow" type="submit">حفظ</button><button class="btn soft" type="button" data-close>رجوع</button></div></form>`);
    const f = s.el.querySelector('form');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = f.querySelector('.alert'); err.hidden = true;
      const btn = f.querySelector('button[type=submit]'); busy(btn, true);
      try { await saveVehicle(f, v.id); s.close(); toast('تم الحفظ'); route(); } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { busy(btn, false); }
    });
  }));
}

// ---------- الأسعار المؤقتة ----------
async function viewPrices() {
  loading('prices', 'الأسعار المؤقتة');
  const { surcharges } = await api('GET', '/api/company/surcharges');
  const today = sudanToday();
  shell('prices', 'الزيادات والتخفيضات المؤقتة', `
    <div class="alert info">مثل زيادة العيد: تطبّق على كل رحلات الشركة في الفترة المحددة، وترجع الأسعار لوضعها تلقائياً بعد انتهائها. الحجوزات المدفوعة من قبل لا تتأثر.</div>
    <form class="card" style="max-width:640px" novalidate>
      <label class="field">الاسم<input class="input" name="label" placeholder="موسم عيد الأضحى" maxlength="60" required></label>
      <div class="grid3">
        <label class="field">النسبة %<input class="input ltr" name="percent" inputmode="numeric" placeholder="30 أو -10" required></label>
        <label class="field">من<input class="input" type="date" name="starts" min="${today}" value="${today}" required></label>
        <label class="field">إلى<input class="input" type="date" name="ends" min="${today}" value="${addDays(today, 9)}" required></label>
      </div>
      <div class="alert err" hidden></div>
      <button class="btn" type="submit">حفظ</button>
    </form>
    ${surcharges.length ? `<div class="table-wrap"><table><thead><tr><th>الاسم</th><th>النسبة</th><th>الفترة</th><th></th></tr></thead><tbody>
      ${surcharges.map((s) => `<tr><td><b>${esc(s.label)}</b></td><td><span class="badge sun">${s.percent > 0 ? '+' : ''}${s.percent}%</span></td>
      <td>${esc(dateLabel(s.startsOn, false))} — ${esc(dateLabel(s.endsOn, false))}</td>
      <td><button class="btn danger sm" data-del="${s.id}">حذف</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">ما في زيادات أو تخفيضات حالياً</div>'}`);
  const form = $('form', app);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.alert.err', form); err.hidden = true;
    try {
      await api('POST', '/api/company/surcharges', { label: form.label.value, percent: Number(form.percent.value), startsOn: form.starts.value, endsOn: form.ends.value });
      toast('تم الحفظ'); route();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });
  $$('[data-del]', app).forEach((b) => b.addEventListener('click', () => guard(async () => {
    if (!(await confirmSheet('حذف هذه الزيادة؟', 'حذف', true))) return;
    await api('DELETE', `/api/company/surcharges/${b.dataset.del}`); route();
  })));
}

// ---------- المشرفون ----------
async function viewInspectors() {
  loading('inspectors', 'المشرفون');
  const { inspectors } = await api('GET', '/api/company/inspectors');
  shell('inspectors', 'المشرفون (المضيفين)', `
    <form class="card" style="max-width:640px" novalidate>
      <h2>إضافة مشرف</h2>
      <div class="grid3">
        <label class="field">الاسم<input class="input" name="name" required></label>
        <label class="field">رقم الهاتف<input class="input ltr" name="phone" type="tel" inputmode="tel" required></label>
        <label class="field">كلمة المرور<input class="input" name="password" type="text" autocomplete="new-password" minlength="8" required></label>
      </div>
      <span class="muted small">المشرف يدخل من الرابط <b dir="ltr">${esc(location.origin)}/inspector</b> بهذا الرقم وكلمة المرور.</span>
      <div class="alert err" hidden></div>
      <button class="btn" type="submit">إضافة</button>
    </form>
    ${inspectors.length ? `<div class="table-wrap"><table><thead><tr><th>الاسم</th><th>الهاتف</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${inspectors.map((u) => `<tr><td><b>${esc(u.name)}</b></td><td dir="ltr">${esc(u.phone)}</td>
      <td>${u.active ? '<span class="badge ok">نشط</span>' : '<span class="badge gray">موقوف</span>'}</td>
      <td><button class="btn soft sm" data-toggle="${u.id}" data-on="${u.active ? 0 : 1}">${u.active ? 'إيقاف' : 'تفعيل'}</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">ما في مشرفين بعد</div>'}`);
  const form = $('form', app);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.alert', form); err.hidden = true;
    try {
      await api('POST', '/api/company/inspectors', { name: form.name.value, phone: form.phone.value, password: form.password.value });
      toast('تمت إضافة المشرف'); route();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });
  $$('[data-toggle]', app).forEach((b) => b.addEventListener('click', () => guard(async () => {
    await api('PATCH', `/api/company/inspectors/${b.dataset.toggle}`, { active: b.dataset.on === '1' }); route();
  })));
}

// ---------- مستحقاتي من زول سيوبر («احجز لأهلك») ----------
async function viewPayouts() {
  loading('payouts', 'مستحقاتي من زول سيوبر');
  const { statement: st, history } = await api('GET', '/api/company/payouts');
  shell('payouts', 'مستحقاتي من زول سيوبر', `
    <div class="alert info"><span>في حجوزات «احجز لأهلك» المغترب بيدفع لحساب زول سيوبر، وإدارة زول سيوبر بتأكد الحجز وبتحوّل ليك حق التذاكر كامل (التذاكر والوجبات والتذكرة المرنة) — رسوم الخدمة بس لزول سيوبر. التحويل بيكون يومياً لحساب الاستلام بتاعك.</span></div>
    <div class="status-grid">
      <div class="stat ${st.owed > 0 ? 'alertish' : ''}"><span>${st.owed < 0 ? 'عليك لزول سيوبر (إلغاء بعد التحويل)' : 'مستحق ليك الآن'}</span><b class="${st.owed < 0 ? 'money-out' : ''}">${money(Math.abs(st.owed))}</b><span>${st.lines.length} حجز</span></div>
      <div class="stat"><span>اتحوّل ليك حتى الآن</span><b>${money(st.paidTotal)}</b><span>${history.length} تحويل</span></div>
    </div>
    <h2 class="section-title">حجوزات لسه ما اتحوّل حقها</h2>
    ${st.lines.length ? `<div class="table-wrap"><table><thead><tr><th>الحجز</th><th>الرحلة</th><th>صاحب الحجز</th><th>البيان</th><th>المبلغ</th></tr></thead><tbody>
      ${st.lines.map((l) => `<tr><td><b dir="ltr">${esc(l.ref)}</b></td><td>${esc(l.route)}<div class="muted small">${esc(dateLabel(l.departAt.slice(0, 10), false))} ${esc(timeLabel(l.departAt))}</div></td><td>${esc(l.contact)} · ${l.seats} مقعد</td><td class="small">${esc(l.text)}</td>
        <td><b class="${l.amount < 0 ? 'money-out' : 'money-in'}" dir="ltr">${l.amount < 0 ? '−' : '+'}${Math.abs(l.amount).toLocaleString('en-US')}</b></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">ما في مستحقات معلقة — كل شي اتحوّل ✓</div>'}
    <h2 class="section-title">التحويلات السابقة</h2>
    ${history.length ? `<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>المبلغ</th><th>عدد الحجوزات</th><th>رقم التحويل</th><th>ملاحظة</th></tr></thead><tbody>
      ${history.map((h) => `<tr><td>${esc(dateLabel(until(h.at), false))}</td><td><b>${money(h.amount)}</b></td><td>${h.count}</td><td dir="ltr">${esc(h.transferRef)}</td><td class="small">${esc(h.note)}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">لسه ما في تحويلات</div>'}`);
}

// ---------- لوحة القيادة ----------
const rangeSeg = (base, q) => { const d = q.days || '30'; return `<div class="seg" role="group" aria-label="الفترة">${[['7', '7 أيام'], ['30', '30 يوم'], ['90', '90 يوم']].map(([k, l]) => `<a href="#/${base}?days=${k}" ${d === k && !q.from ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</div>`; };
async function viewDashboard(q) {
  loading('', 'لوحة القيادة');
  const o = await api('GET', `/api/company/overview?days=${q.days || 30}`);
  const k = o.kpis;
  const todo = [
    [k.pendingReceipts, `${k.pendingReceipts} إيصال ينتظر مراجعتك`, '#/orders?status=pending_review', 'info'],
    [k.cancelRequests, `${k.cancelRequests} طلب إلغاء`, '#/cancels', 'warn'],
    [k.openReports, `${k.openReports} بلاغ من المضيف`, '#/incidents', 'warn'],
    [missing.length, `${missing.length} رحلة فيها ركاب ما صعدوا`, '#/trips', 'err'],
  ].filter((x) => x[0]);
  shell('', 'لوحة القيادة', `
    ${todo.length ? `<div class="toolbar">${todo.map(([, t, h, c]) => `<a class="pill ${c}" style="text-decoration:none;min-height:34px" href="${h}">${esc(t)}</a>`).join('')}</div>` : '<span class="pill ok">ما في مهام معلقة — كل شيء تمام</span>'}
    <div class="kpis">
      ${kpi({ label: 'التذاكر المباعة', value: k.tickets.value, delta: k.tickets.delta, sub: 'في الفترة', icon: KICONS.ticket, href: '#/orders' })}
      ${kpi({ label: 'مبيعات التذاكر', value: money(k.sales.value), delta: k.sales.delta, sub: 'وصلت حسابك مباشرة', icon: KICONS.money, tone: 'good' })}
      ${kpi({ label: 'امتلاء رحلات الأسبوع القادم', value: `${k.upcomingOccupancy}%`, sub: `امتلاء الفترة ${k.occupancy}%`, icon: KICONS.seat })}
      ${kpi({ label: 'رحلات قادمة', value: k.upcomingTrips, sub: `${k.completedTrips} اتحركت في الفترة`, icon: KICONS.bus, href: '#/trips' })}
      ${kpi({ label: 'تقييم المسافرين', value: k.rating.count ? `${k.rating.avg}<small style="font-size:14px;color:var(--muted)"> / 5</small>` : '—', sub: `${k.rating.count} تقييم`, icon: KICONS.star, href: '#/reviews' })}
      ${kpi({ label: 'رسوم زول سيوبر في الفترة', value: money(k.fees), sub: 'اشتراك وتوثيق وإبراز من محفظتك', icon: KICONS.building, href: '#/wallet' })}
    </div>
    <div class="cols">
      <section class="panel span-8"><header><h2>التذاكر المباعة يومياً</h2><a class="btn soft sm" href="#/reports">التقارير الكاملة</a></header>${lineChart([{ name: 'تذاكر', color: '#0F9D94', data: o.series.tickets }])}</section>
      <section class="panel span-4"><header><h2>الرحلات القادمة</h2><a class="btn soft sm" href="#/trips">الكل</a></header>
        ${o.upcoming.length ? `<div class="list">${o.upcoming.map((t) => `<a href="#/trip/${t.id}" style="text-decoration:none;color:inherit"><span class="grow"><b>${esc(t.fromCity)} ← ${esc(t.toCity)}</b><span class="muted" style="display:block">${esc(dateLabel(t.departAt.slice(0, 10), false))} · ${esc(timeLabel(t.departAt))} · ${esc(vehicleName(t.kind, t.vehicle))}</span></span><b>${t.confirmed}/${t.seats}</b></a>`).join('')}</div>` : '<div class="empty">ما في رحلات قادمة. <a href="#/new">أضف رحلة</a></div>'}</section>
      <section class="panel span-12"><header><h2>التشغيل اليوم</h2><span class="muted">رحلات اليوم والجارية — بتتحدث كل دقيقة</span></header>
        ${o.live.length ? `<div class="table-wrap"><table><thead><tr><th>الرحلة</th><th>القيام ← الوصول</th><th>البص</th><th>الصعود</th><th>الحالة</th><th></th></tr></thead><tbody>
        ${o.live.map((t) => `<tr><td><b>${esc(t.from)} ← ${esc(t.to)}</b></td><td>${esc(timeLabel(t.departAt))}${t.arriveAt ? ` ← ${esc(timeLabel(t.arriveAt))}` : ''}</td><td>${esc(vehicleName(t.kind, t.vehicle))}</td>
          <td><div class="row" style="gap:6px"><div class="bar" style="width:70px"><span style="width:${t.confirmed ? Math.round((t.boarded / t.confirmed) * 100) : 0}%;background:#16A34A"></span></div>${t.boarded}/${t.confirmed}</div></td>
          <td>${t.missing && t.departed ? pill('err', `${t.missing} ما صعد`) + ' ' : ''}${pill(t.opStatus === 'delayed' ? 'err' : t.running ? 'ok' : t.opStatus === 'arrived' ? 'gray' : 'info', t.opText)}${t.hasLocation ? ' ' + pill('ok', 'موقع مباشر') : ''}</td>
          <td><a class="btn soft sm" href="#/trip/${t.id}">المقاعد</a></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">ما في رحلات اليوم</div>'}</section>
    </div>
    <span class="data-note">● أرقام حقيقية من حجوزاتك. فلوس التذاكر بتجيك مباشرة — زول سيوبر ما بتمسكها.</span>`, rangeSeg('', q), `${esc(dateLabel(o.range.from, false))} — ${esc(dateLabel(o.range.to, false))} · مقارنة بالفترة السابقة`);
}

// ---------- التقارير والأداء ----------
async function viewReports(q) {
  loading('reports', 'التقارير والأداء');
  const qs = q.from ? `from=${q.from}&to=${q.to}` : `days=${q.days || 30}`;
  const r = await api('GET', `/api/company/reports?${qs}`);
  const t = r.totals;
  const maxRoute = Math.max(1, ...r.routes.map((x) => x.tickets));
  const totalRatings = r.ratings.reduce((a, x) => a + x.count, 0);
  shell('reports', 'التقارير والأداء', `
    <form class="toolbar" data-range><label class="field">من<input class="input" type="date" name="from" value="${r.range.from}"></label><label class="field">إلى<input class="input" type="date" name="to" value="${r.range.to}"></label><button class="btn soft" type="submit" style="align-self:flex-end">عرض الفترة</button></form>
    <div class="kpis">
      ${kpi({ label: 'التذاكر', value: t.tickets, icon: KICONS.ticket })}
      ${kpi({ label: 'المبيعات', value: money(t.sales), icon: KICONS.money, tone: 'good' })}
      ${kpi({ label: 'الحجوزات', value: t.orders, sub: `${t.confirmed} مؤكدة · ${t.expired} انتهت مهلتها`, icon: KICONS.route })}
      ${kpi({ label: 'نسبة الإلغاء', value: `${t.cancelRate}%`, sub: `${t.cancelled} ملغي · ${t.rejected} إيصال مرفوض`, icon: KICONS.x, tone: t.cancelRate > 10 ? 'bad' : '' })}
    </div>
    <div class="cols">
      <section class="panel span-6"><header><h2>التذاكر يومياً</h2></header>${lineChart([{ name: 'تذاكر', color: '#0F9D94', data: r.daily.tickets }])}</section>
      <section class="panel span-6"><header><h2>المبيعات يومياً</h2></header>${barChart(r.daily.sales, { color: '#102C46', money: true })}</section>
      <section class="panel span-5"><header><h2>المسارات الأكثر طلباً</h2><button class="btn soft sm" data-csv="routes">${navIco('download')}CSV</button></header>
        ${r.routes.length ? `<div class="stack">${r.routes.map((x) => `<div class="hbar"><span>${esc(x.route)}</span><span class="track"><span style="width:${(x.tickets / maxRoute) * 100}%;background:var(--teal)"></span></span><b>${x.tickets}</b></div>`).join('')}</div>` : '<div class="empty">ما في بيانات في الفترة</div>'}</section>
      <section class="panel span-7"><header><h2>أداء البصات</h2><button class="btn soft sm" data-csv="performance">${navIco('download')}CSV</button></header>
        <div class="table-wrap"><table><thead><tr><th>البص</th><th>المقاعد</th><th>رحلات</th><th>تذاكر</th><th>الامتلاء</th></tr></thead><tbody>
        ${r.perf.map((v) => `<tr><td><b>${esc(vehicleName(v.kind, v.name))}</b></td><td>${v.seats}</td><td>${v.trips}</td><td>${v.tickets}</td><td><div class="row" style="gap:6px"><div class="bar" style="width:70px"><span style="width:${Math.min(100, v.occupancy)}%"></span></div>${v.occupancy}%</div></td></tr>`).join('') || '<tr><td colspan="5" class="empty">ما في بصات</td></tr>'}
        </tbody></table></div></section>
      <section class="panel span-12"><header><h2>تقييمات المسافرين</h2><span class="muted">${totalRatings} تقييم</span></header>
        <div class="stack" style="max-width:520px">${r.ratings.map((x) => `<div class="hbar"><span>${'★'.repeat(x.stars)}</span><span class="track"><span style="width:${totalRatings ? (x.count / totalRatings) * 100 : 0}%;background:var(--gold)"></span></span><b>${x.count}</b></div>`).join('')}</div></section>
    </div>
    <section class="panel"><header><h2>تصدير</h2><span class="muted">CSV يفتح في Excel بالعربي</span></header>
      <div class="toolbar"><button class="btn soft" data-csv="bookings">${navIco('download')}كل الحجوزات</button><button class="btn soft" data-csv="routes">${navIco('download')}المسارات</button><button class="btn soft" data-csv="performance">${navIco('download')}أداء البصات</button></div></section>`,
  rangeSeg('reports', q), `${esc(dateLabel(r.range.from, false))} — ${esc(dateLabel(r.range.to, false))}`);
  $('[data-range]', app).addEventListener('submit', (e) => { e.preventDefault(); const f = e.currentTarget; location.hash = `#/reports?from=${f.from.value}&to=${f.to.value}`; });
  $$('[data-csv]', app).forEach((b) => b.addEventListener('click', () => guard(async () => { busy(b, true); try { await download(`/api/company/export/${b.dataset.csv}?${qs}`, `${b.dataset.csv}.csv`); } finally { busy(b, false); } })));
}

// ---------- المسافرون ----------
async function viewPassengers(q) {
  loading('passengers', 'المسافرون');
  const p = new URLSearchParams(Object.fromEntries(Object.entries({ q: q.q, from: q.from, to: q.to }).filter(([, v]) => v)));
  const d = await api('GET', `/api/company/passengers?${p}`);
  shell('passengers', 'المسافرون', `
    <form class="toolbar panel" data-s style="padding:12px">
      <label class="field grow">بحث<input class="input" name="q" value="${esc(q.q || '')}" placeholder="الاسم أو الجوال أو رقم الحجز"></label>
      <label class="field">من<input class="input" type="date" name="from" value="${d.from}"></label>
      <label class="field">إلى<input class="input" type="date" name="to" value="${d.to}"></label>
      <button class="btn" type="submit" style="align-self:flex-end">عرض</button>
    </form>
    <span class="data-note">بيانات التشغيل الضرورية فقط لركاب رحلاتك. ما تشارك أرقام المسافرين خارج الشغل.</span>
    ${d.passengers.length ? `<div class="table-wrap"><table><thead><tr><th>الراكب</th><th>الرحلة</th><th>المقعد</th><th>الحجز</th><th>الصعود</th></tr></thead><tbody>
    ${d.passengers.map((x) => `<tr><td><b>${esc(x.name)}</b>${x.companion ? ' ' + pill('gray', 'مرافق') : ''}<div class="muted" dir="ltr" style="text-align:right">${esc(x.phone)}</div></td>
      <td><a href="#/trip/${x.tripId}">${esc(x.fromCity)} ← ${esc(x.toCity)}</a><div class="muted">${esc(dateLabel(x.departAt.slice(0, 10), false))} · ${esc(timeLabel(x.departAt))} · ${esc(vehicleName(x.kind, x.vehicle))}</div></td>
      <td><b>${x.seat}</b></td><td><span dir="ltr">${esc(x.ref)}</span><div>${pill(x.status === 'confirmed' ? 'ok' : 'info', x.statusText)}</div></td>
      <td>${x.boardedAt ? pill('ok', 'صعد') : pill('gray', 'لسه')}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="panel empty">ما في ركاب في الفترة دي</div>'}`, '', `${d.passengers.length} راكب · ${esc(dateLabel(d.from, false))} — ${esc(dateLabel(d.to, false))}`);
  $('[data-s]', app).addEventListener('submit', (e) => { e.preventDefault(); const f = e.currentTarget; location.hash = `#/passengers?${new URLSearchParams({ q: f.q.value.trim(), from: f.from.value, to: f.to.value })}`; });
}

// ---------- بلاغات الرحلات ----------
const REPORT_PILL = { passenger: 'info', vehicle: 'warn', safety: 'err', delay: 'warn', other: 'gray' };
async function viewIncidents(q) {
  loading('incidents', 'بلاغات الرحلات');
  const st = q.status === undefined ? 'open' : q.status;
  const { reports } = await api('GET', `/api/company/incidents${st ? `?status=${st}` : ''}`);
  shell('incidents', 'بلاغات الرحلات', `
    <div class="seg">${[['open', 'مفتوحة'], ['closed', 'مغلقة'], ['', 'الكل']].map(([k, l]) => `<a href="#/incidents?status=${k}" ${st === k ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</div>
    ${reports.length ? reports.map((x) => `<article class="order-card ${x.status === 'open' ? (x.kind === 'safety' ? 'bad' : 'pending') : ''}">
      <div class="row between wrap"><span class="row wrap">${pill(REPORT_PILL[x.kind], x.kindText)}<b>${esc(x.fromCity)} ← ${esc(x.toCity)}</b><span class="muted">${esc(dateLabel(x.departAt.slice(0, 10), false))} ${esc(timeLabel(x.departAt))}</span></span>
        ${x.status === 'open' ? pill('warn', 'مفتوح') : pill('gray', 'مغلق')}</div>
      <p style="margin:0;white-space:pre-line">${esc(x.note)}</p>
      <span class="muted small">من ${esc(x.byName || 'المضيف')} · ${new Date(x.at).toLocaleString('ar-u-nu-latn', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
      ${x.reply ? `<div class="alert info"><span>الإجراء: ${esc(x.reply)}</span></div>` : ''}
      <div class="row wrap"><a class="btn soft sm" href="#/trip/${x.tripId}">مقاعد الرحلة</a>${x.status === 'open' ? `<button class="btn sm" data-close-r="${x.id}">تم التعامل معه — أغلق</button>` : ''}</div>
    </article>`).join('') : `<div class="panel empty">${st === 'open' ? 'ما في بلاغات مفتوحة 👍' : 'ما في بلاغات'}</div>`}`, '', 'المضيف بيرسل البلاغ من تطبيقه أثناء الرحلة');
  $$('[data-close-r]', app).forEach((b) => b.addEventListener('click', () => {
    const sh = sheet(`<h2>إغلاق البلاغ</h2><label class="field">شنو الإجراء اللي اتعمل؟ (اختياري)<input class="input" name="reply" maxlength="300"></label>
      <div class="row"><button class="btn grow" data-ok>إغلاق</button><button class="btn soft" data-close>رجوع</button></div>`);
    sh.el.querySelector('[data-ok]').addEventListener('click', () => guard(async () => { await api('POST', `/api/company/incidents/${b.dataset.closeR}/close`, { reply: sh.el.querySelector('[name=reply]').value }); sh.close(); toast('اتقفل البلاغ'); openIncidents = Math.max(0, openIncidents - 1); route(); }));
  }));
}

// ---------- طلبات الإلغاء والاسترداد ----------
const CR_TABS = [['pending', 'جديدة'], ['approved', 'تنتظر التحويل'], ['refunded', 'اترجعت'], ['rejected', 'مرفوضة'], ['', 'الكل']];
async function viewCancels(q) {
  loading('cancels', 'طلبات الإلغاء');
  const status = q.status === undefined ? 'pending' : q.status;
  const { requests } = await api('GET', `/api/company/cancel-requests${status ? `?status=${status}` : ''}`);
  const badge = { pending: 'sun', approved: 'sun', refunded: 'ok', rejected: 'err' };
  shell('cancels', 'طلبات الإلغاء والاسترداد', `
    <div class="alert info"><span>المسافر بيطلب الإلغاء من تذكرته قبل التحرك. لو وافقت: الحجز بيتلغى والمقاعد بتتحرر، وإنت بتحوّل المبلغ للمسافر مباشرة وتكتب رقم التحويل هنا.</span></div>
    <nav class="status-tabs">${CR_TABS.map(([k, l]) => `<a href="#/cancels?status=${k}" ${k === status ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
    ${requests.length ? requests.map((x) => `<article class="order-card ${x.status === 'pending' ? 'pending' : ''}">
      <div class="row between wrap"><b>${esc(x.contactName)} · <span dir="ltr">${esc(x.ref)}</span></b><span class="badge ${badge[x.status]}">${esc(x.statusText)}</span></div>
      <div class="facts">
        <div class="fact"><span>الرحلة</span><b>${esc(x.route)} · ${esc(timeLabel(x.departAt))} ${esc(dateLabel(x.departAt.slice(0, 10), false))}</b></div>
        <div class="fact"><span>المقاعد</span><b>${x.seats.join('، ')}</b></div>
        <div class="fact"><span>قيمة التذاكر</span><b>${money(x.ticketsTotal)}</b></div>
        <div class="fact"><span>رقم عملية الدفع</span><b dir="ltr" style="text-align:right">${esc(x.paymentRef || '—')}</b></div>
        <div class="fact"><span>يرجع المبلغ على</span><b>${esc(x.refundTo)}</b></div>
        <div class="fact"><span>جوال</span><b dir="ltr" style="text-align:right">${esc(x.contactPhone)}</b></div>
        ${x.status === 'approved' || x.status === 'refunded' ? `<div class="fact"><span>المبلغ المسترد</span><b>${money(x.refundAmount)}</b></div>` : ''}
        ${x.refundRef ? `<div class="fact"><span>رقم التحويل</span><b dir="ltr" style="text-align:right">${esc(x.refundRef)}</b></div>` : ''}
      </div>
      <div class="alert info"><span>سبب المسافر: ${esc(x.reason)}</span></div>
      ${x.note ? `<span class="muted small">ملاحظتك: ${esc(x.note)}</span>` : ''}
      <div class="row wrap">
        ${x.status === 'pending' ? `<button class="btn sm" data-approve="${x.id}" data-max="${x.ticketsTotal}">موافقة وإلغاء الحجز</button><button class="btn danger sm" data-reject="${x.id}">رفض</button>` : ''}
        ${x.status === 'approved' && !x.platform ? `<button class="btn sm" data-refunded="${x.id}">حوّلت المبلغ — سجّل رقم التحويل</button>` : ''}
        ${x.status === 'approved' && x.platform ? '<span class="badge sun">«احجز لأهلك»: زول سيوبر بتحوّل الاسترداد للمسافر</span>' : ''}
        <a class="btn soft sm" target="_blank" rel="noopener" href="https://wa.me/${esc(String(x.contactPhone).replace(/\D/g, ''))}">واتساب المسافر</a>
      </div>
    </article>`).join('') : '<div class="card empty">ما في طلبات هنا</div>'}`);
  const form = (title, fields, onOk) => {
    const sh = sheet(`<h2>${title}</h2><form class="stack" novalidate>${fields}<div class="alert err" hidden></div><div class="row"><button class="btn grow" type="submit">تأكيد</button><button class="btn soft" type="button" data-close>رجوع</button></div></form>`);
    const f = sh.el.querySelector('form');
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const err = f.querySelector('.alert'); err.hidden = true;
      const btn = f.querySelector('button[type=submit]'); busy(btn, true);
      try { await onOk(f); sh.close(); route(); } catch (ex) { err.textContent = ex.message; err.hidden = false; busy(btn, false); }
    });
  };
  $$('[data-approve]', app).forEach((b) => b.addEventListener('click', () => form('موافقة على الإلغاء',
    `<label class="field">المبلغ اللي بترجعه للمسافر (جنيه)<input class="input ltr" name="amount" inputmode="numeric" value="${b.dataset.max}"></label>
     <span class="muted small">أقصى مبلغ ${money(Number(b.dataset.max))}. لو سياستك فيها خصم، اكتب المبلغ بعد الخصم.</span>
     <label class="field">ملاحظة للمسافر (اختياري)<input class="input" name="note" maxlength="300" placeholder="مثلاً: خصم 10% حسب سياسة الإلغاء"></label>`,
    async (f) => { await api('POST', `/api/company/cancel-requests/${b.dataset.approve}/decide`, { approve: true, refundAmount: Number(String(f.amount.value).replace(/[^\d]/g, '')), note: f.note.value }); toast('تمت الموافقة واتلغى الحجز'); })));
  $$('[data-reject]', app).forEach((b) => b.addEventListener('click', () => form('رفض طلب الإلغاء',
    '<label class="field">سبب الرفض (بيظهر للمسافر)<input class="input" name="note" maxlength="300" placeholder="مثلاً: الطلب بعد الموعد المسموح للإلغاء"></label>',
    async (f) => { await api('POST', `/api/company/cancel-requests/${b.dataset.reject}/decide`, { approve: false, note: f.note.value }); toast('تم الرفض'); })));
  $$('[data-refunded]', app).forEach((b) => b.addEventListener('click', () => form('تسجيل إرجاع المبلغ',
    '<label class="field">رقم عملية التحويل للمسافر<input class="input ltr" name="ref" maxlength="60"></label>',
    async (f) => { await api('POST', `/api/company/cancel-requests/${b.dataset.refunded}/refunded`, { refundRef: f.ref.value }); toast('تم — المسافر بيشوف رقم التحويل في تذكرته'); })));
}

// ---------- التقييمات ----------
async function viewReviews() {
  loading('reviews', 'التقييمات');
  const { rating, reviews } = await api('GET', '/api/company/reviews');
  const st = (n) => `<span class="stars">${'★'.repeat(n)}<span class="off">${'★'.repeat(5 - n)}</span></span>`;
  shell('reviews', 'تقييمات المسافرين', `
    <div class="grid4"><div class="stat"><span>متوسط التقييم</span><b>${rating.count ? rating.avg + ' / 5' : '—'}</b></div><div class="stat"><span>عدد التقييمات</span><b>${rating.count}</b></div></div>
    <span class="muted small">التقييم بيكون فقط من مسافر ركب فعلاً (المضيف مسح تذكرته أو الرحلة وصلت)، وبيظهر في نتائج البحث. ردّك بيظهر تحت التقييم.</span>
    ${reviews.length ? reviews.map((v) => `<article class="card">
      <div class="row between"><b>${esc(v.author || 'مسافر')}</b>${st(v.rating)}</div>
      ${v.comment ? `<p style="margin:0">${esc(v.comment)}</p>` : ''}
      <span class="muted small">${esc(v.fromCity)} ← ${esc(v.toCity)} · ${esc(dateLabel(new Date(v.at + 2 * 3600000).toISOString().slice(0, 10), false))}${v.hidden ? ' · <span class="badge gray">مخفي من الإدارة</span>' : ''}</span>
      <form class="row" data-reply="${v.id}"><input class="input grow" name="reply" maxlength="400" placeholder="ردّك على المسافر" value="${esc(v.reply || '')}"><button class="btn soft sm" type="submit">${v.reply ? 'تعديل الرد' : 'رد'}</button></form>
    </article>`).join('') : '<div class="card empty">لسه ما في تقييمات</div>'}`);
  $$('[data-reply]', app).forEach((f) => f.addEventListener('submit', (e) => { e.preventDefault(); guard(async () => { await api('POST', `/api/company/reviews/${f.dataset.reply}/reply`, { reply: f.reply.value }); toast('تم حفظ الرد'); }); }));
}

// ---------- ملف الشركة والسياسات ----------
async function viewProfile() {
  loading('profile', 'هوية التذكرة والسياسات');
  const p = await api('GET', '/api/company/profile');
  let brand = p.brand;
  shell('profile', 'هوية التذكرة والسياسات', `
    <section class="card" style="max-width:720px" data-brand>
      <h2>هوية تذكرتك</h2>
      <span class="muted small">التذكرة اللي بتوصل المسافر بتطلع بلون شركتك وشعارها وصورة البص ورقم اللوحة — زي تذكرة الشباك بالضبط، وفيها رمز المضيف.</span>
      <div class="brand-preview" data-preview></div>
      <div class="field"><span>لون الشركة</span>
        <div class="swatches">${p.palette.map((c) => `<button type="button" class="swatch" data-color="${c}" style="background:${c}" aria-label="اللون ${c}"></button>`).join('')}
          <label class="swatch custom" aria-label="لون آخر"><input type="color" data-custom value="${esc(brand.color)}">+</label></div></div>
      <div class="grid2">
        <label class="field">الحضور قبل القيام<select class="input" data-checkin>${[0, 15, 30, 45, 60, 90, 120].map((m) => `<option value="${m}" ${m === brand.checkinMin ? 'selected' : ''}>${m ? (m < 60 ? `${m} دقيقة` : m === 60 ? 'ساعة' : m === 90 ? 'ساعة ونص' : 'ساعتين') : 'بدون'}</option>`).join('')}</select></label>
        <div class="field"><span>شعار الشركة</span><div class="row"><label class="btn soft grow" style="cursor:pointer">${brand.logo ? 'غيّر الشعار' : 'ارفع الشعار'}<input type="file" accept="image/png,image/jpeg,image/webp" hidden data-logo></label>${brand.logo ? '<button type="button" class="btn danger sm" data-logo-del>حذف</button>' : ''}</div></div>
      </div>
      <span class="muted small">الشعار يظهر في التذكرة وفي نتائج البحث. الأفضل صورة مربعة بخلفية بيضاء أو شفافة.</span>
    </section>
    <section class="card" style="max-width:720px" data-flexi-box>
      <h2>🔄 التذكرة المرنة</h2>
      <span class="muted small">لو حددت رسوم، المسافر يقدر يختار «تذكرة مرنة» وقت الحجز ويغيّر موعده مرة واحدة لحدي 8 ساعات قبل القيام، لرحلة من رحلاتك بنفس السعر أو أقل. الرسوم ليك أنت (بدون عمولة). 0 = غير متاحة.</span>
      <div class="row"><input class="input ltr grow" data-flexi-fee inputmode="numeric" value="${p.flexiFee || 0}" aria-label="رسوم التذكرة المرنة لكل مقعد"><button class="btn" data-flexi-save>حفظ</button></div>
    </section>
    <section class="card" style="max-width:720px" data-elite><h2>🏅 نخبة زول سيوبر</h2><div class="spinner" role="status" aria-label="جاري التحميل"></div></section>
    <form class="card" style="max-width:720px" novalidate data-policies>
      <h2>النبذة والسياسات</h2>
      <span class="muted small">السياسات دي بتظهر للمسافر في صفحة تفاصيل الرحلة قبل ما يحجز، وفي تذكرته. كلما كانت واضحة، قلّت الخلافات والإلغاءات.</span>
      <label class="field">نبذة عن الشركة<textarea class="input" name="about" maxlength="400" placeholder="مثلاً: سفريات منذ 1998، أسطول حديث مكيف">${esc(p.about)}</textarea></label>
      <label class="field">سياسة الأمتعة<textarea class="input" name="baggage" maxlength="600" rows="3" placeholder="مثلاً: شنطة واحدة حتى 20 كيلو مجاناً، والزيادة 2,000 ج للكيلو">${esc(p.baggage)}</textarea></label>
      <label class="field">سياسة الإلغاء والاسترداد<textarea class="input" name="cancel" maxlength="800" rows="4" placeholder="مثلاً: استرداد كامل قبل 24 ساعة من القيام، و50% قبل 6 ساعات، ولا استرداد بعدها">${esc(p.cancel)}</textarea></label>
      <div class="alert err" hidden></div>
      <button class="btn" type="submit">حفظ</button>
    </form>`);
  const box = $('[data-brand]', app);
  const preview = () => {
    $('[data-preview]', box).innerHTML = `<div class="mini-ticket" style="--brand:${esc(brand.color)}">
      <div class="mt-side"><div class="mt-co">${brand.logo ? `<img src="${esc(brand.logo)}" alt="">` : `<b>${esc(String(p.name).replace(/^(شركة|باصات|بصات)\s+/, ''))}</b>`}</div></div>
      <div class="mt-main"><b>تذكرة إلكترونية</b><span>الحضور ${brand.checkinMin ? `قبل ${brand.checkinMin} دقيقة` : 'وقت القيام'} · مقعد <i>12</i></span><span class="muted small">زول سيوبر</span></div></div>`;
    $$('.swatch[data-color]', box).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.color.toUpperCase() === brand.color.toUpperCase())));
  };
  preview();
  const saveBrand = (patch) => guard(async () => { brand = (await api('PUT', '/api/company/brand', patch)).brand; preview(); toast('اتحفظ'); });
  $$('.swatch[data-color]', box).forEach((b) => b.addEventListener('click', () => saveBrand({ color: b.dataset.color })));
  $('[data-custom]', box).addEventListener('change', (e) => saveBrand({ color: e.target.value }));
  $('[data-checkin]', box).addEventListener('change', (e) => saveBrand({ checkinMin: Number(e.target.value) }));
  $('[data-logo]', box).addEventListener('change', (e) => guard(async () => {
    const file = e.target.files[0]; if (!file) return;
    if (file.size > 4.5 * 1024 * 1024) { toast('الصورة كبيرة — أقصى حجم 4.5 ميغا', 'err'); return; }
    await api('POST', '/api/company/logo', file);
    toast('اترفع الشعار'); viewProfile();
  }));
  const del = $('[data-logo-del]', box);
  if (del) del.addEventListener('click', () => guard(async () => { await api('DELETE', '/api/company/logo'); toast('اتحذف الشعار'); viewProfile(); }));

  $('[data-flexi-save]', app).addEventListener('click', () => guard(async () => {
    const r = await api('PUT', '/api/company/flexi', { fee: Number(String($('[data-flexi-fee]', app).value).replace(/[^0-9]/g, '') || 0) });
    toast(r.fee ? `التذكرة المرنة متاحة بـ ${money(r.fee)} للمقعد` : 'التذكرة المرنة اتقفلت');
  }));
  api('GET', '/api/company/elite').then(({ stats: st, rules: ru }) => {
    const box = $('[data-elite]', app); if (!box) return;
    const line = (ok, label, val, need) => `<div class="row between elite-line"><span>${ok ? '✅' : '⬜'} ${label}</span><b>${val} <span class="muted small">(المطلوب ${need})</span></b></div>`;
    box.innerHTML = `<h2>🏅 نخبة زول سيوبر ${st.elite ? '<span class="badge ok">حاصلين عليها</span>' : ''}</h2>
      <span class="muted small">شارة بتظهر للمسافرين في البحث والتذكرة، وبتتحسب تلقائياً من آخر 60 يوم.</span>
      ${line(st.rating >= ru.minRating && st.reviews >= ru.minReviews, 'التقييم', `${st.rating || '—'} من ${st.reviews} تقييم`, `${ru.minRating}+ من ${ru.minReviews} تقييمات`)}
      ${line(st.onTimePct >= ru.minOnTime * 100 && st.trips >= ru.minTrips, 'التحرك في الموعد', `${st.onTimePct}% من ${st.trips} رحلة`, `${ru.minOnTime * 100}% من ${ru.minTrips} رحلات`)}
      ${line(st.cancelPct <= ru.maxCancel * 100, 'الرحلات الملغية', `${st.cancelPct}%`, `${ru.maxCancel * 100}% أو أقل`)}`;
  }).catch(() => {});
  const f = $('[data-policies]', app);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.alert', f); err.hidden = true;
    try { await api('PUT', '/api/company/profile', { about: f.about.value, baggage: f.baggage.value, cancel: f.cancel.value }); toast('تم الحفظ'); } catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });
}

// ---------- نقاط الركوب والنزول ----------
async function viewPoints() {
  loading('points', 'نقاط الركوب والنزول');
  const { points } = await api('GET', '/api/company/points');
  const cityOpts = (sel) => cities.map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  shell('points', 'نقاط الركوب والنزول', `
    <div class="alert info" style="max-width:860px"><span>نقاط إضافية غير المحطة الرئيسية: المسافر يختار وين يركب (مثلاً بحري أو أم درمان) ووين ينزل. نقطة الركوب ليها فارق بالدقائق بعد قيام البص من المحطة، وبتظهر في التذكرة وقائمة المضيف. ممكن تكتب وصف المكان أو إحداثياته عشان زر «وريني الطريق».</span></div>
    <form class="card" style="max-width:860px" data-add novalidate><h2>أضف نقطة</h2>
      <div class="grid3"><label class="field">النوع<select class="input" name="kind"><option value="board">ركوب</option><option value="drop">نزول</option></select></label>
        <label class="field">المدينة<select class="input" name="cityId">${cityOpts()}</select></label>
        <label class="field">اسم النقطة<input class="input" name="name" maxlength="60" placeholder="مثلاً: بحري — محطة المؤسسة"></label></div>
      <div class="grid2"><label class="field">بعد القيام بكم دقيقة (للركوب)<input class="input ltr" name="offsetMin" inputmode="numeric" value="0"></label>
        <label class="field">مكانها في الخريطة (اختياري)<input class="input" name="map" maxlength="120" placeholder="15.64,32.53 أو وصف المكان"></label></div>
      <div class="alert err" hidden></div><button class="btn" type="submit">إضافة</button></form>
    <section class="card" style="max-width:860px"><h2>النقاط (${points.length})</h2>
      ${points.length ? `<div class="table-wrap"><table><thead><tr><th>النقطة</th><th>المدينة</th><th>النوع</th><th>الفارق</th><th>متاحة</th><th></th></tr></thead><tbody>
      ${points.map((x) => `<tr data-pt="${x.id}"><td><b>${esc(x.name)}</b>${x.map ? `<br><span class="muted small">${esc(x.map)}</span>` : ''}</td><td>${esc(x.city)}</td><td>${esc(x.kindText)}</td><td>${x.kind === 'board' ? `+${x.offsetMin} د` : '—'}</td>
        <td><label class="switch" style="padding:0;min-height:0"><input type="checkbox" data-toggle ${x.active ? 'checked' : ''} aria-label="متاحة"></label></td><td><button class="btn danger sm" data-del>حذف</button></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">لسه ما في نقاط — الركوب بيكون من المحطة الرئيسية بس.</div>'}</section>`);
  const add = $('[data-add]', app);
  add.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.alert', add); err.hidden = true;
    try { await api('POST', '/api/company/points', { kind: add.kind.value, cityId: Number(add.cityId.value), name: add.name.value, offsetMin: Number(String(add.offsetMin.value).replace(/[^0-9]/g, '') || 0), map: add.map.value }); toast('اتضافت'); viewPoints(); }
    catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });
  $$('[data-pt]', app).forEach((tr) => {
    const id = tr.dataset.pt;
    $('[data-toggle]', tr).addEventListener('change', (e) => guard(async () => { await api('PUT', `/api/company/points/${id}`, { active: e.target.checked }); toast('اتحفظ'); }));
    $('[data-del]', tr).addEventListener('click', async () => { if (await confirmSheet('حذف النقطة؟', 'حذف', true)) guard(async () => { await api('DELETE', `/api/company/points/${id}`); viewPoints(); }); });
  });
}

// ---------- المفقودات ----------
async function viewLost(q = {}) {
  loading('lost', 'المفقودات');
  const status = ['open', 'found', 'returned', 'closed'].includes(q.status) ? q.status : '';
  const { items, statuses } = await api('GET', `/api/company/lost?status=${status}`);
  shell('lost', 'المفقودات', `
    <span class="muted small">بلاغات المسافرين عن أغراض نسوها، والأغراض اللي لقاها المضيف في البص. غيّر الحالة واكتب رد — المسافر بيشوفه في صفحة تذكرته.</span>
    <nav class="seg"><a href="#/lost" ${!status ? 'aria-current="page"' : ''}>الكل</a>${Object.entries(statuses).map(([k, l]) => `<a href="#/lost?status=${k}" ${k === status ? 'aria-current="page"' : ''}>${esc(l)}</a>`).join('')}</nav>
    ${items.length ? items.map((x) => `<article class="card" data-lost="${x.id}">
      <div class="row between wrap"><b>${esc(x.description)}</b><span class="badge ${x.status === 'open' ? 'sun' : x.status === 'closed' ? 'gray' : 'ok'}">${esc(x.statusText)}</span></div>
      <span class="muted small">${x.source === 'host' ? `لقاه المضيف ${esc(x.reporter || '')}` : `بلاغ من ${esc(x.contactName || 'مسافر')} · <span dir="ltr">${esc(x.contactPhone || '')}</span> · حجز ${esc(x.ref || '')}`}${x.seat ? ` · مقعد ${esc(x.seat)}` : ''}</span>
      ${x.trip ? `<span class="muted small">${esc(x.trip.from)} ← ${esc(x.trip.to)} · ${esc(x.trip.departAt.replace('T', ' '))}</span>` : ''}
      ${x.reply ? `<div class="alert info"><span>ردك: ${esc(x.reply)}</span></div>` : ''}
      <div class="row wrap"><button class="btn sm" data-upd>تحديث الحالة والرد</button></div></article>`).join('') : '<div class="card empty">ما في بلاغات</div>'}`);
  $$('[data-lost]', app).forEach((card) => {
    const id = card.dataset.lost;
    const it = items.find((x) => String(x.id) === id);
    $('[data-upd]', card).addEventListener('click', () => {
      const sh = sheet(`<h2>تحديث البلاغ</h2><label class="field">الحالة<select class="input" name="status">${Object.entries(statuses).map(([k, l]) => `<option value="${k}" ${k === it.status ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label class="field">رد للمسافر (اختياري)<textarea class="input" name="reply" maxlength="300">${esc(it.reply || '')}</textarea></label>
        <div class="alert err" hidden></div><div class="row"><button class="btn grow" data-ok>حفظ</button><button class="btn soft" data-close>رجوع</button></div>`);
      sh.el.querySelector('[data-ok]').addEventListener('click', async () => {
        try { await api('PUT', `/api/company/lost/${id}`, { status: sh.el.querySelector('[name=status]').value, reply: sh.el.querySelector('[name=reply]').value }); sh.close(); toast('اتحفظ'); pollMissing(); viewLost(q); }
        catch (ex) { const er = sh.el.querySelector('.alert'); er.textContent = ex.message; er.hidden = false; }
      });
    });
  });
}

// ---------- الوجبات والمشروبات ----------
async function viewMenu() {
  loading('menu', 'الوجبات والمشروبات');
  const { items, categories } = await api('GET', '/api/company/menu');
  const opts = (sel) => Object.entries(categories).map(([k, l]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
  shell('menu', 'الوجبات والمشروبات', `
    <div class="alert info" style="max-width:820px"><span>الأصناف دي بتظهر للمسافر وهو بيحجز، ويدفع قيمتها مع التذكرة لحسابك مباشرة (بدون أي عمولة). الطلبات بتظهر في بطاقة الحجز وعند المضيف جنب مقعد الراكب.</span></div>
    <form class="card" style="max-width:820px" data-add novalidate>
      <h2>أضف صنف</h2>
      <div class="grid3"><label class="field">الاسم<input class="input" name="name" maxlength="40" placeholder="مثلاً: سندوتش طعمية" required></label>
        <label class="field">النوع<select class="input" name="category">${opts('meal')}</select></label>
        <label class="field">السعر (ج)<input class="input ltr" name="price" inputmode="numeric" placeholder="3000" required></label></div>
      <div class="alert err" hidden></div>
      <button class="btn" type="submit">إضافة</button>
    </form>
    <section class="card" style="max-width:820px"><h2>القائمة (${items.length})</h2>
      ${items.length ? `<div class="table-wrap"><table><thead><tr><th>الصنف</th><th>النوع</th><th>السعر</th><th>متاح</th><th></th></tr></thead><tbody>
        ${items.map((it) => `<tr data-item="${it.id}"><td><b>${esc(it.name)}</b></td><td>${esc(it.categoryText)}</td><td>${money(it.price)}</td>
          <td><label class="switch" style="padding:0;min-height:0"><input type="checkbox" data-toggle ${it.active ? 'checked' : ''} aria-label="متاح"></label></td>
          <td><button class="btn soft sm" data-edit>تعديل</button> <button class="btn danger sm" data-del>حذف</button></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">لسه ما أضفت أصناف. أضف الوجبات والمشروبات والسناكات اللي بتقدمها في الرحلة.</div>'}
    </section>`);
  const add = $('[data-add]', app);
  add.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.alert', add); err.hidden = true;
    try { await api('POST', '/api/company/menu', { name: add.name.value, category: add.category.value, price: Number(String(add.price.value).replace(/[^0-9]/g, '')) }); toast('اتضاف'); viewMenu(); }
    catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });
  $$('[data-item]', app).forEach((tr) => {
    const id = tr.dataset.item;
    const it = items.find((x) => String(x.id) === id);
    $('[data-toggle]', tr).addEventListener('change', (e) => guard(async () => { await api('PUT', `/api/company/menu/${id}`, { active: e.target.checked }); toast(e.target.checked ? 'متاح للحجز' : 'اتوقف مؤقتاً'); }));
    $('[data-del]', tr).addEventListener('click', async () => { if (await confirmSheet(`حذف «${it.name}» من القائمة؟`, 'حذف', true)) guard(async () => { await api('DELETE', `/api/company/menu/${id}`); viewMenu(); }); });
    $('[data-edit]', tr).addEventListener('click', () => {
      const s2 = sheet(`<h2>تعديل الصنف</h2>
        <label class="field">الاسم<input class="input" name="name" maxlength="40" value="${esc(it.name)}"></label>
        <label class="field">النوع<select class="input" name="category">${opts(it.category)}</select></label>
        <label class="field">السعر (ج)<input class="input ltr" name="price" inputmode="numeric" value="${it.price}"></label>
        <div class="alert err" hidden></div><div class="row"><button class="btn grow" data-ok>حفظ</button><button class="btn soft" data-close>رجوع</button></div>`);
      s2.el.querySelector('[data-ok]').addEventListener('click', async () => {
        const q2 = (n) => s2.el.querySelector(`[name=${n}]`).value;
        try { await api('PUT', `/api/company/menu/${id}`, { name: q2('name'), category: q2('category'), price: Number(String(q2('price')).replace(/[^0-9]/g, '')), active: it.active }); s2.close(); toast('اتحفظ'); viewMenu(); }
        catch (ex) { const er = s2.el.querySelector('.alert'); er.textContent = ex.message; er.hidden = false; }
      });
    });
  });
}

function viewAccount() {
  shell('account', 'حساب الاستلام وكلمة المرور', '<div data-payment></div><div data-password></div>');
  mountPaymentForm($('[data-payment]', app));
  mountPasswordForm($('[data-password]', app));
}

// ---------- التوجيه ----------
function route() {
  document.querySelectorAll('.sheet-backdrop').forEach((e) => e.remove());
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  if (path.startsWith('trip/')) { const id = Number(path.slice(5)); clearInterval(boardTimer); loading(`trip/${id}`, 'الرحلة'); guard(() => viewTrip(id)); return; }
  const views = { '': () => viewDashboard(q), trips: () => viewTrips(q), reports: () => viewReports(q), passengers: () => viewPassengers(q), incidents: () => viewIncidents(q), orders: () => viewOrders(q), wallet: viewWallet, help: viewHelp, new: () => viewNew(q), vehicles: viewVehicles, prices: viewPrices, inspectors: viewInspectors, payments: viewPayouts, payouts: viewPayouts, account: viewAccount, cancels: () => viewCancels(q), reviews: viewReviews, profile: viewProfile, menu: viewMenu, more: viewMore, points: viewPoints, lost: () => viewLost(q) };
  guard(views[path] || views['']);
}

(async () => {
  user = await currentUser();
  if (!user || user.role !== 'company') {
    app.className = 'app';
    renderLogin(app, { role: 'company', title: 'لوحة الشركة', logo: logoTile('company'), onSuccess: () => location.reload() });
    return;
  }
  const [c, pay, pend, wal] = await Promise.all([api('GET', '/api/cities'), api('GET', '/api/company/payment'),
    api('GET', '/api/company/orders?status=pending_review'), api('GET', '/api/company/wallet')]);
  cities = c.cities;
  payReady = Boolean(pay.account);
  pendingCount = pend.pending;
  bookStatus = wal.status;
  document.addEventListener('rh-payment-saved', async () => { payReady = true; try { bookStatus = (await api('GET', '/api/company/wallet')).status; } catch { /* */ } });
  await pollMissing(true);
  setInterval(() => { if (!document.hidden) pollMissing(); }, 60000);
  try { if ('Notification' in window && Notification.permission === 'default') document.addEventListener('click', () => Notification.requestPermission().catch(() => {}), { once: true }); } catch { /* */ }
  window.addEventListener('hashchange', route);
  route();
})();
