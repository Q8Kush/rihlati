'use strict';
// الموظفون الإلكترونيون في زول سيوبر: يفهمون الدارجة السودانية، يوزّعون السؤال على المختص، ويجاوبون من بيانات النظام الحقيقية
const db = require('../db');
const booking = require('../booking');
const commerce = require('../commerce');
const { phone: parsePhone, sudanNow } = require('../util');
const { norm, findCities, findDate, findRef, findPhone, findCount } = require('./text');
const llm = require('./llm');

const EMPLOYEES = {
  sara: { key: 'sara', name: 'سارة', role: 'الاستقبال والدفع ومتابعة الحجز' },
  omar: { key: 'omar', name: 'عمر', role: 'الرحلات والتتبع والإلغاء والشكاوى' },
  noura: { key: 'noura', name: 'نورة', role: 'احجز لأهلك والمرافقون والتذاكر والتطبيق' },
  khalid: { key: 'khalid', name: 'خالد', role: 'خدمة الشركات' },
  // يحيى: المدير التنفيذي الإلكتروني — للمالك فقط (المكتب الإلكتروني)، ما بيرد على المسافرين
  yahya: { key: 'yahya', name: 'يحيى', role: 'المدير التنفيذي', exec: true },
};
Object.setPrototypeOf(EMPLOYEES, null); // مفاتيح من المستخدم ما توصل لـ __proto__ أو constructor

