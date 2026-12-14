import {
  LOGO, ICONS, esc, api, toast, money, dateLabel, timeLabel, addDays, sudanToday, busy, $, $$,
  renderLogin, currentUser, logout, sheet, confirmSheet, mountPasswordForm,
} from './core.js';

const app = document.getElementById('app');
let user;
let pendingCount = 0;
const NAV = [['', 'الرئيسية'], ['review', 'الإيصالات'], ['orders', 'كل الحجوزات'], ['companies', 'الشركات'], ['settlements', 'التسويات'], ['settings', 'الإعدادات']];
const STATUS = { held: 'في انتظار الدفع', pending_review: 'نراجع الإيصال', confirmed: 'مؤكد', rejected: 'مرفوض', expired: 'انتهت المهلة', cancelled: 'ملغي' };
const STATUS_BADGE = { held: 'sun', pending_review: 'sun', confirmed: 'ok', rejected: 'err', expired: 'gray', cancelled: 'err' };

function shell(active, title, body, actions = '') {
  app.innerHTML = `<div class="shell">
    <nav class="side" aria-label="أقسام الإدارة">
      <span class="brand">${LOGO('#FFFFFF', '#BE123C', '#F5B700')}<span>رحلتي · الإدارة</span></span>
      ${NAV.map(([k, l]) => `<a href="#/${k}" ${k === active ? 'aria-current="page"' : ''}>${l}${k === 'review' && pendingCount ? `<span class="count">${pendingCount}</span>` : ''}</a>`).join('')}
      <span class="grow"></span>
      <a href="#" data-logout>${ICONS.logout.replace('<svg', '<svg width="20" height="20"')}خروج</a>
    </nav>
    <section class="content"><header><h1>${esc(title)}</h1><div class="row wrap">${actions}</div></header>${body}</section>
  </div>`;
  $('[data-logout]', app).addEventListener('click', (e) => { e.preventDefault(); logout(); });
}
const loading = (a, t) => shell(a, t, '<div class="spinner" role="status" aria-label="جاري التحميل"></div>');
async function guard(fn) {
  try { await fn(); } catch (e) {
    if (e.status === 401) { location.reload(); return; }
    const c = $('.content', app);
    if (c) c.insertAdjacentHTML('beforeend', `<div class="alert err">${esc(e.message)}</div>`); else toast(e.message, 'err');
  }
}

// ---------- الرئيسية ----------
async function viewHome() {
  loading('', 'الرئيسية');
  const d = await api('GET', '/api/admin/dashboard');
  pendingCount = d.pendingReview;
  shell('', `اليوم · ${dateLabel(d.today)}`, `
    ${!d.paymentConfigured ? '<div class="alert err">رقم الحساب البنكي غير مضبوط، والمسافرون لا يستطيعون الدفع. <a href="#/settings">اضبطه الآن</a></div>' : ''}
    ${d.cancelledTripsWithBookings ? `<div class="alert warn">${d.cancelledTripsWithBookings} رحلة ملغية فيها حجوزات مدفوعة تحتاج إرجاع المبلغ. <a href="#/orders?status=confirmed">راجع الحجوزات</a></div>` : ''}
    <div class="grid4">
      <a class="stat ${d.pendingReview ? 'alertish' : ''}" href="#/review" style="text-decoration:none;color:inherit"><span>إيصالات تنتظر المراجعة</span><b>${d.pendingReview}</b></a>
      <div class="stat"><span>حجوزات أُكّدت اليوم</span><b>${d.confirmedToday}</b></div>
      <div class="stat"><span>ركاب مسافرون اليوم</span><b>${d.ticketsToday}</b></div>
      <div class="stat"><span>رحلات اليوم · شركات</span><b>${d.tripsToday} · ${d.companies}</b></div>
    </div>
    <div class="card"><h2>روابط الأقسام</h2>
      <div class="stack small">
        <span>المسافرون: <b dir="ltr">${esc(location.origin)}/</b></span>
        <span>الشركات: <b dir="ltr">${esc(location.origin)}/company</b></span>
        <span>المشرفون: <b dir="ltr">${esc(location.origin)}/inspector</b></span>
      </div></div>`);
}

