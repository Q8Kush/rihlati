import {
  LOGO, ICONS, esc, api, vehicleName, mountInstall, tabbarHTML, TICONS, canOfferInstall, toast, confirmSheet, busy, dateLabel, timeLabel, clockLabel, sudanNowDT, $, $$, renderLogin, logout, sheet, registerSW,
} from './core.js';

const app = document.getElementById('app');
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_RE = new RegExp(`^[${LETTERS}][0-9]{4}$`);
let user = null;
let syncTimer = null;

// ---------- التخزين المحلي (يعمل بدون إنترنت) ----------
const ls = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast('ذاكرة الموبايل ممتلئة', 'err'); } },
  del(k) { localStorage.removeItem(k); },
};
const mKey = (id) => `rh_ins_m_${id}`;
const queue = {
  all() { return ls.get('rh_ins_queue', []); },
  push(item) { const q = queue.all(); q.push(item); ls.set('rh_ins_queue', q); },
  remove(ids) { ls.set('rh_ins_queue', queue.all().filter((x) => !ids.has(`${x.tripId}:${x.ticketId}`))); },
};

function normalizeCode(v) {
  const s = String(v || '').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[\s-]/g, '').toUpperCase();
  return CODE_RE.test(s) ? s : null;
}

// ---------- المزامنة ----------
async function sync() {
  const q = queue.all();
  if (!q.length || !navigator.onLine) { paintNet(); return; }
  const byTrip = new Map();
  for (const it of q) { if (!byTrip.has(it.tripId)) byTrip.set(it.tripId, []); byTrip.get(it.tripId).push(it); }
  for (const [tripId, items] of byTrip) {
    try {
      const { results } = await api('POST', '/api/inspector/board', { tripId, items: items.map((i) => ({ ticketId: i.ticketId, at: i.at })) });
      queue.remove(new Set(items.map((i) => `${tripId}:${i.ticketId}`)));
      const m = ls.get(mKey(tripId), null);
      if (m) {
        for (const r of results) {
          if (!r.ok && r.reason === 'already') {
            const k = m.tickets.find((t) => t.id === r.ticketId);
            if (k) { k.boardedAt = r.boardedAt; k.conflict = true; }
          }
        }
        ls.set(mKey(tripId), m);
      }
    } catch (e) {
      if (e.status === 401) { ls.del('rh_ins_user'); location.reload(); return; }
      break; // بدون اتصال: نحاول لاحقاً
    }
  }
  paintNet();
}

function paintNet() {
  const bar = $('.netbar');
  if (!bar) return;
  const pending = queue.all().length;
  bar.innerHTML = `<span class="${navigator.onLine ? 'on' : 'off'}">${navigator.onLine ? '● متصل' : '● بدون إنترنت — التحقق شغال عادي'}</span>
    <span>${pending ? `${pending} صعود في انتظار الإرسال` : 'كل شيء متزامن ✓'}</span>`;
}

// ---------- التنبيهات: ركاب دافعين ما صعدوا بعد تحرك البص ----------
let serverAlerts = { company: [], departed: [] };
const notified = new Set(ls.get('rh_ins_notified', []));

// حساب محلي من قائمة الركاب المحفوظة — يشتغل حتى بدون إنترنت
function localMissing() {
  const now = sudanNowDT();
  const out = [];
  for (const t of ls.get('rh_ins_trips', [])) {
    if (t.departAt > now) continue;
    const m = ls.get(mKey(t.id), null);
    if (!m || m.trip.status === 'cancelled') continue;
    const seats = m.tickets.filter((k) => !k.boardedAt).map((k) => k.seat).sort((a, b) => a - b);
    if (seats.length) out.push({ tripId: t.id, from: t.from, to: t.to, departAt: t.departAt, seats });
  }
  return out;
}

function currentAlerts() {
  // المحلي أدق للمقاعد (يشمل الصعود اللي لسه ما اترسل)، والخادم يغطي الرحلات اللي ما حمّلتها
  const local = localMissing();
  const ids = new Set(local.map((a) => a.tripId));
  const departed = local.concat(serverAlerts.departed.filter((a) => !ids.has(a.tripId)).map((a) => {
    const m = ls.get(mKey(a.tripId), null);
    if (!m) return a;
    const seats = a.seats.filter((n) => !m.tickets.some((k) => k.seat === n && k.boardedAt));
    return { ...a, seats };
  })).filter((a) => a.seats.length);
  return { departed, company: serverAlerts.company };
}

