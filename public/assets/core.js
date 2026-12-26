// أدوات مشتركة لكل أقسام زول سيوبر
// شعار زول سيوبر: بص بخطوط سرعة يحمل تذكرة فيها Z — من عائلة شعار زول فود. لكل بوابة لونها.
export const PORTAL = { passenger: '#00A39A', inspector: '#E8A317', company: '#0B63C9', admin: '#6C4AB6' };
const DARK_PORTAL = { company: '#F2C14E', admin: '#F2C14E' }; // البوابات الغامقة: البص أبيض والتذكرة ذهبية
export const BUS_MARK = (ink, box, z) =>
  `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h9M1 29h9" stroke="${box}" stroke-width="5"/>` +
  `<path d="M24 6H88Q98 6 100 16L102 30V40Q102 44 98 44H24Q18 44 18 38V12Q18 6 24 6Z" stroke="${ink}" stroke-width="5"/>` +
  `<path d="M84 13H92Q95 13 96 17L97 26H84Z" stroke="${ink}" stroke-width="4"/><rect x="62" y="13" width="15" height="13" rx="3" stroke="${ink}" stroke-width="4"/>` +
  `<path d="M29 11H51Q56 11 56 16V20A4 4 0 0 0 56 28V32Q56 37 51 37H29Q24 37 24 32V28A4 4 0 0 0 24 20V16Q24 11 29 11Z" fill="${box}" stroke="none"/>` +
  `<path d="M34 18H46L34 30H46" stroke="${z}" stroke-width="3.8" stroke-linecap="square" stroke-linejoin="miter"/>` +
  `<circle cx="36" cy="53" r="8" stroke="${ink}" stroke-width="5"/><circle cx="84" cy="53" r="8" stroke="${ink}" stroke-width="5"/></g>`;
export const LOGO = (bg = PORTAL.passenger, ink = '#111111', box = '#111111', z = bg) =>
  `<svg viewBox="0 0 88 88" aria-hidden="true"><rect width="88" height="88" rx="20" fill="${bg}"/><g transform="translate(8 22) scale(.6667)">${BUS_MARK(ink, box, z)}</g></svg>`;
// مربع بلون البوابة (للدخول والتذكرة)
export const logoTile = (p = 'passenger') => DARK_PORTAL[p] ? LOGO(PORTAL[p], '#FFFFFF', DARK_PORTAL[p], PORTAL[p]) : LOGO(PORTAL[p], '#111111', '#111111', PORTAL[p]);
// مربع أبيض (فوق الشريط الملوّن)
export const logoWhite = (p = 'passenger') => LOGO('#FFFFFF', '#111111', PORTAL[p], '#111111');

export const ICONS = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  swap: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  ticket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 0 0-4V4H3zM14 4v12"/></svg>',
  logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>',
  scan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 7V4h3M18 4h3v3M21 17v3h-3M6 20H3v-3M7 12h10"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>',
  download: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 4v12M7 11l5 5 5-5M4 20h16"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  bus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16M8 21v-3M16 21v-3"/></svg>',
  verified: '<svg class="vbadge" viewBox="0 0 24 24" role="img" aria-label="شركة موثّقة"><path fill="#0EA5E9" d="M12 1.5l2.6 1.9 3.2-.2 1 3.1 2.6 1.9-1 3.1 1 3.1-2.6 1.9-1 3.1-3.2-.2L12 22.5l-2.6-1.9-3.2.2-1-3.1L2.6 15.8l1-3.1-1-3.1 2.6-1.9 1-3.1 3.2.2z"/><path d="M7.5 12.3l3 3 6-6.3" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 20.9l1.6-7L2 9.2l7.1-.6z"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18M16 15h2M7 6V4h10v2"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 10h8M8 13h5"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
  arrow: '<svg viewBox="0 0 44 18" aria-hidden="true"><path d="M42 9H4M10 3L4 9l6 6" fill="none" stroke="#D6AE65" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

// تهريب النصوص قبل وضعها في الصفحة (حماية من حقن الأكواد)
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export class ApiError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

export async function api(method, url, body, opts = {}) {
  const headers = { 'x-requested-with': 'rihlati' };
  let payload;
  if (body instanceof Blob) { payload = body; headers['content-type'] = body.type; }
  else if (body !== undefined) { payload = JSON.stringify(body); headers['content-type'] = 'application/json'; }
  let res;
  try {
    res = await fetch(url, { method, headers, body: payload, credentials: 'same-origin', signal: opts.signal });
  } catch (e) {
    throw new ApiError(0, 'ما في اتصال بالإنترنت، حاول تاني', 'offline');
  }
  const type = res.headers.get('content-type') || '';
  if (!res.ok) {
    const data = type.includes('json') ? await res.json().catch(() => ({})) : {};
    throw new ApiError(res.status, data.error || 'حصل خطأ، حاول تاني', data.code);
  }
  if (opts.blob) return res.blob();
  return type.includes('json') ? res.json() : res.text();
}

let toastTimer;
export function toast(msg, kind = '') {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.setAttribute('role', 'status');
  el.textContent = msg;
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3500);
}

export const money = (n) => `${Number(n || 0).toLocaleString('en-US')} ج`;

