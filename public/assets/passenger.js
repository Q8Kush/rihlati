import {
  LOGO, ICONS, esc, api, vehicleName, sheet, companyName, mountChat, mountInstall, drawerHTML, menuButton, canOfferInstall, toast, money, dateLabel, timeLabel, addDays, sudanToday, busy, $, $$, registerSW,
} from './core.js';

const app = document.getElementById('app');
const MAX_SEATS = 6;
let cities = [];
let timers = [];
const clearTimers = () => { timers.forEach((t) => clearInterval(t)); timers = []; };

// ---------- مساعدات العرض ----------
const durLabel = (m) => { if (!m) return ''; const h = Math.floor(m / 60), mm = m % 60; return [h ? `${h} س` : '', mm ? `${mm} د` : ''].filter(Boolean).join(' '); };
const stars = (avg, size = 14) => {
  const full = Math.round(avg || 0);
  return `<span class="stars" aria-label="${avg ? `تقييم ${avg} من 5` : 'بدون تقييم'}" style="font-size:${size}px">${'★'.repeat(full)}<span class="off">${'★'.repeat(5 - full)}</span></span>`;
};
const ratingChip = (r) => (r && r.count ? `<span class="rating-chip">${stars(r.avg, 12)}<b>${r.avg}</b><span class="muted">(${r.count})</span></span>` : '<span class="muted small">جديدة — بدون تقييم بعد</span>');
const arrivalLabel = (t) => (t.arriveAt ? `${timeLabel(t.arriveAt)}${t.arriveAt.slice(0, 10) !== t.departAt.slice(0, 10) ? ' (+1)' : ''}` : '');
const OP_BADGE = { boarding: 'sun', departed: 'ok', delayed: 'err', arrived: 'gray', cancelled: 'err' };
const shareUrl = (path) => `${location.origin}/${path}`;
async function shareOrCopy(title, text, url) {
  try { if (navigator.share) { await navigator.share({ title, text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('تم نسخ الرابط'); } catch { toast(url); }
}

// ---------- التخزين على الجهاز ----------
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* التخزين ممتلئ أو مقفول */ } },
};
const draft = {
  get() { try { return JSON.parse(sessionStorage.getItem('rh_draft')) || null; } catch { return null; } },
  set(v) { try { sessionStorage.setItem('rh_draft', JSON.stringify(v)); } catch { /* */ } },
};
function rememberOrder(o) {
  const mine = store.get('rh_mine', []).filter((x) => x.ref !== o.ref);
  mine.unshift(o);
  store.set('rh_mine', mine.slice(0, 30));
}
const cityName = (id) => (cities.find((c) => c.id === Number(id)) || {}).name || '';

// ---------- التوجيه ----------
function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  return { parts: path.split('/').filter(Boolean), q: Object.fromEntries(new URLSearchParams(qs || '')) };
}
const go = (h) => { location.hash = h; };

async function route() {
  clearTimers();
  window.scrollTo(0, 0);
  navActive = '';
  const { parts, q } = parseHash();
  try {
    if (!cities.length) cities = (await api('GET', '/api/cities')).cities;
    if (parts[0] === 'trips') return await viewTrips(q);
    if (parts[0] === 'trip') return await viewTripDetails(Number(parts[1]), q);
    if (parts[0] === 'track') return await viewTrack(parts[1]);
    if (parts[0] === 'seats') return await viewSeats(Number(parts[1]), q);
    if (parts[0] === 'book') return viewBook();
    if (parts[0] === 'order') return await viewOrder(parts[1], q.p);
    if (parts[0] === 'my') return viewMine(q.tab || 'up');
    if (parts[0] === 'help') return viewHelp();
    return viewSearch();
  } catch (err) {
    app.innerHTML = `${topbar('رحلتي', '', '#/')}<main><div class="alert err">${esc(err.message)}</div>
      <button class="btn block" data-retry>حاول تاني</button></main>`;
    $('[data-retry]', app).addEventListener('click', route);
  }
}

function topbar(title, sub = '', back = '') {
  return `<header class="topbar">
    ${back ? `<a class="icon-btn" href="${back}" aria-label="رجوع">${ICONS.back}</a>` : ''}
    <div class="title"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
    ${menuButton()}
  </header>`;
}
// القائمة الجانبية للمسافر: واحدة خارج الصفحة، تتحدث مع كل انتقال
let navActive = '';
function bottomNav(active) { navActive = active; return ''; }
function renderDrawer() {
  document.querySelectorAll('body > .drawer, body > .drawer-backdrop').forEach((x) => x.remove());
  const active = navActive;
  const items = [
    { href: '#/', label: 'الرئيسية — احجز رحلة', icon: ICONS.home, current: active === 'home' },
    { href: '#/my', label: 'حجوزاتي وتذاكري', icon: ICONS.ticket, current: active === 'my' },
    { href: '#/my', label: 'ابحث عن حجز برقمه', icon: ICONS.search },
    { href: '#/help', label: 'تحدث معنا (سمية وفريقها)', icon: ICONS.chat, current: active === 'help' },
  ];
  if (canOfferInstall()) items.push({ label: 'تنزيل التطبيق', icon: ICONS.download, attrs: 'data-install-open="رحلتي" data-drawer-close' });
  document.body.insertAdjacentHTML('beforeend', drawerHTML(items, 'رحلتي', LOGO('#FFFFFF', '#102C46', '#D6AE65')));
}
const cityOptions = (sel) => cities.map((c) => `<option value="${c.id}" ${c.id === Number(sel) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');

// ---------- 1. البحث ----------
function viewSearch() {
  const last = store.get('rh_last', {});
  const khartoum = (cities.find((c) => c.name === 'الخرطوم') || cities[0]).id;
  const port = (cities.find((c) => c.name === 'بورتسودان') || cities[1]).id;
  const state = { from: last.from || khartoum, to: last.to || port, date: sudanToday(), n: 1, other: false };
  const today = sudanToday();

  app.innerHTML = `
    <div class="hero">
      <div class="row between" style="padding: 12px 0 6px">
        <a class="brand" href="#/">${LOGO('#FFFFFF', '#102C46', '#D6AE65')}<span>رحلتي</span></a>
        <span class="row" style="gap:8px"><span data-install></span>${menuButton()}</span>
      </div>
      <p>${greeting()}</p>
      <h1>وين ماشي؟</h1>
    </div>
    <main class="lift">
      <form class="card" id="search" novalidate>
        <div class="places">
          <label class="place"><span class="dot"></span><span class="grow"><span class="lbl">من</span><select name="from" aria-label="من">${cityOptions(state.from)}</select></span></label>
          <label class="place"><span class="dot to"></span><span class="grow"><span class="lbl">إلى</span><select name="to" aria-label="إلى">${cityOptions(state.to)}</select></span></label>
          <button type="button" class="swap" aria-label="بدّل الاتجاه">${ICONS.swap}</button>
        </div>
        <div class="stack">
          <span class="small" style="font-weight:700">تاريخ السفر</span>
          <div class="chips" role="group" aria-label="تاريخ السفر">
            ${[0, 1, 2].map((i) => {
              const d = addDays(today, i);
              const label = i === 0 ? 'اليوم' : i === 1 ? 'بكرة' : dateLabel(d).split(' ')[0];
              return `<button type="button" class="chip" data-date="${d}" aria-pressed="${i === 0}">${label}<small>${dateLabel(d, false)}</small></button>`;
            }).join('')}
            <label class="chip" style="position:relative">تاريخ آخر<small data-other-date>اختار</small>
              <input type="date" name="date" min="${today}" max="${addDays(today, 60)}" style="position:absolute;inset:0;opacity:0;cursor:pointer" aria-label="اختار تاريخاً آخر"></label>
          </div>
        </div>
        <div class="row between">
          <span class="small" style="font-weight:700">عدد الركاب</span>
          <div class="stepper">
            <button type="button" class="icon-btn light" data-n="-1" aria-label="أنقص">−</button>
            <b data-count>1</b>
            <button type="button" class="icon-btn light" data-n="1" aria-label="زِد">+</button>
          </div>
        </div>
        <label class="switch">
          <span><b class="small" style="display:block">احجز لأهلك</b><span class="muted small">«احجز لأهلك»: وأنت في الغربة، والتذكرة تصل واتسابهم. تُضاف رسوم خدمة بسيطة على كل تذكرة</span></span>
          <input type="checkbox" name="other">
        </label>
        <div class="alert err" hidden></div>
        <button class="btn sun block big" type="submit">ابحث عن رحلة</button>
      </form>
      <div data-upcoming></div>
      <section data-popular></section>
      <section class="why">
        <div><b>${ICONS.check.replace('<svg', '<svg width="20" height="20"')}مقاعد مضمونة</b><span>المقعد ما بيتباع مرتين، وتذكرتك فيها QR ورمز للكمساري</span></div>
        <div><b>${ICONS.check.replace('<svg', '<svg width="20" height="20"')}تدفع للشركة مباشرة</b><span>بتحوّل لحساب شركة النقل نفسها وترفع الإيصال</span></div>
        <div><b>${ICONS.check.replace('<svg', '<svg width="20" height="20"')}تابع رحلتك</b><span>حالة الرحلة ووقت الوصول، وشاركها مع أهلك</span></div>
      </section>
    </main>
    <a class="help-fab" href="#/help">${ICONS.chat}تحدث معنا</a>
    ${bottomNav('home')}`;

  mountInstall($('[data-install]', app));
  loadHomeExtras();
  const form = $('#search');
  $('.swap', form).addEventListener('click', () => {
    const a = form.from.value; form.from.value = form.to.value; form.to.value = a;
  });
  $$('[data-date]', form).forEach((b) => b.addEventListener('click', () => {
    state.date = b.dataset.date;
    $$('.chip', form).forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
    $('[data-other-date]', form).textContent = 'اختار';
  }));
  form.date.addEventListener('change', () => {
    if (!form.date.value) return;
    state.date = form.date.value;
    $$('.chip', form).forEach((c) => c.setAttribute('aria-pressed', String(c.contains(form.date))));
    $('[data-other-date]', form).textContent = dateLabel(state.date, false);
  });
  $$('[data-n]', form).forEach((b) => b.addEventListener('click', () => {
    state.n = Math.min(MAX_SEATS, Math.max(1, state.n + Number(b.dataset.n)));
    $('[data-count]', form).textContent = state.n;
  }));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const err = $('.alert', form);
    if (form.from.value === form.to.value) { err.textContent = 'اختار مدينتين مختلفتين'; err.hidden = false; return; }
    store.set('rh_last', { from: Number(form.from.value), to: Number(form.to.value) });
    go(`#/trips?from=${form.from.value}&to=${form.to.value}&date=${state.date}&n=${state.n}&other=${form.other.checked ? 1 : 0}`);
  });
}