function paintAlerts() {
  const box = $('[data-alerts]');
  if (!box) return;
  const { departed: all, company } = currentAlerts();
  const departed = all.filter((a) => !company.some((c) => c.tripId === a.tripId)); // تنبيه الإدارة يغني عن التلقائي لنفس الرحلة
  box.innerHTML = company.map((a) => `<div class="alert-bar" role="alert"><span aria-hidden="true">📣</span>
      <span class="grow"><b>تنبيه من الإدارة${a.byName ? ` (${esc(a.byName)})` : ''}:</b> رحلة ${esc(a.fromCity)} ← ${esc(a.toCity)} — المقاعد <b>${a.seats.join('، ')}</b> ما صعدوا.${a.message ? `<br>${esc(a.message)}` : ''}</span>
      <a class="btn sm" href="#/trip/${a.tripId}">افتح الرحلة</a><button class="btn soft sm" data-ack="${a.id}">استلمت ✓</button></div>`).join('')
    + departed.map((a) => `<div class="alert-bar" role="alert"><span aria-hidden="true">⚠️</span>
      <span class="grow">رحلة <b>${esc(a.from)} ← ${esc(a.to)}</b> (${esc(timeLabel(a.departAt))}) اتحركت، و${a.seats.length === 1 ? 'المقعد' : 'المقاعد'} <b>${a.seats.join('، ')}</b> ${a.seats.length === 1 ? 'راكبه دافع وما صعد' : 'ركابها دافعين وما صعدوا'}. اتأكد منهم واتصل بالإدارة.</span>
      ${location.hash === `#/trip/${a.tripId}` ? '' : `<a class="btn sm" href="#/trip/${a.tripId}">افتح الرحلة</a>`}</div>`).join('');
  $$('[data-ack]', box).forEach((b) => b.addEventListener('click', async () => {
    try { await api('POST', `/api/inspector/alerts/${b.dataset.ack}/ack`); serverAlerts.company = serverAlerts.company.filter((x) => x.id !== Number(b.dataset.ack)); paintAlerts(); toast('تم — الإدارة عرفت إنك استلمت'); } catch (e) { toast(e.message, 'err'); }
  }));
  // صوت/اهتزاز/إشعار مرة واحدة لكل تنبيه جديد
  const fresh = [...company.map((a) => ['c' + a.id, `تنبيه من الإدارة: المقاعد ${a.seats.join('، ')} ما صعدوا`]),
    ...departed.map((a) => [`d${a.tripId}:${a.seats.join(',')}`, `رحلة ${a.from} ← ${a.to} اتحركت والمقاعد ${a.seats.join('، ')} ما صعدوا`])].filter(([k]) => !notified.has(k));
  if (fresh.length) {
    fresh.forEach(([k]) => notified.add(k));
    ls.set('rh_ins_notified', [...notified].slice(-200));
    try { navigator.vibrate && navigator.vibrate([300, 150, 300, 150, 300]); } catch { /* */ }
    try { if ('Notification' in window && Notification.permission === 'granted') new Notification('زول سيوبر — ركاب ما صعدوا', { body: fresh[0][1], tag: fresh[0][0], icon: '/icons/icon-192.png' }); } catch { /* */ }
    toast('⚠️ ' + fresh[0][1], 'err');
  }
}

async function pollAlerts() {
  if (navigator.onLine) {
    try { serverAlerts = await api('GET', '/api/inspector/alerts'); } catch (e) { if (e.status === 401) { ls.del('rh_ins_user'); location.reload(); return; } }
  }
  paintAlerts();
}

// ---------- قائمة الرحلات ----------
async function viewTrips(tab = 'today') {
  app.innerHTML = `
    <header class="topbar"><span class="brand">${LOGO('#0F9D94', '#FFFFFF', '#D6AE65')}<span>المضيف</span></span>
      <div class="title" style="text-align:left"><small>${esc(user.company || '')}</small><b>${esc(user.name)}</b></div>
      </header>
    <div class="netbar"></div><div class="stack" data-alerts style="padding:8px 12px 0"></div>
    <main><div data-install></div>
      <h2 class="ins-h" data-tabs></h2>
      <div data-list><div class="skeleton"></div><div class="skeleton" style="margin-top:10px"></div></div></main>
    ${tabbarHTML(insTabs(), tab)}`;
  mountInstall($('[data-install]', app), { appName: 'المضيف', className: 'btn sun block' });
  paintNet();
  let trips;
  try {
    trips = (await api('GET', '/api/inspector/trips')).trips;
    ls.set('rh_ins_trips', trips);
  } catch (e) {
    if (e.status === 401) { ls.del('rh_ins_user'); location.reload(); return; }
    trips = ls.get('rh_ins_trips', []);
  }
  paintAlerts();
  const today = sudanNowDT().slice(0, 10);
  const groups = {
    today: trips.filter((t) => t.departAt.slice(0, 10) === today && !t.arrived),
    upcoming: trips.filter((t) => t.departAt.slice(0, 10) > today),
    done: trips.filter((t) => t.arrived || t.departAt.slice(0, 10) < today).reverse(),
  };
  // رحلة اتحركت أمس وما وصلت لسه: تظهر في «اليوم»
  for (const t of trips) if (t.departAt.slice(0, 10) < today && t.departed && !t.arrived) { groups.today.unshift(t); groups.done = groups.done.filter((x) => x.id !== t.id); }
  if (!groups[tab]) tab = 'today';
  $('[data-tabs]', app).textContent = `${{ today: 'رحلات اليوم', upcoming: 'الرحلات القادمة', done: 'الرحلات المكتملة' }[tab]} (${groups[tab].length})`;
  $$('.tabbar a', app).forEach((a) => a.setAttribute('aria-current', a.dataset.tab === tab ? 'page' : 'false'));
  const list = $('[data-list]', app);
  const items = groups[tab];
  if (!items.length) { list.innerHTML = `<div class="card empty">${{ today: 'ما في رحلات ليك اليوم', upcoming: 'ما في رحلات قادمة خلال الأسبوع', done: 'ما في رحلات مكتملة' }[tab]}</div>`; return; }
  list.innerHTML = '<div class="stack">' + items.map((t) => {
    const saved = ls.get(mKey(t.id), null);
    const pct = t.confirmed ? Math.round((t.boarded / t.confirmed) * 100) : 0;
    const tone = t.arrived ? 'done' : t.opStatus === 'delayed' ? 'late' : '';
    return `<a class="trip-pick ${tone}" href="#/trip/${t.id}">
      <div class="row between"><span class="t-time">${esc(timeLabel(t.departAt))}</span><span class="pill ${t.arrived ? 'gray' : t.opStatus === 'delayed' ? 'err' : t.departed ? 'ok' : t.opStatus === 'boarding' ? 'warn' : 'info'}">${esc(t.opText || 'مجدولة')}</span></div>
      <b>${esc(t.from)} ← ${esc(t.to)}</b>
      <span class="muted">${esc(dateLabel(t.departAt.slice(0, 10)))} · ${esc(vehicleName(t.kind, t.vehicle))}${t.station ? ' · ' + esc(t.station) : ''}${t.arriveAt ? ` · الوصول ${esc(timeLabel(t.arriveAt))}` : ''}</span>
      <div class="row"><div class="progress grow"><span style="width:${pct}%"></span></div><b class="small">صعد ${t.boarded} من ${t.confirmed}</b></div>
      ${saved ? '<span class="small" style="color:#15803D;font-weight:700">✓ محفوظة للعمل بدون نت</span>' : ''}
    </a>`;
  }).join('') + '</div>';
}

// ---------- مشاركة الموقع أثناء الطريق ----------
// تشتغل بعد «تحركنا» وتقيف عند «وصلنا». بترسل نقطة كل دقيقة تقريباً (الخادم يقبل نقطة كل 20 ثانية كحد أقصى)
const gps = { tripId: null, watch: null, lastSent: 0, lastError: '', lastFix: 0 };
function gpsKey(id) { return 'rh_ins_gps_' + id; }
function startGps(tripId) {
  if (!('geolocation' in navigator)) { gps.lastError = 'الجوال ما بيدعم تحديد الموقع'; return; }
  if (gps.watch !== null && gps.tripId === tripId) return;
  stopGps(false);
  gps.tripId = tripId;
  ls.set(gpsKey(tripId), 1);
  gps.watch = navigator.geolocation.watchPosition(async (pos) => {
    gps.lastFix = Date.now(); gps.lastError = '';
    if (Date.now() - gps.lastSent < 55000 || !navigator.onLine) return;
    gps.lastSent = Date.now();
    try {
      await api('POST', `/api/inspector/trips/${tripId}/location`, { lat: +pos.coords.latitude.toFixed(6), lng: +pos.coords.longitude.toFixed(6), acc: Math.round(pos.coords.accuracy || 0) });
    } catch (e) {
      if (e.code === 'not_running') stopGps();
      gps.lastError = e.message;
    }
    paintGps();
  }, (err) => { gps.lastError = err.code === 1 ? 'اسمح للتطبيق باستخدام الموقع من إعدادات الجوال' : 'ما قدرنا نحدد الموقع — اتأكد إن الـ GPS شغال'; paintGps(); },
  { enableHighAccuracy: true, maximumAge: 30000, timeout: 60000 });
}
function stopGps(clear = true) {
  if (gps.watch !== null) navigator.geolocation.clearWatch(gps.watch);
  if (clear && gps.tripId) ls.del(gpsKey(gps.tripId));
  gps.watch = null; gps.tripId = null;
}
function paintGps() {
  const el = $('[data-gps]');
  if (!el) return;
  el.onclick = (e) => { if (e.target.closest('[data-gps-start]')) { startGps(Number(el.dataset.trip)); paintGps(); } };
  el.innerHTML = gps.watch !== null
    ? `<span class="badge ok">📍 الموقع بيتشارك مع الركاب وأهلهم</span><span class="muted small">${gps.lastSent ? 'آخر إرسال ' + esc(clockLabel(gps.lastSent)) : 'في انتظار أول موقع…'} — خلي التطبيق مفتوح أثناء الطريق</span>${gps.lastError ? `<span class="small" style="color:#B42318">${esc(gps.lastError)}</span>` : ''}`
    : `<span class="muted small">مشاركة الموقع متوقفة</span><button type="button" class="btn sun sm" data-gps-start>شغّل مشاركة الموقع</button>${gps.lastError ? `<span class="small" style="color:#B42318">${esc(gps.lastError)}</span>` : ''}`;
}

// ---------- شاشة الرحلة ----------
async function viewTrip(tripId) {
  let m = ls.get(mKey(tripId), null);
  try {
    const fresh = await api('GET', `/api/inspector/trips/${tripId}/manifest`);
    // نحافظ على صعود سجلناه محلياً ولم يُرسل بعد
    const pending = new Map(queue.all().filter((q) => q.tripId === tripId).map((q) => [q.ticketId, q.at]));
    for (const k of fresh.tickets) if (!k.boardedAt && pending.has(k.id)) k.boardedAt = pending.get(k.id);
    m = fresh;
    ls.set(mKey(tripId), m);
  } catch (e) {
    if (e.status === 401) { ls.del('rh_ins_user'); location.reload(); return; }
    if (!m) {
      app.innerHTML = `<header class="topbar"><a class="icon-btn" href="#/" aria-label="رجوع">${ICONS.back}</a><div class="title"><b>الرحلة</b></div></header>
        <main><div class="alert err">ما في إنترنت، وقائمة الركاب لم تُحمّل على هذا الموبايل من قبل. اتصل بالإنترنت مرة واحدة لتحميلها.</div></main>`;
      return;
    }
  }
  // استئناف مشاركة الموقع لو الرحلة لسه في الطريق
  const lv = m.trip.live;
  if (lv && lv.running && ls.get(gpsKey(tripId), 0)) startGps(tripId);
  if (lv && !lv.running && gps.tripId === tripId) stopGps();
  render();

  function paintPax() {
    const q = ($('[data-q]', app)?.value || '').trim().toUpperCase();
    const f = $('[data-f]', app)?.value || '';
    const rows = m.tickets.filter((k) => (!f || (f === 'ok' ? k.boardedAt : !k.boardedAt))
      && (!q || String(k.seat) === q || k.name.toUpperCase().includes(q) || (k.ref || '').includes(q)));
    $('[data-pax]', app).innerHTML = rows.map((k) => `<div class="pax ${k.boardedAt ? 'done' : ''}"><span class="seatno">${k.seat}</span>
      <span>${esc(k.name)}<br><span class="muted small">${k.companion ? 'مرافق مع ' + esc(k.guardian) : `${esc(k.idType)} <span dir="ltr">${esc(k.idNumber)}</span>`}${k.ref ? ` · حجز <span dir="ltr">${esc(k.ref)}</span>` : ''}${k.items ? `<br><span class="badge sun">🍽️ ${esc(k.items)}</span>` : ''}${k.boardPoint ? `<br><span class="badge">🟢 يركب من: ${esc(k.boardPoint)}</span>` : ''}${k.dropPoint ? ` <span class="badge">🔴 ينزل في: ${esc(k.dropPoint)}</span>` : ''}</span></span>
      <span class="small">${k.boardedAt ? `<span class="ok-tag">✓ ${esc(clockLabel(k.boardedAt))}</span>` : `<button class="btn soft sm" data-manual="${k.id}">تحقق يدوي</button>`}</span></div>`).join('') || '<div class="empty">لا يوجد ركاب مطابقون</div>';
    $$('[data-manual]', app).forEach((b) => b.addEventListener('click', async () => {
      const k = m.tickets.find((x) => x.id === Number(b.dataset.manual));
      // التحقق اليدوي: نطلب رمز المضيف من الراكب حتى ما يصعد أحد بدون تذكرة
      const s2 = sheet(`<h2>تحقق يدوي — مقعد ${k.seat}</h2><span class="muted">اطلب من ${esc(k.name)} «رمز المضيف» المكتوب في تذكرته وطابق الإثبات.</span>
        <input class="code-input" maxlength="5" data-mc placeholder="A0000" autocapitalize="characters" aria-label="رمز المضيف">
        <div class="row"><button class="btn grow" data-ok>تأكيد الصعود</button><button class="btn soft" data-close>رجوع</button></div>`);
      const inp = s2.el.querySelector('[data-mc]');
      inp.addEventListener('input', () => { inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9٠-٩]/g, ''); });
      s2.el.querySelector('[data-ok]').addEventListener('click', () => {
        if (normalizeCode(inp.value) !== k.code) { toast('الرمز غير مطابق لهذه التذكرة', 'err'); return; }
        s2.close(); check(k);
      });
    }));
  }
  function completionHTML(boarded, total) {
    const left = m.tickets.filter((k) => !k.boardedAt);
    return `<div class="summary-box"><b style="font-size:17px">✓ الرحلة وصلت — ملخص الإنهاء</b>
      <div class="facts"><div class="fact"><span>صعدوا</span><b>${boarded}</b></div><div class="fact"><span>ما صعدوا</span><b>${total - boarded}</b></div>
      <div class="fact"><span>وقت الوصول</span><b>${m.trip.live.arrivedAt ? esc(clockLabel(m.trip.live.arrivedAt)) : '—'}</b></div></div>
      ${left.length ? `<span class="small">المقاعد اللي ما صعد ركابها: <b>${left.map((k) => k.seat).join('، ')}</b> — لو في سبب، أرسل بلاغ للشركة.</span>` : '<span class="small">كل الركاب صعدوا 👍</span>'}</div>`;
  }
  async function loadReports() {
    const box = $('[data-reports]', app);
    if (!box || !navigator.onLine) return;
    try {
      const { reports } = await api('GET', `/api/inspector/trips/${tripId}/reports`);
      box.innerHTML = reports.length ? `<section class="card"><b>بلاغاتك في الرحلة</b>${reports.map((x) => `<div class="small"><span class="pill ${x.status === 'open' ? 'warn' : 'gray'}">${esc(x.kindText)}</span> ${esc(x.note)}${x.reply ? `<br><span class="muted">رد الشركة: ${esc(x.reply)}</span>` : ''}</div>`).join('')}</section>` : '';
    } catch { /* */ }
  }
  function reportSheet() {
    const kinds = [['delay', '⏱ تأخير'], ['passenger', '🧍 مشكلة راكب'], ['vehicle', '🔧 عطل في البص'], ['safety', '⚠️ حادث أو سلامة'], ['other', '📝 أخرى']];
    const s2 = sheet(`<h2>بلاغ للشركة</h2>
      <div class="big-actions" role="radiogroup" aria-label="نوع البلاغ">${kinds.map(([k, l]) => `<button type="button" class="btn soft" role="radio" aria-checked="false" data-k="${k}">${l}</button>`).join('')}</div>
      <label class="field">التفاصيل<textarea class="input" name="note" maxlength="600" placeholder="اكتب شنو حصل، والمقعد لو في راكب"></textarea></label>
      <div class="row"><button class="btn grow" data-ok disabled>إرسال البلاغ</button><button class="btn soft" data-close>رجوع</button></div>`);
    let kind = '';
    s2.el.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => {
      kind = b.dataset.k;
      s2.el.querySelectorAll('[data-k]').forEach((x) => { const on = x === b; x.className = on ? 'btn' : 'btn soft'; x.setAttribute('aria-checked', String(on)); });
      s2.el.querySelector('[data-ok]').disabled = false;
    }));
    s2.el.querySelector('[data-ok]').addEventListener('click', async (e) => {
      if (!navigator.onLine) { toast('البلاغ محتاج إنترنت — جرّب بعد شوية', 'err'); return; }
      busy(e.currentTarget, true);
      try { await api('POST', `/api/inspector/trips/${tripId}/report`, { kind, note: s2.el.querySelector('[name=note]').value }); s2.close(); toast('وصل البلاغ للشركة'); loadReports(); }
      catch (ex) { toast(ex.message, 'err'); busy(e.currentTarget, false); }
    });
  }

  // غرض لقاه المضيف في البص: يوصل للشركة في «المفقودات»
  function foundSheet() {
    const s2 = sheet(`<h2>لقيت غرض في البص</h2><span class="muted small">بيوصل للشركة في قسم المفقودات، ولو صاحبه بلّغ بيعرفوا يطابقوه.</span>
      <label class="field">وصف الغرض<textarea class="input" name="description" maxlength="300" placeholder="مثلاً: موبايل سامسونج أسود"></textarea></label>
      <label class="field">رقم المقعد (لو معروف)<input class="input ltr" name="seat" inputmode="numeric"></label>
      <div class="row"><button class="btn grow" data-ok>تسجيل</button><button class="btn soft" data-close>رجوع</button></div>`);
    s2.el.querySelector('[data-ok]').addEventListener('click', async (e) => {
      if (!navigator.onLine) { toast('التسجيل محتاج إنترنت — جرّب بعد شوية', 'err'); return; }
      busy(e.currentTarget, true);
      try { await api('POST', `/api/inspector/trips/${tripId}/found`, { description: s2.el.querySelector('[name=description]').value, seat: s2.el.querySelector('[name=seat]').value }); s2.close(); toast('اتسجّل — وصل للشركة'); }
      catch (ex) { toast(ex.message, 'err'); busy(e.currentTarget, false); }
    });
  }

  function opsHTML(trip) {
    const live = trip.live || { status: '', statusText: 'مجدولة', running: false };
    if (trip.status === 'cancelled') return '';
    const arrived = live.status === 'arrived';
    const departed = Boolean(live.departedAt);
    return `<section class="card ops">
      <div class="row between"><b>تشغيل الرحلة</b><span class="badge ${arrived ? 'gray' : live.status === 'delayed' ? 'err' : departed ? 'ok' : live.status === 'boarding' ? 'sun' : ''}">${esc(live.statusText)}</span></div>
      ${arrived ? '<span class="muted small">الرحلة وصلت ✓ ووقفت مشاركة الموقع.</span>' : `
      <div class="ops-btns">
        ${!departed ? `<button class="btn soft" data-op="boarding" ${live.status === 'boarding' ? 'disabled' : ''}>بدأ الصعود</button><button class="btn sun" data-op="departed">تحركنا</button>` : '<button class="btn sun" data-op="arrived">وصلنا</button>'}
        <button class="btn soft" data-op="delayed">تأخير</button>
      </div>
      ${departed ? `<div class="stack" data-gps data-trip="${tripId}" style="gap:4px"></div>` : '<span class="muted small">لما تضغط «تحركنا» بيبدأ إرسال موقع البص للركاب وأهلهم، وبيقيف لما تضغط «وصلنا».</span>'}`}
    </section>`;
  }
  function bindOps() {
    $$('[data-op]', app).forEach((b) => b.addEventListener('click', async () => {
      const status = b.dataset.op;
      if (!navigator.onLine) { toast('تغيير حالة الرحلة محتاج إنترنت', 'err'); return; }
      let body = { status };
      if (status === 'delayed') {
        const v = await askDelay();
        if (!v) return;
        body = { ...body, ...v };
      }
      if (status === 'arrived' && !(await confirmSheet('تأكيد: الرحلة وصلت المحطة الأخيرة؟ مشاركة الموقع بتقيف.', 'نعم، وصلنا'))) return;
      busy(b, true);
      try {
        await api('POST', `/api/inspector/trips/${tripId}/status`, body);
        m.trip.live = await api('GET', `/api/inspector/trips/${tripId}/live`);
        ls.set(mKey(tripId), m);
        if (status === 'departed') startGps(tripId);
        if (status === 'arrived') stopGps();
        toast({ boarding: 'بدأ الصعود', departed: 'سجّلنا التحرك — الموقع بيتشارك الآن', delayed: 'وصل التأخير للركاب', arrived: 'الرحلة وصلت ✓' }[status]);
        render();
      } catch (e) { toast(e.message, 'err'); busy(b, false); }
    }));
  }
  function askDelay() {
    return new Promise((resolve) => {
      const s = sheet(`<h2>تأخير الرحلة</h2>
        <div class="chips">${[15, 30, 45, 60, 90, 120].map((x) => `<button type="button" class="chip" data-min="${x}">${x} دقيقة</button>`).join('')}</div>
        <label class="field">أو اكتب الدقائق<input class="input ltr" name="min" inputmode="numeric" placeholder="30"></label>
        <label class="field">السبب (بيظهر للركاب)<input class="input" name="note" maxlength="200" placeholder="عطل بسيط، زحمة، انتظار ركاب…"></label>
        <div class="row"><button class="btn grow" data-ok>إرسال</button><button class="btn soft" data-close>رجوع</button></div>`);
      const inp = s.el.querySelector('[name=min]');
      s.el.querySelectorAll('[data-min]').forEach((c) => c.addEventListener('click', () => { inp.value = c.dataset.min; }));
      s.el.querySelector('[data-close]').addEventListener('click', () => resolve(null));
      s.el.querySelector('[data-ok]').addEventListener('click', () => {
        const v = Number(String(inp.value).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
        if (!Number.isInteger(v) || v < 5) { toast('اكتب الدقائق (5 أو أكتر)', 'err'); return; }
        s.close(); resolve({ delayMin: v, note: s.el.querySelector('[name=note]').value });
      });
    });
  }

  function render() {
    const total = m.tickets.length;
    const boarded = m.tickets.filter((t) => t.boardedAt).length;
    app.innerHTML = `
      <header class="topbar"><a class="icon-btn" href="#/" aria-label="رجوع">${ICONS.back}</a>
        <div class="title"><b>${esc(m.trip.from)} ← ${esc(m.trip.to)}</b><small>${esc(timeLabel(m.trip.departAt))} · ${esc(vehicleName(m.trip.kind, m.trip.vehicle))} · حُمّلت ${esc(clockLabel(m.downloadedAt))}</small></div>
        </header>
      <div class="netbar"></div><div class="stack" data-alerts style="padding:8px 12px 0"></div>
      <main>
        ${m.trip.status === 'cancelled' ? '<div class="alert err">هذه الرحلة ملغية</div>' : ''}
        <div class="counter">
          <div class="c-ok"><span>صعد</span><b>${boarded}</b></div>
          <div class="c-wait"><span>باقي</span><b>${total - boarded}</b></div>
          <div><span>الحجوزات</span><b>${total}</b></div>
        </div>
        <div class="progress" aria-label="تقدم الصعود ${total ? Math.round((boarded / total) * 100) : 0}%"><span style="width:${total ? Math.round((boarded / total) * 100) : 0}%"></span></div>
        ${m.trip.live && m.trip.live.status === 'arrived' ? completionHTML(boarded, total) : ''}
        ${opsHTML(m.trip)}
        <button class="scan-btn" data-scan>${ICONS.scan}امسح QR</button>
        <div class="or">أو اكتب رمز المضيف</div>
        <form class="stack" data-code novalidate>
          <input class="code-input" name="code" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="رمز المضيف: حرف و4 أرقام" placeholder="A0000">
          <button class="btn sun block big" type="submit">تحقق</button>
        </form>
        <div data-result aria-live="assertive"></div>
        <section class="card" data-manifest>
          <div class="row between"><b>كشف الركاب</b><span class="muted small">${total} راكب</span></div>
          <div class="filter-row"><input class="input grow" type="search" data-q placeholder="ابحث بالاسم أو المقعد أو رقم الحجز" aria-label="بحث في الكشف">
            <select class="input" data-f style="width:auto" aria-label="تصفية"><option value="">الكل</option><option value="wait">لسه</option><option value="ok">صعدوا</option></select></div>
          <div data-pax></div>
        </section>
        <div class="big-actions">
          <button class="btn soft" data-report>📋 بلاغ عن مشكلة</button>
          <button class="btn soft" data-found>🧳 لقيت غرض</button>
          <button class="btn soft" data-refresh>تحديث الكشف</button>
        </div>
        <div data-reports></div>
      </main>
      ${tabbarHTML(insTabs(), '')}`;
    paintNet();
    paintAlerts();
    paintGps();
    bindOps();
    paintPax();
    $('[data-q]', app).addEventListener('input', paintPax);
    $('[data-f]', app).addEventListener('change', paintPax);
    $('[data-report]', app).addEventListener('click', reportSheet);
    $('[data-found]', app).addEventListener('click', foundSheet);
    $('[data-refresh]', app).addEventListener('click', () => viewTrip(tripId));
    loadReports();
    const form = $('[data-code]', app);
    form.code.addEventListener('input', () => { form.code.value = form.code.value.toUpperCase().replace(/[^A-Z0-9٠-٩]/g, ''); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const code = normalizeCode(form.code.value);
      if (!code) { show('bad', 'الرمز غير مكتمل', 'الرمز حرف واحد ثم 4 أرقام، مثل H7362'); return; }
      check(m.tickets.find((t) => t.code === code));
      form.code.value = '';
    });
    $('[data-scan]', app).addEventListener('click', () => openCamera((text) => {
      const k = m.tickets.find((t) => t.qr === text);
      if (!k && String(text).startsWith('RH1.')) { show('bad', 'تذكرة ليست لهذه الرحلة', 'أو الحجز غير مؤكد. اطلب من الراكب رقم الحجز.'); return; }
      if (!k) { show('bad', 'هذا ليس رمز زول سيوبر', 'امسح الرمز الموجود في التذكرة'); return; }
      check(k);
    }));
  }

  function check(k) {
    if (!k) { show('bad', '✕ رمز غير صحيح', 'لا توجد تذكرة بهذا الرمز في هذه الرحلة'); return; }
    if (k.boardedAt) { show('bad', '✕ التذكرة مستخدمة من قبل', `مقعد ${k.seat} · ${k.name} · صعد الساعة ${clockLabel(k.boardedAt)}`); return; }
    k.boardedAt = Date.now();
    ls.set(mKey(tripId), m);
    queue.push({ tripId, ticketId: k.id, at: k.boardedAt });
    if (navigator.vibrate) navigator.vibrate(120);
    render();
    show('ok', `✓ تذكرة صحيحة — مقعد ${k.seat}`, (k.companion
      ? `${k.name} · مرافق مع ${k.guardian} · طابق إثبات المسؤول ${k.idType}: ${k.idNumber}`
      : k.idType ? `${k.name} · طابق ${k.idType}: ${k.idNumber}` : k.name) + (k.items ? ` · 🍽️ سلّمه: ${k.items}` : ''));
    sync();
  }

  function show(kind, title, detail) {
    const box = $('[data-result]', app);
    box.innerHTML = `<div class="result ${kind}"><b>${esc(title)}</b><span>${esc(detail)}</span></div>`;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (kind === 'bad' && navigator.vibrate) navigator.vibrate([80, 60, 80]);
  }
}