const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export function dayName(dateStr) { return DAYS[new Date(dateStr + 'T00:00:00Z').getUTCDay()]; }
export function dateLabel(dateStr, withDay = true) {
  const d = new Date(dateStr + 'T00:00:00Z');
  return `${withDay ? DAYS[d.getUTCDay()] + ' ' : ''}${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
export function timeLabel(dt) {
  const [h, m] = dt.slice(11, 16).split(':').map(Number);
  const suffix = h < 12 ? 'ص' : 'م';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}
export function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// تاريخ اليوم بتوقيت السودان
export function sudanToday() { return new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 10); }
export function sudanNowDT() { return new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 16); }
export function clockLabel(ms) {
  return new Date(ms + 2 * 3600000).toISOString().slice(11, 16);
}

// اسم الشركة مع علامة التوثيق إن كانت موثّقة
export function companyName(name, verified) {
  return `<span class="cname">${esc(name)}${verified ? ICONS.verified : ''}</span>`;
}

export function vehicleName(kind, label) {
  const word = kind === 'train' ? 'قطار' : 'بص';
  return String(label).trim().startsWith(word) ? String(label) : `${word} ${label}`;
}

export function $(sel, root = document) { return root.querySelector(sel); }
export function $$(sel, root = document) { return Array.from(root.querySelectorAll(sel)); }

export function busy(btn, on, label) {
  if (!btn) return;
  if (on) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.textContent = label || 'لحظة…'; }
  else { btn.disabled = false; if (btn.dataset.label) btn.innerHTML = btn.dataset.label; }
}

export function sheet(html) {
  const back = document.createElement('div');
  back.className = 'sheet-backdrop';
  back.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-close]')) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(back);
  const first = back.querySelector('input, select, textarea, button');
  if (first) first.focus();
  return { el: back.querySelector('.sheet'), close };
}

export function confirmSheet(message, okLabel = 'تأكيد', danger = false) {
  return new Promise((resolve) => {
    const s = sheet(`<h2>${esc(message)}</h2><div class="row"><button class="btn grow ${danger ? 'danger' : ''}" data-ok>${esc(okLabel)}</button><button class="btn soft" data-close>رجوع</button></div>`);
    s.el.querySelector('[data-ok]').addEventListener('click', () => { s.close(); resolve(true); });
    s.el.querySelector('[data-close]').addEventListener('click', () => resolve(false));
  });
}

// شاشة دخول موحدة للموظفين
export function renderLogin(root, { role, title, onSuccess, logo, allowEmail = false }) {
  root.innerHTML = `
    <form class="login" novalidate>
      <div class="brand">${logo || logoTile()}<span>زول سيوبر</span></div>
      <h1>${esc(title)}</h1>
      <div class="card">
        <label class="field">${allowEmail ? 'البريد الإلكتروني أو رقم الهاتف' : 'رقم الهاتف'}<input class="input ltr" name="phone" type="${allowEmail ? 'text' : 'tel'}" inputmode="${allowEmail ? 'email' : 'tel'}" autocapitalize="off" autocomplete="username" required></label>
        <label class="field">كلمة المرور<input class="input" name="password" type="password" autocomplete="current-password" required></label>
        <div class="alert err" hidden></div>
        <button class="btn block big" type="submit">دخول</button>
      </div>
    </form>`;
  const form = root.querySelector('form');
  const errBox = form.querySelector('.alert');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.hidden = true;
    const btn = form.querySelector('button');
    busy(btn, true);
    try {
      const { user } = await api('POST', '/api/auth/login', { phone: form.phone.value, password: form.password.value });
      if (user.role !== role) {
        await api('POST', '/api/auth/logout');
        throw new Error('هذا الحساب ليس لهذا القسم');
      }
      onSuccess(user);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    } finally { busy(btn, false); }
  });
}

// نموذج تغيير كلمة المرور
export function mountPasswordForm(el) {
  el.innerHTML = `<form class="card" style="max-width:640px" novalidate>
      <h2>تغيير كلمة المرور</h2>
      <label class="field">كلمة المرور الحالية<input class="input" type="password" name="current" autocomplete="current-password" required></label>
      <label class="field">كلمة المرور الجديدة (10 أحرف على الأقل)<input class="input" type="password" name="next" autocomplete="new-password" minlength="10" required></label>
      <label class="field">أعد كتابة كلمة المرور الجديدة<input class="input" type="password" name="again" autocomplete="new-password" required></label>
      <div class="alert err" hidden></div>
      <button class="btn" type="submit">تغيير كلمة المرور</button>
      <span class="muted small">بعد التغيير يخرج حسابك من أي جهاز آخر كان مسجّلاً فيه.</span>
    </form>`;
  const f = el.querySelector('form');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = f.querySelector('.alert');
    err.hidden = true;
    if (f.next.value !== f.again.value) { err.textContent = 'كلمتا المرور الجديدتان غير متطابقتين'; err.hidden = false; return; }
    const btn = f.querySelector('button');
    busy(btn, true);
    try {
      await api('POST', '/api/auth/password', { current: f.current.value, next: f.next.value });
      f.reset();
      toast('تم تغيير كلمة المرور');
    } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { busy(btn, false); }
  });
}

export async function currentUser() {
  try { return (await api('GET', '/api/auth/me')).user; } catch { return null; }
}

export async function logout() {
  try { await api('POST', '/api/auth/logout'); } catch { /* لا شيء */ }
  location.reload();
}

// ---------- القائمة الجانبية ----------
// items: [{ href, label, icon, current, count, attrs }] — زر data-menu يفتحها
export function drawerHTML(items, title, logo = '') {
  return `<div class="drawer-backdrop" data-drawer-close></div>
    <aside class="drawer" aria-label="القائمة" aria-hidden="true">
      <div class="drawer-head"><span class="brand">${logo}<span>${esc(title)}</span></span>
        <button type="button" class="icon-btn" data-drawer-close aria-label="إغلاق القائمة">${ICONS.close}</button></div>
      <nav>${items.map((it) => it.href
        ? `<a href="${it.href}" ${it.current ? 'aria-current="page"' : ''} ${it.attrs || ''}>${it.icon || ''}<span>${esc(it.label)}</span>${it.count ? `<span class="count">${it.count}</span>` : ''}</a>`
        : `<button type="button" ${it.attrs || ''}>${it.icon || ''}<span>${esc(it.label)}</span></button>`).join('')}</nav>
      <div class="drawer-foot muted small">زول سيوبر · احجز مقعدك بين المدن</div>
    </aside>`;
}
export const menuButton = (cls = 'icon-btn') => `<button type="button" class="${cls} menu-btn" data-menu aria-label="فتح القائمة">${ICONS.menu}</button>`;
function setDrawer(open) {
  document.body.classList.toggle('drawer-open', open);
  document.querySelectorAll('.drawer').forEach((d) => d.setAttribute('aria-hidden', String(!open)));
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-menu]')) { setDrawer(true); return; }
  if (e.target.closest('[data-drawer-close]') || e.target.closest('.drawer nav a, .shell .side a')) setDrawer(false);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setDrawer(false); });
window.addEventListener('hashchange', () => setDrawer(false));

// ---------- بطاقة الحجز الكاملة (للشركة والإدارة) ----------
const ORDER_TONE = { pending_review: 'pending', confirmed: 'ok', rejected: 'bad', cancelled: 'bad' };
const ORDER_BADGE = { held: 'sun', pending_review: 'sun', confirmed: 'ok', rejected: 'err', expired: 'gray', cancelled: 'err' };

export function orderCardHTML(o, { showCompany = false, admin = false } = {}) {
  const canReview = admin || o.collect !== 'platform';
  const when = `${dateLabel(o.departAt.slice(0, 10))} · ${timeLabel(o.departAt)}`;
  const created = new Date(o.createdAt + 2 * 3600000).toISOString();
  return `<article class="order-card ${ORDER_TONE[o.status] || ''}" data-order="${o.id}">
    <div class="row between wrap">
      <div class="stack" style="gap:0"><b style="font-size:16px">${esc(o.from)} ← ${esc(o.to)}</b>
        <span class="muted">${esc(when)}${showCompany ? ' · ' + esc(o.company) : ''} · ${esc(vehicleName(o.kind, o.vehicle))}</span></div>
      <div class="row"><span class="badge ${ORDER_BADGE[o.status]}">${esc(o.statusText)}</span><span class="badge" dir="ltr">${esc(o.ref)}</span></div>
    </div>
    ${o.tripCancelled ? '<div class="alert err">الرحلة ملغية: لا تؤكد الحجز، وأرجع المبلغ للمسافر</div>' : ''}
    ${o.collect === 'platform' ? `<div class="alert info">«احجز لأهلك»: المسافر دفع لحساب زول سيوبر. ${o.status === 'pending_review' ? 'الإدارة بتراجع الإيصال وتأكد الحجز.' : ''} حق التذاكر (${money(o.total - (o.familyFee || 0))}) بيتحوّل للشركة ضمن التحويل اليومي.</div>` : ''}
    ${o.rejectReason ? `<div class="alert err">السبب: ${esc(o.rejectReason)}</div>` : ''}
    <div class="facts">
      <div class="fact hl"><span>رقم العملية</span><b>${esc(o.paymentRef || '—')}</b></div>
      <div class="fact"><span>المبلغ المطلوب</span><b>${money(o.total)}</b></div>
      <div class="fact"><span>عدد الركاب</span><b>${o.passengers.length} · مقعد ${esc(o.seats)}</b></div>
      <div class="fact"><span>صاحب الحجز</span><b>${esc(o.contactName)}</b><span dir="ltr" style="text-align:right">${esc(o.contactPhone)}</span></div>
      <div class="fact"><span>وقت الحجز</span><b>${esc(dateLabel(created.slice(0, 10), false))} ${esc(timeLabel(created.slice(0, 16)))}</b></div>
    </div>
    ${o.items && o.items.length ? `<div class="alert info"><span>🍽️ وجبات ومشروبات (${money(o.itemsTotal)} ضمن المبلغ): <b>${esc(o.items.map((i) => `${i.qty} ${i.name}`).join('، '))}</b></span></div>` : ''}
    <div class="pax-list">${o.passengers.map((p) => `
      <div class="pax-card">
        <span class="seat-no">${p.seatNo}</span>
        <b>${esc(p.name)}${p.boarded ? ' <span class="badge ok">صعد</span>' : ''}</b>
        <span>${p.companion ? `مرافق مع ${esc(p.guardian)} · إثبات المسؤول: ${esc(p.idType)}` : `${esc(p.idType)}: <b dir="ltr">${esc(p.idNumber)}</b>`}</span>
        <span dir="ltr" style="text-align:right">${esc(p.phone)}${p.code ? ` · ${esc(p.code)}` : ''}</span>
      </div>`).join('')}</div>
    ${o.hasReceipt ? '<div data-img><button type="button" class="btn soft block" data-show>عرض صورة الإيصال</button></div>' : '<span class="muted small">لم يرفع الإيصال بعد</span>'}
    ${o.status === 'pending_review' && canReview ? `<div class="row wrap"><button type="button" class="btn grow" data-confirm ${o.tripCancelled ? 'disabled' : ''}>${ICONS.check.replace('<svg', '<svg width="20" height="20"')}المبلغ وصل — أكّد الحجز</button>
      <button type="button" class="btn danger" data-reject>رفض</button></div>` : ''}
    ${o.status === 'confirmed' ? '<div class="row"><button type="button" class="btn danger sm" data-cancel>إلغاء الحجز وإرجاع المبلغ</button></div>' : ''}
  </article>`;
}

// يربط أزرار البطاقات. base: '/api/company' أو '/api/admin'
export function bindOrderCards(root, base, onChange) {
  root.querySelectorAll('[data-order]').forEach((card) => {
    const id = card.dataset.order;
    const show = card.querySelector('[data-show]');
    if (show) show.addEventListener('click', async () => {
      const box = card.querySelector('[data-img]');
      box.innerHTML = '<div class="spinner"></div>';
      try {
        const blob = await api('GET', `${base}/orders/${id}/receipt`, undefined, { blob: true });
        const url = URL.createObjectURL(blob);
        box.innerHTML = `<img class="receipt-img" alt="صورة الإيصال" src="${url}">`;
        box.querySelector('img').addEventListener('click', () => sheet(`<div class="row between"><h2>صورة الإيصال</h2><button class="icon-btn light" data-close aria-label="إغلاق">${ICONS.close}</button></div><img src="${url}" alt="صورة الإيصال" style="width:100%;border-radius:10px">`));
      } catch (e) { box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
    });
    const confirmBtn = card.querySelector('[data-confirm]');
    if (confirmBtn) confirmBtn.addEventListener('click', async () => {
      busy(confirmBtn, true, 'نصدر التذاكر…');
      try { await api('POST', `${base}/orders/${id}/confirm`); toast('تم التأكيد وصدرت التذاكر'); onChange(); }
      catch (e) { toast(e.message, 'err'); busy(confirmBtn, false); }
    });
    const rejectBtn = card.querySelector('[data-reject]');
    if (rejectBtn) rejectBtn.addEventListener('click', () => askReason('سبب رفض الإيصال (يظهر للمسافر)',
      ['المبلغ ناقص', 'الإيصال غير واضح', 'التحويل لم يصل للحساب', 'رقم العملية غير صحيح'],
      async (reason) => { await api('POST', `${base}/orders/${id}/reject`, { reason }); toast('تم الرفض وتحرّر المقعد'); onChange(); }));
    const cancelBtn = card.querySelector('[data-cancel]');
    if (cancelBtn) cancelBtn.addEventListener('click', () => askReason('سبب إلغاء الحجز — المسافر بيسترد كامل المبلغ',
      ['طلب المسافر', 'ألغت الشركة الرحلة'],
      async (reason) => { await api('POST', `${base}/orders/${id}/cancel`, { reason }); toast('تم الإلغاء. المسافر بيسترد كامل المبلغ — تابعه في «الإلغاء والاسترداد»'); onChange(); }));
  });
}

export function askReason(title, presets, onOk) {
  const s = sheet(`<h2>${esc(title)}</h2>
    <div class="chips" style="flex-wrap:wrap">${presets.map((p) => `<button type="button" class="chip" data-p="${esc(p)}">${esc(p)}</button>`).join('')}</div>
    <label class="field">السبب<input class="input" name="reason" maxlength="200"></label>
    <div class="alert err" hidden></div>
    <div class="row"><button class="btn grow danger" data-ok>تأكيد</button><button class="btn soft" data-close>رجوع</button></div>`);
  const input = s.el.querySelector('input');
  s.el.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => { input.value = b.dataset.p; }));
  s.el.querySelector('[data-ok]').addEventListener('click', async (e) => {
    const err = s.el.querySelector('.alert');
    err.hidden = true;
    busy(e.currentTarget, true);
    try { await onOk(input.value); s.close(); } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { busy(e.currentTarget, false); }
  });
}

// نموذج حساب الاستلام (للشركة)
export function mountPaymentForm(el) {
  el.innerHTML = '<div class="spinner"></div>';
  api('GET', '/api/company/payment').then((p) => {
    el.innerHTML = `<form class="card" style="max-width:640px" novalidate>
      <h2>الحساب الذي يحوّل عليه المسافرون</h2>
      ${p.account ? '' : '<div class="alert warn">الحجز مقفول على رحلاتك حتى تكتب حساب الاستلام</div>'}
      <div class="grid2"><label class="field">اسم البنك<input class="input" name="bank" value="${esc(p.bank)}" placeholder="بنك الخرطوم (بنكك)" required></label>
      <label class="field">رقم الحساب<input class="input ltr" name="account" value="${esc(p.account)}" required></label></div>
      <label class="field">اسم صاحب الحساب<input class="input" name="holder" value="${esc(p.holder)}" required></label>
      <label class="field">ملاحظة للمسافر (اختياري)<input class="input" name="note" value="${esc(p.note)}" maxlength="200" placeholder="اكتب رقم الحجز في خانة التعليق"></label>
      <label class="field">كلمة المرور الحالية (للتأكيد)<input class="input" type="password" name="password" autocomplete="current-password" required></label>
      <span class="muted small">للحماية: تغيير الحساب اللي بيستلم فلوس المسافرين محتاج كلمة المرور، وبيتسجل في سجل الأمان عند الإدارة.</span>
      <div class="alert err" hidden></div>
      <button class="btn" type="submit">حفظ</button>
    </form>`;
    const f = el.querySelector('form');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = f.querySelector('.alert.err'); err.hidden = true;
      try { await api('PUT', '/api/company/payment', { bank: f.bank.value, account: f.account.value, holder: f.holder.value, note: f.note.value, password: f.password.value }); toast('تم الحفظ، والحجز مفتوح على رحلاتك'); document.dispatchEvent(new Event('rh-payment-saved')); mountPaymentForm(el); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; }
    });
  }).catch((e) => { el.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; });
}

// ---------- الدردشة مع الموظفين الإلكترونيين ----------
const TEAM = [
  ['sara', 'سارة', 'الاستقبال والدفع'], ['omar', 'عمر', 'الرحلات والشكاوى'], ['noura', 'نورة', 'احجز لأهلك والتذاكر'],
  ['khalid', 'خالد', 'الشركات'],
];
export function mountChat(el, { audience = 'passenger', storeKey = 'rh_chat' } = {}) {
  let state;
  try { state = JSON.parse(sessionStorage.getItem(storeKey)) || null; } catch { state = null; }
  if (!state) state = { context: {}, log: [] };
  const RENAMED = { somaya: 'sara', samia: 'noura', yahya: 'sara' }; // محادثات محفوظة بأسماء الموظفين القديمة
  if (RENAMED[state.context.employee]) delete state.context.employee;
  state.log = state.log.filter((m) => m.me || !RENAMED[m.emp]);
  const save = () => { try { sessionStorage.setItem(storeKey, JSON.stringify({ ...state, log: state.log.slice(-40) })); } catch { /* */ } };
  const team = audience === 'company' ? TEAM.filter((t) => t[0] === 'khalid') : TEAM.filter((t) => t[0] !== 'khalid');
  el.innerHTML = `<div class="chat">
    <div class="team">${team.map(([k, n, r]) => `<div class="member"><span class="avatar av-${k}">${n[0]}</span><b>${n}</b><span>${r}</span></div>`).join('')}</div>
    <div class="chat-log" aria-live="polite"></div>
    <div class="typing" hidden>يكتب…</div>
    <form class="chat-form" novalidate><input class="input" name="m" maxlength="800" autocomplete="off" placeholder="اكتب سؤالك هنا…" aria-label="رسالتك"><button class="btn" type="submit">إرسال</button></form>
  </div>`;
  const log = el.querySelector('.chat-log');
  const form = el.querySelector('form');
  const typing = el.querySelector('.typing');
  const bubble = (m) => {
    if (m.me) return `<div class="msg me"><div class="bubble">${esc(m.text)}</div></div>`;
    return `<div class="msg bot"><span class="avatar av-${m.emp}">${esc(m.name[0])}</span><div><div class="who">${esc(m.name)}</div><div class="bubble">${esc(m.text)}</div>
      ${m.actions && m.actions.length ? `<div class="chat-actions">${m.actions.map((a) => a.href ? `<a href="${esc(a.href)}">${esc(a.label)}</a>` : `<button type="button" data-send="${esc(a.send)}">${esc(a.label)}</button>`).join('')}</div>` : ''}
      ${m.handoff ? '<div class="chat-actions"><button type="button" data-handoff>تحويل للإدارة</button></div>' : ''}</div></div>`;
  };
  const paint = () => { log.innerHTML = state.log.map(bubble).join(''); log.scrollTop = log.scrollHeight; };
  const send = async (text) => {
    if (!text.trim()) return;
    state.log.push({ me: true, text });
    paint();
    typing.hidden = false;
    try {
      const r = await api('POST', '/api/assistant', { message: text, context: state.context });
      state.context = r.context;
      state.employee = r.employee.key;
      state.log.push({ emp: r.employee.key, name: r.employee.name, text: r.text, actions: r.actions, handoff: r.handoff });
    } catch (e) {
      state.log.push({ emp: 'sara', name: 'سارة', text: e.message });
    }
    typing.hidden = true;
    save();
    paint();
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); const v = form.m.value; form.m.value = ''; send(v); });
  log.addEventListener('click', (e) => {
    const b = e.target.closest('[data-send]');
    if (b) { send(b.dataset.send); return; }
    if (e.target.closest('[data-handoff]')) handoff();
  });
  function handoff() {
    const transcript = state.log.map((m) => (m.me ? 'العميل: ' : `${m.name}: `) + m.text).join('\n');
    const lastMine = [...state.log].reverse().find((m) => m.me);
    const s = sheet(`<h2>تحويل للإدارة</h2><span class="muted small">بتصل رسالتك ومحادثتك للإدارة، ويتواصلوا معاك على جوالك.</span>
      <label class="field">اسمك<input class="input" name="name" autocomplete="name"></label>
      <label class="field">رقم جوالك (واتساب)<input class="input ltr" name="phone" type="tel" inputmode="tel"></label>
      <label class="field">الموضوع<textarea class="input" name="message" maxlength="1000">${esc(lastMine ? lastMine.text : '')}</textarea></label>
      <div class="alert err" hidden></div>
      <div class="row"><button class="btn grow" data-ok>إرسال للإدارة</button><button class="btn soft" data-close>رجوع</button></div>`);
    s.el.querySelector('[data-ok]').addEventListener('click', async (ev) => {
      const err = s.el.querySelector('.alert'); err.hidden = true;
      busy(ev.currentTarget, true);
      try {
        await api('POST', '/api/assistant/handoff', { name: s.el.querySelector('[name=name]').value, phone: s.el.querySelector('[name=phone]').value, message: s.el.querySelector('[name=message]').value, employee: state.employee || 'sara', transcript });
        s.close();
        state.log.push({ emp: 'sara', name: 'سارة', text: 'وصلت رسالتك للإدارة ✓ بيتواصلوا معاك على جوالك في أقرب وقت.' });
        save(); paint();
      } catch (ex) { err.textContent = ex.message; err.hidden = false; busy(ev.currentTarget, false); }
    });
  }
  if (!state.log.length) {
    state.log.push(audience === 'company'
      ? { emp: 'khalid', name: 'خالد', text: 'أهلاً بيك، أنا خالد من خدمة الشركات في زول سيوبر 🤝 اسألني عن المحفظة، الاشتراك، التوثيق، الإعلان، أو تأكيد الإيصالات.' }
      : { emp: 'sara', name: 'سارة', text: 'أهلاً وسهلاً بيك في زول سيوبر 🌊 أنا سارة من الاستقبال. معاي عمر للرحلات والشكاوى، ونورة لاحجز لأهلك والمرافقين والتذاكر. اسألنا أي حاجة.', actions: [{ label: 'داير أحجز رحلة', send: 'داير أحجز رحلة' }, { label: 'متابعة حجزي', send: 'داير أتابع حجزي' }, { label: 'احجز لأهلي', send: 'داير أحجز لأهلي' }] });
    save();
  }
  paint();
}

// ---------- زر تنزيل التطبيق ----------
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  document.dispatchEvent(new Event('rh-installable'));
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  document.querySelectorAll('[data-install]').forEach((el) => { el.innerHTML = ''; });
  toast('تم تثبيت التطبيق على جوالك');
});
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function installHelp(appName) {
  const ios = isIOS();
  sheet(`<div class="row between"><h2>نزّل تطبيق ${esc(appName)}</h2><button class="icon-btn light" data-close aria-label="إغلاق">${ICONS.close}</button></div>
    <ol class="stack" style="margin:0;padding-inline-start:20px;font-size:15px">
      ${ios ? `<li>افتح هذه الصفحة في متصفح <b>Safari</b></li>
        <li>اضغط زر <b>المشاركة</b> (المربع والسهم للأعلى) أسفل الشاشة</li>
        <li>اختر <b>إضافة إلى الشاشة الرئيسية</b></li>
        <li>اضغط <b>إضافة</b>، وتظهر أيقونة ${esc(appName)} مع تطبيقاتك</li>`
      : `<li>افتح قائمة المتصفح <b>⋮</b> في أعلى الشاشة</li>
        <li>اختر <b>تثبيت التطبيق</b> أو <b>إضافة إلى الشاشة الرئيسية</b></li>
        <li>وافق، وتظهر أيقونة ${esc(appName)} مع تطبيقاتك</li>`}
    </ol>
    <button class="btn block" data-close>تمام</button>`);
}

async function triggerInstall(appName) {
  if (installPrompt) {
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === 'accepted') installPrompt = null;
  } else {
    installHelp(appName);
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-install-open]');
  if (b) triggerInstall(b.dataset.installOpen || 'زول سيوبر');
});
export const canOfferInstall = () => !isStandalone();

// يضع زر التنزيل داخل العنصر، ولا يظهر إذا كان التطبيق مثبتاً أصلاً
export function mountInstall(el, { appName = 'زول سيوبر', className = 'install-btn' } = {}) {
  if (!el || isStandalone()) return;
  const paint = () => {
    el.innerHTML = `<button type="button" class="${className}">${ICONS.download}<span>تنزيل التطبيق</span></button>`;
    el.querySelector('button').addEventListener('click', () => triggerInstall(appName));
  };
  paint();
  document.addEventListener('rh-installable', paint);
}

export function registerSW() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// ---------- رسوم بيانية SVG خفيفة (بدون مكتبات) ----------
const shortNum = (n) => (Math.abs(n) >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + ' مليون' : Math.abs(n) >= 1e3 ? Math.round(n / 1e3) + ' ألف' : String(Math.round(n)));
const dayShort = (d) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
// series: [{ name, color, data: [{d, v}] }] — تاريخ على المحور الأفقي (من اليمين لليسار في العربي)
export function lineChart(series, { height = 220, money: isMoney = false, area = true } = {}) {
  const W = 640, H = height, P = { t: 14, r: 62, b: 26, l: 12 };
  const n = series[0]?.data.length || 0;
  if (!n) return '<div class="empty">ما في بيانات في الفترة دي</div>';
  const max = Math.max(1, ...series.flatMap((s) => s.data.map((p) => p.v)));
  const nice = (() => { const e = 10 ** Math.floor(Math.log10(max)); return Math.ceil(max / e) * e; })();
  const x = (i) => W - P.r - (n === 1 ? (W - P.r - P.l) / 2 : (i * (W - P.r - P.l)) / (n - 1));
  const y = (v) => P.t + (H - P.t - P.b) * (1 - v / nice);
  const ticks = [0, 0.5, 1].map((f) => nice * f);
  const step = Math.max(1, Math.ceil(n / 7));
  const total = series.map((s) => s.data.reduce((a, p) => a + p.v, 0));
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map((s, i) => `${s.name}: المجموع ${total[i]}`).join('، '))}">
    ${ticks.map((t) => `<line class="grid" x1="${P.l}" x2="${W - P.r}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${W - P.r + 6}" y="${y(t) + 4}" text-anchor="start">${isMoney ? shortNum(t) : shortNum(t)}</text>`).join('')}
    ${series[0].data.map((p, i) => (i % step === 0 || i === n - 1 ? `<text class="axis" x="${x(i)}" y="${H - 6}" text-anchor="middle">${dayShort(p.d)}</text>` : '')).join('')}
    ${series.map((s) => {
      const pts = s.data.map((p, i) => `${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
      const gid = 'g' + Math.random().toString(36).slice(2, 8);
      return `${area ? `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".22"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient></defs>
        <polygon fill="url(#${gid})" points="${x(0)},${y(0)} ${pts} ${x(n - 1)},${y(0)}"/>` : ''}
        <polyline fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${pts}"/>
        ${s.data.map((p, i) => (p.v ? `<circle cx="${x(i)}" cy="${y(p.v)}" r="${n > 40 ? 0 : 3}" fill="#fff" stroke="${s.color}" stroke-width="2"><title>${dayShort(p.d)}: ${p.v.toLocaleString('en-US')}</title></circle>` : '')).join('')}`;
    }).join('')}
  </svg>`;
}
export function barChart(data, { height = 220, color = 'var(--primary)', money: isMoney = false } = {}) {
  const W = 640, H = height, P = { t: 18, r: 62, b: 26, l: 12 };
  const n = data.length;
  if (!n) return '<div class="empty">ما في بيانات في الفترة دي</div>';
  const max = Math.max(1, ...data.map((p) => p.v));
  const slot = (W - P.r - P.l) / n, bw = Math.max(3, Math.min(28, slot * 0.6));
  const x = (i) => W - P.r - slot * i - slot / 2;
  const y = (v) => P.t + (H - P.t - P.b) * (1 - v / max);
  const step = Math.max(1, Math.ceil(n / 7));
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="رسم أعمدة">
    <line class="grid" x1="${P.l}" x2="${W - P.r}" y1="${y(0)}" y2="${y(0)}"/>
    <text class="axis" x="${W - P.r + 6}" y="${y(max) + 4}">${shortNum(max)}</text>
    ${data.map((p, i) => `<rect x="${x(i) - bw / 2}" y="${y(p.v)}" width="${bw}" height="${Math.max(0, y(0) - y(p.v))}" rx="3" fill="${color}"><title>${dayShort(p.d)}: ${isMoney ? money(p.v) : p.v}</title></rect>
      ${i % step === 0 || i === n - 1 ? `<text class="axis" x="${x(i)}" y="${H - 6}" text-anchor="middle">${dayShort(p.d)}</text>` : ''}`).join('')}
  </svg>`;
}
export function donut(parts, { size = 150, label = '' } = {}) {
  const total = parts.reduce((a, p) => a + p.v, 0);
  const R = 56, C = 2 * Math.PI * R;
  let off = 0;
  const arcs = total ? parts.filter((p) => p.v).map((p) => { const len = (p.v / total) * C; const a = `<circle r="${R}" cx="75" cy="75" fill="none" stroke="${p.color}" stroke-width="18" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 75 75)"><title>${esc(p.name)}: ${p.v}</title></circle>`; off += len; return a; }).join('') : '';
  return `<div class="row" style="gap:16px;align-items:center;flex-wrap:wrap">
    <svg viewBox="0 0 150 150" width="${size}" height="${size}" role="img" aria-label="${esc(parts.map((p) => `${p.name} ${p.v}`).join('، '))}">
      <circle r="${R}" cx="75" cy="75" fill="none" stroke="#EDF1F6" stroke-width="18"/>${arcs}
      <text x="75" y="72" text-anchor="middle" font-size="22" font-weight="800" fill="#1E293B" font-family="Tajawal, sans-serif">${total}</text>
      <text x="75" y="94" text-anchor="middle" font-size="11" fill="#64748B" font-family="Tajawal, sans-serif">${esc(label)}</text>
    </svg>
    <div class="stack" style="gap:6px;font-size:13px">${parts.map((p) => `<span><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${p.color};margin-inline-end:6px"></i>${esc(p.name)} <b>${p.v}</b>${total ? ` <span class="muted">(${Math.round((p.v / total) * 100)}%)</span>` : ''}</span>`).join('')}</div>
  </div>`;
}
export function kpi({ label, value, sub = '', delta = null, icon = '', tone = '', href = '' }) {
  const tag = href ? 'a' : 'div';
  const d = delta === null || delta === undefined ? '' : `<span class="delta ${delta >= 0 ? 'up' : 'down'}" dir="ltr">${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)}%</span>`;
  return `<${tag} class="kpi ${tone}" ${href ? `href="${href}"` : ''}>${icon ? `<span class="k-ico">${icon}</span>` : ''}<span class="k-label">${esc(label)}</span><span class="k-val">${value}</span><span class="k-sub">${d} ${sub}</span></${tag}>`;
}
export const KICONS = {
  office: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="3.5" width="16" height="10" rx="1.8"/><path d="M9 17.5h6M12 13.5v4M3 21h18"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v16H6.5A1.5 1.5 0 0 0 5 20.5zM5 20.5A1.5 1.5 0 0 0 6.5 22H19M9 7h6M9 11h6"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 20V4M4 20h16"/><path d="M8 16v-5M12 16V8M16 16v-3"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.6c1.9.7 3.1 2.5 3.5 5.4"/></svg>',
  bus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3.5" y="3" width="17" height="14" rx="3"/><path d="M3.5 11h17M7 17v3M17 17v3"/><circle cx="8" cy="14" r="1"/><circle cx="16" cy="14" r="1"/></svg>',
  ticket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 8a2 2 0 0 0 0 4v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4a2 2 0 0 0 0-4V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2z"/><path d="M14 4v14" stroke-dasharray="2 2"/></svg>',
  money: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.8"/><path d="M6 9.5v5M18 9.5v5"/></svg>',
  building: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M3 21h18"/><path d="M8 7h4M8 11h4M8 15h4"/></svg>',
  route: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/></svg>',
  pulse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 12h4l2.5-6 4 12 2.5-6H21"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3.5L2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.3"/></svg>',
  seat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M7 4h7a2 2 0 0 1 2 2v7H7z"/><path d="M5 13h14v3H5zM7 16v4M17 16v4"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.3 8-8 9-4.7-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M4 20h16"/></svg>',
};
// تنزيل ملف من الخادم (CSV) مع إرسال جلسة الدخول
export async function download(url, fallbackName) {
  const res = await fetch(url, { headers: { 'x-requested-with': 'rihlati' }, credentials: 'same-origin' });
  if (!res.ok) { let m = 'تعذر التنزيل'; try { m = (await res.json()).error || m; } catch { /* */ } throw new Error(m); }
  const blob = await res.blob();
  const name = (/filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '') || [])[1] || fallbackName;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}


// ---------- الشريط السفلي المشترك (الشركة والمضيف والمسافر) ----------
export const TICONS = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5V10l8-5.5 8 5.5v9.5"/><path d="M9.5 19.5v-5.5h5v5.5"/><path d="M3 20h18"/></svg>',
  trips: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="18" r="2.2"/><path d="M8.2 6h6.3a3.5 3.5 0 0 1 0 7h-5a3.5 3.5 0 0 0 0 7h6.3"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><path d="M12 8v8M8 12h8"/></svg>',
  orders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3.5h10a1.5 1.5 0 0 1 1.5 1.5v15.5l-2.2-1.4-2.1 1.4-2.2-1.4-2.1 1.4-2.2-1.4-2.2 1.4V5A1.5 1.5 0 0 1 7 3.5z"/><path d="M9 8.5h6M9 12h6M9 15.5h3.5"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="3.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg>',
  today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><circle cx="12" cy="15" r="2" fill="currentColor"/></svg>',
  upcoming: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  done: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4.5h11l3 3v12H5z"/><path d="M8.5 13l2.3 2.3 4.7-4.8"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1-3.6 3.9-5.5 7.5-5.5s6.5 1.9 7.5 5.5"/></svg>',
};
export function tabbarHTML(tabs, active, { wide = false } = {}) {
  return `<div class="tabbar-space" aria-hidden="true"></div><nav class="tabbar ${wide ? 'wide' : ''}" style="grid-template-columns:repeat(${tabs.length},minmax(0,1fr))" aria-label="الأقسام">${tabs.map((t) => `<a href="${t.href}" data-tab="${t.key}" ${t.key === active ? 'aria-current="page"' : ''}>${t.badge ? `<span class="tab-badge">${t.badge > 99 ? '99+' : t.badge}</span>` : ''}<span class="tab-ic">${t.icon}</span><span class="tab-l">${esc(t.label)}</span></a>`).join('')}</nav>`;
}