function greeting() {
  const h = new Date(Date.now() + 2 * 3600000).getUTCHours();
  const name = String(store.get('rh_me', {}).name || '').trim().split(/\s+/)[0];
  return `${h < 12 ? 'صباح الخير' : 'مساء الخير'}${name ? '، ' + esc(name) : ''} 👋`;
}
// الرئيسية: أقرب حجز قادم بحالته الحقيقية + مسارات شائعة من بيانات المنصة
async function loadHomeExtras() {
  const mine = store.get('rh_mine', []).filter((o) => o.departAt >= sudanToday()).slice(0, 5);
  const up = $('[data-upcoming]', app);
  if (mine.length && up) {
    try {
      const { orders } = await api('POST', '/api/orders/lookup', { items: mine.map((o) => ({ ref: o.ref, phone: o.phone })) });
      const next = orders.filter((o) => ['held', 'pending_review', 'confirmed'].includes(o.status) && !o.tripCancelled && !o.arrived).sort((a, b) => a.departAt.localeCompare(b.departAt))[0];
      if (next && $('[data-upcoming]', app)) {
        const m = mine.find((x) => x.ref === next.ref);
        $('[data-upcoming]', app).innerHTML = `<h2 class="section-title">رحلتك القادمة</h2>
          <a class="trip-card upcoming" href="#/order/${encodeURIComponent(next.ref)}?p=${encodeURIComponent(m.phone)}">
            <div class="row between"><b>${esc(next.from)} ← ${esc(next.to)}</b><span class="badge ${next.status !== 'confirmed' ? 'sun' : next.opStatus === 'delayed' ? 'err' : 'ok'}">${esc(next.status === 'confirmed' ? next.opText : next.statusText)}</span></div>
            <span class="muted">${esc(dateLabel(next.departAt.slice(0, 10)))} · ${esc(timeLabel(next.departAt))} · ${esc(next.company)} · ${next.seats === 1 ? 'مقعد واحد' : next.seats + ' مقاعد'}</span>
            <span class="small" style="color:var(--teal-dark);font-weight:700">${next.status === 'held' ? 'أكمل الدفع ←' : next.status === 'confirmed' ? 'افتح التذكرة ←' : 'نراجع إيصالك ←'}</span>
          </a>`;
      }
    } catch { /* بدون نت: نخليها فاضية */ }
  }
  try {
    const { routes } = await api('GET', '/api/popular');
    const box = $('[data-popular]', app);
    if (!routes.length || !box) return;
    box.innerHTML = `<h2 class="section-title">مسارات شائعة</h2><div class="popular">${routes.map((x) => `<a class="pop" href="#/trips?from=${x.fromId}&to=${x.toId}&date=${x.next.slice(0, 10)}&n=1&other=0">
      <b>${esc(x.fromName)} ← ${esc(x.toName)}</b><span class="muted small">أقرب رحلة ${esc(dateLabel(x.next.slice(0, 10), false))} ${esc(timeLabel(x.next))}</span><span class="pop-price">من ${money(x.minPrice)}</span></a>`).join('')}</div>`;
  } catch { /* */ }
}

function recentList() {
  const mine = store.get('rh_mine', []).filter((o) => o.departAt >= sudanToday()).slice(0, 2);
  if (!mine.length) return '';
  return `<h2 class="section-title">رحلاتك القادمة</h2>${mine.map(orderRow).join('')}`;
}
function orderRow(o) {
  return `<a class="trip-card" href="#/order/${encodeURIComponent(o.ref)}?p=${encodeURIComponent(o.phone)}">
    <div class="row between"><b>${esc(o.from)} ← ${esc(o.to)}</b><span class="badge">${esc(o.ref)}</span></div>
    <span class="muted">${esc(dateLabel(o.departAt.slice(0, 10)))} · ${esc(timeLabel(o.departAt))}</span>
  </a>`;
}