// كل موضوع: كلماته الدالة (بعد التوحيد) والموظف المختص
const INTENTS = [
  { id: 'human', emp: 'sara', w: 3, k: ['الاداره', 'اكلم انسان', 'زول حقيقي', 'موظف حقيقي', 'اكلم زول', 'عايز اكلم', 'داير اكلم', 'ابغي اكلم', 'المدير', 'خدمه العملاء رقم', 'رقم التواصل', 'رقم تلفونكم', 'اتصل بيكم', 'نتواصل معاكم'] },
  { id: 'complaint', emp: 'omar', w: 2, k: ['شكوي', 'اشتكي', 'مشكله', 'زعلان', 'اتاخر', 'تاخير', 'ما جاء', 'ما جا', 'ما اتحرك', 'البص اتعطل', 'معامله سيئه', 'نصب', 'اتنصب', 'حراميه', 'سواق', 'السواق'] },
  { id: 'track', emp: 'omar', w: 3, k: ['تتبع', 'اتتبع', 'وين البص', 'البص وين', 'وصل وين', 'وصلوا وين', 'موقع البص', 'متي يصل', 'متين يصل', 'متين نصل', 'وقت الوصول', 'بيصل متين', 'اتابع الرحله', 'اهلي يتابعوا', 'شارك الرحله'] },
  { id: 'cancel', emp: 'omar', w: 2, k: ['الغاء', 'الغي', 'الغيت', 'لغيت', 'استرجاع', 'ارجاع القروش', 'ارجعوا', 'استرداد', 'رجعوا لي', 'قروشي', 'فلوسي', 'تعديل الحجز', 'اغير الموعد', 'اغير موعد', 'تغيير الموعد', 'تغيير موعد', 'اغير اليوم', 'اغير التاريخ', 'اغير الرحله', 'اغير الحجز', 'اجل السفر', 'اجل الرحله', 'تاجيل'] },
  { id: 'ticket_code', emp: 'noura', w: 2, k: ['مضيف', 'كمساري', 'الرمز', 'رمز', 'كود', 'qr', 'كيو ار', 'باركود', 'امسح', 'المسح', 'التذكره وين', 'وين التذكره', 'اطبع', 'صوره التذكره', 'تستعمل', 'تستخدم', 'كم مره', 'مره واحده', 'استعمال التذكره'] },
  { id: 'app', emp: 'noura', w: 2, k: ['تنزيل', 'انزل التطبيق', 'نزل التطبيق', 'التطبيق', 'ابلكيشن', 'برنامج', 'الشاشه الرئيسيه', 'ايفون', 'اندرويد', 'سامسونج', 'ما بفتح', 'ما شغال', 'معلق', 'خطا', 'ايرور', 'error', 'الموقع واقف'] },
  { id: 'family', emp: 'noura', w: 2, k: ['لاهلي', 'اهلي', 'لامي', 'امي', 'ابوي', 'لابوي', 'اخوي', 'اختي', 'مرتي', 'زوجتي', 'الغربه', 'مغترب', 'مغتربين', 'من السعوديه', 'من الخليج', 'من برا', 'من بره', 'من مصر', 'احجز لاهلك', 'لشخص تاني', 'لشخص اخر', 'لزول تاني', 'رسوم الخدمه', 'الخمسه ريال', '5 ريال'] },
  { id: 'companion', emp: 'noura', w: 3, k: ['طفل', 'اطفال', 'شافع', 'شفع', 'ولدي', 'بنتي', 'عيالي', 'صغير', 'مرافق', 'مرافقين', 'كبير سن', 'كبار السن', 'حبوبه', 'حبوبتي', 'جدي', 'جدتي', 'عجوز', 'ما عنده جواز', 'ما عندها جواز', 'ما عنده بطاقه', 'ما عنده اثبات', 'ما عندها اثبات', 'بدون اثبات', 'مراهق'] },
  { id: 'id_doc', emp: 'noura', w: 2, k: ['اثبات', 'جواز', 'الجواز', 'رقم وطني', 'الرقم الوطني', 'بطاقه قوميه', 'البطاقه', 'هويه', 'الهويه'] },
  { id: 'payment', emp: 'sara', w: 2, k: ['ادفع', 'الدفع', 'دفعت', 'تحويل', 'حولت', 'احول', 'بنكك', 'فوري', 'رقم الحساب', 'حساب الشركه', 'رقم العمليه', 'اشعار', 'ايصال', 'الايصال', 'كاش', 'قروش', 'فلوس', 'المبلغ'] },
  { id: 'order_status', emp: 'sara', w: 3, k: ['حجزي', 'حاله الحجز', 'اتاكد', 'تاكد', 'اتأكد', 'ما اتاكد', 'ما وصلتني', 'ما جاتني', 'وين تذكرتي', 'رقم الحجز', 'متابعه الحجز', 'لسه ما', 'منتظر التاكيد', 'رفضوا', 'مرفوض', 'انتهت المهله', 'المهله'] },
  { id: 'price', emp: 'omar', w: 2, k: ['بكم', 'بي كم', 'كم السعر', 'السعر', 'الاسعار', 'سعر', 'كم التذكره', 'التذكره بكم', 'تكلفه', 'كم الحساب'] },
  { id: 'seats', emp: 'omar', w: 2, k: ['مقعد', 'مقاعد', 'كرسي', 'كراسي', 'شباك', 'جنب الشباك', 'قدام', 'ورا', 'فاضي', 'فاضيه'] },
  { id: 'how_book', emp: 'omar', w: 2, k: ['كيف احجز', 'كيف نحجز', 'طريقه الحجز', 'اعمل حجز', 'اسوي حجز', 'خطوات الحجز', 'كيف الحجز', 'كيفيه الحجز'] },
  { id: 'trip', emp: 'omar', w: 1, k: ['رحله', 'رحلات', 'بص', 'بصات', 'البص', 'البصات', 'مكيف', 'تكييف', 'سفري', 'سفر', 'مسافر', 'اسافر', 'نسافر', 'عايز امشي', 'داير امشي', 'ابغي امشي', 'ماشي', 'مواعيد', 'متين', 'الساعه كم', 'قيام', 'تقوم', 'قطر', 'قطار', 'حجز', 'احجز', 'تذكره', 'تذاكر'] },
  { id: 'company', emp: 'khalid', w: 2, k: ['شركتي', 'شركه بصات', 'شركه نقل', 'عندي شركه', 'عندي بصات', 'انضم', 'انضمام', 'اسجل شركتي', 'تسجيل شركه', 'لوحه الشركه', 'المحفظه', 'اشحن', 'شحن', 'الاشتراك', 'اشتراك', 'التوثيق', 'توثيق', 'اعلان', 'اعلانات', 'ابراز', 'اعلي القائمه', 'العموله', 'عموله', 'شريك'] },
  { id: 'badges', emp: 'sara', w: 4, k: ['العلامه الزرقاء', 'الزرقاء', 'جنب اسم الشركه', 'يعني موثقه', 'موثقه يعني', 'شركه موثقه', 'المميزه', 'مميزه دي', 'الرحله المميزه'] },
  { id: 'thanks', emp: null, w: 3, k: ['شكرا', 'مشكور', 'مشكوره', 'تسلم', 'تسلمي', 'جزاك الله', 'ربنا يسلمك', 'الله يعطيك العافيه', 'ممتاز', 'تمام شكرا'] },
  { id: 'greet', emp: 'sara', w: 1, k: ['السلام عليكم', 'سلام', 'مرحبا', 'اهلا', 'هلا', 'صباح الخير', 'مساء الخير', 'كيفك', 'كيف الحال', 'ازيك', 'ازيكم', 'يا جماعه', 'هاي', 'hello', 'hi'] },
];

