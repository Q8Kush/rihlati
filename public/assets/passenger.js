import {
  LOGO, logoTile, logoWhite, ICONS, esc, api, vehicleName, sheet, confirmSheet, companyName, mountChat, mountInstall, canOfferInstall, toast, money, dateLabel, timeLabel, addDays, sudanToday, busy, $, $$, registerSW,
} from './core.js';
import { initI18n, lang, setLang } from './i18n.js';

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
// شعار الشركة، أو أول حرف من اسمها بلونها
// 175000 ← «175 ألف»
const shortMoney = (v) => (v >= 1000000 ? `${(v / 1000000).toFixed(v % 1000000 ? 1 : 0)} مليون` : v >= 1000 ? `${Math.round(v / 1000)} ألف` : `${v} ج`);
const coBadge = (name, logo, color, size = 40) => (logo
  ? `<img class="co-badge" src="${esc(logo)}" alt="" width="${size}" height="${size}" loading="lazy" style="--brand:${esc(color)}">`
  : `<span class="co-badge" style="--brand:${esc(color)};width:${size}px;height:${size}px">${esc(String(name || '؟').replace(/^(شركة|باصات|بصات)\s+/, '').trim().charAt(0))}</span>`);
const addMin = (dt, m) => new Date(Date.parse(dt + ':00Z') + m * 60000).toISOString().slice(0, 16);
// رابط الخرائط: إحداثيات أو اسم المكان والمدينة
const mapsLink = (q, city) => (/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(q || '') ? `https://www.google.com/maps/search/?api=1&query=${q}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${q || ''} ${city || ''} السودان`.trim())}`);
// وقت الحضور = القيام ناقص دقائق الحضور اللي تحددها الشركة
const minusMinutes = (dt, m) => new Date(Date.parse(dt + ':00Z') - m * 60000).toISOString().slice(0, 16);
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
// معرف عشوائي للجهاز (للإعجاب والنشر في المجتمع بدون حساب)
function deviceId() {
  let id = store.get('rh_dev', '');
  if (!/^[A-Za-z0-9]{16,64}$/.test(id)) {
    const a = new Uint8Array(16); crypto.getRandomValues(a);
    id = Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
    store.set('rh_dev', id);
  }
  return id;
}
const TAB = {
  // احجز مقعدك: مقعد بص بمسند
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4.5h6.5a2 2 0 0 1 2 2.2l-.7 6.3H7.6z"/><path d="M5 13h12.5a1.5 1.5 0 0 1 0 3H5.5"/><path d="M7.5 16v4M15.5 16v4M4 10.5v5.5"/><path d="M19 4.5v3M17.5 6h3"/></svg>',
  // تذاكري: تذكرتان فوق بعض فيهما QR
  tickets: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.5h11a1 1 0 0 1 1 1V8"/><rect x="3.5" y="7" width="15" height="13.5" rx="2.5"/><path d="M3.5 12.5h15" stroke-dasharray="1.6 2.2"/><path d="M7 15.5h2.5v2.5H7zM12 15.5h3M12 18h1.5"/></svg>',
  // شاركنا رأيك: فقاعة فيها نجمة
  community: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 11.5a8 8 0 0 1-11.6 7.1L4 20l1.4-4.4A8 8 0 1 1 20.5 11.5z"/><path d="M12.5 7.6l1.1 2.3 2.5.3-1.8 1.7.5 2.5-2.3-1.2-2.2 1.2.4-2.5-1.8-1.7 2.5-.3z" fill="currentColor" stroke-width="1"/></svg>',
  // تواصل معنا: سماعة رأس
  support: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2"/><rect x="3.5" y="13" width="4" height="6" rx="1.6"/><rect x="16.5" y="13" width="4" height="6" rx="1.6"/><path d="M18.5 19c0 1.4-1.6 2-4 2h-1.5"/></svg>',
  // ركن المسافر: بوصلة
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/><circle cx="12" cy="12" r=".8" fill="currentColor"/></svg>',
  heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z"/></svg>',
  comment: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-4.5 3.5V17H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/></svg>',
};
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
    if (parts[0] === 'community') return await viewCommunity(q);
    if (parts[0] === 'more') return viewMore();
    return viewSearch(q);
  } catch (err) {
    app.innerHTML = `${topbar('زول سيوبر', '', '#/')}<main><div class="alert err">${esc(err.message)}</div>
      <button class="btn block" data-retry>حاول تاني</button></main>`;
    $('[data-retry]', app).addEventListener('click', route);
  }
}

function topbar(title, sub = '', back = '') {
  return `<header class="topbar">
    ${back ? `<a class="icon-btn" href="${back}" aria-label="رجوع">${ICONS.back}</a>` : ''}
    <div class="title"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
  </header>`;
}
// الشريط السفلي: «احجز مقعدك» أولاً، وكل محتوى القائمة الجانبية القديمة صار في «ركن المسافر»
// الشريط ثابت خارج الصفحة، يظهر في كل الصفحات ويتحدث القسم النشط مع كل انتقال
const TABS = [['book', '#/', 'احجز مقعدك'], ['tickets', '#/my', 'تذاكري'], ['community', '#/community', 'شاركنا رأيك'], ['support', '#/help', 'تواصل معنا'], ['more', '#/more', 'ركن المسافر']];
function bottomNav() { return ''; }
function tabOf(hash) {
  const p = hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  if (['my', 'order', 'track'].includes(p)) return 'tickets';
  if (p === 'community') return 'community';
  if (p === 'help') return 'support';
  if (p === 'more') return 'more';
  return 'book';
}
function paintTabbar() {
  let nav = document.getElementById('tabbar');
  if (!nav) {
    nav = document.createElement('nav');
    nav.id = 'tabbar'; nav.className = 'tabbar'; nav.setAttribute('aria-label', 'الأقسام');
    nav.innerHTML = TABS.map(([k, href, label]) => `<a href="${href}" data-tab="${k}"><span class="tab-ic">${TAB[k]}</span><span class="tab-l">${label}</span></a>`).join('');
    document.body.appendChild(nav);
    document.body.classList.add('has-tabbar');
  }
  const active = tabOf(location.hash);
  nav.querySelectorAll('a').forEach((a) => { if (a.dataset.tab === active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
}
const cityOptions = (sel) => cities.map((c) => `<option value="${c.id}" ${c.id === Number(sel) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');

// ---------- 1. البحث ----------
function viewSearch(q = {}) {
  const last = store.get('rh_last', {});
  // رابط «احجز رحلة العودة» يجي بالمدن معكوسة
  if (cities.some((c) => c.id === Number(q.from)) && cities.some((c) => c.id === Number(q.to))) { last.from = Number(q.from); last.to = Number(q.to); }
  const khartoum = (cities.find((c) => c.name === 'الخرطوم') || cities[0]).id;
  const port = (cities.find((c) => c.name === 'بورتسودان') || cities[1]).id;
  const state = { from: last.from || khartoum, to: last.to || port, date: sudanToday(), n: 1, other: false };
  const today = sudanToday();

  app.innerHTML = `
    <div class="hero">
      <div class="row between" style="padding: 12px 0 6px">
        <a class="brand" href="#/">${logoWhite('passenger')}<span>زول سيوبر</span></a>
        <span class="row" style="gap:6px"><button type="button" class="lang-btn" data-lang data-no-i18n aria-label="${lang() === 'en' ? 'العربية' : 'English'}">${lang() === 'en' ? 'ع' : 'EN'}</button><span data-install></span></span>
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
        <label class="place co-pick"><span class="co-dot" data-co-dot></span><span class="grow"><span class="lbl">الحافلة (الشركة)</span><select name="co" aria-label="الشركة"><option value="">كل الشركات</option></select></span><span class="co-price" data-co-price hidden></span></label>
        <div class="stack">
          <span class="small" style="font-weight:700">تاريخ السفر</span>
          <div class="chips" role="group" aria-label="تاريخ السفر">
            ${[0, 1, 2].map((i) => {
              const d = addDays(today, i);
              const label = i === 0 ? 'اليوم' : i === 1 ? 'بكرة' : dateLabel(d).split(' ')[0];
              return `<button type="button" class="chip" data-date="${d}" aria-pressed="${i === 0}">${label}<small>${dateLabel(d, false)}</small><span class="chip-price" data-dp="${d}"></span></button>`;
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
        <div><b>${ICONS.check.replace('<svg', '<svg width="20" height="20"')}مقاعد مضمونة</b><span>المقعد ما بيتباع مرتين، وتذكرتك فيها QR ورمز للمضيف</span></div>
        <div><b>${ICONS.check.replace('<svg', '<svg width="20" height="20"')}تدفع للشركة مباشرة</b><span>بتحوّل لحساب شركة النقل نفسها وترفع الإيصال</span></div>
        <div><b>${ICONS.check.replace('<svg', '<svg width="20" height="20"')}تابع رحلتك</b><span>حالة الرحلة ووقت الوصول، وشاركها مع أهلك</span></div>
      </section>
    </main>
    ${bottomNav('book')}`;

  mountInstall($('[data-install]', app));
  $('[data-lang]', app).addEventListener('click', () => setLang(lang() === 'en' ? 'ar' : 'en'));
  loadHomeExtras();
  const form = $('#search');
  // الشركات اللي شغالة على المسار، بأقل سعر عند كل واحدة
  let coList = [];
  const paintCo = () => {
    const c = coList.find((x) => String(x.id) === form.co.value);
    const price = $('[data-co-price]', form);
    $('[data-co-dot]', form).style.background = c ? c.color : '';
    price.hidden = !c; if (c) price.textContent = `من ${money(c.minPrice)}`;
  };
  // أقل سعر في كل يوم تحت أزرار التاريخ
  const loadPrices = async () => {
    $$('[data-dp]', form).forEach((x) => { x.textContent = ''; });
    if (form.from.value === form.to.value) return;
    try {
      const { days } = await api('GET', `/api/route-prices?from=${form.from.value}&to=${form.to.value}`);
      for (const dd of days) { const el = $(`[data-dp="${dd.date}"]`, form); if (el) el.textContent = `من ${shortMoney(dd.minPrice)}`; }
      $$('[data-dp]', form).forEach((x) => { if (!x.textContent) x.textContent = 'ما في رحلات'; x.classList.toggle('none', x.textContent === 'ما في رحلات'); });
    } catch { /* بدون نت */ }
  };
  const loadCo = async () => {
    loadPrices();
    form.co.innerHTML = '<option value="">كل الشركات</option>';
    coList = [];
    paintCo();
    if (form.from.value === form.to.value) return;
    try {
      const r = await api('GET', `/api/route-companies?from=${form.from.value}&to=${form.to.value}`);
      coList = r.companies;
      form.co.innerHTML = `<option value="">${coList.length ? `كل الشركات (${coList.length})` : 'ما في شركات على المسار دا حالياً'}</option>${coList.map((c) => `<option value="${c.id}">${esc(c.name)} — من ${money(c.minPrice)}</option>`).join('')}`;
    } catch { /* بدون نت */ }
  };
  form.co.addEventListener('change', paintCo);
  form.from.addEventListener('change', loadCo);
  form.to.addEventListener('change', loadCo);
  loadCo();
  $('.swap', form).addEventListener('click', () => {
    const a = form.from.value; form.from.value = form.to.value; form.to.value = a;
    loadCo();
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
    go(`#/trips?from=${form.from.value}&to=${form.to.value}&date=${state.date}&n=${state.n}&other=${form.other.checked ? 1 : 0}${form.co.value ? `&co=${form.co.value}` : ''}`);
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
  const qs = (d) => `#/trips?from=${from}&to=${to}&date=${d}&n=${n}&other=${q.other || 0}${q.co ? `&co=${encodeURIComponent(q.co)}` : ''}`;

  app.innerHTML = `${topbar(`${cityName(from)} ← ${cityName(to)}`, `${dateLabel(date)} · ${n === 1 ? 'راكب واحد' : n + ' ركاب'}`, '#/')}
    <div style="background:var(--nile);padding:0 16px 14px"><div class="chips" role="group" aria-label="اليوم">
      ${days.map((d) => `<a class="chip" href="${qs(d)}" aria-pressed="${d === date}" style="${d === date ? 'background:var(--sun);border-color:var(--sun);color:var(--ink)' : 'background:rgba(255,255,255,.12);border-color:transparent;color:#fff'}">${esc(dateLabel(d).split(' ')[0])}<small>${esc(dateLabel(d, false))}</small></a>`).join('')}
    </div></div>
    <main><div class="spinner" role="status" aria-label="جاري البحث"></div></main>
    ${bottomNav('book')}`;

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
  // وقت القيام: صباحاً، ظهراً، مساءً، ليلاً
  const SLOTS = { am: ['صباحاً', 5, 12], noon: ['بعد الظهر', 12, 17], pm: ['مساءً', 17, 21], night: ['ليلاً', 21, 29] };
  const hourOf = (t) => { const h = Number(t.departAt.slice(11, 13)); return h < 5 ? h + 24 : h; };
  const slot = Object.prototype.hasOwnProperty.call(SLOTS, q.slot) ? q.slot : '';
  const trips = all.filter((t) => (!coFilter || t.companyId === coFilter) && (!slot || (hourOf(t) >= SLOTS[slot][1] && hourOf(t) < SLOTS[slot][2])));
  const okFirst = (a, b) => Number(b.bookable && b.seatsLeft >= n) - Number(a.bookable && a.seatsLeft >= n);
  const cmp = {
    time: (a, b) => a.departAt.localeCompare(b.departAt),
    price: (a, b) => a.price - b.price,
    rating: (a, b) => (b.rating.avg - a.rating.avg) || (b.rating.count - a.rating.count),
    fast: (a, b) => (a.durationMin || 1e9) - (b.durationMin || 1e9),
  }[sort];
  if (sort !== 'time') trips.sort((a, b) => okFirst(a, b) || cmp(a, b));
  const link = (extra) => `#/trips?${new URLSearchParams({ from, to, date, n, other, sort, ...(coFilter ? { co: coFilter } : {}), ...(slot ? { slot } : {}), ...extra })}`;
  const okTrips = trips.filter((t) => t.bookable && t.seatsLeft >= n);
  const minPrice = okTrips.length ? Math.min(...okTrips.map((t) => t.price)) : 0;
  main.innerHTML = `
    <div class="sortbar">
      <div class="chips" role="group" aria-label="ترتيب النتائج">${[['time', 'الأقرب موعداً'], ['price', 'الأرخص'], ['rating', 'الأعلى تقييماً'], ['fast', 'الأسرع']].map(([k, l]) => `<a class="chip" href="${link({ sort: k })}" aria-pressed="${k === sort}">${l}</a>`).join('')}</div>
      <div class="chips" role="group" aria-label="وقت القيام"><a class="chip" href="${link({ slot: '' })}" aria-pressed="${!slot}">أي وقت</a>${Object.entries(SLOTS).map(([k, [l]]) => `<a class="chip" href="${link({ slot: k })}" aria-pressed="${k === slot}">${l} <small>(${all.filter((t) => hourOf(t) >= SLOTS[k][1] && hourOf(t) < SLOTS[k][2]).length})</small></a>`).join('')}</div>
      ${companies.length > 1 ? `<select class="input" data-co aria-label="الشركة"><option value="">كل الشركات (${companies.length})</option>${companies.map(([id, name]) => `<option value="${id}" ${id === coFilter ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select>` : ''}
    </div>
    <span class="muted">${trips.length === 1 ? 'رحلة واحدة' : trips.length === 2 ? 'رحلتان' : trips.length + ' رحلات'}</span>` + trips.map((t) => {
    const ok = t.bookable && t.seatsLeft >= n;
    const tag = !t.bookable ? '<span class="badge gray">مقفولة</span>'
      : t.seatsLeft === 0 ? '<span class="badge gray">مكتملة</span>'
        : t.seatsLeft < n ? `<span class="badge gray">باقي ${t.seatsLeft} فقط</span>`
          : t.price === minPrice ? '<span class="badge sun">الأرخص</span>' : '';
    const inner = `
      <div class="row between"><span class="row" style="gap:10px">${coBadge(t.company, t.companyLogo, t.companyColor)}<span class="stack" style="gap:2px"><b>${companyName(t.company, t.verified)}</b>${ratingChip(t.rating)}</span></span><span class="row" style="gap:6px">${t.elite ? '<span class="elite-tag" title="تقييم عالي والتزام بالمواعيد">🏅 نخبة</span>' : ''}${t.featured && ok ? `<span class="featured-tag">${ICONS.star}مميّزة</span>` : ''}${tag}</span></div>
      ${t.opStatus ? `<span class="badge ${OP_BADGE[t.opStatus] || ''}">${esc(t.opText)}</span>` : ''}
      <div class="trip-line">
        <div class="stack" style="gap:0"><span class="time">${esc(timeLabel(t.departAt))}</span><span class="muted small">${esc(t.station || 'محطة القيام')}</span></div>
        <div class="path"><i></i><span>${t.durationMin ? `<em>${esc(durLabel(t.durationMin))}</em>` : ''}</span><i class="end"></i></div>
        <div class="stack" style="gap:0;text-align:left">${t.arriveAt ? `<span class="time">${esc(arrivalLabel(t))}</span>` : ''}<b>${esc(t.to)}</b></div>
      </div>
      ${t.amenities.length ? `<div class="amen">${t.amenities.map((a) => `<span>${esc(a.label)}</span>`).join('')}</div>` : ''}
      <div class="trip-foot">
        ${t.photo ? `<img class="trip-thumb" src="${esc(t.photo)}" alt="" loading="lazy">` : ''}<span class="stack grow" style="gap:2px"><span class="seats-left ${t.seatsLeft <= 5 ? 'few' : ''}">${t.seatsLeft} مقعد فاضي · ${esc(vehicleName(t.kind, t.vehicle))}</span>${t.plate ? `<span class="plate-chip">لوحة ${esc(t.plate)}</span>` : ''}</span>
        <span class="price">${money(t.price)}</span>
      </div>
      ${t.surcharge ? `<span class="muted small">يشمل ${esc(t.surcharge.label)} (${t.surcharge.percent > 0 ? '+' : ''}${t.surcharge.percent}%)</span>` : ''}`;
    return ok ? `<a class="trip-card brand-edge ${t.featured ? 'is-featured' : ''}" style="--brand:${esc(t.companyColor)}" href="#/trip/${t.id}?n=${n}&other=${other}">${inner}</a>`
      : `<div class="trip-card brand-edge full" style="--brand:${esc(t.companyColor)}" aria-disabled="true">${inner}</div>`;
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
      ${t.photo ? `<figure class="bus-photo"><img src="${esc(t.photo)}" alt="صورة ${esc(vehicleName(t.kind, t.vehicle))}"><figcaption><span>${esc(vehicleName(t.kind, t.vehicle))} · ${t.seatCount} مقعد</span>${t.plate ? `<span class="plate-chip">لوحة ${esc(t.plate)}</span>` : ''}</figcaption></figure>` : ''}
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
          <div class="fact"><span>${t.kind === 'train' ? 'القطار' : 'البص'}</span><b>${esc(t.vehicle)}${t.plate ? ` · ${esc(t.plate)}` : ''}</b></div>
          <div class="fact"><span>الحضور للمحطة</span><b>${esc(timeLabel(minusMinutes(t.departAt, t.checkinMin)))}</b></div>
        </div>
        ${t.elite ? `<div class="elite-box"><b>🏅 نخبة زول سيوبر</b><span>الشركة دي تقييمها ${t.eliteStats.rating} من 5، و${t.eliteStats.onTimePct}% من رحلاتها اتحركت في موعدها آخر شهرين.</span></div>` : ''}
        ${t.flexiFee ? `<div class="alert info"><span>🔄 تذكرة مرنة متاحة: غيّر موعدك مرة واحدة لحدي 8 ساعات قبل القيام (+${money(t.flexiFee)} للمقعد)</span></div>` : ''}
        ${t.points && (t.points.board.length || t.points.drop.length) ? `<div class="card flat"><b class="small">نقاط الركوب والنزول</b>
          ${t.points.board.map((p) => `<span class="small">🟢 ركوب: ${esc(p.name)} — ${esc(timeLabel(addMin(t.departAt, p.offsetMin)))}</span>`).join('')}
          ${t.points.drop.map((p) => `<span class="small">🔴 نزول: ${esc(p.name)}</span>`).join('')}</div>` : ''}
        ${t.menu && t.menu.length ? `<div class="alert info"><span>🍽️ تقدر تطلب وجبات ومشروبات مع التذكرة (${t.menu.length} صنف) — تستلمها في ${t.kind === 'train' ? 'القطار' : 'البص'}</span></div>` : ''}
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
// تنبيه «قربت توصل»: يشتغل والصفحة مفتوحة (أو التطبيق في الخلفية لو الجوال سمح)
const ARRIVE_KM = 20;
function arriveKey(trip) { return `rh_arrive_${trip.from}_${trip.to}_${trip.departAt}`; }
function arrivalWatch(trip, km) {
  const key = arriveKey(trip);
  const st = store.get(key, null);
  if (!st || st.done || km === null || km === undefined || km > ARRIVE_KM) return;
  store.set(key, { on: true, done: true });
  const msg = `قربت توصل ${trip.to} — باقي حوالي ${km} كم. جهّز أغراضك 🧳`;
  try { navigator.vibrate && navigator.vibrate([300, 150, 300, 150, 600]); } catch { /* */ }
  try { if (window.Notification && Notification.permission === 'granted') new Notification('زول سيوبر', { body: msg, icon: '/icon-192.png', tag: key }); } catch { /* */ }
  toast(msg);
}
function arrivalToggleHTML(trip, km) {
  const st = store.get(arriveKey(trip), null);
  return `<div class="arrive-box"><div class="grow"><b>🔔 نبهني قبل الوصول</b><small>${km !== null && km !== undefined ? `باقي حوالي <b>${km} كم</b> على ${esc(trip.to)} · ` : ''}بنبهك لما يفضل حوالي ${ARRIVE_KM} كم — خلي الصفحة أو التطبيق مفتوح</small></div>
    <label class="switch"><input type="checkbox" data-arrive ${st && st.on ? 'checked' : ''} aria-label="نبهني قبل الوصول"></label></div>`;
}
function mountArrivalToggle(root, trip, km) {
  const cb = $('[data-arrive]', root);
  if (!cb) return;
  cb.addEventListener('change', async () => {
    if (cb.checked) {
      try { if (window.Notification && Notification.permission === 'default') await Notification.requestPermission(); } catch { /* */ }
      store.set(arriveKey(trip), { on: true, done: false });
      toast('تمام، بنبهك لما تقرب توصل');
      arrivalWatch(trip, km);
    } else store.set(arriveKey(trip), null);
  });
  arrivalWatch(trip, km);
}

function liveCard(live, trip, km = null) {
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
      : live.running ? '<span class="muted small">الموقع بيظهر هنا لما جوال المضيف يرسله.</span>' : ''}
    ${!live.arrivedAt && trip.cancelled !== true ? arrivalToggleHTML(trip, km) : ''}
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
        ${liveCard(d.live, t, d.remainingKm)}
        <span class="muted small" style="text-align:center">الصفحة بتتحدّث كل 30 ثانية. ما بتعرض أي بيانات شخصية للركاب.</span>
      </main>`;
    mountArrivalToggle(app, t, d.remainingKm);
  };
  await paint();
  timers.push(setInterval(() => { paint().catch(() => {}); }, 30000));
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

// زر المقعد بنفس الألوان في كل مكان: فاضي، محجوز، محجوز لسيدة، جنب سيدة، مقعدك
function seatBtn(s, { taken, women, near, mine = new Set() }) {
  const own = mine.has(s);
  const cls = [women.has(s) ? 'lady' : '', near.has(s) && !taken.has(s) ? 'near' : '', own ? 'own' : ''].join(' ');
  const label = taken.has(s) ? `مقعد ${s} محجوز${women.has(s) ? ' لسيدة' : ''}` : own ? `مقعد ${s} — مقعدك الحالي` : `مقعد ${s}${near.has(s) ? ' — جنب سيدة' : ''}`;
  return `<button type="button" class="seat ${cls}" data-seat="${s}" ${taken.has(s) ? 'disabled' : ''} aria-label="${label}" aria-pressed="false">${s}</button>`;
}

async function viewSeats(tripId, q) {
  const n = Math.min(MAX_SEATS, Math.max(1, Number(q.n) || 1));
  app.innerHTML = `${topbar('اختار مقعدك', '', '#/')}<main><div class="spinner" role="status" aria-label="جاري التحميل"></div></main>`;
  const { trip } = await api('GET', `/api/trips/${tripId}`);
  if (!trip.bookable) throw new Error('الحجز مقفول لهذه الرحلة');
  const taken = new Set(trip.taken);
  const women = new Set(trip.womenSeats || []);
  const near = new Set(trip.nearLady || []);
  const prev = draft.get();
  let picked = prev && prev.tripId === tripId ? prev.seats.filter((s) => !taken.has(s)).slice(0, n) : [];

  app.innerHTML = `${topbar('اختار مقعدك', `${trip.company} · ${timeLabel(trip.departAt)} · ${dateLabel(trip.departAt.slice(0, 10))}`, `#/trips?from=${cities.find((c) => c.name === trip.from)?.id}&to=${cities.find((c) => c.name === trip.to)?.id}&date=${trip.departAt.slice(0, 10)}&n=${n}&other=${q.other || 0}`)}
    <main>
      ${trip.photo ? `<figure class="bus-photo"><img src="${esc(trip.photo)}" alt="صورة ${esc(vehicleName(trip.kind, trip.vehicle))}"><figcaption><span>${esc(vehicleName(trip.kind, trip.vehicle))} · ${esc(trip.company)}</span>${trip.plate ? `<span class="plate-chip">لوحة ${esc(trip.plate)}</span>` : ''}</figcaption></figure>` : trip.plate ? `<div class="alert info"><span>${esc(vehicleName(trip.kind, trip.vehicle))} · رقم اللوحة <b>${esc(trip.plate)}</b></span></div>` : ''}
      <div class="alert info">${n === 1 ? 'اختار مقعداً واحداً' : `اختار ${n} مقاعد`} من المقاعد البيضاء</div>
      <div class="legend"><span><i class="free"></i>فاضي</span><span><i class="taken"></i>محجوز</span><span><i class="lady"></i>محجوز لسيدة</span>${near.size ? '<span><i class="near"></i>جنب سيدة</span>' : ''}<span><i class="mine"></i>مقعدك</span></div>
      ${near.size ? '<span class="muted small seat-note">المقاعد المحددة بالوردي جنب سيدة: متاحة للسيدات أو لعائلتها بس، إلا لو المقاعد التانية خلصت.</span>' : ''}
      <div class="bus">
        <div class="bus-head"><span>الأمام</span><span>${esc(vehicleName(trip.kind, trip.vehicle))} · ${trip.seatCount} مقعد</span></div>
        <div class="seat-grid">
          ${seatCells(trip.seatCount).map((s) => s === null ? '<span class="aisle" aria-hidden="true"></span>'
            : seatBtn(s, { taken, women, near })).join('')}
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
    if (!picked.includes(s) && near.has(s)) toast('المقعد دا جنب سيدة — متاح للسيدات أو لعائلتها بس');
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

// مسافرين محفوظين في الجوال (الاسم والرقم ونوع الإثبات فقط — رقم الإثبات ما بيتحفظ)
const travelers = () => store.get('rh_travelers', []).filter((x) => x && typeof x.name === 'string');
function saveTravelers(list) {
  const cur = travelers();
  for (const p of list) {
    const name = String(p.name || '').trim();
    if (name.length < 2) continue;
    const k = cur.findIndex((x) => x.name === name);
    const rec = { name, phone: String(p.phone || '').trim(), idType: p.idType || '', gender: p.gender || '' };
    if (k >= 0) cur.splice(k, 1);
    cur.unshift(rec);
  }
  store.set('rh_travelers', cur.slice(0, 8));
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
        ${travelers().length ? `<div class="card flat saved-tr"><b class="small">مسافرين محفوظين في جوالك — اضغط عشان تعبي بياناتهم</b>
          <div class="chips">${travelers().map((x, k) => `<button type="button" class="chip" data-trav="${k}">${esc(x.name.split(' ').slice(0, 2).join(' '))}</button>`).join('')}</div></div>` : ''}
        ${d.seats.map((s, i) => `
          <div class="card" data-pax="${i}">
            <div class="row between"><h2>الراكب ${d.seats.length > 1 ? i + 1 : ''}</h2><span class="badge">مقعد ${s}</span></div>
            ${!d.other && i === 0 ? '<label class="switch"><span class="small"><b>أنا الراكب</b></span><input type="checkbox" data-self checked></label>' : ''}
            ${i > 0 ? `<label class="switch"><span><b class="small" style="display:block">مرافق بدون إثبات</b><span class="muted small">طفل أو كبير سن مسافر مع الراكب الأول، يُسجَّل برقمه وإثباته</span></span><input type="checkbox" data-companion="${i}"></label>` : ''}
            ${i === 0 && d.seats.length > 1 ? '<span class="muted small">هذا الراكب هو المسؤول عن أي مرافق في الحجز</span>' : ''}
            <label class="field">الاسم${i > 0 ? '' : ' كما في البطاقة'}<input class="input" name="name${i}" required></label>
            <div class="field"><span>الراكب <span class="muted small">(مطلوب — مقاعد جنب السيدات للسيدات والعائلات)</span></span>
              <div class="seg two-opt" role="radiogroup" aria-label="جنس الراكب ${i + 1}"><label><input type="radio" name="gender${i}" value="m" required><span>راجل</span></label><label><input type="radio" name="gender${i}" value="f"><span>سيدة</span></label></div></div>
            <div class="stack" data-idblock="${i}">
            <label class="field">رقم واتساب الراكب<input class="input ltr" name="phone${i}" type="tel" inputmode="tel" required></label>
            <div class="grid2">
              <label class="field">إثبات الشخصية<select class="input" name="idType${i}" required>
                <option value="">اختار</option><option value="national_no">رقم وطني</option><option value="national_card">بطاقة قومية</option><option value="passport">جواز سفر</option>
              </select></label>
              <label class="field">رقم الإثبات<input class="input ltr" name="idNumber${i}" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="24" required></label>
            </div>
            <span class="muted small">يطابقه المضيف مع الإثبات عند الصعود</span>
            </div>
          </div>`).join('')}
        ${t.points && (t.points.board.length || t.points.drop.length) ? `<div class="card">
          <h2>وين بتركب ووين بتنزل؟</h2>
          ${t.points.board.length ? `<label class="field">نقطة الركوب<select class="input" name="boardPoint"><option value="">المحطة الرئيسية${t.station ? ` — ${esc(t.station)}` : ''} (${esc(timeLabel(t.departAt))})</option>${t.points.board.map((p) => `<option value="${p.id}">${esc(p.name)} (${esc(timeLabel(addMin(t.departAt, p.offsetMin)))})</option>`).join('')}</select></label>` : ''}
          ${t.points.drop.length ? `<label class="field">نقطة النزول<select class="input" name="dropPoint"><option value="">المحطة الرئيسية في ${esc(t.to)}</option>${t.points.drop.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>` : ''}
        </div>` : ''}
        ${t.flexiFee ? `<label class="card flexi-pick"><span class="grow"><b>🔄 خليها تذكرة مرنة</b><small>تقدر تغيّر الموعد مرة واحدة بدون رسوم، لحدي 8 ساعات قبل القيام · +${money(t.flexiFee)} للمقعد</small></span><input type="checkbox" name="flexi"></label>` : ''}
        ${menuCard(t.menu || [])}
        <div class="alert err" hidden></div>
        <div class="card flat"><div class="row between"><span>${d.seats.length} × ${money(t.price)}</span><b>${money(t.price * d.seats.length)}</b></div>
          ${d.other ? `<div class="row between"><span>رسوم خدمة «احجز لأهلك» (${d.seats.length} × ${money(t.familyFee)})</span><b>${money(t.familyFee * d.seats.length)}</b></div>` : ''}
          <div class="row between" data-items-row hidden><span>الوجبات والمشروبات</span><b data-items-sum></b></div>
          <div class="row between" data-flexi-row hidden><span>التذكرة المرنة</span><b>${money((t.flexiFee || 0) * d.seats.length)}</b></div>
          <div class="row between"><span>المجموع</span><b class="price" data-grand>${money(t.price * d.seats.length + (d.other ? t.familyFee * d.seats.length : 0))}</b></div>
          <button class="btn block big" type="submit">احجز وادفع</button>
          <span class="muted small">بعد الضغط يُحجز لك المقعد مؤقتاً حتى ترسل إيصال التحويل</span>
        </div>
      </form>
    </main>`;

  const form = $('#book');
  // الوجبات: الكمية لكل صنف، والمجموع يتحدث مباشرة
  const qty = new Map((d.items || []).map((x) => [x.itemId, x.qty]));
  const base = t.price * d.seats.length + (d.other ? t.familyFee * d.seats.length : 0);
  const paintMenu = () => {
    let sum = 0;
    for (const it of t.menu || []) {
      const n2 = qty.get(it.id) || 0;
      sum += n2 * it.price;
      const el = $(`[data-mi-n="${it.id}"]`, form);
      if (el) { el.textContent = n2; el.closest('.mi').classList.toggle('on', n2 > 0); }
    }
    $('[data-items-row]', form).hidden = !sum;
    $('[data-items-sum]', form).textContent = money(sum);
    const fx = form.flexi && form.flexi.checked ? (t.flexiFee || 0) * d.seats.length : 0;
    $('[data-flexi-row]', form).hidden = !fx;
    $('[data-grand]', form).textContent = money(base + sum + fx);
    d.items = [...qty].filter(([, v]) => v > 0).map(([itemId, q2]) => ({ itemId, qty: q2 }));
  };
  if (form.flexi) form.flexi.addEventListener('change', () => paintMenu());
  $$('[data-mi]', form).forEach((b) => b.addEventListener('click', () => {
    const id = Number(b.dataset.mi);
    qty.set(id, Math.min(10, Math.max(0, (qty.get(id) || 0) + Number(b.dataset.step))));
    paintMenu();
  }));
  paintMenu();
  $$('[data-companion]', form).forEach((cb) => cb.addEventListener('change', () => {
    $(`[data-idblock="${cb.dataset.companion}"]`, form).hidden = cb.checked;
  }));
  const isCompanion = (i) => Boolean($(`[data-companion="${i}"]`, form)?.checked);
  // تعبئة راكب من المحفوظين: أول خانة فاضية
  $$('[data-trav]', form).forEach((b) => b.addEventListener('click', () => {
    const x = travelers()[Number(b.dataset.trav)];
    const i = d.seats.findIndex((_, k) => !form[`name${k}`].readOnly && !form[`name${k}`].value.trim());
    if (i < 0) { toast('كل الركاب متعبين — امسح اسم عشان تبدّله'); return; }
    form[`name${i}`].value = x.name;
    if (form[`phone${i}`]) form[`phone${i}`].value = x.phone || '';
    if (form[`idType${i}`] && x.idType) form[`idType${i}`].value = x.idType;
    if (x.gender) { const r = form.querySelector(`[name=gender${i}][value=${x.gender}]`); if (r) r.checked = true; }
    form[`idNumber${i}`]?.focus();
    toast(`اتعبّى الراكب ${i + 1} — اكتب رقم الإثبات`);
  }));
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
        items: d.items || [],
        flexi: Boolean(form.flexi && form.flexi.checked),
        boardPointId: form.boardPoint && form.boardPoint.value ? Number(form.boardPoint.value) : null,
        dropPointId: form.dropPoint && form.dropPoint.value ? Number(form.dropPoint.value) : null,
        passengers: d.seats.map((s, i) => ({
          ...(isCompanion(i)
            ? { seatNo: s, name: form[`name${i}`].value, companion: true }
            : { seatNo: s, name: form[`name${i}`].value, phone: form[`phone${i}`].value, idType: form[`idType${i}`].value, idNumber: form[`idNumber${i}`].value }),
          gender: form.querySelector(`[name=gender${i}]:checked`)?.value || '',
        })),
      };
      // مفتاح ثابت لنفس محاولة الحجز: لو النت قطع وأعدت الإرسال ما بيتعمل حجز تاني
      if (!d.idem) { d.idem = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).replace(/[^A-Za-z0-9]/g, '').padEnd(24, '0'); draft.set(d); }
      body.idempotencyKey = d.idem;
      const res = await api('POST', '/api/orders', body);
      store.set('rh_me', { name: form.contactName.value.trim(), phone: form.contactPhone.value.trim() });
      saveTravelers(body.passengers.filter((x) => !x.companion));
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

function menuCard(menu) {
  if (!menu.length) return '';
  const groups = [];
  for (const it of menu) { let g = groups.find((x) => x.k === it.category); if (!g) groups.push(g = { k: it.category, label: it.categoryText, items: [] }); g.items.push(it); }
  const ICON = { meal: '🍱', hot: '☕', cold: '🥤', snack: '🍪' };
  return `<div class="card menu-card">
    <div class="row between"><h2>وجبات ومشروبات للرحلة</h2><span class="badge">اختياري</span></div>
    <span class="muted small">اطلبها هسي مع التذكرة وتدفعها مع المبلغ، والشركة بتسلّمها ليك في الرحلة</span>
    ${groups.map((g) => `<div class="mi-group"><b class="small">${ICON[g.k] || ''} ${esc(g.label)}</b>
      ${g.items.map((it) => `<div class="mi"><span class="grow"><b>${esc(it.name)}</b><small>${money(it.price)}</small></span>
        <span class="stepper sm"><button type="button" class="icon-btn light" data-mi="${it.id}" data-step="-1" aria-label="أنقص ${esc(it.name)}">−</button><b data-mi-n="${it.id}">0</b><button type="button" class="icon-btn light" data-mi="${it.id}" data-step="1" aria-label="زِد ${esc(it.name)}">+</button></span></div>`).join('')}</div>`).join('')}
  </div>`;
}

// ---------- 5. الحجز: الدفع أو التذكرة ----------
async function viewOrder(ref, phone) {
  if (!ref || !phone) { go('#/my'); return; }
  app.innerHTML = `${topbar('حجزك', '', '#/my')}<main><div class="spinner" role="status" aria-label="جاري التحميل"></div></main>`;
  let order;
  try {
    ({ order } = await api('GET', `/api/orders/${encodeURIComponent(ref)}?phone=${encodeURIComponent(phone)}`));
    if (order.status === 'confirmed') cacheTicket(order, phone);
  } catch (ex) {
    // بدون نت: نعرض التذكرة المحفوظة في الجوال (فيها QR ورمز المضيف)
    const saved = store.get('rh_tix', {})[order ? order.ref : ref];
    if (ex.code !== 'offline' && ex.status) throw ex;
    if (!saved) throw ex;
    order = saved.order;
    renderTickets(order, phone, { offline: true, savedAt: saved.at });
    return;
  }
  rememberOrder({ ref: order.ref, phone, from: order.trip.from, to: order.trip.to, departAt: order.trip.departAt });
  const t = order.trip;
  const sub = `${t.from} ← ${t.to} · ${dateLabel(t.departAt.slice(0, 10))}`;

  if (order.status === 'held') return renderPay(order, phone, sub);
  if (order.status === 'confirmed') return renderTickets(order, phone);

  const box = {
    pending_review: `<div class="alert info">${ICONS.refresh.replace('<svg', '<svg width="20" height="20"')}<span>استلمنا الإيصال ورقم العملية، و${order.collect === 'platform' ? 'إدارة زول سيوبر' : 'الشركة'} تراجعه الآن. التذكرة تظهر هنا بعد التأكيد، والصفحة تتحدّث تلقائياً.</span></div>`,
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
    </main>${bottomNav('tickets')}`;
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
    ${(order.items || []).length ? `<div class="row between"><span class="muted">الوجبات والمشروبات</span><span style="text-align:left"><b>${money(order.itemsTotal)}</b><br><span class="muted small">${esc(order.items.map((i) => `${i.qty} ${i.name}`).join('، '))}</span></span></div>` : ''}
    <div class="row between"><span class="muted">المجموع</span><b class="price">${money(order.total)}</b></div>
    <div class="row between"><span class="muted">رقم الحجز</span><b dir="ltr">${esc(order.ref)}</b></div>
    ${order.paymentRef ? `<div class="row between"><span class="muted">رقم العملية</span><b dir="ltr">${esc(order.paymentRef)}</b></div>` : ''}`;
}

function cacheTicket(order, phone) {
  const all = store.get('rh_tix', {});
  all[order.ref] = { order, phone, at: Date.now() };
  // نحتفظ بآخر 15 تذكرة بس
  const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 15);
  store.set('rh_tix', Object.fromEntries(keep));
}

function renderPay(order, phone, sub) {
  const p = order.payment || {};
  app.innerHTML = `${topbar('الدفع', sub, '#/my')}
    <main>
      <div class="alert warn"><span>المقعد محجوز لك لمدة <b class="timer" data-timer>--:--</b> لحين إرسال الإيصال</span></div>
      <div class="card">
        <div class="row between"><h2>${p.platform ? 'حوّل المبلغ لحساب زول سيوبر' : 'حوّل المبلغ لحساب الشركة'}</h2><b class="price">${money(order.total)}</b></div>
        <span class="muted small">${p.platform ? `«احجز لأهلك»: بتحوّل لحساب زول سيوبر، وإدارة زول سيوبر بتراجع الإيصال وتأكد الحجز، والتذكرة بتصل أهلك. ونحن بنحوّل حق التذاكر لـ ${esc(order.trip.company)}.` : `التحويل يكون مباشرة لحساب ${esc(p.company || order.trip.company)}، وهي تراجع الإيصال وتؤكد حجزك`}</span>
        ${p.account ? `
        <div class="copy-box">
          <div class="grow"><span class="muted small">${esc(p.bank)}</span><b>${esc(p.account)}</b><span class="muted small">${esc(p.holder)}</span></div>
          <button type="button" class="btn ghost sm" data-copy="${esc(p.account)}">نسخ الرقم</button>
        </div>
        ${p.note ? `<span class="muted small">${esc(p.note)}</span>` : ''}` : '<div class="alert err">بيانات الحساب غير متوفرة حالياً، تواصل مع زول سيوبر</div>'}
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

// ملف تقويم للرحلة (تذكير قبل الحضور بساعة)
function downloadIcs(order, link) {
  const t = order.trip;
  const toUtc = (dt) => new Date(Date.parse(dt + ':00+02:00')).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const end = t.arriveAt || new Date(Date.parse(t.departAt + ':00Z') + 6 * 3600000).toISOString().slice(0, 16);
  const clean = (x) => String(x || '').replace(/[\\;,\n]/g, ' ');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Rihlati//AR', 'BEGIN:VEVENT', `UID:${order.ref}@rihlati`, `DTSTAMP:${toUtc(new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 16))}`,
    `DTSTART:${toUtc(t.departAt)}`, `DTEND:${toUtc(end)}`, `SUMMARY:${clean(`رحلة ${t.from} ← ${t.to} — ${t.company}`)}`,
    `LOCATION:${clean(t.station || t.from)}`, `DESCRIPTION:${clean(`حجز ${order.ref} · المقاعد ${order.tickets.map((k) => k.seatNo).join(' ')} · ${link}`)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:رحلتك قربت', `TRIGGER:-PT${(t.checkinMin ?? 60) + 60}M`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = `rihlati-${order.ref}.ics`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const BUS_ART = '<svg class="bt-bus-art" viewBox="0 0 120 56" aria-hidden="true"><rect x="4" y="6" width="108" height="38" rx="9" fill="#fff"/><rect x="12" y="13" width="16" height="13" rx="2" fill="currentColor" opacity=".85"/><rect x="32" y="13" width="16" height="13" rx="2" fill="currentColor" opacity=".85"/><rect x="52" y="13" width="16" height="13" rx="2" fill="currentColor" opacity=".85"/><rect x="72" y="13" width="16" height="13" rx="2" fill="currentColor" opacity=".85"/><path d="M92 13h12a4 4 0 0 1 4 4v14H92z" fill="currentColor" opacity=".85"/><rect x="4" y="32" width="108" height="4" fill="currentColor" opacity=".25"/><circle cx="28" cy="45" r="7" fill="#1f2937"/><circle cx="28" cy="45" r="3" fill="#cbd5e1"/><circle cx="90" cy="45" r="7" fill="#1f2937"/><circle cx="90" cy="45" r="3" fill="#cbd5e1"/></svg>';
const TI = {
  user: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20c.8-4 4-6 8-6s7.2 2 8 6z"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>',
  phone: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.6a1 1 0 0 1-.25 1z"/></svg>',
  cal: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 2v2H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2V2h-2v2H9V2zM5 9h14v10H5z"/></svg>',
  seat: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 3h8a2 2 0 0 1 2 2v7H5V5a2 2 0 0 1 2-2zM3 11h2v5h14v-5h2v7h-2v3h-2v-3H7v3H5v-3H3z"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2" stroke-linecap="round"/></svg>',
  money: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 3v2.1c1.8.3 3.2 1.4 3.4 3.4h-2.2c-.1-1-.9-1.6-2.2-1.6-1.4 0-2.1.6-2.1 1.4 0 .8.6 1.2 2.6 1.7 2.5.6 4.1 1.5 4.1 3.7 0 1.9-1.4 3-3.6 3.3V21h-2v-2c-2.1-.3-3.7-1.6-3.8-3.7h2.2c.1 1.2 1 1.9 2.6 1.9 1.6 0 2.3-.7 2.3-1.5 0-.9-.6-1.3-2.7-1.8C9.4 13.3 8 12.4 8 10.4c0-1.7 1.3-2.9 3-3.2V3z"/></svg>',
  plate: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><rect x="2.5" y="6.5" width="19" height="11" rx="2"/><path d="M6 12h3M11 12h7" stroke-linecap="round"/></svg>',
};
// التذكرة بهوية الشركة: لونها وشعارها وصورة البص — وتظل فيها هوية زول سيوبر ورمز المضيف
function brandTicket(order, k, phone) {
  const t = order.trip;
  const color = t.color || '#102C46';
  const coShort = String(t.company || '').replace(/^(شركة|باصات|بصات)\s+/, '').trim();
  const row = (icon, label, value, cls = '') => `<div class="bt-row ${cls}"><span class="bt-ic">${icon}</span><span class="bt-l">${label}</span><b class="bt-v">${value}</b></div>`;
  const checkin = timeLabel(minusMinutes(t.departAt, t.checkinMin ?? 60));
  return `<article class="bticket" style="--brand:${esc(color)}" aria-label="تذكرة ${esc(t.company)} — مقعد ${k.seatNo}">
    <div class="bt-side">
      <div class="bt-headline"><b>${esc(t.kind === 'train' ? 'قطارات' : 'باصات')} ${esc(coShort || t.company)}</b><span>تذكرة إلكترونية</span></div>
      <div class="bt-art">${t.photo || t.logo ? `<img data-cutout src="${esc(t.photo || t.logo)}" alt="صورة ${esc(vehicleName(t.kind, t.vehicle))}">` : BUS_ART}</div>
      <span class="bt-veh">${esc(vehicleName(t.kind, t.vehicle))}</span>
    </div>
    <div class="bt-main">
      <header class="bt-head">
        <span class="bt-brand">${logoTile('passenger')}<span>زول سيوبر</span></span>
        <span class="bt-title"><b>${esc(t.from)} ← ${esc(t.to)}</b><small>${companyName(t.company, t.verified)}</small></span>
      </header>
      <div class="bt-grid">
        ${row(TI.user, 'الاسم', esc(k.name), 'wide')}
        ${row(TI.pin, 'الوجهة', `${esc(t.from)} ← ${esc(t.to)}`, 'wide')}
        ${row(TI.cal, 'التاريخ', esc(dateLabel(t.departAt.slice(0, 10))))}
        ${row(TI.seat, 'المقعد', `<span class="bt-seat">${k.seatNo}</span>${order.canChangeSeat && !k.boarded && !t.cancelled ? `<button type="button" class="bt-chseat no-print" data-chseat="${k.id}">تغيير</button>` : ''}`)}
        ${row(TI.clock, 'الحضور', esc(checkin))}
        ${row(TI.clock, 'القيام', esc(timeLabel(t.departAt)))}
        ${row(TI.money, 'قيمة التذكرة', money(k.price))}
        ${row(TI.plate, 'رقم اللوحة', t.plate ? esc(t.plate) : '<span class="muted">يرسل يوم الرحلة</span>')}
        ${row(TI.phone, 'الهاتف', `<span dir="ltr">${esc(k.phone)}</span>`)}
        ${order.boardPoint ? row(TI.pin, 'نقطة الركوب', `${esc(order.boardPoint.name)} · ${esc(timeLabel(addMin(t.departAt, order.boardPoint.offsetMin)))}`, 'wide') : t.station ? row(TI.pin, 'المحطة', esc(t.station)) : ''}
        ${order.dropPoint ? row(TI.pin, 'نقطة النزول', esc(order.dropPoint), 'wide') : ''}
      </div>
      <div class="bt-status ${k.boarded ? 'boarded' : ''}"><span>الحجز:</span><b>${k.boarded ? 'صعد الراكب ✓' : 'تم الدفع ✓'}</b>${k.idText ? `<small>${esc(k.idText)}</small>` : ''}</div>
      <div class="bt-foot">
        <div class="qr bt-qr">${k.qrSvg || ''}</div>
        <div class="bt-code"><small>رمز المضيف</small><b>${esc(k.code)}</b><span class="bt-ref" dir="ltr">${esc(order.ref)}</span></div>
      </div>
    </div>
  </article>`;
}


// صورة البص أو الشعار بدون الخلفية البيضاء: نشيل البكسلات الفاتحة المتصلة بأطراف الصورة (زي أداة «إزالة الخلفية»)
// ونرسمها على لون التذكرة مباشرة. لو الصورة ما فيها خلفية بيضاء (صورة حقيقية) بتظهر بحواف ناعمة.
const cutCache = new Map();
function cutout(img) {
  const run = () => {
    try {
      if (cutCache.has(img.src)) { apply(cutCache.get(img.src)); return; }
      const max = 700, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h), px = d.data;
      const light = (i) => { const r = px[i], gg = px[i + 1], b = px[i + 2]; const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b); return px[i + 3] < 20 || (mn > 188 && mx - mn < 45); };
      const seen = new Uint8Array(w * h), stack = [];
      for (let x = 0; x < w; x++) { stack.push(x, (h - 1) * w + x); }
      for (let y = 0; y < h; y++) { stack.push(y * w, y * w + w - 1); }
      let removed = 0;
      while (stack.length) {
        const p = stack.pop();
        if (seen[p]) continue; seen[p] = 1;
        if (!light(p * 4)) continue;
        px[p * 4 + 3] = 0; removed++;
        const x = p % w;
        if (x > 0) stack.push(p - 1); if (x < w - 1) stack.push(p + 1);
        if (p >= w) stack.push(p - w); if (p < w * (h - 1)) stack.push(p + w);
      }
      // تنعيم الحواف: البكسل الفاتح جنب الشفاف يبقى نص شفاف
      for (let p = 0; p < w * h; p++) {
        if (px[p * 4 + 3] === 0) continue;
        const x = p % w;
        const nearClear = (x > 0 && px[(p - 1) * 4 + 3] === 0) || (x < w - 1 && px[(p + 1) * 4 + 3] === 0) || (p >= w && px[(p - w) * 4 + 3] === 0) || (p < w * (h - 1) && px[(p + w) * 4 + 3] === 0);
        if (nearClear) { const i = p * 4; const lum = (px[i] + px[i + 1] + px[i + 2]) / 3; if (lum > 170) px[i + 3] = Math.round(255 * Math.max(0.15, (255 - lum) / 85)); }
      }
      const res = removed / (w * h) > 0.04 ? (g.putImageData(d, 0, 0), { url: c.toDataURL('image/png'), cut: true }) : { url: img.src, cut: false };
      cutCache.set(img.src, res); apply(res);
    } catch { img.closest('.bt-art')?.classList.add('photo'); }
  };
  const apply = (res) => { if (res.cut) { img.removeAttribute('data-cutout'); img.src = res.url; } else img.closest('.bt-art')?.classList.add('photo'); img.classList.add('ready'); };
  if (img.complete && img.naturalWidth) run(); else img.addEventListener('load', run, { once: true });
}

// تغيير المقعد من التذكرة: نفس رسم البص وألوانه، والمقعد الحالي بالأصفر
async function changeSeatSheet(order, phone, k, btn) {
  if (!k) return;
  busy(btn, true);
  let m;
  try { m = await api('GET', `/api/orders/${encodeURIComponent(order.ref)}/seats?p=${encodeURIComponent(phone)}`); } catch (ex) { toast(ex.message, 'err'); busy(btn, false); return; }
  busy(btn, false);
  const mine = new Set(m.mine);
  const taken = new Set([...m.taken, ...m.mine.filter((s) => s !== k.seatNo)]);
  const women = new Set(m.womenSeats), near = new Set(m.nearLady);
  let pick = null;
  const s = sheet(`<h2>تغيير المقعد — ${esc(k.name)}</h2>
    <span class="muted small">مقعدك الحالي <b>${k.seatNo}</b>. اختار مقعد فاضي وبدّل. رمز المضيف والـ QR ما بيتغيروا.</span>
    <div class="legend"><span><i class="free"></i>فاضي</span><span><i class="taken"></i>محجوز</span><span><i class="lady"></i>محجوز لسيدة</span>${near.size ? '<span><i class="near"></i>جنب سيدة</span>' : ''}<span><i class="mine"></i>مقعدك</span></div>
    ${near.size && !k.lady ? '<span class="muted small seat-note">المقاعد المحددة بالوردي جنب سيدة: للسيدات أو لعائلتها بس، إلا لو المقاعد التانية خلصت.</span>' : ''}
    <div class="bus"><div class="bus-head"><span>الأمام</span><span>${esc(vehicleName(m.kind, m.vehicle))} · ${m.seatCount} مقعد</span></div>
      <div class="seat-grid">${seatCells(m.seatCount).map((x) => x === null ? '<span class="aisle" aria-hidden="true"></span>' : seatBtn(x, { taken, women, near, mine: new Set([k.seatNo]) })).join('')}</div></div>
    <div class="alert err" hidden></div>
    <div class="row"><button class="btn soft" data-close>رجوع</button><button class="btn grow" data-do disabled>اختار مقعد</button></div>`);
  const el = s.el, go = el.querySelector('[data-do]'), err = el.querySelector('.alert.err');
  const paint = () => {
    el.querySelectorAll('.seat').forEach((b) => { const n = Number(b.dataset.seat); b.setAttribute('aria-pressed', String(pick === null ? n === k.seatNo : n === pick)); });
    go.disabled = pick === null;
    go.textContent = pick === null ? 'اختار مقعد' : `بدّل لمقعد ${pick}`;
  };
  paint();
  el.querySelectorAll('.seat:not([disabled])').forEach((b) => b.addEventListener('click', () => {
    const n = Number(b.dataset.seat);
    err.hidden = true;
    pick = n === k.seatNo ? null : n;
    if (pick && near.has(pick) && !k.lady) toast('المقعد دا جنب سيدة — متاح للسيدات أو لعائلتها بس');
    paint();
  }));
  go.addEventListener('click', async () => {
    if (pick === null) return;
    busy(go, true);
    try {
      await api('POST', `/api/orders/${encodeURIComponent(order.ref)}/seat`, { phone, ticketId: k.id, seat: pick });
      s.close();
      toast(`تمام، مقعدك بقى ${pick} ✓`, 'ok');
      route();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; busy(go, false); }
  });
}

function renderTickets(order, phone, opts = {}) {
  const t = order.trip;
  const mins = Math.round((Date.parse(t.departAt + ':00+02:00') - Date.now()) / 60000);
  const countdown = mins > 0 && mins < 14 * 1440
    ? (mins < 60 ? `باقي ${mins} دقيقة على القيام` : mins < 1440 ? `باقي ${Math.floor(mins / 60)} ساعة${mins % 60 ? ` و${mins % 60} دقيقة` : ''} على القيام` : `باقي ${Math.round(mins / 1440)} يوم على الرحلة`) : '';
  const fromId = cities.find((c) => c.name === t.from)?.id;
  const toId = cities.find((c) => c.name === t.to)?.id;
  const link = `${location.origin}/#/order/${order.ref}?p=${encodeURIComponent(phone)}`;
  app.innerHTML = `
    <div class="app-ticket" style="background:var(--nile);min-height:100vh;display:flex;flex-direction:column">
      <header class="topbar" style="position:static">
        <a class="icon-btn" href="#/" aria-label="الرئيسية">${ICONS.close}</a>
        <div class="title" style="text-align:center"><b>${order.tickets.length > 1 ? 'تذاكرك جاهزة' : 'تذكرتك جاهزة'}</b></div>
        <span class="brand">${logoWhite('passenger')}</span>
      </header>
      <main>
        ${opts.offline ? `<div class="alert warn">بدون إنترنت — دي نسخة التذكرة المحفوظة في جوالك (${esc(new Date(opts.savedAt).toLocaleString('ar'))}). الـ QR والرمز شغالين عادي.</div>` : ''}
        ${t.cancelled ? '<div class="alert err">ألغت الشركة هذه الرحلة. سنتواصل معك لإرجاع المبلغ.</div>' : ''}
        ${countdown && !t.cancelled ? `<div class="countdown no-print">⏱️ ${esc(countdown)}</div>` : ''}
        ${order.tickets.map((k) => `<div class="stack">${brandTicket(order, k, phone)}
          <span class="muted small no-print" style="text-align:center;color:#CFE3F0">ما في كاميرا؟ قول الرمز للمضيف وبس</span>
          <a class="btn sun block no-print" target="_blank" rel="noopener" href="${waLink(k.phone, ticketText(order, k, link))}">أرسل التذكرة على واتساب</a></div>`).join('')}
        ${(order.items || []).length ? `<section class="card no-print"><h2>🍽️ طلباتك في الرحلة</h2><span>${esc(order.items.map((i) => `${i.qty} ${i.name}`).join('، '))}</span><span class="muted small">مدفوعة (${money(order.itemsTotal)}) — الشركة بتسلّمها ليك في الرحلة</span></section>` : ''}
        <div class="row no-print"><button class="btn grow" style="background:rgba(255,255,255,.15);color:#fff" data-share-ticket>مشاركة رابط التذكرة</button><button class="btn" style="background:rgba(255,255,255,.15);color:#fff" data-print>طباعة</button></div>
        ${!t.cancelled && mins > -60 ? `<a class="btn block no-print" style="background:rgba(255,255,255,.15);color:#fff" target="_blank" rel="noopener" href="${esc(order.boardPoint ? mapsLink(order.boardPoint.map || order.boardPoint.name, t.from) : mapsLink(t.station || 'موقف البصات', t.from))}">🧭 وريني الطريق للمحطة</a>` : ''}
        <div class="row no-print">${mins > 0 ? '<button class="btn grow" style="background:rgba(255,255,255,.15);color:#fff" data-ics>📅 أضف للتقويم</button>' : ''}${fromId && toId ? `<a class="btn grow sun" href="#/?from=${toId}&to=${fromId}">↩︎ احجز رحلة العودة</a>` : ''}</div>
        ${opts.offline ? '' : '<div class="stack no-print" data-extras></div>'}
      </main>
    </div>`;
  $('[data-share-ticket]', app).addEventListener('click', () => shareOrCopy('تذكرة زول سيوبر', `تذكرة زول سيوبر: ${t.from} ← ${t.to} · ${dateLabel(t.departAt.slice(0, 10))} ${timeLabel(t.departAt)}`, link));
  $('[data-print]', app).addEventListener('click', () => window.print());
  $$('img[data-cutout]', app).forEach(cutout);
  if (!opts.offline) $$('[data-chseat]', app).forEach((b) => b.addEventListener('click', () => changeSeatSheet(order, phone, order.tickets.find((x) => x.id === Number(b.dataset.chseat)), b)));
  $('[data-ics]', app)?.addEventListener('click', () => downloadIcs(order, link));
  if (!opts.offline) mountExtras($('[data-extras]', app), order, phone);
}

// التتبع والمشاركة مع الأهل، السياسات، التقييم، وطلب الإلغاء
async function mountExtras(box, order, phone) {
  const t = order.trip;
  let ex;
  try { ex = await api('GET', `/api/orders/${encodeURIComponent(order.ref)}/extras?p=${encodeURIComponent(phone)}`); } catch { return; }
  const trackLink = ex.trackToken ? shareUrl(`#/track/${ex.trackToken}`) : '';
  const cr = ex.cancelRequest;
  box.innerHTML = `
    ${ex.live ? liveCard(ex.live, t, ex.remainingKm) : ''}
    ${flexiCard(order)}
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
    ${ex.lost.length || ex.canReportLost ? `<section class="card" data-lost><h2>🧳 المفقودات</h2>
      ${ex.lost.map((l) => `<div class="lost-row"><div class="row between"><b>${esc(l.description)}</b><span class="badge ${l.status === 'found' || l.status === 'returned' ? 'ok' : l.status === 'closed' ? 'gray' : 'sun'}">${esc(l.statusText)}</span></div>${l.reply ? `<span class="small">رد الشركة: ${esc(l.reply)}</span>` : ''}</div>`).join('')}
      ${ex.canReportLost ? '<button class="btn soft" data-lost-new>نسيت حاجة في البص؟ بلّغ هنا</button>' : ''}</section>` : ''}
    ${ex.canRequestCancel ? '<button class="btn block" style="background:rgba(255,255,255,.12);color:#fff" data-cancel-req>طلب إلغاء الحجز واسترداد المبلغ</button>' : ''}`;
  if (ex.live) mountArrivalToggle(box, t, ex.remainingKm);
  mountFlexi(box, order, phone);
  // التحديث كل 30 ثانية أثناء الرحلة (حالة البص والمسافة المتبقية)
  if (ex.live && ex.live.running && !box.dataset.poll) {
    box.dataset.poll = '1';
    timers.push(setInterval(() => { if (document.body.contains(box)) mountExtras(box, order, phone); }, 30000));
  }
  const ln = $('[data-lost-new]', box);
  if (ln) ln.addEventListener('click', () => {
    const s = sheet(`<h2>بلاغ غرض مفقود</h2><span class="muted small">اوصف الغرض كويس (اللون، النوع، وين كان قاعد). الشركة والمضيف بيشوفوا البلاغ ويردوا عليك هنا.</span>
      <label class="field">وصف الغرض<textarea class="input" name="description" maxlength="300" placeholder="مثلاً: شنطة ظهر سوداء فيها شاحن، كانت تحت المقعد"></textarea></label>
      <div class="alert err" hidden></div><div class="row"><button class="btn grow" data-ok>إرسال البلاغ</button><button class="btn soft" data-close>رجوع</button></div>`);
    s.el.querySelector('[data-ok]').addEventListener('click', async (e) => {
      const err = s.el.querySelector('.alert.err'); err.hidden = true; busy(e.currentTarget, true);
      try { await api('POST', `/api/orders/${encodeURIComponent(order.ref)}/lost?p=${encodeURIComponent(phone)}`, { description: s.el.querySelector('[name=description]').value }); s.close(); toast('وصل بلاغك للشركة'); mountExtras(box, order, phone); }
      catch (ex2) { err.textContent = ex2.message; err.hidden = false; busy(e.currentTarget, false); }
    });
  });
  const st = $('[data-share-track]', box);
  if (st) st.addEventListener('click', () => shareOrCopy('تتبع زول سيوبر', `تابع رحلتي ${t.from} ← ${t.to}`, trackLink));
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

// ---------- التذكرة المرنة: تغيير الموعد ----------
function flexiCard(order) {
  const f = order.flexi;
  if (!f || !f.has) return '';
  return `<section class="card flexi-card"><div class="row between"><h2>🔄 تذكرة مرنة</h2><span class="badge ${f.canChange ? 'ok' : 'gray'}">${f.used ? 'اتغيّر الموعد' : f.canChange ? 'تقدر تغيّر' : 'مقفولة'}</span></div>
    ${order.changedFrom ? `<span class="small">الموعد القديم كان ${esc(dateLabel(order.changedFrom.slice(0, 10)))} ${esc(timeLabel(order.changedFrom))}</span>` : ''}
    <span class="muted small">${f.canChange ? `تقدر تغيّر موعد رحلتك مرة واحدة بدون رسوم، لحدي ${f.deadlineHours} ساعات قبل القيام، لرحلة من نفس الشركة بنفس السعر أو أقل.` : esc(f.why)}</span>
    ${f.canChange ? '<button class="btn" data-flexi>اختار موعد جديد</button>' : ''}</section>`;
}
function mountFlexi(root, order, phone) {
  const b = $('[data-flexi]', root);
  if (!b) return;
  b.addEventListener('click', async () => {
    busy(b, true);
    let r;
    try { r = await api('GET', `/api/orders/${encodeURIComponent(order.ref)}/change-options?p=${encodeURIComponent(phone)}`); } catch (ex) { toast(ex.message, 'err'); busy(b, false); return; }
    busy(b, false);
    const s = sheet(`<h2>اختار الموعد الجديد</h2><span class="muted small">رحلات نفس الشركة والمسار بسعر ${money(r.paid)} أو أقل، وفيها ${r.seats} مقعد فاضي على الأقل. التغيير مرة واحدة بس.</span>
      <div class="stack flexi-list">${r.options.length ? r.options.map((x) => `<button type="button" class="flexi-opt" data-to="${x.id}"><span class="grow"><b>${esc(dateLabel(x.departAt.slice(0, 10)))} · ${esc(timeLabel(x.departAt))}</b><small>${esc(x.vehicle)}${x.station ? ' · ' + esc(x.station) : ''} · ${x.seatsLeft} مقعد فاضي</small></span><b>${money(x.price)}</b></button>`).join('') : '<div class="empty">ما في رحلات متاحة بنفس السعر أو أقل في الـ30 يوم الجاية.</div>'}</div>
      <div class="alert err" hidden></div><button class="btn soft" data-close>رجوع</button>`);
    s.el.querySelectorAll('[data-to]').forEach((opt) => opt.addEventListener('click', async () => {
      if (!(await confirmSheet('تأكيد تغيير الموعد؟ بيتغير رمز المضيف والـ QR، والتغيير ما بيتكرر.', 'غيّر الموعد'))) return;
      try {
        const res = await api('POST', `/api/orders/${encodeURIComponent(order.ref)}/change?p=${encodeURIComponent(phone)}`, { tripId: Number(opt.dataset.to) });
        s.close(); toast(`اتغير الموعد — المقاعد ${res.seats.join('، ')}`); route();
      } catch (ex) { const er = s.el.querySelector('.alert.err'); er.textContent = ex.message; er.hidden = false; }
    }));
  });
}

function ticketText(order, k, link) {
  const t = order.trip;
  return [`تذكرة زول سيوبر`, `${t.from} ← ${t.to}`, `${dateLabel(t.departAt.slice(0, 10))} · ${timeLabel(t.departAt)}`,
    `${t.company}${t.station ? ' · ' + t.station : ''}${t.plate ? ' · لوحة ' + t.plate : ''}`, `الحضور ${timeLabel(minusMinutes(t.departAt, t.checkinMin ?? 60))} · القيام ${timeLabel(t.departAt)}`,
    `المقعد ${k.seatNo} · ${k.name}`, `رمز المضيف: ${k.code}`, link].join('\n');
}
function waLink(phone, text) {
  return `https://wa.me/${String(phone).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}

// ---------- تحدث معنا ----------
function viewHelp() {
  app.innerHTML = `${topbar('تواصل معنا', 'سارة وفريقها يردوا عليك فوراً')}<main><div data-chat></div></main>${bottomNav('support')}`;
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
    </main>${bottomNav('tickets')}`;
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

// ---------- مجتمع زول سيوبر ----------
const ago = (ms) => {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (m < 1) return 'هسي';
  if (m < 60) return `قبل ${m} دقيقة`;
  const h = Math.round(m / 60);
  if (h < 24) return `قبل ${h} ساعة`;
  const dd = Math.round(h / 24);
  if (dd < 30) return dd === 1 ? 'أمس' : `قبل ${dd} يوم`;
  return new Date(ms).toLocaleDateString('ar', { day: 'numeric', month: 'short', year: 'numeric' });
};
const AVATAR_COLORS = ['#102C46', '#0F9D94', '#B45309', '#6A1B9A', '#1565C0', '#AD1457', '#2E7D32'];
const avatar = (name) => {
  const n = String(name || 'م');
  let h = 0; for (const ch of n) h = (h * 31 + ch.codePointAt(0)) % 997;
  return `<span class="avatar" style="background:${AVATAR_COLORS[h % AVATAR_COLORS.length]}">${esc(n.trim().charAt(0))}</span>`;
};
const KIND_CLS = { suggestion: '', praise: 'ok', complaint: 'err', question: 'sun' };

function postHTML(p) {
  return `<article class="post" data-post="${p.id}">
    <header class="row" style="gap:10px">${avatar(p.author)}<span class="stack grow" style="gap:0"><b>${esc(p.author)}</b><span class="muted small">${esc(ago(p.createdAt))}</span></span>
      ${p.pinned ? '<span class="badge sun">📌 مثبّت</span>' : ''}<span class="badge ${KIND_CLS[p.kind] || ''}">${esc(p.kindText)}</span></header>
    <p class="post-body">${esc(p.body)}</p>
    ${p.official ? `<div class="official"><b>${logoTile('passenger')} رد فريق زول سيوبر</b><span>${esc(p.official.body)}</span></div>` : ''}
    <footer class="post-foot">
      <button type="button" class="post-act ${p.liked ? 'liked' : ''}" data-like aria-pressed="${p.liked}">${TAB.heart}<span data-likes>${p.likes}</span> إعجاب</button>
      <button type="button" class="post-act" data-comments aria-expanded="false">${TAB.comment}<span data-ccount>${p.comments}</span> تعليق</button>
    </footer>
    <div class="post-comments" hidden></div>
  </article>`;
}

async function viewCommunity(q) {
  const sort = q.sort === 'top' ? 'top' : 'new';
  const kind = ['suggestion', 'praise', 'complaint', 'question'].includes(q.kind) ? q.kind : '';
  const me = store.get('rh_me', {});
  const link = (extra) => `#/community?${new URLSearchParams({ sort, ...(kind ? { kind } : {}), ...extra })}`;
  app.innerHTML = `${topbar('شاركنا رأيك', 'اقتراحاتكم وآراؤكم بتطوّر زول سيوبر')}
    <main>
      <form class="card composer" id="compose" novalidate>
        <div class="row" style="gap:10px">${avatar(me.name || 'م')}<textarea class="input grow" name="body" maxlength="600" rows="2" placeholder="عندك اقتراح أو رأي؟ اكتبه هنا…" aria-label="اكتب منشورك"></textarea></div>
        <div class="composer-more" hidden>
          <div class="chips" role="group" aria-label="نوع المنشور">${[['suggestion', '💡 اقتراح'], ['praise', '❤️ شكر'], ['question', '❓ سؤال'], ['complaint', '⚠️ شكوى']].map(([k, l], i) => `<button type="button" class="chip" data-kind="${k}" aria-pressed="${i === 0}">${l}</button>`).join('')}</div>
          <label class="field">اسمك (يظهر للناس)<input class="input" name="author" maxlength="40" value="${esc(String(me.name || '').trim().split(/\s+/).slice(0, 2).join(' '))}" placeholder="مسافر"></label>
          <span class="muted small">ما تكتب رقم جوالك أو بيانات حجزك هنا — للمشاكل الخاصة استخدم «الدعم».</span>
          <div class="alert err" hidden></div>
          <button class="btn block" type="submit">انشر</button>
        </div>
      </form>
      <nav class="seg full two" aria-label="ترتيب المنشورات"><a href="${link({ sort: 'new' })}" ${sort === 'new' ? 'aria-current="page"' : ''}>الأحدث</a><a href="${link({ sort: 'top' })}" ${sort === 'top' ? 'aria-current="page"' : ''}>الأكثر إعجاباً</a></nav>
      <div class="chips" role="group" aria-label="تصفية">${[['', 'الكل'], ['suggestion', 'اقتراحات'], ['praise', 'شكر'], ['question', 'أسئلة'], ['complaint', 'شكاوى']].map(([k, l]) => `<a class="chip" href="#/community?${new URLSearchParams({ sort, ...(k ? { kind: k } : {}) })}" aria-pressed="${k === kind}">${l}</a>`).join('')}</div>
      <div data-feed><div class="skeleton"></div><div class="skeleton"></div></div>
    </main>${bottomNav('community')}`;

  const form = $('#compose');
  let pickedKind = 'suggestion';
  form.body.addEventListener('focus', () => { $('.composer-more', form).hidden = false; });
  $$('[data-kind]', form).forEach((b) => b.addEventListener('click', () => {
    pickedKind = b.dataset.kind;
    $$('[data-kind]', form).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.alert', form); err.hidden = true;
    const btn = $('button[type=submit]', form);
    busy(btn, true, 'ننشر…');
    try {
      await api('POST', '/api/community', { body: form.body.value, author: form.author.value, kind: pickedKind, device: deviceId() });
      toast('اتنشر — شكراً على مشاركتك');
      if (sort !== 'new' || kind) go('#/community'); else route();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; busy(btn, false); }
  });

  const feed = $('[data-feed]', app);
  let lastId = 0;
  const load = async (more = false) => {
    const r = await api('GET', `/api/community?${new URLSearchParams({ sort, ...(kind ? { kind } : {}), d: deviceId(), ...(more && lastId ? { before: lastId } : {}) })}`);
    if (!more) feed.innerHTML = r.posts.length ? `<span class="muted small">${r.stats.posts} منشور · ${r.stats.likes} إعجاب</span>` : '<div class="card empty"><b>لسه ما في منشورات هنا</b><span>كن أول واحد يكتب اقتراحه 👆</span></div>';
    $('[data-more]', feed)?.remove();
    feed.insertAdjacentHTML('beforeend', r.posts.map(postHTML).join(''));
    if (r.posts.length) lastId = r.posts[r.posts.length - 1].id;
    if (sort === 'new' && r.posts.length === 30) feed.insertAdjacentHTML('beforeend', '<button class="btn soft block" data-more>اعرض أكثر</button>');
  };
  feed.addEventListener('click', async (e) => {
    const moreBtn = e.target.closest('[data-more]');
    if (moreBtn) { busy(moreBtn, true); try { await load(true); } catch (ex) { toast(ex.message, 'err'); busy(moreBtn, false); } return; }
    const post = e.target.closest('[data-post]');
    if (!post) return;
    const id = post.dataset.post;
    const like = e.target.closest('[data-like]');
    if (like) {
      like.disabled = true;
      try {
        const r = await api('POST', `/api/community/${id}/like`, { device: deviceId() });
        like.classList.toggle('liked', r.liked); like.setAttribute('aria-pressed', String(r.liked));
        $('[data-likes]', like).textContent = r.likes;
      } catch (ex) { toast(ex.message, 'err'); } finally { like.disabled = false; }
      return;
    }
    const cbtn = e.target.closest('[data-comments]');
    if (cbtn) {
      const box = $('.post-comments', post);
      const open = box.hidden;
      box.hidden = !open; cbtn.setAttribute('aria-expanded', String(open));
      if (open) await loadComments(post, id);
    }
  });
  try { await load(); } catch (ex) { feed.innerHTML = `<div class="alert err">${esc(ex.message)}</div>`; }
}

async function loadComments(post, id) {
  const box = $('.post-comments', post);
  box.innerHTML = '<div class="spinner" role="status" aria-label="جاري التحميل"></div>';
  try {
    const { comments } = await api('GET', `/api/community/${id}/comments`);
    const me = store.get('rh_me', {});
    box.innerHTML = `${comments.map((c) => `<div class="cmt ${c.official ? 'official-cmt' : ''}">${c.official ? `<span class="avatar">${logoTile('passenger')}</span>` : avatar(c.author)}<div class="grow"><b>${esc(c.author)}</b> <span class="muted small">${esc(ago(c.createdAt))}</span><p>${esc(c.body)}</p></div></div>`).join('') || '<span class="muted small">ما في تعليقات بعد</span>'}
      <form class="cmt-form" novalidate><input class="input" name="author" maxlength="40" placeholder="اسمك" value="${esc(String(me.name || '').trim().split(/\s+/)[0] || '')}" aria-label="اسمك"><input class="input grow" name="body" maxlength="400" placeholder="اكتب تعليقك…" aria-label="تعليقك" required><button class="btn sm" type="submit">إرسال</button></form>`;
    const f = $('.cmt-form', box);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button', f); busy(btn, true);
      try {
        await api('POST', `/api/community/${id}/comments`, { author: f.author.value, body: f.body.value, device: deviceId() });
        const c = $('[data-ccount]', post); c.textContent = Number(c.textContent) + 1;
        await loadComments(post, id);
      } catch (ex) { toast(ex.message, 'err'); busy(btn, false); }
    });
  } catch (ex) { box.innerHTML = `<div class="alert err">${esc(ex.message)}</div>`; }
}

// ---------- المزيد ----------
function viewMore() {
  const item = (href, icon, title, sub, attrs = '') => {
    const inner = `<span class="more-ic">${icon}</span><span class="grow"><b>${title}</b><small>${sub}</small></span><span class="more-go">${ICONS.back}</span>`;
    return href ? `<a class="more-item" href="${href}" ${attrs}>${inner}</a>` : `<button type="button" class="more-item" ${attrs}>${inner}</button>`;
  };
  app.innerHTML = `${topbar('ركن المسافر', 'كل اللي تحتاجه في مكان واحد')}
    <main>
      <section class="card more-hero"><span class="brand">${logoWhite('passenger')}</span><div><b>زول سيوبر</b><span>احجز مقعدك في البصات والقطارات بين مدن السودان، وادفع لحساب الشركة مباشرة.</span></div></section>
      <div class="more-list">
        ${canOfferInstall() ? item('', ICONS.download, 'نزّل التطبيق على جوالك', 'يفتح أسرع ويشتغل بدون إنترنت في الطريق', 'data-install-open="زول سيوبر"') : ''}
        ${item('#/', TAB.book, 'احجز مقعدك', 'رحلة جديدة بين المدن')}
        ${item('#/my', TAB.tickets, 'تذاكري وحجوزاتي', 'القادمة والسابقة والملغية')}
        ${item('#/my', ICONS.search, 'ابحث عن حجز برقمه', 'لو حجزت من جوال تاني')}
        ${item('#/community', TAB.community, 'شاركنا رأيك', 'اكتب اقتراحك وشوف آراء المسافرين')}
        ${item('#/help', TAB.support, 'تواصل معنا', 'سارة وفريقها يردوا عليك فوراً')}
        ${item('', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/></svg>', 'شارك زول سيوبر مع أهلك وأصحابك', 'رابط التطبيق على واتساب', 'data-share-app')}
        ${item('/company', ICONS.bus || TAB.book, 'عندك شركة نقل؟', 'سجّل شركتك وبيع تذاكرك أونلاين')}
        ${item('', '<b style="font-size:15px">A/ع</b>', lang() === 'en' ? 'اللغة: English' : 'اللغة: العربية', lang() === 'en' ? 'Switch to Arabic — التبديل للعربية' : 'Switch to English — التبديل للإنجليزية', 'data-lang-switch')}
      </div>
      <section class="card"><h2>كيف تحجز؟</h2>
        <ol class="howto"><li>اختار من وين لوين واليوم والشركة</li><li>اختار مقعدك من خريطة البص، وأضف وجبتك لو داير</li><li>حوّل المبلغ لحساب الشركة وارفع الإيصال ورقم العملية</li><li>تجيك التذكرة فيها QR ورمز المضيف، وتقدر تشاركها على واتساب</li></ol>
      </section>
      <span class="muted small" style="text-align:center">زول سيوبر · تذاكر السفر بين مدن السودان</span>
    </main>${bottomNav('more')}`;
  $('[data-lang-switch]', app).addEventListener('click', () => setLang(lang() === 'en' ? 'ar' : 'en'));
  $('[data-share-app]', app).addEventListener('click', () => { shareOrCopy('زول سيوبر', 'احجز مقعدك في البصات بين مدن السودان من موبايلك — تطبيق زول سيوبر', location.origin + '/'); });
}

async function navigate() { paintTabbar(); await route(); paintTabbar(); }
initI18n();
window.addEventListener('hashchange', navigate);
navigate();
registerSW();
