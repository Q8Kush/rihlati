import {
  LOGO, ICONS, esc, api, toast, money, dateLabel, timeLabel, addDays, sudanToday, sudanNowDT, busy, $, $$,
  renderLogin, currentUser, logout, sheet, confirmSheet, mountPasswordForm,
  menuButton, orderCardHTML, bindOrderCards, mountPaymentForm, companyName, mountChat,
} from './core.js';

const app = document.getElementById('app');
let user;
let cities = [];
let pendingCount = 0;
let payReady = true;
let bookStatus = null;

const NAV = [
  ['orders', 'الحجوزات والإيصالات'], ['', 'الرحلات'], ['new', 'رحلة جديدة'], ['vehicles', 'البصات'], ['prices', 'الأسعار المؤقتة'],
  ['wallet', 'المحفظة والاشتراك'], ['inspectors', 'المشرفون'], ['account', 'حساب الاستلام وكلمة المرور'], ['help', 'الدعم — خالد'],
];

function shell(active, title, body, actions = '') {
  app.innerHTML = `<div class="mobile-bar">${menuButton()}<b>${esc(title)}</b>${pendingCount ? `<a class="badge sun" href="#/orders?status=pending_review">${pendingCount} إيصال</a>` : ''}</div>
    <div class="drawer-backdrop" data-drawer-close></div>
    <div class="shell">
    <nav class="side" aria-label="أقسام لوحة الشركة">
      <span class="brand">${LOGO('#FFFFFF', '#0B3B66', '#F5B700')}<span>${companyName(user.company || 'رحلتي', bookStatus && bookStatus.verified)}</span></span>
      ${NAV.map(([k, l]) => `<a href="#/${k}" ${k === active ? 'aria-current="page"' : ''}>${l}${k === 'orders' && pendingCount ? `<span class="count">${pendingCount}</span>` : ''}</a>`).join('')}
      <span class="grow"></span>
      <a href="#" data-logout>${ICONS.logout.replace('<svg', '<svg width="20" height="20"')}خروج</a>
    </nav>
    <section class="content"><header><h1>${esc(title)}</h1><div class="row wrap">${actions}</div></header>
      ${bookStatus && !bookStatus.bookable && active !== 'wallet' ? `<div class="alert warn">الحجز مقفول على رحلاتك: ${esc(bookStatus.reasons.join('، '))}. <a href="#/${!payReady ? 'account' : 'wallet'}">عالج الآن</a></div>` : ''}
      ${body}</section>
  </div>`;
  $('[data-logout]', app).addEventListener('click', (e) => { e.preventDefault(); logout(); });
}
const loading = (a, t) => shell(a, t, '<div class="spinner" role="status" aria-label="جاري التحميل"></div>');
const cityOptions = (sel) => cities.map((c) => `<option value="${c.id}" ${c.id === Number(sel) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');

async function guard(fn) {
  try { await fn(); } catch (e) {
    if (e.status === 401) { location.reload(); return; }
    const c = $('.content', app);
    if (c) c.insertAdjacentHTML('beforeend', `<div class="alert err">${esc(e.message)}</div>`);
    else toast(e.message, 'err');
  }
}

// ---------- الرحلات ----------
async function viewTrips(q) {
  loading('', 'الرحلات');
  const from = q.from || sudanToday();
  const to = addDays(from, 6);
  const [sum, list] = await Promise.all([api('GET', `/api/company/summary?day=${sudanToday()}`), api('GET', `/api/company/trips?from=${from}&to=${to}`)]);
  const byDay = new Map();
  for (const t of list.trips) { const d = t.departAt.slice(0, 10); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(t); }
  shell('', 'الرحلات', `
    <div class="grid4">
      <div class="stat"><span>رحلات اليوم</span><b>${sum.trips}</b></div>
      <div class="stat"><span>مقاعد مباعة اليوم</span><b>${sum.sold}</b></div>
      <div class="stat"><span>نسبة الامتلاء</span><b>${sum.fill}%</b></div>
      <div class="stat"><span>مبيعات اليوم</span><b>${money(sum.gross)}</b></div>
    </div>
    <div class="row between wrap">
      <div class="row"><a class="btn soft sm" href="#/?from=${addDays(from, -7)}" >الأسبوع السابق</a>
      <b>${esc(dateLabel(from, false))} — ${esc(dateLabel(to, false))}</b>
      <a class="btn soft sm" href="#/?from=${addDays(from, 7)}" >الأسبوع التالي</a></div>
      <a class="btn sm" href="#/new">+ رحلة جديدة</a>
    </div>
    ${list.trips.length ? [...byDay].map(([d, trips]) => `
      <h2 class="section-title">${esc(dateLabel(d))}</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>الخط</th><th>القيام</th><th>البص</th><th>السعر</th><th>المؤكد</th><th>صعد</th><th></th></tr></thead>
        <tbody>${trips.map((t) => `<tr>
          <td><b>${esc(t.from)} ← ${esc(t.to)}</b>${t.status === 'cancelled' ? ' <span class="badge err">ملغية</span>' : ''}</td>
          <td>${esc(timeLabel(t.departAt))}</td>
          <td>${esc(t.vehicle)}</td>
          <td>${money(t.price)}${t.surcharge ? ` <span class="badge sun">${t.surcharge > 0 ? '+' : ''}${t.surcharge}%</span>` : ''}</td>
          <td><div class="row"><div class="bar grow"><span style="width:${Math.round((t.confirmed / t.seatCount) * 100)}%"></span></div>${t.confirmed}/${t.seatCount}</div>${t.pending ? `<span class="muted small">+${t.pending} قيد الدفع</span>` : ''}</td>
          <td>${t.boarded}</td>
          <td><div class="row"><a class="btn soft sm" href="#/orders?trip=${t.id}">الحجوزات</a><button class="btn soft sm" data-pax="${t.id}">الركاب</button>
            ${t.status === 'scheduled' && t.departAt > sudanNowDT() ? `<button class="btn danger sm" data-cancel="${t.id}">إلغاء</button>` : ''}</div></td>
        </tr>`).join('')}</tbody></table></div>`).join('') : '<div class="card empty">ما في رحلات في هذا الأسبوع. أضف رحلة جديدة.</div>'}
  `);
  $$('[data-pax]', app).forEach((b) => b.addEventListener('click', () => guard(() => showPassengers(Number(b.dataset.pax)))));
  $$('[data-cancel]', app).forEach((b) => b.addEventListener('click', () => guard(async () => {
    if (!(await confirmSheet('إلغاء الرحلة؟ الحجوزات غير المدفوعة تُلغى، والمدفوعة تُرجعها إدارة رحلتي للركاب.', 'نعم، ألغِ الرحلة', true))) return;
    await api('POST', `/api/company/trips/${b.dataset.cancel}/cancel`);
    toast('تم إلغاء الرحلة');
    route();
  })));
}

async function showPassengers(id) {
  const { passengers } = await api('GET', `/api/company/trips/${id}/passengers`);
  sheet(`<div class="row between"><h2>ركاب الرحلة (${passengers.length})</h2><button class="icon-btn light" data-close aria-label="إغلاق">${ICONS.close}</button></div>
    ${passengers.length ? `<div class="table-wrap"><table><thead><tr><th>مقعد</th><th>الاسم</th><th>الهاتف</th><th>الإثبات</th><th>الحالة</th></tr></thead><tbody>
    ${passengers.map((p) => `<tr><td><b>${p.seatNo}</b></td><td>${esc(p.name)}</td><td dir="ltr">${esc(p.phone)}</td><td>${esc(p.idType)}<br><span dir="ltr">${esc(p.idNumber)}</span></td>
      <td>${p.boarded ? '<span class="badge ok">صعد</span>' : `<span class="badge ${p.status === 'confirmed' ? '' : 'sun'}">${esc(p.statusText)}</span>`}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">ما في حجوزات بعد</div>'}`);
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
    <form class="row" data-search><input class="input grow" name="q" value="${esc(q.q || '')}" placeholder="رقم العملية، رقم الحجز، رمز الكمساري، الإثبات أو الهاتف"><button class="btn" type="submit">بحث</button></form>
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
    ${!st.bookable ? `<div class="alert warn">الحجز مقفول على رحلاتك: ${esc(st.reasons.join('، '))}</div>` : '<div class="alert ok">الحجز مفتوح على رحلاتك</div>'}
    <div class="status-grid">
      <div class="stat"><span>رصيد المحفظة</span><b class="${st.balance < 0 ? 'money-out' : ''}">${money(st.balance)}</b></div>
      <div class="stat"><span>الاشتراك الشهري</span><b>${st.subscriptionActive ? 'ساري' : 'منتهي'}</b><span>${st.subscriptionRequired ? (st.subscriptionUntil ? 'حتى ' + esc(dateLabel(until(st.subscriptionUntil), false)) : '') : 'غير مطلوب حالياً'}</span></div>
      <div class="stat"><span>التوثيق</span><b>${st.verified ? companyName('موثّقة', true) : 'غير موثّقة'}</b><span>${st.verified ? 'حتى ' + esc(dateLabel(until(st.verifiedUntil), false)) : ''}</span></div>
      <div class="stat"><span>الإبراز أعلى القائمة</span><b>${st.featured ? 'مفعّل' : 'غير مفعّل'}</b><span>${st.featured ? 'حتى ' + esc(dateLabel(until(st.featuredUntil), false)) : ''}</span></div>
    </div>

    <div class="card">
      <h2>كيف تعمل المحفظة؟</h2>
      <span class="muted">عند تأكيد كل حجز يُخصم تلقائياً من رصيدك: عمولة رحلتي على التذاكر، و${money(w.familyFee)} عن كل تذكرة «احجز لأهلك» (يدفعها المسافر ضمن المبلغ). والاشتراك والتوثيق والإبراز تشتريها من الرصيد. إذا صار الرصيد بالسالب يتوقف الحجز على رحلاتك حتى تشحن.</span>
    </div>

    <form class="card" data-topup novalidate>
      <h2>اشحن المحفظة</h2>
      ${w.account.account ? `<div class="copy-box" style="background:var(--primary-soft);border-radius:10px;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;gap:8px">
        <div><span class="muted small">حوّل لحساب رحلتي · ${esc(w.account.bank)}</span><b style="display:block;direction:ltr;text-align:right;font-size:16px">${esc(w.account.account)}</b><span class="muted small">${esc(w.account.holder)}</span></div></div>`
        : '<div class="alert err">حساب رحلتي للشحن غير مضبوط بعد، تواصل مع الإدارة</div>'}
      <div class="grid2">
        <label class="field">المبلغ المحوّل (جنيه)<input class="input ltr" name="amount" inputmode="numeric" placeholder="أقل مبلغ ${w.minTopup.toLocaleString('en-US')}" required></label>
        <label class="field">رقم العملية<input class="input ltr" name="txn" autocomplete="off" autocapitalize="characters" required></label>
      </div>
      <label class="field">صورة الإيصال<input class="input" type="file" name="receipt" accept="image/*" required style="padding-top:10px"></label>
      <div class="alert err" hidden></div>
      <button class="btn" type="submit">أرسل طلب الشحن</button>
      <span class="muted small">تراجع الإدارة الطلب، وبعد الموافقة يُضاف المبلغ لرصيدك.</span>
    </form>

    <h2 class="section-title">الاشتراك الشهري</h2>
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
async function viewNew() {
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
        <label class="field">من<select class="input" name="from">${cityOptions(cities.find((c) => c.name === 'الخرطوم')?.id)}</select></label>
        <label class="field">إلى<select class="input" name="to">${cityOptions(cities.find((c) => c.name === 'بورتسودان')?.id)}</select></label>
      </div>
      <div class="grid2">
        <label class="field">تاريخ القيام<input class="input" type="date" name="date" min="${sudanToday()}" max="${addDays(sudanToday(), 90)}" value="${tomorrow}" required></label>
        <label class="field">وقت القيام<input class="input" type="time" name="time" value="06:00" required></label>
      </div>
      <div class="grid2">
        <label class="field">البص<select class="input" name="vehicle">${active.map((v) => `<option value="${v.id}">${esc(v.label)} · ${v.seatCount} مقعد</option>`).join('')}</select></label>
        <label class="field">سعر التذكرة (جنيه)<input class="input ltr" name="price" inputmode="numeric" placeholder="مثال: 175000" required></label>
      </div>
      <label class="field">محطة القيام<input class="input" name="station" placeholder="مثال: الميناء البري" maxlength="80"></label>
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
        departAt: `${form.date.value}T${form.time.value}`, basePrice: price, station: form.station.value, repeatDays: Number(form.repeat.value),
      });
      toast(r.skipped.length ? `حُفظت ${r.created.length} رحلة، وتُركت ${r.skipped.length} أيام لأن البص مشغول` : `تم حفظ ${r.created.length === 1 ? 'الرحلة' : r.created.length + ' رحلات'}`);
      location.hash = `#/?from=${form.date.value}`;
    } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { busy(btn, false); }
  });
}