function detectIntent(t) {
  const text = ' ' + t + ' ';
  const scores = [];
  for (const it of INTENTS) {
    let s = 0;
    // الأطول أولاً، ونحذف ما طابق حتى لا تُحسب «ايصال» داخل «الايصال» مرتين
    let rest = text;
    const kws = [...new Set(it.k.map(norm))].sort((a, b) => b.length - a.length);
    for (const kw of kws) {
      const hit = kw.length <= 3 ? rest.includes(' ' + kw + ' ') : rest.includes(kw);
      if (hit) {
        s += it.w * (kw.includes(' ') ? 2 : 1);
        rest = kw.length <= 3 ? rest.replace(' ' + kw + ' ', '  ') : rest.replace(kw, ' ');
      }
    }
    if (s) scores.push({ id: it.id, emp: it.emp, s });
  }
  scores.sort((a, b) => b.s - a.s);
  return scores;
}

const money = (n) => `${Number(n || 0).toLocaleString('en-US')} ج`;
const hhmm = (dt) => {
  const [h, m] = dt.slice(11, 16).split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`;
};

function allCities() { return db.get().prepare('SELECT id, name FROM cities WHERE active = 1').all(); }

// ---------- الإجابات ----------
function answerTrips(ctx) {
  const { from, to, date } = ctx;
  if (!to) return { text: 'وين ماشي إن شاء الله؟ قول لي المدينة اللي داير تسافر ليها.', ask: 'to' };
  if (!from) return { text: `ماشي ${to.name} من وين؟`, ask: 'from' };
  if (from.id === to.id) return { text: 'المدينتين نفس الحاجة 😊 قول لي من وين لوين.', ask: 'from' };
  if (!date) {
    return {
      text: `من ${from.name} لـ ${to.name}، متين داير تسافر؟`, ask: 'date',
      actions: [{ label: 'اليوم', send: 'اليوم' }, { label: 'بكرة', send: 'بكرة' }, { label: 'بعد بكرة', send: 'بعد بكرة' }],
    };
  }
  const today = sudanNow().date;
  if (date.date < today) return { text: 'التاريخ دا فات 🙂 اختار تاريخ اليوم أو بعده.', ask: 'date' };
  const trips = booking.searchTrips(from.id, to.id, date.date).filter((t) => t.bookable && t.seatsLeft > 0);
  const link = (d) => `#/trips?from=${from.id}&to=${to.id}&date=${d}&n=${ctx.count || 1}&other=${ctx.other ? 1 : 0}`;
  if (!trips.length) {
    for (let i = 1; i <= 3; i++) {
      const d = new Date(date.date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + i);
      const ds = d.toISOString().slice(0, 10);
      const next = booking.searchTrips(from.id, to.id, ds).filter((t) => t.bookable && t.seatsLeft > 0);
      if (next.length) {
        return {
          text: `للأسف ما في رحلات متاحة من ${from.name} لـ ${to.name} ${date.label === 'اليوم' ? 'اليوم' : 'في اليوم داك'}. أقرب يوم فيه رحلات هو ${ds}، وفيه ${next.length} ${next.length === 1 ? 'رحلة' : 'رحلات'} تبدأ من ${money(Math.min(...next.map((t) => t.price)))}.`,
          actions: [{ label: 'اعرض رحلات ' + ds, href: link(ds) }],
        };
      }
    }
    return { text: `ما لقيت رحلات متاحة من ${from.name} لـ ${to.name} في الأيام القريبة. جرّب تاريخ تاني من صفحة البحث، أو اسألني عن خط تاني.`, actions: [{ label: 'صفحة البحث', href: '#/' }] };
  }
  const lines = trips.slice(0, 4).map((t) => `• ${hhmm(t.departAt)}${t.arriveAt ? ` (الوصول حوالي ${hhmm(t.arriveAt)})` : ''} — ${t.company}${t.verified ? ' ✓' : ''}${t.rating && t.rating.count ? ` ★${t.rating.avg}` : ''} — ${money(t.price)} — ${t.seatsLeft} مقعد فاضي`);
  return {
    text: `لقيت ليك ${trips.length} ${trips.length === 1 ? 'رحلة' : 'رحلات'} من ${from.name} لـ ${to.name} (${date.label}):\n${lines.join('\n')}${trips.length > 4 ? '\n…وغيرها' : ''}\nاضغط الزر تحت وأختار مقعدك.`,
    actions: [{ label: 'احجز الآن', href: link(date.date) }],
    done: true,
  };
}