// ---------- 2. الرحلات ----------
async function viewTrips(q) {
  const n = Math.min(MAX_SEATS, Math.max(1, Number(q.n) || 1));
  const from = Number(q.from), to = Number(q.to);
  const date = q.date || sudanToday();
  const today = sudanToday();
  const days = Array.from({ length: 7 }, (_, i) => addDays(date < addDays(today, 3) ? today : addDays(date, -3), i)).filter((d) => d >= today);
  const qs = (d) => `#/trips?from=${from}&to=${to}&date=${d}&n=${n}&other=${q.other || 0}`;

  app.innerHTML = `${topbar(`${cityName(from)} ← ${cityName(to)}`, `${dateLabel(date)} · ${n === 1 ? 'راكب واحد' : n + ' ركاب'}`, '#/')}
    <div style="background:var(--nile);padding:0 16px 14px"><div class="chips" role="group" aria-label="اليوم">
      ${days.map((d) => `<a class="chip" href="${qs(d)}" aria-pressed="${d === date}" style="${d === date ? 'background:var(--sun);border-color:var(--sun);color:var(--ink)' : 'background:rgba(255,255,255,.12);border-color:transparent;color:#fff'}">${esc(dateLabel(d).split(' ')[0])}<small>${esc(dateLabel(d, false))}</small></a>`).join('')}
    </div></div>
    <main><div class="spinner" role="status" aria-label="جاري البحث"></div></main>
    ${bottomNav('home')}`;

  const { trips: all, connections } = await api('GET', `/api/trips?from=${from}&to=${to}&date=${date}`);
  const main = $('main', app);
  const other = q.other || 0;
  if (!all.length) {
    main.innerHTML = connections.length ? `
      <div class="alert info"><span>ما في رحلة مباشرة من ${esc(cityName(from))} لـ${esc(cityName(to))} في اليوم دا. لقينا ليك رحلات متصلة بانتظار آمن (ساعة على الأقل):</span></div>
      ${connections.map((c) => `<article class="card conn">
        <div class="row between"><b>عبر ${esc(c.via)}</b><span class="price">${money(c.total)}</span></div>
        <span class="muted small">الوصول المتوقع ${esc(timeLabel(c.arriveAt || c.legs[1].departAt))} · انتظار ${esc(durLabel(c.waitMin))} في ${esc(c.via)}</span>
        ${c.legs.map((l, i) => `<a class="leg" href="#/trip/${l.id}?n=${n}&other=${other}">
          <span class="leg-no">${i + 1}</span>
          <span class="grow"><b>${esc(l.from)} ← ${esc(l.to)}</b><small>${esc(timeLabel(l.departAt))}${l.arriveAt ? ` ← ${esc(timeLabel(l.arriveAt))}` : ''} · ${esc(l.company)} · ${l.seatsLeft} مقعد</small></span>
          <span class="small">${money(l.price)}</span></a>`).join('')}
        <span class="muted small">احجز كل رحلة براها. نصيحتنا: احجز الأولى، وبعد ما تتأكد احجز الثانية.</span>
      </article>`).join('')}`
      : `<div class="card empty"><b>ما في رحلات في هذا اليوم</b><span>جرّب يوماً آخر من الأيام فوق</span></div>`;
    return;
  }
  // الفرز والتصفية
  const sort = ['time', 'price', 'rating', 'fast'].includes(q.sort) ? q.sort : 'time';
  const companies = [...new Map(all.map((t) => [t.companyId, t.company])).entries()];
  const coFilter = companies.some(([id]) => String(id) === q.co) ? Number(q.co) : 0;
  const trips = all.filter((t) => !coFilter || t.companyId === coFilter);
  const okFirst = (a, b) => Number(b.bookable && b.seatsLeft >= n) - Number(a.bookable && a.seatsLeft >= n);
  const cmp = {
    time: (a, b) => a.departAt.localeCompare(b.departAt),
    price: (a, b) => a.price - b.price,
    rating: (a, b) => (b.rating.avg - a.rating.avg) || (b.rating.count - a.rating.count),
    fast: (a, b) => (a.durationMin || 1e9) - (b.durationMin || 1e9),
  }[sort];
  if (sort !== 'time') trips.sort((a, b) => okFirst(a, b) || cmp(a, b));
  const link = (extra) => `#/trips?${new URLSearchParams({ from, to, date, n, other, sort, ...(coFilter ? { co: coFilter } : {}), ...extra })}`;
  const okTrips = trips.filter((t) => t.bookable && t.seatsLeft >= n);
  const minPrice = okTrips.length ? Math.min(...okTrips.map((t) => t.price)) : 0;
  main.innerHTML = `
    <div class="sortbar">
      <div class="chips" role="group" aria-label="ترتيب النتائج">${[['time', 'الأقرب موعداً'], ['price', 'الأرخص'], ['rating', 'الأعلى تقييماً'], ['fast', 'الأسرع']].map(([k, l]) => `<a class="chip" href="${link({ sort: k })}" aria-pressed="${k === sort}">${l}</a>`).join('')}</div>
      ${companies.length > 1 ? `<select class="input" data-co aria-label="الشركة"><option value="">كل الشركات (${companies.length})</option>${companies.map(([id, name]) => `<option value="${id}" ${id === coFilter ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select>` : ''}
    </div>
    <span class="muted">${trips.length === 1 ? 'رحلة واحدة' : trips.length === 2 ? 'رحلتان' : trips.length + ' رحلات'}</span>` + trips.map((t) => {
    const ok = t.bookable && t.seatsLeft >= n;
    const tag = !t.bookable ? '<span class="badge gray">مقفولة</span>'
      : t.seatsLeft === 0 ? '<span class="badge gray">مكتملة</span>'
        : t.seatsLeft < n ? `<span class="badge gray">باقي ${t.seatsLeft} فقط</span>`
          : t.price === minPrice ? '<span class="badge sun">الأرخص</span>' : '';
    const inner = `
      <div class="row between"><span class="stack" style="gap:2px"><b>${companyName(t.company, t.verified)}</b>${ratingChip(t.rating)}</span><span class="row" style="gap:6px">${t.featured && ok ? `<span class="featured-tag">${ICONS.star}مميّزة</span>` : ''}${tag}</span></div>
      ${t.opStatus ? `<span class="badge ${OP_BADGE[t.opStatus] || ''}">${esc(t.opText)}</span>` : ''}
      <div class="trip-line">
        <div class="stack" style="gap:0"><span class="time">${esc(timeLabel(t.departAt))}</span><span class="muted small">${esc(t.station || 'محطة القيام')}</span></div>
        <div class="path"><i></i><span>${t.durationMin ? `<em>${esc(durLabel(t.durationMin))}</em>` : ''}</span><i class="end"></i></div>
        <div class="stack" style="gap:0;text-align:left">${t.arriveAt ? `<span class="time">${esc(arrivalLabel(t))}</span>` : ''}<b>${esc(t.to)}</b></div>
      </div>
      ${t.amenities.length ? `<div class="amen">${t.amenities.map((a) => `<span>${esc(a.label)}</span>`).join('')}</div>` : ''}
      <div class="trip-foot">
        ${t.photo ? `<img class="trip-thumb" src="${esc(t.photo)}" alt="" loading="lazy">` : ''}<span class="seats-left grow ${t.seatsLeft <= 5 ? 'few' : ''}">${t.seatsLeft} مقعد فاضي · ${esc(vehicleName(t.kind, t.vehicle))}</span>
        <span class="price">${money(t.price)}</span>
      </div>
      ${t.surcharge ? `<span class="muted small">يشمل ${esc(t.surcharge.label)} (${t.surcharge.percent > 0 ? '+' : ''}${t.surcharge.percent}%)</span>` : ''}`;
    return ok ? `<a class="trip-card ${t.featured ? 'is-featured' : ''}" href="#/trip/${t.id}?n=${n}&other=${other}">${inner}</a>`
      : `<div class="trip-card full" aria-disabled="true">${inner}</div>`;
  }).join('');
  const sel = $('[data-co]', main);
  if (sel) sel.addEventListener('change', () => go(link({ co: sel.value })));
}

// ---------- تفاصيل الرحلة قبل اختيار المقاعد ----------
async function viewTripDetails(id, q) {
  const n = Math.min(MAX_SEATS, Math.max(1, Number(q.n) || 1));
  app.innerHTML = `${topbar('تفاصيل الرحلة', '', '#/')}<main><div class="spinner" role="status" aria-label="جاري التحميل"></div></main>`;
  const { trip: t } = await api('GET', `/api/trips/${id}`);
  const ok = t.bookable && t.seatsLeft >= n;
  const back = `#/trips?from=${cities.find((c) => c.name === t.from)?.id || ''}&to=${cities.find((c) => c.name === t.to)?.id || ''}&date=${t.departAt.slice(0, 10)}&n=${n}&other=${q.other || 0}`;
  app.innerHTML = `${topbar(`${t.from} ← ${t.to}`, `${dateLabel(t.departAt.slice(0, 10))} · ${t.company}`, back)}
    <main>
      ${t.photo ? `<figure class="bus-photo"><img src="${esc(t.photo)}" alt="صورة ${esc(vehicleName(t.kind, t.vehicle))}"><figcaption>${esc(vehicleName(t.kind, t.vehicle))} · ${t.seatCount} مقعد</figcaption></figure>` : ''}
      <section class="card">
        <div class="row between"><b style="font-size:17px">${companyName(t.company, t.verified)}</b>${ratingChip(t.rating)}</div>
        ${t.opStatus ? `<span class="badge ${OP_BADGE[t.opStatus] || ''}">${esc(t.opText)}</span>` : ''}
        <ol class="timeline">
          <li><b>${esc(timeLabel(t.departAt))}</b><span>${esc(t.from)}${t.station ? ` — ${esc(t.station)}` : ''}</span></li>
          ${t.durationMin ? `<li class="mid"><span class="muted small">مدة الرحلة حوالي ${esc(durLabel(t.durationMin))}</span></li>` : ''}
          <li><b>${t.arriveAt ? esc(arrivalLabel(t)) : '—'}</b><span>${esc(t.to)}${t.arriveAt ? ' (وصول متوقع)' : ''}</span></li>
        </ol>
        <div class="facts">
          <div class="fact"><span>السعر للراكب</span><b>${money(t.price)}</b></div>
          <div class="fact"><span>المقاعد الفاضية</span><b>${t.seatsLeft} من ${t.seatCount}</b></div>
        </div>
        ${t.surcharge ? `<span class="muted small">السعر يشمل ${esc(t.surcharge.label)} (${t.surcharge.percent > 0 ? '+' : ''}${t.surcharge.percent}%)</span>` : ''}
      </section>
      ${t.amenities.length ? `<section class="card"><h2>الخدمات</h2><div class="amen big">${t.amenities.map((a) => `<span>${esc(a.label)}</span>`).join('')}</div></section>` : ''}
      <section class="card">
        <h2>الأمتعة</h2><p class="policy">${t.policies.baggage ? esc(t.policies.baggage) : 'ما كتبت الشركة سياسة أمتعة. اسألها قبل السفر.'}</p>
        <h2>الإلغاء والاسترداد</h2><p class="policy">${t.policies.cancel ? esc(t.policies.cancel) : 'تقدر تطلب الإلغاء من صفحة تذكرتك قبل تحرك الرحلة، والشركة تراجع الطلب وترجع ليك المبلغ مباشرة.'}</p>
      </section>
      <section class="card">
        <div class="row between"><h2>آراء المسافرين</h2>${ratingChip(t.rating)}</div>
        ${t.reviews.length ? t.reviews.map((r) => `<div class="review">
          <div class="row between"><b>${esc(r.author || 'مسافر')}</b>${stars(r.rating, 13)}</div>
          ${r.comment ? `<p>${esc(r.comment)}</p>` : ''}
          <span class="muted small">${esc(r.fromCity)} ← ${esc(r.toCity)}</span>
          ${r.reply ? `<div class="reply"><b>رد الشركة:</b> ${esc(r.reply)}</div>` : ''}
        </div>`).join('') : '<span class="muted small">لسه ما في تقييمات. التقييم بيكون من مسافرين ركبوا فعلاً.</span>'}
      </section>
    </main>
    <div class="sticky-foot"><div class="stack grow" style="gap:0"><span class="muted small">${n === 1 ? 'راكب واحد' : n + ' ركاب'}</span><b>${money(t.price * n)}</b></div>
      ${ok ? `<a class="btn big" href="#/seats/${t.id}?n=${n}&other=${q.other || 0}">اختار المقاعد</a>` : `<button class="btn big" disabled>${t.bookable ? 'المقاعد ما بتكفي' : 'الحجز مقفول'}</button>`}</div>`;
}

// ---------- تتبع الرحلة (رابط يُشارك مع الأهل) ----------
function liveCard(live, trip) {
  const loc = live.location;
  return `<section class="card live">
    <div class="row between"><h2>حالة الرحلة</h2><span class="badge ${OP_BADGE[live.status] || ''}">${esc(live.statusText)}</span></div>
    <div class="facts">
      <div class="fact"><span>القيام</span><b>${esc(timeLabel(trip.departAt))}</b></div>
      <div class="fact"><span>الوصول المتوقع</span><b>${live.arriveAt ? esc(timeLabel(live.arriveAt)) : 'غير محدد'}</b></div>
    </div>
    ${live.note ? `<div class="alert warn"><span>${esc(live.note)}</span></div>` : ''}
    ${loc ? `<div class="loc ${loc.stale ? 'stale' : ''}">
        <span>${loc.stale ? `⚠️ آخر موقع وصلنا قبل ${loc.ageMin} دقيقة — ممكن الاتصال انقطع في الطريق` : `📍 آخر موقع قبل ${loc.ageMin < 1 ? 'أقل من دقيقة' : loc.ageMin + ' دقيقة'}`}</span>
        <a class="btn sm" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${loc.lat},${loc.lng}">افتح على الخريطة</a>
      </div>`
      : live.running ? '<span class="muted small">الموقع بيظهر هنا لما جوال الكمساري يرسله.</span>' : ''}
    ${live.events.length ? `<ol class="events">${live.events.map((e) => `<li><b>${esc(e.text)}</b><span>${new Date(e.at).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' })}${e.note ? ` · ${esc(e.note)}` : ''}</span></li>`).join('')}</ol>` : ''}
  </section>`;
}

async function viewTrack(token) {
  app.innerHTML = `${topbar('تتبع الرحلة', '', '#/')}<main><div class="spinner" role="status" aria-label="جاري التحميل"></div></main>`;
  const paint = async () => {
    const d = await api('GET', `/api/track/${encodeURIComponent(token)}`);
    const t = d.trip;
    app.innerHTML = `${topbar('تتبع الرحلة', `${t.from} ← ${t.to} · ${dateLabel(t.departAt.slice(0, 10))}`, '#/')}
      <main>
        ${t.cancelled ? '<div class="alert err">ألغت الشركة هذه الرحلة.</div>' : ''}
        <section class="card"><b>${esc(t.company)} · ${esc(vehicleName(t.kind, t.vehicle))}</b><span class="muted small">${esc(t.from)}${t.station ? ' — ' + esc(t.station) : ''} ← ${esc(t.to)}</span></section>
        ${liveCard(d.live, t)}
        <span class="muted small" style="text-align:center">الصفحة بتتحدّث كل 30 ثانية. ما بتعرض أي بيانات شخصية للركاب.</span>
      </main>`;
  };
  await paint();
  timers.push(setInterval(() => { if (!document.hidden) paint().catch(() => {}); }, 30000));
}

// ---------- 3. المقاعد ----------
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

async function viewSeats(tripId, q) {
  const n = Math.min(MAX_SEATS, Math.max(1, Number(q.n) || 1));
  app.innerHTML = `${topbar('اختار مقعدك', '', '#/')}<main><div class="spinner" role="status" aria-label="جاري التحميل"></div></main>`;
  const { trip } = await api('GET', `/api/trips/${tripId}`);
  if (!trip.bookable) throw new Error('الحجز مقفول لهذه الرحلة');
  const taken = new Set(trip.taken);
  const prev = draft.get();
  let picked = prev && prev.tripId === tripId ? prev.seats.filter((s) => !taken.has(s)).slice(0, n) : [];

  app.innerHTML = `${topbar('اختار مقعدك', `${trip.company} · ${timeLabel(trip.departAt)} · ${dateLabel(trip.departAt.slice(0, 10))}`, `#/trips?from=${cities.find((c) => c.name === trip.from)?.id}&to=${cities.find((c) => c.name === trip.to)?.id}&date=${trip.departAt.slice(0, 10)}&n=${n}&other=${q.other || 0}`)}
    <main>
      ${trip.photo ? `<figure class="bus-photo"><img src="${esc(trip.photo)}" alt="صورة ${esc(vehicleName(trip.kind, trip.vehicle))}"><figcaption>${esc(vehicleName(trip.kind, trip.vehicle))} · ${esc(trip.company)}</figcaption></figure>` : ''}
      <div class="alert info">${n === 1 ? 'اختار مقعداً واحداً' : `اختار ${n} مقاعد`} من المقاعد البيضاء</div>
      <div class="legend"><span><i class="free"></i>فاضي</span><span><i class="taken"></i>محجوز</span><span><i class="mine"></i>مقعدك</span></div>
      <div class="bus">
        <div class="bus-head"><span>الأمام</span><span>${esc(vehicleName(trip.kind, trip.vehicle))} · ${trip.seatCount} مقعد</span></div>
        <div class="seat-grid">
          ${seatCells(trip.seatCount).map((s) => s === null ? '<span class="aisle" aria-hidden="true"></span>'
            : `<button type="button" class="seat" data-seat="${s}" ${taken.has(s) ? 'disabled aria-label="مقعد ' + s + ' محجوز"' : `aria-label="مقعد ${s}"`} aria-pressed="false">${s}</button>`).join('')}
        </div>
      </div>
    </main>
    <div class="sticky-foot">
      <div class="grow"><span class="muted small" data-sum></span><div class="price" data-total></div></div>
      <button class="btn big" data-next disabled>متابعة</button>
    </div>`;

  const paint = () => {
    $$('.seat', app).forEach((b) => b.setAttribute('aria-pressed', String(picked.includes(Number(b.dataset.seat)))));
    $('[data-sum]', app).textContent = picked.length ? `مقعد ${picked.slice().sort((a, b) => a - b).join('، ')}` : 'لم تختر بعد';
    $('[data-total]', app).textContent = money(trip.price * Math.max(1, picked.length));
    $('[data-next]', app).disabled = picked.length !== n;
  };
  $$('.seat', app).forEach((b) => b.addEventListener('click', () => {
    const s = Number(b.dataset.seat);
    if (picked.includes(s)) picked = picked.filter((x) => x !== s);
    else if (n === 1) picked = [s];
    else if (picked.length < n) picked.push(s);
    else { toast(`اخترت ${n} مقاعد، الغِ واحداً أولاً`); return; }
    paint();
  }));
  $('[data-next]', app).addEventListener('click', () => {
    draft.set({ tripId, seats: picked.slice().sort((a, b) => a - b), other: q.other === '1', trip });
    go('#/book');
  });
  paint();
}

// ---------- 4. البيانات ----------
function viewBook() {
  const d = draft.get();
  if (!d) { go('#/'); return; }
  const me = store.get('rh_me', {});
  const t = d.trip;
  app.innerHTML = `${topbar('بيانات الركاب', `${t.from} ← ${t.to} · ${timeLabel(t.departAt)}`, `#/seats/${d.tripId}?n=${d.seats.length}&other=${d.other ? 1 : 0}`)}
    <main>
      <form class="stack" id="book" novalidate>
        <div class="card">
          <h2>صاحب الحجز</h2>
          <label class="field">اسمك<input class="input" name="contactName" autocomplete="name" value="${esc(me.name || '')}" required></label>
          <label class="field">رقم واتساب<input class="input ltr" name="contactPhone" type="tel" inputmode="tel" autocomplete="tel" placeholder="0912345678 أو +966…" value="${esc(me.phone || '')}" required></label>
          ${d.other ? '<span class="muted small">التذكرة تُرسل لك وللراكب</span>' : ''}
        </div>
        ${d.seats.map((s, i) => `
          <div class="card">
            <div class="row between"><h2>الراكب ${d.seats.length > 1 ? i + 1 : ''}</h2><span class="badge">مقعد ${s}</span></div>
            ${!d.other && i === 0 ? '<label class="switch"><span class="small"><b>أنا الراكب</b></span><input type="checkbox" data-self checked></label>' : ''}
            ${i > 0 ? `<label class="switch"><span><b class="small" style="display:block">مرافق بدون إثبات</b><span class="muted small">طفل أو كبير سن مسافر مع الراكب الأول، يُسجَّل برقمه وإثباته</span></span><input type="checkbox" data-companion="${i}"></label>` : ''}
            ${i === 0 && d.seats.length > 1 ? '<span class="muted small">هذا الراكب هو المسؤول عن أي مرافق في الحجز</span>' : ''}
            <label class="field">الاسم${i > 0 ? '' : ' كما في البطاقة'}<input class="input" name="name${i}" required></label>
            <div class="stack" data-idblock="${i}">
            <label class="field">رقم واتساب الراكب<input class="input ltr" name="phone${i}" type="tel" inputmode="tel" required></label>
            <div class="grid2">
              <label class="field">إثبات الشخصية<select class="input" name="idType${i}" required>
                <option value="">اختار</option><option value="national_no">رقم وطني</option><option value="national_card">بطاقة قومية</option><option value="passport">جواز سفر</option>
              </select></label>
              <label class="field">رقم الإثبات<input class="input ltr" name="idNumber${i}" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="24" required></label>
            </div>
            <span class="muted small">يطابقه الكمساري مع الإثبات عند الصعود</span>
            </div>
          </div>`).join('')}
        <div class="alert err" hidden></div>
        <div class="card flat"><div class="row between"><span>${d.seats.length} × ${money(t.price)}</span><b>${money(t.price * d.seats.length)}</b></div>
          ${d.other ? `<div class="row between"><span>رسوم خدمة «احجز لأهلك» (${d.seats.length} × ${money(t.familyFee)})</span><b>${money(t.familyFee * d.seats.length)}</b></div>` : ''}
          <div class="row between"><span>المجموع</span><b class="price">${money(t.price * d.seats.length + (d.other ? t.familyFee * d.seats.length : 0))}</b></div>
          <button class="btn block big" type="submit">احجز وادفع</button>
          <span class="muted small">بعد الضغط يُحجز لك المقعد مؤقتاً حتى ترسل إيصال التحويل</span>
        </div>
      </form>
    </main>`;

  const form = $('#book');
  $$('[data-companion]', form).forEach((cb) => cb.addEventListener('change', () => {
    $(`[data-idblock="${cb.dataset.companion}"]`, form).hidden = cb.checked;
  }));
  const isCompanion = (i) => Boolean($(`[data-companion="${i}"]`, form)?.checked);
  const self = $('[data-self]', form);
  const syncSelf = () => {
    if (!self) return;
    const on = self.checked;
    form.name0.readOnly = on; form.phone0.readOnly = on;
    if (on) { form.name0.value = form.contactName.value; form.phone0.value = form.contactPhone.value; }
  };
  if (self) {
    self.addEventListener('change', () => { if (!self.checked) { form.name0.value = ''; form.phone0.value = ''; } syncSelf(); });
    form.contactName.addEventListener('input', syncSelf);
    form.contactPhone.addEventListener('input', syncSelf);
    syncSelf();
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    syncSelf();
    const err = $('.alert', form);
    err.hidden = true;
    const btn = $('button[type=submit]', form);
    busy(btn, true, 'نحجز لك المقعد…');
    try {
      const body = {
        tripId: d.tripId,
        contactName: form.contactName.value,
        contactPhone: form.contactPhone.value,
        forOther: d.other,
        passengers: d.seats.map((s, i) => (isCompanion(i)
          ? { seatNo: s, name: form[`name${i}`].value, companion: true }
          : {
            seatNo: s, name: form[`name${i}`].value, phone: form[`phone${i}`].value,
            idType: form[`idType${i}`].value, idNumber: form[`idNumber${i}`].value,
          })),
      };
      // مفتاح ثابت لنفس محاولة الحجز: لو النت قطع وأعدت الإرسال ما بيتعمل حجز تاني
      if (!d.idem) { d.idem = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).replace(/[^A-Za-z0-9]/g, '').padEnd(24, '0'); draft.set(d); }
      body.idempotencyKey = d.idem;
      const res = await api('POST', '/api/orders', body);
      store.set('rh_me', { name: form.contactName.value.trim(), phone: form.contactPhone.value.trim() });
      rememberOrder({ ref: res.ref, phone: form.contactPhone.value.trim(), from: t.from, to: t.to, departAt: t.departAt });
      sessionStorage.removeItem('rh_draft');
      go(`#/order/${res.ref}?p=${encodeURIComponent(form.contactPhone.value.trim())}`);
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
      if (ex.code === 'seat_taken') {
        err.innerHTML = `${esc(ex.message)} <a href="#/seats/${d.tripId}?n=${d.seats.length}&other=${d.other ? 1 : 0}">اختار مقعداً آخر</a>`;
      }
      err.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } finally { busy(btn, false); }
  });
}