// ---------- الكاميرا ----------
async function openCamera(onText) {
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) {
    toast('المسح غير مدعوم في هذا المتصفح، اكتب رمز المضيف', 'err');
    $('.code-input')?.focus();
    return;
  }
  let stream;
  let stopped = false;
  const s = sheet(`<div class="row between"><h2>وجّه الكاميرا على رمز QR</h2><button class="icon-btn" data-close aria-label="إغلاق">${ICONS.close}</button></div>
    <div class="camera"><video playsinline muted></video><div class="frame"></div></div>`);
  const stop = () => { stopped = true; stream?.getTracks().forEach((t) => t.stop()); };
  s.el.closest('.sheet-backdrop').addEventListener('click', (e) => { if (e.target === e.currentTarget || e.target.closest('[data-close]')) stop(); });
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    const video = $('video', s.el);
    video.srcObject = stream;
    await video.play();
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    const loop = async () => {
      if (stopped) return;
      try {
        const codes = await detector.detect(video);
        if (codes.length) { stop(); s.close(); onText(codes[0].rawValue); return; }
      } catch { /* إطار غير جاهز */ }
      setTimeout(loop, 200);
    };
    loop();
  } catch {
    stop(); s.close();
    toast('لم نستطع فتح الكاميرا، اسمح بالوصول أو اكتب الرمز', 'err');
  }
}