function answerOrder(ctx) {
  if (!ctx.ref) return { text: 'أكيد بتابع ليك حجزك. أرسل لي رقم الحجز (10 خانات، تلقاه في صفحة الحجز أو في «حجوزاتي»).', ask: 'ref', actions: [{ label: 'حجوزاتي', href: '#/my' }] };
  if (!ctx.phone) return { text: `تمام، رقم الحجز ${ctx.ref}. أرسل لي رقم الجوال اللي حجزت بيه عشان أتأكد إنه حجزك.`, ask: 'phone' };
  let p;
  try { p = parsePhone(ctx.phone); } catch { return { text: 'رقم الجوال ما واضح، اكتبه بالشكل دا: 0912345678 أو مع مفتاح الدولة.', ask: 'phone' }; }
  let o;
  try { o = booking.orderForPassenger(ctx.ref, p); } catch {
    return { text: 'ما لقيت حجز بالرقم دا مع رقم الجوال دا. راجع الرقمين، أو افتح «حجوزاتي» في نفس الجوال اللي حجزت بيه.', ask: 'ref', reset: ['ref', 'phone'] };
  }
  const link = { label: 'افتح الحجز', href: `#/order/${o.ref}?p=${encodeURIComponent(p)}` };
  const trip = `${o.trip.from} ← ${o.trip.to} (${o.trip.departAt.slice(0, 10)} ${hhmm(o.trip.departAt)})`;
  const by = {
    held: `حجزك ${trip} في انتظار الدفع. حوّل ${money(o.total)} لحساب ${o.trip.company} وارفع الإيصال ورقم العملية قبل ما تنتهي المهلة.`,
    pending_review: `استلمنا إيصالك لحجز ${trip}${o.paymentRef ? ` (رقم العملية ${o.paymentRef})` : ''}، و${o.trip.company} بتراجعه هسي. أول ما تأكده بتظهر التذكرة ورمز المضيف.`,
    confirmed: `حجزك ${trip} مؤكد ✓ تذكرتك ورمز المضيف جاهزين في صفحة الحجز.`,
    rejected: `للأسف الشركة رفضت الإيصال: «${o.rejectReason}». تقدر تحجز من جديد، ولو شايف في غلط كلمنا.`,
    expired: 'انتهت مهلة الدفع على الحجز دا وتحرّر المقعد. احجز من جديد وارفع الإيصال خلال المهلة.',
    cancelled: `الحجز دا ملغي${o.rejectReason ? `: ${o.rejectReason}` : ''}.`,
  }[o.status];
  return { text: by, actions: [link], done: true };
}