// ---------- 5. الحجز: الدفع أو التذكرة ----------
async function viewOrder(ref, phone) {
  if (!ref || !phone) { go('#/my'); return; }
  app.innerHTML = `${topbar('حجزك', '', '#/my')}<main><div class="spinner" role="status" aria-label="جاري التحميل"></div></main>`;
  const { order } = await api('GET', `/api/orders/${encodeURIComponent(ref)}?phone=${encodeURIComponent(phone)}`);
  rememberOrder({ ref: order.ref, phone, from: order.trip.from, to: order.trip.to, departAt: order.trip.departAt });
  const t = order.trip;
  const sub = `${t.from} ← ${t.to} · ${dateLabel(t.departAt.slice(0, 10))}`;

  if (order.status === 'held') return renderPay(order, phone, sub);
  if (order.status === 'confirmed') return renderTickets(order, phone);

  const box = {
    pending_review: `<div class="alert info">${ICONS.refresh.replace('<svg', '<svg width="20" height="20"')}<span>استلمنا الإيصال ورقم العملية، والشركة تراجعه الآن. التذكرة تظهر هنا بعد التأكيد، والصفحة تتحدّث تلقائياً.</span></div>`,
    rejected: `<div class="alert err">لم نقبل الإيصال: ${esc(order.rejectReason)}. تواصل معنا أو احجز من جديد.</div>`,
    expired: '<div class="alert warn">انتهت مهلة الدفع وتحرّر المقعد. تقدر تحجز من جديد.</div>',
    cancelled: `<div class="alert err">الحجز ملغي${order.rejectReason ? ': ' + esc(order.rejectReason) : ''}.</div>`,
  }[order.status] || '';
  app.innerHTML = `${topbar('حجزك ' + order.ref, sub, '#/my')}
    <main>
      ${box}
      ${t.cancelled ? '<div class="alert err">ألغت الشركة هذه الرحلة. سنتواصل معك لإرجاع المبلغ.</div>' : ''}
      <div class="card">${summaryRows(order)}</div>
      <div class="stack" data-extras></div>
      ${['rejected', 'expired', 'cancelled'].includes(order.status) ? '<a class="btn block big" href="#/">احجز من جديد</a>' : ''}
    </main>${bottomNav('my')}`;
  if (order.status === 'cancelled') mountExtras($('[data-extras]', app), order, phone);
  if (order.status === 'pending_review') {
    timers.push(setInterval(async () => {
      try {
        const r = await api('GET', `/api/orders/${encodeURIComponent(ref)}?phone=${encodeURIComponent(phone)}`);
        if (r.order.status !== 'pending_review') route();
      } catch { /* نحاول في الدورة القادمة */ }
    }, 15000));
  }
}