// ---------- التشغيل ----------
// الشريط السفلي للمضيف
function insTabs() {
  return [
    { key: 'today', href: '#/?tab=today', label: 'رحلات اليوم', icon: TICONS.today },
    { key: 'upcoming', href: '#/?tab=upcoming', label: 'القادمة', icon: TICONS.upcoming },
    { key: 'done', href: '#/?tab=done', label: 'المكتملة', icon: TICONS.done },
    { key: 'account', href: '#/account', label: 'حسابي', icon: TICONS.user, badge: queue.all().length },
  ];
}
function viewAccount() {
  const pending = queue.all().length;
  app.innerHTML = `
    <header class="topbar"><span class="brand">${LOGO('#0F9D94', '#FFFFFF', '#D6AE65')}<span>حسابي</span></span><div class="title"></div></header>
    <div class="netbar"></div>
    <main>
      <section class="card"><div class="row" style="gap:12px"><span class="avatar-lg">${esc(String(user.name || 'ك').trim().charAt(0))}</span>
        <div class="stack" style="gap:2px"><b>${esc(user.name)}</b><span class="muted">${esc(user.company || '')} · مضيف</span></div></div></section>
      <section class="card"><h2>المزامنة</h2>
        <span>${pending ? `في <b>${pending}</b> صعود محفوظ في الجوال لسه ما اترسل — بيترسل أول ما يرجع النت.` : 'كل عمليات الصعود اترسلت ✓'}</span>
        <button class="btn soft" data-sync>زامن هسي</button></section>
      <div data-install></div>
      <section class="card"><h2>طريقة الشغل</h2>
        <ol class="howto"><li>افتح الرحلة قبل التحرك عشان تتحمّل قائمة الركاب في الجوال.</li><li>امسح QR التذكرة أو اكتب رمز المضيف.</li><li>بيشتغل بدون نت، والصعود بيترسل لما يرجع النت.</li><li>عند الوصول اضغط «وصلنا» عشان الأهل يعرفوا.</li></ol></section>
      <button class="btn danger block" data-ins-logout>خروج</button>
    </main>
    ${tabbarHTML(insTabs(), 'account')}`;
  paintNet();
  mountInstall($('[data-install]', app), { appName: 'المضيف', className: 'btn sun block' });
  $('[data-sync]', app).addEventListener('click', async () => { await sync(); toast(queue.all().length ? 'لسه ما في نت' : 'اتزامن ✓'); viewAccount(); });
}