function kb(intent, ctx) {
  const p = commerce.pricing();
  const fee = commerce.familyFeePerTicket(p);
  const A = {
    how_book: { text: 'الحجز سهل خالص:\n1. اختار من وين لوين واليوم.\n2. اختار الرحلة والمقعد من رسمة البص.\n3. اكتب اسم كل راكب وجواله وإثباته.\n4. حوّل المبلغ لحساب الشركة، واكتب رقم العملية وارفع صورة الإيصال.\n5. الشركة بتأكد، وتجيك التذكرة فيها QR ورمز المضيف.\nقول لي من وين لوين وأنا أوريك الرحلات المتاحة.', actions: [{ label: 'ابدأ الحجز', href: '#/' }] },
    seats: { text: 'بعد ما تختار الرحلة بتظهر ليك رسمة البص: المقاعد البيضاء فاضية والرمادية محجوزة، وتختار المقعد البيعجبك (شباك أو جنب الممر). المقعد بيتحجز ليك مؤقتاً لحين ترسل الإيصال. قول لي من وين لوين أوريك الرحلات.' },
    payment: { text: 'الدفع بالتحويل البنكي لحساب الشركة مباشرة (بنكك أو أي تطبيق بنك):\n1. بعد ما تحجز بيظهر ليك رقم حساب الشركة والمبلغ.\n2. حوّل المبلغ، وانسخ رقم العملية من إشعار التحويل.\n3. اكتب رقم العملية وارفع صورة الإيصال في صفحة الدفع.\nالمقعد محجوز ليك مؤقتاً لحين ترسل الإيصال، ورقم العملية ما بنفع يتكرر في حجز تاني.' },
    family: { text: `«احجز لأهلك» معمولة للمغتربين 💙\n1. في صفحة البحث فعّل «احجز لأهلك».\n2. اكتب بيانات أهلك (الاسم والجوال والإثبات).\n3. تحوّل المبلغ لحساب زول سيوبر من أي مكان (بيظهر ليك بعد الحجز)، وترفع الإيصال.\n4. إدارة زول سيوبر بتراجع وتأكد، والتذكرة بتصل واتساب أهلك.\nفي رسوم خدمة ${p.family_fee_sar} ريال للتذكرة (حوالي ${money(fee)}) بتنضاف للمبلغ.` },
    companion: { text: 'الأطفال والمراهقين وكبار السن البدون إثبات تقدر تضيفهم كـ«مرافقين» مع راكب عنده إثبات:\n1. اختار عدد الركاب ومقاعدهم.\n2. الراكب الأول (المسؤول) يكتب اسمه وجواله وإثباته كامل.\n3. تحت كل مرافق فعّل «مرافق بدون إثبات» واكتب اسمه بس.\nالمرافق بياخد رقم وإثبات المسؤول، وكل واحد بياخد مقعد وتذكرة ورمز مضيف خاص بيه. بس لازم يكون في الحجز راكب واحد على الأقل بإثبات.' },
    id_doc: { text: 'كل راكب لازم يكتب: الاسم كما في البطاقة، رقم الجوال، وإثبات شخصية واحد من ديل: رقم وطني، أو بطاقة قومية، أو جواز سفر. المضيف بيطابق الإثبات عند الصعود. والأطفال وكبار السن البدون إثبات يتسجلوا كمرافقين مع راكب عنده إثبات.' },
    ticket_code: { text: 'بعد ما الشركة تأكد الحجز بتظهر التذكرة فيها:\n• رمز QR يمسحه المضيف.\n• تحته «رمز المضيف» (حرف و4 أرقام مثل H7362) — لو جوالك ما بيمسح، قول الرمز للمضيف بس.\nتلقى التذكرة في «حجوزاتي»، وتقدر ترسلها واتساب. التذكرة بتستخدم مرة واحدة بس.', actions: [{ label: 'حجوزاتي', href: '#/my' }] },
    track: { text: 'بعد ما حجزك يتأكد، صفحة التذكرة بتوريك حالة الرحلة (بدأ الصعود، في الطريق، متأخرة، وصلت) ووقت الوصول المتوقع، وموقع البص على الخريطة أثناء الطريق.\nوفيها زر «شارك الرحلة مع أهلك»: بيرسل ليهم رابط يتابعوا بيه الرحلة لحدي ما تصل، بدون بياناتك الشخصية.', actions: [{ label: 'حجوزاتي', href: '#/my' }] },
    app: { text: 'تقدر تنزّل زول سيوبر على جوالك زي أي تطبيق:\n• أندرويد: اضغط «تنزيل التطبيق» في أعلى الصفحة.\n• آيفون: افتح الموقع في Safari ← زر المشاركة ← «إضافة إلى الشاشة الرئيسية».\nولو في مشكلة في الفتح، جرّب تحدّث الصفحة أو تأكد من الإنترنت، وقول لي شنو الظاهر ليك.' },
    cancel: { text: 'تقدر تطلب الإلغاء براك من صفحة تذكرتك قبل ما الرحلة تتحرك:\n1. افتح «حجوزاتي» وادخل على الحجز.\n2. اضغط «طلب إلغاء الحجز واسترداد المبلغ»، واكتب السبب والحساب اللي ترجع عليه الفلوس.\n3. الشركة بتراجع الطلب حسب سياسة الإلغاء المكتوبة في تفاصيل الرحلة، ولو وافقت بترجع ليك المبلغ مباشرة، ورقم التحويل بيظهر في تذكرتك.\nتغيير اليوم أو الرحلة: اطلب إلغاء واحجز من جديد. لو في مشكلة، أحوّلك للإدارة.', actions: [{ label: 'حجوزاتي', href: '#/my' }], handoff: true },
    complaint: { text: 'آسفين جداً على الحصل 🙏 اكتب لي رقم الحجز (لو عندك) والحصل بالتفصيل، وأنا بحوّل شكوتك للإدارة طوالي وبيتواصلوا معاك.', handoff: true },
    human: { text: 'حاضر، بحوّلك للإدارة. اكتب اسمك ورقم جوالك والموضوع في النموذج، وبيتواصلوا معاك في أقرب وقت.', handoff: true },
    company: { text: `أهلاً بيك، أنا خالد من خدمة الشركات 🤝\n• الانضمام: إدارة زول سيوبر بتعمل حساب لشركتك، وأول ${p.sub_trial_days} يوم مجاناً.\n• الدفع: المسافرين بيحوّلوا لحسابك مباشرة، وإنت تأكد الإيصالات من لوحتك.\n• ما في عمولة على التذاكر: كل فلوس التذاكر ليك.\n• المحفظة: تشحنها مقدماً وتشتري منها الاشتراك والتوثيق والإبراز.\n• «احجز لأهلك»: المغترب بيدفع لحساب زول سيوبر، والإدارة بتحوّل ليك حق التذاكر كامل يومياً.\n• الاشتراك الشهري: ${money(p.sub_month)}.\n• التوثيق (العلامة الزرقاء): شهر ${money(p.verify_1)}، 3 أشهر ${money(p.verify_3)}، 6 أشهر ${money(p.verify_6)}.\n• الإبراز أعلى القائمة: أسبوع ${money(p.promo_7)}، شهر ${money(p.promo_30)}.\nلو داير تسجّل شركتك، اكتب اسم الشركة ورقمك وبحوّلك للإدارة.`, handoff: true },
    badges: { text: '• العلامة الزرقاء ✓ جنب اسم الشركة يعني إنها «شركة موثّقة» في زول سيوبر، وبياناتها مراجعة من الإدارة.\n• «مميّزة» يعني الشركة مختارة تظهر رحلاتها أول القائمة. الحجز والدفع والتذكرة نفس الخطوات في كل الشركات.' },
    greet: { text: 'أهلاً وسهلاً بيك في زول سيوبر 🌊 أنا سارة من الاستقبال. داير تحجز رحلة، ولا تتابع حجزك، ولا عندك سؤال؟', actions: [{ label: 'داير أحجز رحلة', send: 'داير أحجز رحلة' }, { label: 'متابعة حجزي', send: 'داير أتابع حجزي' }, { label: 'احجز لأهلي', send: 'داير أحجز لأهلي' }] },
  };
  return A[intent];
}