function summaryRows(order) {
  return `<div class="row between"><span class="muted">الشركة</span><b>${companyName(order.trip.company, order.trip.verified)}</b></div>
    <div class="row between"><span class="muted">القيام</span><b>${esc(timeLabel(order.trip.departAt))} · ${esc(order.trip.station || '')}</b></div>
    ${order.tickets.map((k) => `<div class="row between"><span class="muted">مقعد ${k.seatNo}</span><span style="text-align:left"><b>${esc(k.name)}</b>${k.idText ? `<br><span class="muted small">${esc(k.idText)}</span>` : ''}</span></div>`).join('')}
    ${order.familyFee ? `<div class="row between"><span class="muted">رسوم «احجز لأهلك»</span><b>${money(order.familyFee)}</b></div>` : ''}
    <div class="row between"><span class="muted">المجموع</span><b class="price">${money(order.total)}</b></div>
    <div class="row between"><span class="muted">رقم الحجز</span><b dir="ltr">${esc(order.ref)}</b></div>
    ${order.paymentRef ? `<div class="row between"><span class="muted">رقم العملية</span><b dir="ltr">${esc(order.paymentRef)}</b></div>` : ''}`;
}

function renderPay(order, phone, sub) {
  const p = order.payment || {};
  app.innerHTML = `${topbar('الدفع', sub, '#/my')}
    <main>
      <div class="alert warn"><span>المقعد محجوز لك لمدة <b class="timer" data-timer>--:--</b> لحين إرسال الإيصال</span></div>
      <div class="card">
        <div class="row between"><h2>حوّل المبلغ لحساب الشركة</h2><b class="price">${money(order.total)}</b></div>
        <span class="muted small">التحويل يكون مباشرة لحساب ${esc(p.company || order.trip.company)}، وهي تراجع الإيصال وتؤكد حجزك</span>
        ${p.account ? `
        <div class="copy-box">
          <div class="grow"><span class="muted small">${esc(p.bank)}</span><b>${esc(p.account)}</b><span class="muted small">${esc(p.holder)}</span></div>
          <button type="button" class="btn ghost sm" data-copy="${esc(p.account)}">نسخ الرقم</button>
        </div>
        ${p.note ? `<span class="muted small">${esc(p.note)}</span>` : ''}` : '<div class="alert err">بيانات الحساب غير متوفرة حالياً، تواصل مع رحلتي</div>'}
        <label class="field">رقم العملية (من إشعار التحويل)<input class="input ltr" name="txn" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="40" placeholder="مثال: 1234567890" required></label>
        <label class="upload" tabindex="0">
          <input type="file" accept="image/*" hidden>
          <span data-up-label>${ICONS.upload}<span>ارفع صورة إيصال التحويل</span></span>
        </label>
        <div class="alert err" hidden></div>
        <button class="btn block big" data-send disabled>أرسل الإيصال ورقم العملية</button>
      </div>
      <div class="card flat">${summaryRows(order)}</div>
    </main>`;

  const end = order.holdExpiresAt;
  const tick = () => {
    const left = Math.max(0, end - Date.now());
    const el = $('[data-timer]', app);
    if (el) el.textContent = `${String(Math.floor(left / 60000)).padStart(2, '0')}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
    if (left <= 0) { clearTimers(); route(); }
  };
  tick();
  timers.push(setInterval(tick, 1000));

  const copyBtn = $('[data-copy]', app);
  if (copyBtn) copyBtn.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(copyBtn.dataset.copy); toast('تم نسخ رقم الحساب'); } catch { toast('انسخ الرقم يدوياً'); }
  });

  const input = $('input[type=file]', app);
  const label = $('.upload', app);
  label.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  let blob = null;
  input.addEventListener('change', async () => {
    const f = input.files[0];
    if (!f) return;
    try {
      blob = await compressImage(f);
      const url = URL.createObjectURL(blob);
      $('[data-up-label]', app).innerHTML = `<img src="${url}" alt="صورة الإيصال"><span class="small">اضغط لتغيير الصورة</span>`;
      $('[data-send]', app).disabled = false;
    } catch {
      blob = null;
      toast('الصورة غير صالحة، اختار صورة أخرى', 'err');
    }
  });
  $('[data-send]', app).addEventListener('click', async (e) => {
    const err = $('.alert.err', app);
    err.hidden = true;
    const txn = $('[name=txn]', app).value.trim();
    if (txn.length < 4) { err.textContent = 'اكتب رقم العملية كما يظهر في إشعار التحويل'; err.hidden = false; $('[name=txn]', app).focus(); return; }
    busy(e.currentTarget, true, 'نرسل الإيصال…');
    try {
      await api('POST', `/api/orders/${encodeURIComponent(order.ref)}/receipt?txn=${encodeURIComponent(txn)}`, blob);
      toast('وصل الإيصال، نراجعه الآن');
      route();
    } catch (ex) {
      err.textContent = ex.message; err.hidden = false;
      busy(e.currentTarget, false);
    }
  });
}

// تصغير الصورة قبل الرفع لتوفير الرصيد وتسريع الإرسال
async function compressImage(file) {
  if (!file.type.startsWith('image/')) throw new Error('not image');
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('fail'))), 'image/jpeg', 0.82));
}

function renderTickets(order, phone) {
  const t = order.trip;
  const link = `${location.origin}/#/order/${order.ref}?p=${encodeURIComponent(phone)}`;
  app.innerHTML = `
    <div class="app-ticket" style="background:var(--nile);min-height:100vh;display:flex;flex-direction:column">
      <header class="topbar" style="position:static">
        <a class="icon-btn" href="#/" aria-label="الرئيسية">${ICONS.close}</a>
        <div class="title" style="text-align:center"><b>${order.tickets.length > 1 ? 'تذاكرك جاهزة' : 'تذكرتك جاهزة'}</b></div>
        <span class="brand">${LOGO('#FFFFFF', '#102C46', '#D6AE65')}</span>
      </header>
      <main>
        ${t.cancelled ? '<div class="alert err">ألغت الشركة هذه الرحلة. سنتواصل معك لإرجاع المبلغ.</div>' : ''}
        ${order.tickets.map((k) => `
        <article class="ticket" aria-label="تذكرة مقعد ${k.seatNo}">
          <div class="alert ok">${ICONS.check.replace('<svg', '<svg width="18" height="18"')}<span>${k.boarded ? 'صعد الراكب' : 'تم تأكيد الدفع'}</span></div>
          <div class="route">
            <div><span class="muted small">من</span><b>${esc(t.from)}</b></div>
            ${ICONS.arrow}
            <div style="text-align:left"><span class="muted small">إلى</span><b>${esc(t.to)}</b></div>
          </div>
          <div class="meta">
            <div><span>التاريخ</span><b>${esc(dateLabel(t.departAt.slice(0, 10)))}</b></div>
            <div><span>القيام</span><b>${esc(timeLabel(t.departAt))}</b></div>
            <div><span>المقعد</span><b style="color:var(--nile);font-size:16px">${k.seatNo}</b></div>
          </div>
          <span class="muted small">${companyName(t.company, t.verified)} · ${esc(vehicleName(t.kind, t.vehicle))}${t.station ? ' · ' + esc(t.station) : ''} · ${esc(k.name)}${k.idText ? ' · ' + esc(k.idText) : ''}</span>
          <div class="cut"></div>
          <div class="qr">${k.qrSvg || ''}</div>
          <div class="kcode"><small>رمز الكمساري</small><b>${esc(k.code)}</b></div>
          <span class="muted small" style="text-align:center">ما في كاميرا؟ قول الرمز للكمساري وبس</span>
          <a class="btn sun block" target="_blank" rel="noopener" href="${waLink(k.phone, ticketText(order, k, link))}">أرسل التذكرة على واتساب</a>
        </article>`).join('')}
        <div class="row no-print"><button class="btn grow" style="background:rgba(255,255,255,.15);color:#fff" data-share-ticket>مشاركة رابط التذكرة</button><button class="btn" style="background:rgba(255,255,255,.15);color:#fff" data-print>طباعة</button></div>
        <div class="stack no-print" data-extras></div>
      </main>
    </div>`;
  $('[data-share-ticket]', app).addEventListener('click', () => shareOrCopy('تذكرة رحلتي', `تذكرة رحلتي: ${t.from} ← ${t.to} · ${dateLabel(t.departAt.slice(0, 10))} ${timeLabel(t.departAt)}`, link));
  $('[data-print]', app).addEventListener('click', () => window.print());
  mountExtras($('[data-extras]', app), order, phone);
}

// التتبع والمشاركة مع الأهل، السياسات، التقييم، وطلب الإلغاء
async function mountExtras(box, order, phone) {
  const t = order.trip;
  let ex;
  try { ex = await api('GET', `/api/orders/${encodeURIComponent(order.ref)}/extras?p=${encodeURIComponent(phone)}`); } catch { return; }
  const trackLink = ex.trackToken ? shareUrl(`#/track/${ex.trackToken}`) : '';
  const cr = ex.cancelRequest;
  box.innerHTML = `
    ${ex.live ? liveCard(ex.live, t) : ''}
    ${trackLink ? `<section class="card"><h2>شارك الرحلة مع أهلك</h2><span class="muted small">رابط فيه حالة الرحلة وموقع البص أثناء الطريق ووقت الوصول المتوقع — بدون بياناتك الشخصية.</span>
      <div class="row"><a class="btn grow" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`تابع رحلتي ${t.from} ← ${t.to} (${dateLabel(t.departAt.slice(0, 10))}):\n${trackLink}`)}">إرسال على واتساب</a><button class="btn soft" data-share-track>مشاركة</button></div></section>` : ''}
    ${ex.amenities.length || ex.policies.baggage || ex.policies.cancel ? `<section class="card">
      ${ex.amenities.length ? `<h2>الخدمات</h2><div class="amen big">${ex.amenities.map((a) => `<span>${esc(a)}</span>`).join('')}</div>` : ''}
      ${ex.policies.baggage ? `<h2>الأمتعة</h2><p class="policy">${esc(ex.policies.baggage)}</p>` : ''}
      ${ex.policies.cancel ? `<h2>الإلغاء والاسترداد</h2><p class="policy">${esc(ex.policies.cancel)}</p>` : ''}
    </section>` : ''}
    ${ex.canReview ? `<section class="card" data-review><h2>قيّم رحلتك</h2><span class="muted small">تقييمك بيساعد المسافرين يختاروا، وبيظهر باسمك الأول فقط.</span>
      <div class="star-pick" role="radiogroup" aria-label="التقييم">${[1, 2, 3, 4, 5].map((i) => `<button type="button" role="radio" aria-checked="false" data-star="${i}" aria-label="${i} من 5">★</button>`).join('')}</div>
      <label class="field">تعليقك (اختياري)<textarea class="input" name="comment" maxlength="500" placeholder="النضافة، المواعيد، التعامل…"></textarea></label>
      <div class="alert err" hidden></div><button class="btn" data-send-review disabled>إرسال التقييم</button></section>` : ''}
    ${ex.review ? `<section class="card"><h2>تقييمك</h2>${stars(ex.review.rating, 18)}${ex.review.comment ? `<p>${esc(ex.review.comment)}</p>` : ''}${ex.review.reply ? `<div class="reply"><b>رد الشركة:</b> ${esc(ex.review.reply)}</div>` : ''}</section>` : ''}
    ${cr ? `<section class="card"><div class="row between"><h2>طلب الإلغاء</h2><span class="badge ${cr.status === 'rejected' ? 'err' : cr.status === 'refunded' ? 'ok' : 'sun'}">${esc({ pending: 'تحت المراجعة', approved: 'اتوافق — الشركة بترجع المبلغ', refunded: 'المبلغ اترجع', rejected: 'مرفوض' }[cr.status])}</span></div>
      <span class="muted small">السبب: ${esc(cr.reason)}</span>
      ${cr.status === 'approved' || cr.status === 'refunded' ? `<div class="facts"><div class="fact"><span>المبلغ المسترد</span><b>${money(cr.refundAmount)}</b></div>${cr.refundRef ? `<div class="fact"><span>رقم التحويل</span><b dir="ltr" style="text-align:right">${esc(cr.refundRef)}</b></div>` : ''}</div>` : ''}
      ${cr.note ? `<div class="alert info"><span>${esc(cr.note)}</span></div>` : ''}</section>` : ''}
    ${ex.canRequestCancel ? '<button class="btn block" style="background:rgba(255,255,255,.12);color:#fff" data-cancel-req>طلب إلغاء الحجز واسترداد المبلغ</button>' : ''}`;
  const st = $('[data-share-track]', box);
  if (st) st.addEventListener('click', () => shareOrCopy('تتبع رحلتي', `تابع رحلتي ${t.from} ← ${t.to}`, trackLink));
  const rv = $('[data-review]', box);
  if (rv) {
    let rating = 0;
    $$('[data-star]', rv).forEach((b) => b.addEventListener('click', () => {
      rating = Number(b.dataset.star);
      $$('[data-star]', rv).forEach((x) => { const on = Number(x.dataset.star) <= rating; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(Number(x.dataset.star) === rating)); });
      $('[data-send-review]', rv).disabled = false;
    }));
    $('[data-send-review]', rv).addEventListener('click', async (e) => {
      const err = $('.alert', rv); err.hidden = true; busy(e.currentTarget, true);
      try { await api('POST', `/api/orders/${encodeURIComponent(order.ref)}/review?p=${encodeURIComponent(phone)}`, { rating, comment: $('[name=comment]', rv).value }); toast('شكراً على تقييمك'); mountExtras(box, order, phone); } catch (ex2) { err.textContent = ex2.message; err.hidden = false; busy(e.currentTarget, false); }
    });
  }
  const cb = $('[data-cancel-req]', box);
  if (cb) cb.addEventListener('click', () => {
    const s = sheet(`<h2>طلب إلغاء الحجز</h2>
      <span class="muted small">الشركة بتراجع طلبك حسب سياسة الإلغاء، ولو اتوافق بترجع ليك المبلغ مباشرة على الحساب اللي تكتبه. التذكرة بتفضل شغالة لحدي ما الشركة توافق.</span>
      ${ex.policies.cancel ? `<div class="alert info"><span>${esc(ex.policies.cancel)}</span></div>` : ''}
      <label class="field">سبب الإلغاء<textarea class="input" name="reason" maxlength="300"></textarea></label>
      <label class="field">ترجّع الفلوس على (البنك ورقم الحساب أو المحفظة)<input class="input" name="refundTo" maxlength="120" placeholder="بنكك — 1234567"></label>
      <div class="alert err" hidden></div>
      <div class="row"><button class="btn danger grow" data-ok>إرسال الطلب</button><button class="btn soft" data-close>رجوع</button></div>`);
    s.el.querySelector('[data-ok]').addEventListener('click', async (e) => {
      const err = s.el.querySelector('.alert.err'); err.hidden = true; busy(e.currentTarget, true);
      try {
        await api('POST', `/api/orders/${encodeURIComponent(order.ref)}/cancel-request?p=${encodeURIComponent(phone)}`, { reason: s.el.querySelector('[name=reason]').value, refundTo: s.el.querySelector('[name=refundTo]').value });
        s.close(); toast('وصل طلبك للشركة'); mountExtras(box, order, phone);
      } catch (ex2) { err.textContent = ex2.message; err.hidden = false; busy(e.currentTarget, false); }
    });
  });
}

function ticketText(order, k, link) {
  const t = order.trip;
  return [`تذكرة رحلتي`, `${t.from} ← ${t.to}`, `${dateLabel(t.departAt.slice(0, 10))} · ${timeLabel(t.departAt)}`,
    `${t.company}${t.station ? ' · ' + t.station : ''}`, `المقعد ${k.seatNo} · ${k.name}`, `رمز الكمساري: ${k.code}`, link].join('\n');
}
function waLink(phone, text) {
  return `https://wa.me/${String(phone).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}

