import {
  LOGO, ICONS, esc, api, toast, money, dateLabel, timeLabel, addDays, sudanToday, busy, $, $$,
  renderLogin, currentUser, logout, sheet, confirmSheet, menuButton, orderCardHTML, bindOrderCards, mountPasswordForm, companyName, askReason,
} from './core.js';

const app = document.getElementById('app');
let user;
let pendingCount = 0;
const NAV = [['', 'الرئيسية'], ['wallets', 'المحافظ والأرباح'], ['pricing', 'الأسعار وحساب رحلتي'], ['review', 'الإيصالات'], ['orders', 'كل الحجوزات'], ['companies', 'الشركات'], ['support', 'رسائل الدعم'], ['reviews', 'التقييمات'], ['settings', 'الإعدادات']];
const STATUS = { held: 'في انتظار الدفع', pending_review: 'نراجع الإيصال', confirmed: 'مؤكد', rejected: 'مرفوض', expired: 'انتهت المهلة', cancelled: 'ملغي' };

function shell(active, title, body, actions = '') {
  app.innerHTML = `<div class="mobile-bar">${menuButton()}<b>${esc(title)}</b></div>
    <div class="drawer-backdrop" data-drawer-close></div>
    <div class="shell">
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
    ${d.companiesWithoutPayment ? `<div class="alert warn">${d.companiesWithoutPayment} شركة لم تكتب حساب الاستلام، والحجز مقفول على رحلاتها حتى تكتبه من لوحتها. <a href="#/companies">الشركات</a></div>` : ''}
    ${d.cancelledTripsWithBookings ? `<div class="alert warn">${d.cancelledTripsWithBookings} رحلة ملغية فيها حجوزات مدفوعة تحتاج إرجاع المبلغ. <a href="#/orders?status=confirmed">راجع الحجوزات</a></div>` : ''}
    <div class="grid4">
      <a class="stat ${d.pendingReview ? 'alertish' : ''}" href="#/review" style="text-decoration:none;color:inherit"><span>إيصالات تنتظر المراجعة</span><b>${d.pendingReview}</b></a>
      <div class="stat"><span>حجوزات أُكّدت اليوم</span><b>${d.confirmedToday}</b></div>
      <div class="stat"><span>ركاب مسافرون اليوم</span><b>${d.ticketsToday}</b></div>
      <div class="stat"><span>رحلات اليوم · شركات</span><b>${d.tripsToday} · ${d.companies}</b></div>
      <a class="stat ${d.openSupport ? 'alertish' : ''}" href="#/support" style="text-decoration:none;color:inherit"><span>رسائل دعم مفتوحة</span><b>${d.openSupport}</b></a>
      <a class="stat ${d.pendingTopups ? 'alertish' : ''}" href="#/wallets" style="text-decoration:none;color:inherit"><span>طلبات شحن محافظ</span><b>${d.pendingTopups}</b></a>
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
  shell('review', `إيصالات تنتظر المراجعة (${orders.length})`,
    '<div class="alert info">كل شركة تراجع إيصالات رحلاتها من لوحتها. هنا تراقب، وتقدر تتدخل عند الحاجة.</div>'
    + (orders.length ? orders.map((o) => orderCardHTML(o, { showCompany: true })).join('') : '<div class="card empty">ما في إيصالات تنتظر</div>'),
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
      <input class="input grow" name="q" value="${esc(q.q || '')}" placeholder="رقم العملية، رقم الحجز، رمز الكمساري، الإثبات أو الهاتف" style="min-width:220px">
      <select class="input" name="status" style="width:auto"><option value="">كل الحالات</option>${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${q.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <button class="btn" type="submit">بحث</button>
    </form>
    ${orders.length ? orders.map((o) => orderCardHTML(o, { showCompany: true })).join('') : '<div class="card empty">لا توجد نتائج</div>'}`);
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