// أسئلة لوحة الشركة: موضوع محدد ← جواب محدد مع رابط للصفحة
const CO_TOPICS = [
  ['verify', ['توثيق', 'موثق', 'موثقه', 'العلامه', 'علامه زرقاء', 'الزرقاء']],
  ['promo', ['اعلان', 'اعلانات', 'ابراز', 'مميز', 'مميزه', 'اعلي القائمه', 'فوق', 'اول القائمه']],
  ['sub', ['اشتراك', 'الاشتراك', 'شهريه', 'التجربه']],
  ['commission', ['عموله', 'العموله', 'نسبه', 'خصم', 'بتخصموا', 'رسوم', 'مستحقات', 'مستحقاتي', 'تحويل الاهل', 'احجز لاهلك']],
  ['wallet', ['محفظه', 'المحفظه', 'رصيد', 'شحن', 'اشحن', 'سالب']],
  ['receipts', ['ايصال', 'ايصالات', 'اكد', 'تاكيد', 'ارفض', 'رفض', 'رقم العمليه']],
  ['account', ['حساب الاستلام', 'حسابي البنكي', 'بنكك', 'بنك', 'رقم الحساب']],
  ['closed', ['موقوف', 'مقفول', 'ما ظاهر', 'ما ظاهره', 'ما بيحجزوا', 'متوقف', 'الحجز مقفول']],
  ['inspector', ['مضيف', 'كمساري', 'مشرف', 'مشرفين', 'المشرفون']],
  ['trips', ['رحله جديده', 'اضيف رحله', 'انشئ رحله', 'بص جديد', 'اضيف بص', 'اسعار مؤقته', 'زياده سعر']],
];
function companyTopic(t) {
  const has = (k) => (' ' + t + ' ').includes(' ' + k + ' ') || (k.includes(' ') && t.includes(k)) || t.split(' ').some((w) => w === k || w === 'و' + k || w === 'ال' + k);
  const hit = CO_TOPICS.find(([, ks]) => ks.some(has));
  if (!hit) return null;
  const p = commerce.pricing();
  const fee = commerce.familyFeePerTicket(p);
  const go = (label, view) => [{ label, href: `#/${view}` }];
  return {
    verify: { text: `التوثيق بيدّي شركتك علامة زرقاء ✓ جنب اسمها في كل الرحلات والتذاكر، والمسافر بيثق فيها أكتر.\nالأسعار: شهر ${money(p.verify_1)}، 3 أشهر ${money(p.verify_3)}، 6 أشهر ${money(p.verify_6)}.\nتشتريه من «المحفظة والاشتراك» ويتخصم من رصيدك، ولو عندك توثيق شغّال المدة بتتضاف فوقه.`, actions: go('اشترِ التوثيق', 'wallet') },
    promo: { text: `الإبراز بيخلي رحلاتك تظهر أول القائمة في البحث مع شارة «مميّزة».\nالأسعار: أسبوع ${money(p.promo_7)}، شهر ${money(p.promo_30)}.\nتشتريه من «المحفظة والاشتراك»، والمدة بتتضاف فوق أي إبراز شغّال.`, actions: go('فعّل الإبراز', 'wallet') },
    sub: { text: `الاشتراك الشهري ${money(p.sub_month)}، وأول ${p.sub_trial_days} يوم مجاناً لكل شركة جديدة.\nلو انتهى الاشتراك بتتقفل الحجوزات الجديدة لحدي ما تجدده من «المحفظة والاشتراك» (بيتخصم من الرصيد).`, actions: go('جدّد الاشتراك', 'wallet') },
    commission: { text: `ما في عمولة على التذاكر — كل فلوس التذاكر ليك، والمسافر بيحوّلها لحسابك مباشرة.\nزول سيوبر بتكسب من الاشتراك والتوثيق والإبراز اللي بتشتريها من محفظتك، ومن رسوم خدمة «احجز لأهلك» (${money(fee)} للتذكرة) اللي بيدفعها المغترب.\nفي «احجز لأهلك» المغترب بيدفع لحساب زول سيوبر، ونحن بنحوّل ليك حق التذاكر كامل يومياً — بتشوفه في «مستحقاتي من زول سيوبر».`, actions: go('مستحقاتي', 'payouts') },
    wallet: { text: `المحفظة رصيد مقدّم بتشتري منه الاشتراك والتوثيق والإبراز — ما في أي خصم تلقائي على حجوزاتك.\nللشحن: حوّل لحساب زول سيوبر الظاهر في «المحفظة» (أقل مبلغ ${money(p.min_topup)})، اكتب المبلغ ورقم العملية وارفع الإيصال، والإدارة بتراجعه وتضيفه.`, actions: go('افتح المحفظة', 'wallet') },
    receipts: { text: 'من «الحجوزات والإيصالات» بتشوف كل حجز: الركاب واحد واحد بإثباتاتهم، رقم العملية، صورة الإيصال، وتفاصيل الرحلة.\nراجع إن المبلغ ورقم العملية وصلوا حسابك فعلاً، بعدها اضغط «تأكيد» فتطلع التذكرة ورمز المضيف للمسافر. لو الإيصال غلط اضغط «رفض» واكتب السبب.\nحجوزات «احجز لأهلك» فلوسها في حساب زول سيوبر، فالإدارة هي البتأكدها، وإنت بتشوفها بس.', actions: go('افتح الحجوزات', 'orders') },
    account: { text: 'حساب الاستلام هو الحساب اللي المسافرين بيحوّلوا عليه مباشرة. حدّثه من «حساب الاستلام وكلمة المرور» (البنك، رقم الحساب، اسم صاحب الحساب). بدونه الحجز ما بيتفتح لشركتك.', actions: go('حساب الاستلام', 'account') },
    closed: { text: 'الحجز بيتفتح لشركتك لما تكون الأربعة دي تمام:\n1. الشركة مفعّلة من الإدارة.\n2. حساب الاستلام مكتوب.\n3. الاشتراك شغّال.\n4. رصيد المحفظة ما سالب.\nالسبب بالضبط ظاهر في الشريط الأصفر فوق لوحتك.', actions: go('المحفظة والاشتراك', 'wallet') },
    inspector: { text: 'من «المشرفون» تضيف المضيف برقم جواله وكلمة مرور. هو بيفتح تطبيق المضيف، يختار الرحلة، ويمسح الـ QR أو يكتب رمز المضيف (حرف و4 أرقام)، وبيشتغل حتى بدون نت.', actions: go('المشرفون', 'inspectors') },
    trips: { text: 'من «رحلة جديدة» تختار الخط والبص والتاريخ والسعر، والمقاعد بتطلع تلقائياً من البص. البصات تضيفها من «البصات»، والزيادات المؤقتة (أعياد مثلاً) من «الأسعار المؤقتة».', actions: go('رحلة جديدة', 'new') },
  }[hit[0]];
}

