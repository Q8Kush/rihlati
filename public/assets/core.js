// أدوات مشتركة لكل أقسام رحلتي
export const LOGO = (bg = '#0369A1', mark = '#FFFFFF', pin = '#F5B700') =>
  `<svg viewBox="0 0 88 88" aria-hidden="true"><rect width="88" height="88" rx="20" fill="${bg}"/><path d="M14 62 q 10 -10 20 0 t 20 0 t 20 0" fill="none" stroke="${mark}" stroke-width="6" stroke-linecap="round"/><path d="M44 18 c -9 0 -14 7 -14 13 c 0 9 14 21 14 21 s 14 -12 14 -21 c 0 -6 -5 -13 -14 -13 z" fill="${pin}"/><circle cx="44" cy="31" r="5" fill="${bg}"/></svg>`;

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
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
  arrow: '<svg viewBox="0 0 44 18" aria-hidden="true"><path d="M42 9H4M10 3L4 9l6 6" fill="none" stroke="#F5B700" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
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
      <div class="brand">${logo || LOGO()}<span>رحلتي</span></div>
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

// يضع زر التنزيل داخل العنصر، ولا يظهر إذا كان التطبيق مثبتاً أصلاً
export function mountInstall(el, { appName = 'رحلتي', className = 'install-btn' } = {}) {
  if (!el || isStandalone()) return;
  const paint = () => {
    el.innerHTML = `<button type="button" class="${className}">${ICONS.download}<span>تنزيل التطبيق</span></button>`;
    el.querySelector('button').addEventListener('click', async () => {
      if (installPrompt) {
        installPrompt.prompt();
        const { outcome } = await installPrompt.userChoice;
        if (outcome === 'accepted') installPrompt = null;
      } else {
        installHelp(appName);
      }
    });
  };
  paint();
  document.addEventListener('rh-installable', paint);
}

export function registerSW() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