function router() {
  const parts = (location.hash.replace(/^#\/?/, '') || '').split('/');
  if (parts[0] === 'trip' && Number(parts[1])) viewTrip(Number(parts[1]));
  else if (parts[0] === 'account') viewAccount();
  else viewTrips(new URLSearchParams((location.hash.split('?')[1]) || '').get('tab') || 'today');
}

async function boot() {
  let me = null;
  try { me = (await api('GET', '/api/auth/me')).user; } catch (e) {
    if (e.code === 'offline') me = ls.get('rh_ins_user', null); // بدون إنترنت: نستخدم آخر دخول محفوظ
  }
  if (!me || me.role !== 'inspector') {
    ls.del('rh_ins_user');
    renderLogin(app, { role: 'inspector', title: 'دخول المضيف', logo: LOGO('#0F9D94', '#FFFFFF', '#D6AE65'), onSuccess: () => location.reload() });
    app.querySelector('.login').insertAdjacentHTML('beforeend', '<div data-install></div>');
    mountInstall(app.querySelector('.login [data-install]'), { appName: 'المضيف', className: 'btn soft block' });
    return;
  }
  user = me;
  ls.set('rh_ins_user', me);
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-ins-logout]')) return;
    if (queue.all().length) { toast('في صعود لم يُرسل بعد، اتصل بالإنترنت أولاً', 'err'); return; }
    ls.del('rh_ins_user'); logout();
  });
  window.addEventListener('hashchange', router);
  window.addEventListener('online', sync);
  window.addEventListener('offline', paintNet);
  syncTimer = setInterval(sync, 20000);
  setInterval(() => { if (!document.hidden) pollAlerts(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pollAlerts(); });
  try { if ('Notification' in window && Notification.permission === 'default') document.addEventListener('click', () => Notification.requestPermission().catch(() => {}), { once: true }); } catch { /* */ }
  setTimeout(pollAlerts, 1500);
  router();
  sync();
}

boot();
registerSW();