// ---------- البصات ----------
async function viewVehicles() {
  loading('vehicles', 'البصات');
  const { vehicles } = await api('GET', '/api/company/vehicles');
  shell('vehicles', 'البصات والقطارات', `
    <form class="card" style="max-width:640px" novalidate>
      <h2>إضافة بص</h2>
      <div class="grid3">
        <label class="field">النوع<select class="input" name="kind"><option value="bus">بص</option><option value="train">قطار</option></select></label>
        <label class="field">الرقم أو الاسم<input class="input" name="label" maxlength="40" placeholder="بص 12" required></label>
        <label class="field">عدد المقاعد<input class="input ltr" name="seats" inputmode="numeric" value="49" required></label>
      </div>
      <div class="alert err" hidden></div>
      <button class="btn" type="submit">إضافة</button>
    </form>
    ${vehicles.length ? `<div class="table-wrap"><table><thead><tr><th>البص</th><th>النوع</th><th>المقاعد</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${vehicles.map((v) => `<tr><td><b>${esc(v.label)}</b></td><td>${v.kind === 'train' ? 'قطار' : 'بص'}</td><td>${v.seatCount}</td>
        <td>${v.active ? '<span class="badge ok">شغال</span>' : '<span class="badge gray">موقوف</span>'}</td>
        <td><button class="btn soft sm" data-toggle="${v.id}" data-on="${v.active ? 0 : 1}">${v.active ? 'إيقاف' : 'تشغيل'}</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">ما في بصات بعد</div>'}`);
  const form = $('form', app);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.alert', form); err.hidden = true;
    try {
      await api('POST', '/api/company/vehicles', { kind: form.kind.value, label: form.label.value, seatCount: Number(form.seats.value) });
      toast('تمت الإضافة'); route();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });
  $$('[data-toggle]', app).forEach((b) => b.addEventListener('click', () => guard(async () => {
    await api('PATCH', `/api/company/vehicles/${b.dataset.toggle}`, { active: b.dataset.on === '1' });
    route();
  })));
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
  shell('inspectors', 'المشرفون (الكماسرة)', `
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

// ---------- المستحقات ----------
async function viewPayments() {
  loading('payments', 'المستحقات');
  const { settlements } = await api('GET', '/api/company/settlements');
  shell('payments', 'عمولة رحلتي المدفوعة', settlements.length ? `<div class="table-wrap"><table>
    <thead><tr><th>يوم السفر</th><th>المبيعات</th><th>عمولة رحلتي</th><th>صافي مبيعاتكم</th><th>تاريخ الدفع</th><th>ملاحظة</th></tr></thead><tbody>
    ${settlements.map((s) => `<tr><td>${esc(dateLabel(s.day))}</td><td>${money(s.gross)}</td><td>${money(s.commission)}</td><td><b>${money(s.net)}</b></td>
      <td>${esc(new Date(s.paidAt).toLocaleDateString('ar-u-nu-latn'))}</td><td>${esc(s.note)}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">ما في دفعات عمولة مسجلة بعد</div>');
}

function viewAccount() {
  shell('account', 'حساب الاستلام وكلمة المرور', '<div data-payment></div><div data-password></div>');
  mountPaymentForm($('[data-payment]', app));
  mountPasswordForm($('[data-password]', app));
}

// ---------- التوجيه ----------
function route() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  const views = { '': () => viewTrips(q), orders: () => viewOrders(q), wallet: viewWallet, help: viewHelp, new: viewNew, vehicles: viewVehicles, prices: viewPrices, inspectors: viewInspectors, payments: viewPayments, account: viewAccount };
  guard(views[path] || views['']);
}

(async () => {
  user = await currentUser();
  if (!user || user.role !== 'company') {
    app.className = 'app';
    renderLogin(app, { role: 'company', title: 'لوحة الشركة', logo: LOGO('#0B3B66', '#FFFFFF', '#F5B700'), onSuccess: () => location.reload() });
    return;
  }
  const [c, pay, pend, wal] = await Promise.all([api('GET', '/api/cities'), api('GET', '/api/company/payment'),
    api('GET', '/api/company/orders?status=pending_review'), api('GET', '/api/company/wallet')]);
  cities = c.cities;
  payReady = Boolean(pay.account);
  pendingCount = pend.pending;
  bookStatus = wal.status;
  document.addEventListener('rh-payment-saved', async () => { payReady = true; try { bookStatus = (await api('GET', '/api/company/wallet')).status; } catch { /* */ } });
  window.addEventListener('hashchange', route);
  route();
})();