// ---------- تحدث معنا ----------
function viewHelp() {
  app.innerHTML = `${topbar('تحدث معنا', 'فريق رحلتي يرد عليك فوراً', '#/')}<main><div data-chat></div></main>${bottomNav('help')}`;
  mountChat($('[data-chat]', app), { audience: 'passenger' });
}

// ---------- حجوزاتي ----------
async function viewMine(tab = 'up') {
  const mine = store.get('rh_mine', []);
  const tabs = [['up', 'القادمة'], ['past', 'السابقة'], ['cancel', 'الملغية']];
  app.innerHTML = `${topbar('حجوزاتي', 'الحجوزات المحفوظة على هذا الموبايل')}
    <main>
      ${mine.length ? `<nav class="seg full" aria-label="حجوزاتي">${tabs.map(([k, l]) => `<a href="#/my?tab=${k}" ${k === tab ? 'aria-current="page"' : ''}>${l}<span class="n" data-n="${k}"></span></a>`).join('')}</nav>
      <div data-list><div class="skeleton"></div></div>` : '<div class="card empty"><b>ما عندك حجوزات على هذا الموبايل</b><span>لما تحجز، حجزك بيتحفظ هنا تلقائياً. لو حجزت من جوال تاني، ابحث عنه برقم الحجز تحت.</span><a class="btn sun" href="#/">احجز رحلة</a></div>'}
      <h2 class="section-title">ابحث عن حجز</h2>
      <form class="card" id="find" novalidate>
        <label class="field">رقم الحجز<input class="input ltr" name="ref" autocapitalize="characters" required></label>
        <label class="field">رقم الهاتف المستخدم في الحجز<input class="input ltr" name="phone" type="tel" inputmode="tel" required></label>
        <button class="btn block" type="submit">اعرض الحجز</button>
      </form>
    </main>${bottomNav('my')}`;
  $('#find').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const ref = f.ref.value.trim().toUpperCase();
    if (!ref || !f.phone.value.trim()) { toast('اكتب رقم الحجز ورقم الهاتف', 'err'); return; }
    go(`#/order/${encodeURIComponent(ref)}?p=${encodeURIComponent(f.phone.value.trim())}`);
  });
  if (!mine.length) return;
  let orders = [];
  try { orders = (await api('POST', '/api/orders/lookup', { items: mine.map((o) => ({ ref: o.ref, phone: o.phone })) })).orders; }
  catch { orders = mine.map((o) => ({ ...o, status: 'unknown', statusText: 'بدون إنترنت' })); }
  const now = new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 16);
  const bad = (o) => ['cancelled', 'rejected', 'expired'].includes(o.status) || o.tripCancelled;
  const groups = {
    up: orders.filter((o) => !bad(o) && !o.arrived && o.departAt >= now.slice(0, 10)).sort((a, b) => a.departAt.localeCompare(b.departAt)),
    past: orders.filter((o) => !bad(o) && (o.arrived || o.departAt < now.slice(0, 10))),
    cancel: orders.filter(bad),
  };
  for (const [k, v] of Object.entries(groups)) { const el = $(`[data-n="${k}"]`, app); if (el) el.textContent = v.length ? ` ${v.length}` : ''; }
  const phoneOf = (ref) => (mine.find((m) => m.ref === ref) || {}).phone || '';
  const cls = { confirmed: 'ok', held: 'sun', pending_review: 'sun' };
  const list = groups[tab] || groups.up;
  $('[data-list]', app).innerHTML = list.length ? list.map((o) => `<a class="trip-card" href="#/order/${encodeURIComponent(o.ref)}?p=${encodeURIComponent(phoneOf(o.ref))}">
      <div class="row between"><b>${esc(o.from)} ← ${esc(o.to)}</b><span class="badge ${o.tripCancelled || (o.status === 'confirmed' && o.opStatus === 'delayed' && tab !== 'past') ? 'err' : cls[o.status] || 'gray'}">${esc(o.tripCancelled ? 'الرحلة ملغية' : o.status === 'confirmed' && tab !== 'past' ? o.opText : o.statusText)}</span></div>
      <span class="muted">${esc(dateLabel(o.departAt.slice(0, 10)))} · ${esc(timeLabel(o.departAt))}${o.company ? ' · ' + esc(o.company) : ''}</span>
      <div class="row between"><span class="muted small" dir="ltr">${esc(o.ref)}</span>${o.total ? `<b class="small">${money(o.total)}</b>` : ''}</div>
      ${tab === 'up' && o.status === 'held' ? '<span class="small" style="color:var(--gold-ink);font-weight:700">⏳ أكمل الدفع قبل ما تنتهي المهلة</span>' : ''}
      ${tab === 'past' && o.status === 'confirmed' ? '<span class="small" style="color:var(--teal-dark);font-weight:700">قيّم رحلتك ←</span>' : ''}
    </a>`).join('') : `<div class="card empty">${{ up: 'ما عندك رحلات قادمة', past: 'ما في رحلات سابقة', cancel: 'ما في حجوزات ملغية' }[tab]}</div>`;
}

async function navigate() { await route(); renderDrawer(); }
window.addEventListener('hashchange', navigate);
navigate();
registerSW();