// ---------- مراجعة الإيصالات ----------
async function viewReview() {
  loading('review', 'الإيصالات');
  const { orders } = await api('GET', '/api/admin/orders?status=pending_review');
  pendingCount = orders.length;
  shell('review', `إيصالات تنتظر المراجعة (${orders.length})`, orders.length ? orders.map((o) => `
    <article class="card" data-order="${o.id}">
      <div class="row between wrap"><b>${esc(o.from)} ← ${esc(o.to)} · ${esc(o.company)}</b><span class="badge" dir="ltr">${esc(o.ref)}</span></div>
      ${o.tripCancelled ? '<div class="alert err">الرحلة ملغية: ارفض الحجز وأرجع المبلغ</div>' : ''}
      <div class="grid2 small">
        <span>القيام: <b>${esc(dateLabel(o.departAt.slice(0, 10)))} · ${esc(timeLabel(o.departAt))}</b></span>
        <span>المقاعد: <b>${esc(o.seats)}</b></span>
        <span>الركاب: <b>${esc(o.names)}</b></span>
        <span>صاحب الحجز: <b>${esc(o.contactName)}</b> <span dir="ltr">${esc(o.contactPhone)}</span></span>
      </div>
      <div class="row between"><span>المبلغ المطلوب</span><b class="price" style="font-size:20px">${money(o.total)}</b></div>
      <div data-img><button class="btn soft block" data-show>عرض صورة الإيصال</button></div>
      <div class="row"><button class="btn grow" data-confirm ${o.tripCancelled ? 'disabled' : ''}>${ICONS.check.replace('<svg', '<svg width="20" height="20"')}المبلغ وصل — أكّد الحجز</button>
        <button class="btn danger" data-reject>رفض</button></div>
    </article>`).join('') : '<div class="card empty">ما في إيصالات تنتظر. ممتاز!</div>', '<button class="btn soft sm" data-refresh>تحديث</button>');
  $('[data-refresh]', app).addEventListener('click', () => route());
  $$('[data-order]', app).forEach((card) => {
    const id = card.dataset.order;
    const show = async () => {
      const box = $('[data-img]', card);
      box.innerHTML = '<div class="spinner"></div>';
      try {
        const blob = await api('GET', `/api/admin/orders/${id}/receipt`, undefined, { blob: true });
        box.innerHTML = `<img alt="صورة الإيصال" style="max-height:480px;border-radius:10px;display:block;margin:0 auto" src="${URL.createObjectURL(blob)}">`;
      } catch (e) { box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
    };
    $('[data-show]', card).addEventListener('click', show);
    $('[data-confirm]', card).addEventListener('click', (e) => guard(async () => {
      busy(e.currentTarget, true, 'نصدر التذاكر…');
      try { await api('POST', `/api/admin/orders/${id}/confirm`); toast('تم التأكيد وصدرت التذاكر'); card.remove(); pendingCount--; }
      finally { busy(e.currentTarget, false); }
    }));
    $('[data-reject]', card).addEventListener('click', () => askReason('سبب رفض الإيصال', ['المبلغ ناقص', 'الإيصال غير واضح', 'التحويل لم يصل للحساب', 'الإيصال مكرر'], async (reason) => {
      await api('POST', `/api/admin/orders/${id}/reject`, { reason });
      toast('تم الرفض وتحرّر المقعد'); card.remove(); pendingCount--;
    }));
  });
}

function askReason(title, presets, onOk) {
  const s = sheet(`<h2>${esc(title)}</h2>
    <div class="chips" style="flex-wrap:wrap">${presets.map((p) => `<button type="button" class="chip" data-p="${esc(p)}">${esc(p)}</button>`).join('')}</div>
    <label class="field">السبب (يظهر للمسافر)<input class="input" name="reason" maxlength="200"></label>
    <div class="alert err" hidden></div>
    <div class="row"><button class="btn grow danger" data-ok>تأكيد</button><button class="btn soft" data-close>رجوع</button></div>`);
  const input = $('input', s.el);
  $$('[data-p]', s.el).forEach((b) => b.addEventListener('click', () => { input.value = b.dataset.p; }));
  $('[data-ok]', s.el).addEventListener('click', async (e) => {
    const err = $('.alert', s.el); err.hidden = true;
    busy(e.currentTarget, true);
    try { await onOk(input.value); s.close(); } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { busy(e.currentTarget, false); }
  });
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
      <input class="input grow" name="q" value="${esc(q.q || '')}" placeholder="رقم الحجز أو رمز الكمساري أو رقم الهاتف" style="min-width:220px">
      <select class="input" name="status" style="width:auto"><option value="">كل الحالات</option>${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${q.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <button class="btn" type="submit">بحث</button>
    </form>
    ${orders.length ? `<div class="table-wrap"><table><thead><tr><th>الحجز</th><th>الرحلة</th><th>القيام</th><th>الركاب</th><th>المبلغ</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${orders.map((o) => `<tr><td dir="ltr"><b>${esc(o.ref)}</b></td><td>${esc(o.from)} ← ${esc(o.to)}<br><span class="muted small">${esc(o.company)}</span></td>
      <td>${esc(dateLabel(o.departAt.slice(0, 10), false))} ${esc(timeLabel(o.departAt))}${o.tripCancelled ? ' <span class="badge err">الرحلة ملغية</span>' : ''}</td>
      <td>${esc(o.names)}<br><span class="muted small">مقعد ${esc(o.seats)} · <span dir="ltr">${esc(o.contactPhone)}</span></span></td>
      <td>${money(o.total)}</td><td><span class="badge ${STATUS_BADGE[o.status]}">${esc(o.statusText)}</span></td>
      <td>${o.status === 'confirmed' ? `<button class="btn danger sm" data-cancel="${o.id}">إلغاء وإرجاع</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">لا توجد نتائج</div>'}`);
  $('[data-filter]', app).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const p = new URLSearchParams();
    if (f.q.value.trim()) p.set('q', f.q.value.trim());
    if (f.status.value) p.set('status', f.status.value);
    location.hash = `#/orders?${p}`;
  });
  $$('[data-cancel]', app).forEach((b) => b.addEventListener('click', () => askReason('سبب إلغاء الحجز (أرجع المبلغ للمسافر)', ['ألغت الشركة الرحلة', 'طلب المسافر'], async (reason) => {
    await api('POST', `/api/admin/orders/${b.dataset.cancel}/cancel`, { reason });
    toast('تم الإلغاء. لا تنسَ إرجاع المبلغ'); route();
  })));
}

// ---------- الشركات ----------
async function viewCompanies() {
  loading('companies', 'الشركات');
  const { companies } = await api('GET', '/api/admin/companies');
  shell('companies', 'الشركات', companies.length ? `<div class="table-wrap"><table>
    <thead><tr><th>الشركة</th><th>المسؤول</th><th>البصات</th><th>العمولة</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${companies.map((c) => `<tr><td><b>${esc(c.name)}</b><br><span class="muted small" dir="ltr">${esc(c.phone)}</span></td><td>${esc(c.owner || '')}</td><td>${c.vehicles}</td>
      <td>${c.commissionPct}%</td><td>${c.active ? '<span class="badge ok">نشطة</span>' : '<span class="badge gray">موقوفة</span>'}</td>
      <td><div class="row"><button class="btn soft sm" data-pct="${c.id}" data-v="${c.commissionPct}">العمولة</button>
      <button class="btn ${c.active ? 'danger' : 'soft'} sm" data-toggle="${c.id}" data-on="${c.active ? 0 : 1}">${c.active ? 'إيقاف' : 'تفعيل'}</button></div></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">ما في شركات بعد. أضف أول شركة.</div>', '<button class="btn sm" data-new>+ شركة جديدة</button>');
  $('[data-new]', app).addEventListener('click', newCompany);
  $$('[data-toggle]', app).forEach((b) => b.addEventListener('click', () => guard(async () => {
    const on = b.dataset.on === '1';
    if (!on && !(await confirmSheet('إيقاف الشركة؟ تختفي رحلاتها من البحث ولا يستطيع موظفوها الدخول.', 'إيقاف', true))) return;
    await api('PATCH', `/api/admin/companies/${b.dataset.toggle}`, { active: on }); route();
  })));
  $$('[data-pct]', app).forEach((b) => b.addEventListener('click', () => {
    const s = sheet(`<h2>نسبة عمولة رحلتي</h2><label class="field">النسبة %<input class="input ltr" name="pct" inputmode="decimal" value="${esc(b.dataset.v)}"></label>
      <div class="alert err" hidden></div><div class="row"><button class="btn grow" data-ok>حفظ</button><button class="btn soft" data-close>رجوع</button></div>`);
    $('[data-ok]', s.el).addEventListener('click', async () => {
      try { await api('PATCH', `/api/admin/companies/${b.dataset.pct}`, { commissionPct: Number($('input', s.el).value) }); s.close(); route(); }
      catch (ex) { const e = $('.alert', s.el); e.textContent = ex.message; e.hidden = false; }
    });
  }));
}

function newCompany() {
  const s = sheet(`<div class="row between"><h2>شركة جديدة</h2><button class="icon-btn light" data-close aria-label="إغلاق">${ICONS.close}</button></div>
    <form class="stack" novalidate>
      <label class="field">اسم الشركة<input class="input" name="name" required></label>
      <div class="grid2"><label class="field">هاتف الشركة<input class="input ltr" name="phone" type="tel" required></label>
      <label class="field">عمولة رحلتي %<input class="input ltr" name="pct" inputmode="decimal" value="5" required></label></div>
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
        name: f.name.value, phone: f.phone.value, commissionPct: Number(f.pct.value),
        ownerName: f.ownerName.value, ownerPhone: f.ownerPhone.value, ownerPassword: f.ownerPassword.value,
      });
      s.close(); toast('تم إنشاء الشركة. أرسل للمسؤول رابط /company مع رقمه وكلمة المرور'); route();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { busy(btn, false); }
  });
}

// ---------- التسويات ----------
async function viewSettlements(q) {
  loading('settlements', 'التسويات');
  const day = q.day || addDays(sudanToday(), -1);
  const { rows } = await api('GET', `/api/admin/settlements?day=${day}`);
  const totals = rows.reduce((a, r) => ({ gross: a.gross + r.gross, commission: a.commission + r.commission, net: a.net + r.net }), { gross: 0, commission: 0, net: 0 });
  shell('settlements', 'تسوية المبالغ مع الشركات', `
    <form class="row wrap" data-day><label class="field" style="flex-direction:row;align-items:center;gap:8px">يوم السفر<input class="input" type="date" name="day" value="${day}" max="${sudanToday()}" style="width:auto"></label><button class="btn soft" type="submit">عرض</button></form>
    <div class="grid3"><div class="stat"><span>إجمالي المبيعات</span><b>${money(totals.gross)}</b></div>
      <div class="stat"><span>عمولة رحلتي</span><b>${money(totals.commission)}</b></div>
      <div class="stat"><span>المستحق للشركات</span><b>${money(totals.net)}</b></div></div>
    <div class="table-wrap"><table><thead><tr><th>الشركة</th><th>تذاكر</th><th>المبيعات</th><th>العمولة</th><th>الصافي للشركة</th><th></th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td><b>${esc(r.company)}</b></td><td>${r.tickets}</td><td>${money(r.gross)}</td><td>${money(r.commission)} <span class="muted small">(${r.commissionPct}%)</span></td>
      <td><b>${money(r.net)}</b></td><td>${r.paid ? `<span class="badge ok">حُوّل ${esc(new Date(r.paid.at).toLocaleDateString('ar-u-nu-latn'))}</span>`
        : r.gross ? `<button class="btn sm" data-pay="${r.companyId}" data-net="${r.net}" data-name="${esc(r.company)}">سجّل التحويل</button>` : '<span class="muted small">لا شيء</span>'}</td></tr>`).join('')}
    </tbody></table></div>`);
  $('[data-day]', app).addEventListener('submit', (e) => { e.preventDefault(); location.hash = `#/settlements?day=${e.currentTarget.day.value}`; });
  $$('[data-pay]', app).forEach((b) => b.addEventListener('click', () => {
    const s = sheet(`<h2>تسجيل تحويل ${money(b.dataset.net)} إلى ${esc(b.dataset.name)}</h2>
      <label class="field">ملاحظة (رقم العملية مثلاً)<input class="input" name="note" maxlength="200"></label>
      <div class="alert err" hidden></div><div class="row"><button class="btn grow" data-ok>تم التحويل</button><button class="btn soft" data-close>رجوع</button></div>`);
    $('[data-ok]', s.el).addEventListener('click', async () => {
      try { await api('POST', '/api/admin/settlements', { companyId: Number(b.dataset.pay), day, note: $('input', s.el).value }); s.close(); toast('تم التسجيل'); route(); }
      catch (ex) { const e = $('.alert', s.el); e.textContent = ex.message; e.hidden = false; }
    });
  }));
}

// ---------- الإعدادات ----------
async function viewSettings() {
  loading('settings', 'الإعدادات');
  const p = await api('GET', '/api/admin/settings');
  shell('settings', 'الإعدادات', `
    <div data-password></div>
    <form class="card" style="max-width:640px" data-pay novalidate>
      <h2>الحساب الذي يحوّل عليه المسافرون</h2>
      <div class="grid2"><label class="field">اسم البنك<input class="input" name="bank" value="${esc(p.bank)}" required></label>
      <label class="field">رقم الحساب<input class="input ltr" name="account" value="${esc(p.account)}" required></label></div>
      <label class="field">اسم صاحب الحساب<input class="input" name="holder" value="${esc(p.holder)}" required></label>
      <label class="field">ملاحظة للمسافر (اختياري)<input class="input" name="note" value="${esc(p.note)}" maxlength="200" placeholder="اكتب رقم الحجز في خانة التعليق"></label>
      <div class="alert err" hidden></div>
      <button class="btn" type="submit">حفظ</button>
    </form>
    <form class="card" style="max-width:640px" data-city novalidate>
      <h2>إضافة مدينة</h2>
      <div class="row"><input class="input grow" name="name" placeholder="اسم المدينة" maxlength="40" required><button class="btn" type="submit">إضافة</button></div>
      <div class="alert err" hidden></div>
    </form>`);
  mountPasswordForm($('[data-password]', app));
  const pf = $('[data-pay]', app);
  pf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.alert', pf); err.hidden = true;
    try { await api('PUT', '/api/admin/settings', { bank: pf.bank.value, account: pf.account.value, holder: pf.holder.value, note: pf.note.value }); toast('تم الحفظ'); }
    catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });
  const cf = $('[data-city]', app);
  cf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('.alert', cf); err.hidden = true;
    try { await api('POST', '/api/admin/cities', { name: cf.name.value }); toast('تمت إضافة المدينة'); cf.reset(); }
    catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });
}

function route() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  const views = { '': viewHome, review: viewReview, orders: () => viewOrders(q), companies: viewCompanies, settlements: () => viewSettlements(q), settings: viewSettings };
  guard(views[path] || viewHome);
}

(async () => {
  user = await currentUser();
  if (!user || user.role !== 'admin') {
    app.className = 'app';
    renderLogin(app, { role: 'admin', title: 'دخول الإدارة', allowEmail: true, logo: LOGO('#BE123C', '#FFFFFF', '#F5B700'), onSuccess: () => location.reload() });
    return;
  }
  window.addEventListener('hashchange', route);
  route();
})();