const FALLBACK = {
  text: 'ما فهمت سؤالك كويس 🙏 ممكن توضّح أكتر؟ أو اختار واحدة من ديل:',
  actions: [{ label: 'داير أحجز رحلة', send: 'داير أحجز رحلة' }, { label: 'متابعة حجزي', send: 'داير أتابع حجزي' }, { label: 'الدفع', send: 'كيف أدفع' }, { label: 'كلّم الإدارة', send: 'عايز أكلم الإدارة' }],
};

// ---------- الدماغ ----------
async function reply({ message, context = {}, audience = 'passenger' }) {
  const raw = String(message || '').slice(0, 800);
  const t = norm(raw);
  const ctx = { ...context };
  // المدير التنفيذي ما بيرد على العملاء، ومفتاح غير معروف يرجع للاستقبال
  if (ctx.employee && (!EMPLOYEES[ctx.employee] || EMPLOYEES[ctx.employee].exec)) delete ctx.employee;
  const cities = allCities();
  const scores = detectIntent(t);
  let intent = scores[0] ? scores[0].id : null;
  let emp = scores[0] ? scores[0].emp : null;

  // استخراج البيانات من الرسالة
  const found = findCities(raw, cities);
  const date = findDate(raw);
  const ref = findRef(raw);
  const ph = findPhone(raw);
  const count = findCount(raw);
  if (count) ctx.count = Math.min(6, count);
  if (ref) ctx.ref = ref;
  if (ph && (ref || ctx.ask === 'phone' || ctx.intent === 'order_status')) ctx.phone = ph;

  // إذا كنا ننتظر جواباً محدداً، نكمل نفس الموضوع
  const awaiting = ctx.ask;
  if (awaiting === 'from' && found.count === 1 && !found.from) { found.from = found.to; found.to = null; }
  if (found.from) ctx.from = found.from;
  if (found.to) ctx.to = found.to;
  if (awaiting === 'from' && found.from && !found.to && ctx.to && ctx.to.id === found.from.id) ctx.from = found.from;
  if (date) ctx.date = date;

  // مدينة واحدة وحدها لا تعني سؤالاً عن رحلة إلا إذا كانت الرسالة قصيرة أو فيها كلام سفر أو كنا ننتظرها
  const words = t.split(' ').length;
  const travelWords = scores.some((s) => ['trip', 'price', 'seats', 'how_book'].includes(s.id));
  const hasTripData = found.count >= 2
    || (found.count === 1 && (travelWords || words <= 3 || ['from', 'to'].includes(awaiting)))
    || (date && (ctx.from || ctx.to) && (travelWords || awaiting === 'date' || words <= 3));
  if (ref && (!intent || intent === 'trip' || intent === 'greet')) { intent = 'order_status'; emp = 'sara'; }
  if (!intent && awaiting && ['from', 'to', 'date'].includes(awaiting) && (found.count || date)) intent = 'trip';
  if (!intent && awaiting && ['ref', 'phone'].includes(awaiting) && (ref || ph)) intent = 'order_status';
  if ((intent === 'trip' || intent === 'price' || intent === 'seats' || intent === 'greet' || !intent) && hasTripData) intent = 'trip';
  if (intent === 'price' && !(ctx.from || ctx.to)) { /* سعر بدون خط: نسأل عن الخط */ intent = 'trip'; }
  if (intent === 'payment' && scores.some((s) => s.id === 'order_status') && (ref || ctx.ref)) intent = 'order_status';
  // الشركات: في لوحة الشركة خالد هو المسؤول عن كل ما يخص الشركة، ويجاوب على الموضوع المحدد
  if (audience === 'company' && intent !== 'thanks' && intent !== 'human') {
    const co = companyTopic(t);
    if (co) {
      ctx.employee = 'khalid';
      delete ctx.ask;
      return { employee: { key: 'khalid', name: EMPLOYEES.khalid.name, role: EMPLOYEES.khalid.role }, text: co.text, actions: co.actions || [], handoff: false, context: ctx };
    } emp = 'khalid'; if (!intent || ['greet', 'payment', 'trip'].includes(intent)) intent = 'company'; }
  if (intent) emp = (INTENTS.find((i) => i.id === intent) || {}).emp || emp;
  if (audience === 'company' && intent !== 'thanks' && intent !== 'human') emp = 'khalid';

  let out;
  if (intent === 'trip' || intent === 'price') {
    emp = 'omar';
    out = answerTrips(ctx);
  } else if (intent === 'order_status') {
    emp = 'sara';
    out = answerOrder(ctx);
    if (out.reset) for (const k of out.reset) delete ctx[k];
  } else if (intent === 'thanks') {
    const e = EMPLOYEES[ctx.employee] || EMPLOYEES.sara;
    emp = e.key;
    out = { text: `العفو يا غالي 🙏 أي وقت تحتاجنا نحن هنا. رحلة سعيدة إن شاء الله — ${e.name}.`, done: true };
  } else if (intent) {
    out = kb(intent, ctx);
  }
  if (!out) {
    // سؤال خارج المعروف: نحاول بالذكاء الاصطناعي إن كان مفعّلاً، وإلا نعرض الخيارات
    const ai = await llm.answer({ message: raw, employee: EMPLOYEES[ctx.employee] || EMPLOYEES.sara, audience });
    out = ai ? { text: ai } : FALLBACK;
    emp = ctx.employee || (audience === 'company' ? 'khalid' : 'sara');
    intent = 'fallback';
  }

  const employee = EMPLOYEES[emp] || EMPLOYEES.sara;
  const switched = context.employee && context.employee !== employee.key;
  ctx.employee = employee.key;
  ctx.intent = intent;
  ctx.ask = out.ask || null;
  if (out.done && intent === 'trip') { delete ctx.ask; }
  const intro = switched ? `معاك ${employee.name} (${employee.role}).\n` : '';
  try {
    db.get().prepare('INSERT INTO ai_log (employee, audience, intent, handoff, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(employee.key, audience === 'company' ? 'company' : 'passenger', String(intent || ''), out.handoff ? 1 : 0, Date.now());
  } catch { /* السجل ما يوقف الرد */ }
  return {
    employee,
    intent,
    text: intro + out.text,
    actions: out.actions || [],
    handoff: Boolean(out.handoff),
    context: ctx,
  };
}

function createTicket({ employee, name, phone, message, transcript, audience }) {
  const r = db.get().prepare(`INSERT INTO support_tickets (employee, name, phone, audience, message, transcript, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(employee, name, phone, audience, message, transcript, Date.now());
  return Number(r.lastInsertRowid);
}

module.exports = { reply, EMPLOYEES, createTicket, detectIntent };