// ---------- المحافظ والأرباح ----------
const tsDate = (ms) => new Date(ms + 2 * 3600000).toISOString().slice(0, 10);
async function viewWallets(q) {
  loading('wallets', 'المحافظ والأرباح');
  const [rev, wal, tops] = await Promise.all([
    api('GET', `/api/admin/revenue${q.from ? `?from=${q.from}&to=${q.to || ''}` : ''}`),
    api('GET', '/api/admin/wallets'),
    api('GET', '/api/admin/topups?status=pending'),
  ]);
  const kinds = [['commission', 'عمولة التذاكر'], ['family_fee', 'رسوم احجز لأهلك'], ['subscription', 'الاشتراكات'], ['verification', 'التوثيق'], ['promotion', 'الإبراز (الإعلانات)']];
  shell('wallets', 'المحافظ والأرباح', `
    <form class="row wrap" data-range>
      <label class="field" style="flex-direction:row;align-items:center;gap:6px">من<input class="input" type="date" name="from" value="${rev.from}" style="width:auto"></label>
      <label class="field" style="flex-direction:row;align-items:center;gap:6px">إلى<input class="input" type="date" name="to" value="${rev.to}" style="width:auto"></label>
      <button class="btn soft" type="submit">عرض</button>
    </form>
    <div class="status-grid">
      <div class="stat alertish"><span>صافي أرباح رحلتي</span><b>${money(rev.net)}</b></div>
      ${kinds.map(([k, l]) => `<div class="stat"><span>${l}</span><b>${money(rev.byKind[k]?.total || 0)}</b><span>${rev.byKind[k]?.count || 0} عملية</span></div>`).join('')}
      ${rev.refunds ? `<div class="stat"><span>مُرجع للشركات</span><b class="money-out">${money(rev.refunds)}</b></div>` : ''}
    </div>

    <h2 class="section-title">طلبات شحن تنتظر المراجعة (${tops.topups.length})</h2>
    ${tops.topups.length ? tops.topups.map((t) => `<article class="order-card pending" data-topup="${t.id}">
      <div class="row between wrap"><b>${esc(t.company)}</b><span class="badge sun">قيد المراجعة</span></div>
      <div class="facts"><div class="fact hl"><span>رقم العملية</span><b>${esc(t.paymentRef)}</b></div>
        <div class="fact"><span>المبلغ</span><b>${money(t.amount)}</b></div>
        <div class="fact"><span>التاريخ</span><b>${esc(dateLabel(tsDate(t.at), false))}</b></div></div>
      <div data-img><button class="btn soft block" data-show>عرض صورة الإيصال</button></div>
      <div class="row wrap"><button class="btn grow" data-approve>المبلغ وصل — أضفه للرصيد</button><button class="btn danger" data-reject>رفض</button></div>
    </article>`).join('') : '<div class="card empty">لا توجد طلبات شحن</div>'}

    <h2 class="section-title">محافظ الشركات</h2>
    <div class="table-wrap"><table><thead><tr><th>الشركة</th><th>الرصيد</th><th>الاشتراك</th><th>التوثيق</th><th>الإبراز</th><th>الحجز</th><th></th></tr></thead><tbody>
    ${wal.companies.map((c) => `<tr><td>${companyName(c.name, c.verified)}</td>
      <td><span class="${c.balance < 0 ? 'money-out' : ''}">${money(c.balance)}</span></td>
      <td>${c.subscriptionActive ? `<span class="badge ok">حتى ${esc(dateLabel(tsDate(c.subscriptionUntil), false))}</span>` : '<span class="badge err">منتهي</span>'}</td>
      <td>${c.verified ? `حتى ${esc(dateLabel(tsDate(c.verifiedUntil), false))}` : '—'}</td>
      <td>${c.featured ? `حتى ${esc(dateLabel(tsDate(c.featuredUntil), false))}` : '—'}</td>
      <td>${c.bookable ? '<span class="badge ok">مفتوح</span>' : `<span class="badge sun" title="${esc(c.reasons.join('، '))}">مقفول</span>`}</td>
      <td><div class="row"><button class="btn soft sm" data-tx="${c.id}" data-name="${esc(c.name)}">الحركة</button><button class="btn soft sm" data-adjust="${c.id}" data-name="${esc(c.name)}">تعديل الرصيد</button></div></td></tr>`).join('')}
    </tbody></table></div>`);

  $('[data-range]', app).addEventListener('submit', (e) => { e.preventDefault(); const f = e.currentTarget; location.hash = `#/wallets?from=${f.from.value}&to=${f.to.value}`; });
  $$('[data-topup]', app).forEach((card) => {
    const id = card.dataset.topup;
    $('[data-show]', card).addEventListener('click', async () => {
      const box = $('[data-img]', card); box.innerHTML = '<div class="spinner"></div>';
      try { const blob = await api('GET', `/api/admin/topups/${id}/receipt`, undefined, { blob: true }); box.innerHTML = `<img class="receipt-img" alt="صورة إيصال الشحن" src="${URL.createObjectURL(blob)}">`; }
      catch (e) { box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
    });
    $('[data-approve]', card).addEventListener('click', (e) => guard(async () => {
      busy(e.currentTarget, true);
      await api('POST', `/api/admin/topups/${id}/approve`); toast('أُضيف المبلغ لرصيد الشركة'); route();
    }));
    $('[data-reject]', card).addEventListener('click', () => askReason('سبب رفض طلب الشحن', ['المبلغ لم يصل', 'الإيصال غير واضح', 'رقم العملية غير صحيح'],
      async (reason) => { await api('POST', `/api/admin/topups/${id}/reject`, { reason }); toast('تم الرفض'); route(); }));
  });
  $$('[data-adjust]', app).forEach((b) => b.addEventListener('click', () => {
    const s = sheet(`<h2>تعديل رصيد ${esc(b.dataset.name)}</h2>
      <label class="field">المبلغ (موجب للإضافة، سالب للخصم)<input class="input ltr" name="amount" inputmode="numeric" placeholder="مثال: 500000 أو -20000"></label>
      <label class="field">السبب<input class="input" name="note" maxlength="200" placeholder="مثال: رصيد ترحيبي"></label>
      <div class="alert err" hidden></div><div class="row"><button class="btn grow" data-ok>حفظ</button><button class="btn soft" data-close>رجوع</button></div>`);
    $('[data-ok]', s.el).addEventListener('click', async () => {
      try { await api('POST', `/api/admin/wallets/${b.dataset.adjust}/adjust`, { amount: Number($('[name=amount]', s.el).value), note: $('[name=note]', s.el).value }); s.close(); toast('تم التعديل'); route(); }
      catch (ex) { const e = $('.alert', s.el); e.textContent = ex.message; e.hidden = false; }
    });
  }));
  $$('[data-tx]', app).forEach((b) => b.addEventListener('click', () => guard(async () => {
    const { tx } = await api('GET', `/api/admin/wallets/${b.dataset.tx}/tx`);
    sheet(`<div class="row between"><h2>حركة محفظة ${esc(b.dataset.name)}</h2><button class="icon-btn light" data-close aria-label="إغلاق">${ICONS.close}</button></div>
      ${tx.length ? `<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>النوع</th><th>التفاصيل</th><th>المبلغ</th></tr></thead><tbody>
      ${tx.map((t) => `<tr><td>${esc(dateLabel(tsDate(t.at), false))}</td><td>${esc(t.kindText)}</td><td>${esc(t.note)}</td><td><span class="${t.amount > 0 ? 'money-in' : 'money-out'}">${t.amount > 0 ? '+' : ''}${Number(t.amount).toLocaleString('en-US')}</span></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">لا توجد حركة</div>'}`);
  })));
}

// ---------- الأسعار وحساب رحلتي ----------
async function viewPricing() {
  loading('pricing', 'الأسعار وحساب رحلتي');
  const { pricing: p, account: a, familyFee } = await api('GET', '/api/admin/pricing');
  const num = (k, label, hint = '') => `<label class="field">${label}<input class="input ltr" name="${k}" inputmode="decimal" value="${p[k]}">${hint ? `<span class="muted small">${hint}</span>` : ''}</label>`;
  shell('pricing', 'الأسعار وحساب رحلتي', `
    <form class="stack" data-pricing novalidate style="max-width:760px">
      <div class="card"><h2>حساب رحلتي (تحوّل عليه الشركات لشحن المحافظ)</h2>
        <div class="grid2"><label class="field">اسم البنك<input class="input" name="bank" value="${esc(a.bank)}"></label>
        <label class="field">رقم الحساب<input class="input ltr" name="account" value="${esc(a.account)}"></label></div>
        <label class="field">اسم صاحب الحساب<input class="input" name="holder" value="${esc(a.holder)}"></label>
        <label class="field">ملاحظة للشركات (اختياري)<input class="input" name="note" value="${esc(a.note)}" maxlength="200"></label></div>
      <div class="card"><h2>«احجز لأهلك» وسعر الريال</h2>
        <div class="grid2">${num('family_fee_sar', 'الرسوم لكل تذكرة (ريال)')}${num('sar_rate', 'سعر الريال بالجنيه', 'حدّثه كلما تغير سعر الصرف')}</div>
        <span class="muted small">الرسوم الحالية لكل تذكرة: <b>${money(familyFee)}</b>. العمولة على التذاكر تُضبط لكل شركة من صفحة الشركات (الافتراضي 5%).</span></div>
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
const EMP_NAME = { somaya: 'سمية', omar: 'عمر', samia: 'سامية', yahya: 'يحيى', khalid: 'خالد' };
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
  shell('companies', 'الشركات', companies.length ? `<div class="table-wrap"><table>
    <thead><tr><th>الشركة</th><th>المسؤول</th><th>البصات</th><th>حساب الاستلام</th><th>العمولة</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${companies.map((c) => `<tr><td><b>${esc(c.name)}</b><br><span class="muted small" dir="ltr">${esc(c.phone)}</span></td><td>${esc(c.owner || '')}</td><td>${c.vehicles}</td><td>${c.payReady ? '<span class="badge ok">مضبوط</span>' : '<span class="badge sun">ناقص</span>'}</td>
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
  shell('settlements', 'عمولة رحلتي من الشركات', `
    <div class="alert info">المسافرون يحوّلون على حسابات الشركات، والشركة تدفع لرحلتي العمولة عن كل يوم سفر.</div>
    <form class="row wrap" data-day><label class="field" style="flex-direction:row;align-items:center;gap:8px">يوم السفر<input class="input" type="date" name="day" value="${day}" max="${sudanToday()}" style="width:auto"></label><button class="btn soft" type="submit">عرض</button></form>
    <div class="grid3"><div class="stat"><span>إجمالي المبيعات</span><b>${money(totals.gross)}</b></div>
      <div class="stat"><span>عمولة رحلتي</span><b>${money(totals.commission)}</b></div>
      <div class="stat"><span>صافي الشركات</span><b>${money(totals.net)}</b></div></div>
    <div class="table-wrap"><table><thead><tr><th>الشركة</th><th>تذاكر</th><th>المبيعات</th><th>عمولة رحلتي</th><th>صافي الشركة</th><th></th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td><b>${esc(r.company)}</b></td><td>${r.tickets}</td><td>${money(r.gross)}</td><td>${money(r.commission)} <span class="muted small">(${r.commissionPct}%)</span></td>
      <td><b>${money(r.net)}</b></td><td>${r.paid ? `<span class="badge ok">استلمنا العمولة ${esc(new Date(r.paid.at).toLocaleDateString('ar-u-nu-latn'))}</span>`
        : r.gross ? `<button class="btn sm" data-pay="${r.companyId}" data-net="${r.commission}" data-name="${esc(r.company)}">سجّل استلام العمولة</button>` : '<span class="muted small">لا شيء</span>'}</td></tr>`).join('')}
    </tbody></table></div>`);
  $('[data-day]', app).addEventListener('submit', (e) => { e.preventDefault(); location.hash = `#/settlements?day=${e.currentTarget.day.value}`; });
  $$('[data-pay]', app).forEach((b) => b.addEventListener('click', () => {
    const s = sheet(`<h2>استلام عمولة ${money(b.dataset.net)} من ${esc(b.dataset.name)}</h2>
      <label class="field">ملاحظة (رقم العملية مثلاً)<input class="input" name="note" maxlength="200"></label>
      <div class="alert err" hidden></div><div class="row"><button class="btn grow" data-ok>تم الاستلام</button><button class="btn soft" data-close>رجوع</button></div>`);
    $('[data-ok]', s.el).addEventListener('click', async () => {
      try { await api('POST', '/api/admin/settlements', { companyId: Number(b.dataset.pay), day, note: $('input', s.el).value }); s.close(); toast('تم التسجيل'); route(); }
      catch (ex) { const e = $('.alert', s.el); e.textContent = ex.message; e.hidden = false; }
    });
  }));
}

// ---------- الإعدادات ----------
function viewSettings() {
  shell('settings', 'الإعدادات', `
    <div data-password></div>
    <div class="alert info" style="max-width:640px">حسابات الاستلام تكتبها كل شركة من لوحتها، والمسافر يحوّل لحساب الشركة مباشرة.</div>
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

function route() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  const views = { '': viewHome, reviews: viewReviews, support: () => viewSupport(q), wallets: () => viewWallets(q), pricing: viewPricing, review: viewReview, orders: () => viewOrders(q), companies: viewCompanies, settlements: () => viewSettlements(q), settings: viewSettings };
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
