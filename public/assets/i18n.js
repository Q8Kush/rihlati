// اللغة الإنجليزية لتطبيق المسافر: ترجمة الواجهة وهي بتتغير (بدون لمس بيانات الشركات والمسافرين)
const KEY = 'rh_lang';
export const lang = () => { try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'ar'; } catch { return 'ar'; } };
export function setLang(l) { try { localStorage.setItem(KEY, l === 'en' ? 'en' : 'ar'); } catch { /* */ } location.reload(); }

// جمل كاملة
const EXACT = {
  'احجز مقعدك': 'Book a seat', 'تذاكري': 'My tickets', 'شاركنا رأيك': 'Share feedback', 'تواصل معنا': 'Contact us', 'ركن المسافر': 'Traveler hub',
  'الأقسام': 'Sections', 'وين ماشي؟': 'Where to?', 'من': 'From', 'إلى': 'To', 'بدّل الاتجاه': 'Swap', 'تاريخ السفر': 'Travel date', 'اليوم': 'Today', 'بكرة': 'Tomorrow',
  'تاريخ آخر': 'Other date', 'عدد الركاب': 'Passengers', 'راكب واحد': '1 passenger', 'ابحث عن رحلة': 'Search trips', 'احجز لأهلي': 'Book for family',
  'الحافلة (الشركة)': 'Bus company', 'كل الشركات': 'All companies', 'ما في شركات على المسار دا حالياً': 'No companies on this route yet', 'ما في رحلات': 'No trips',
  'مسارات شائعة': 'Popular routes', 'رحلتك القادمة': 'Your next trip', 'رحلاتك القادمة': 'Your upcoming trips', 'مقاعد مضمونة': 'Guaranteed seats',
  'المقعد ما بيتباع مرتين، وتذكرتك فيها QR ورمز للمضيف': "A seat is never sold twice; your ticket has a QR and a host code",
  'تدفع للشركة مباشرة': 'Pay the company directly', 'بتحوّل لحساب شركة النقل نفسها وترفع الإيصال': "Transfer to the bus company's own account and upload the receipt",
  'احجز لأهلك': 'Book for family', '«احجز لأهلك»: وأنت في الغربة، والتذكرة تصل واتسابهم. تُضاف رسوم خدمة بسيطة على كل تذكرة': '“Book for family”: from abroad, the ticket reaches their WhatsApp. A small service fee applies per ticket',
  'تنزيل التطبيق': 'Install app', 'مقعدك مضمون بين مدن السودان': 'Your guaranteed seat between Sudan cities', 'صباح الخير': 'Good morning', 'مساء الخير': 'Good evening',
  'مساء الخير 👋': 'Good evening 👋', 'صباح الخير 👋': 'Good morning 👋',
  // النتائج
  'الأرخص': 'Cheapest', 'الأسرع': 'Fastest', 'الأعلى تقييماً': 'Top rated', 'الأقرب موعداً': 'Earliest', 'ترتيب النتائج': 'Sort results', 'أي وقت': 'Any time',
  'صباحاً': 'Morning', 'بعد الظهر': 'Afternoon', 'مساءً': 'Evening', 'ليلاً': 'Night', 'اختار تاريخاً آخر': 'Pick another date', 'ما في رحلات في هذا اليوم': 'No trips on this day',
  'جرّب يوماً آخر من الأيام فوق': 'Try another day above', 'جديدة — بدون تقييم بعد': 'New — no ratings yet', 'بدون تقييم': 'No ratings', 'مميّزة': 'Featured', '🏅 نخبة': '🏅 Elite',
  '🏅 نخبة زول سيوبر': '🏅 Zol Super Elite', 'تقييم عالي والتزام بالمواعيد': 'High rating & punctual',
  // التفاصيل
  'تفاصيل الرحلة': 'Trip details', 'القيام': 'Departure', 'الوصول المتوقع': 'Expected arrival', 'المقاعد الفاضية': 'Seats left', 'البص': 'Bus', 'القطار': 'Train',
  'الحضور للمحطة': 'Be at station', 'السعر للراكب': 'Price per passenger', 'الخدمات': 'Amenities', 'الأمتعة': 'Baggage', 'الإلغاء والاسترداد': 'Cancellation & refunds',
  'آراء المسافرين': 'Reviews', 'اختار المقاعد': 'Choose seats', 'نقاط الركوب والنزول': 'Boarding & drop-off points', 'محطة القيام': 'Departure station',
  'لسه ما في تقييمات. التقييم بيكون من مسافرين ركبوا فعلاً.': 'No reviews yet. Only real travelers can review.',
  'ما كتبت الشركة سياسة أمتعة. اسألها قبل السفر.': 'No baggage policy yet. Ask the company before you travel.',
  'تكييف': 'A/C', 'واي فاي': 'Wi-Fi', 'شاحن جوال': 'Phone charger', 'مياه': 'Water', 'وجبة': 'Meal', 'حمّام': 'Toilet', 'شاشة': 'Screen', 'مقاعد مريحة': 'Reclining seats',
  // المقاعد
  'اختار مقعدك': 'Choose your seat', 'اختار مقعداً واحداً من المقاعد البيضاء': 'Pick one of the white seats', 'فاضي': 'Free', 'محجوز': 'Taken', 'محجوز لسيدة': 'Taken by a woman',
  'مقعدك': 'Your seat', 'الأمام': 'Front', 'متابعة': 'Continue', 'لم تختر بعد': 'Not chosen yet', 'اختار مقعداً واحداً': 'Pick one seat', 'اختار مقعداً آخر': 'Pick another seat',
  'مسافرة لوحدك؟ المقاعد الوردية محجوزة لسيدات، تقدري تختاري جنبهن.': 'Travelling alone? Pink seats are taken by women — you can sit next to them.',
  // البيانات
  'بيانات الركاب': 'Passenger details', 'صاحب الحجز': 'Booking contact', 'اسمك': 'Your name', 'رقم واتساب': 'WhatsApp number', 'الراكب': 'Passenger', 'أنا الراكب': "I'm the passenger",
  'الاسم كما في البطاقة': 'Name as on ID', 'رقم واتساب الراكب': "Passenger's WhatsApp", 'إثبات الشخصية': 'ID type', 'رقم الإثبات': 'ID number', 'بطاقة قومية': 'National ID card',
  'رقم وطني': 'National number', 'جواز سفر': 'Passport', 'رخصة قيادة': 'Driving licence', 'يطابقه المضيف مع الإثبات عند الصعود': 'The host checks it against your ID when boarding',
  'راجل': 'Man', 'سيدة': 'Woman', '(اختياري — يساعد المسافرات يختاروا جنب سيدة)': '(optional — helps women choose a seat next to a woman)', 'اختياري': 'Optional',
  'مرافق بدون إثبات': 'Companion without ID', 'هذا الراكب هو المسؤول عن أي مرافق في الحجز': 'This passenger is responsible for any companions',
  'طفل أو كبير سن مسافر مع الراكب الأول، يُسجَّل برقمه وإثباته': "A child or elderly person travelling with the first passenger, registered under their number and ID",
  'التذكرة تُرسل لك وللراكب': 'The ticket is sent to you and the passenger', 'مسافرين محفوظين في جوالك — اضغط عشان تعبي بياناتهم': 'Saved travelers on this phone — tap to fill in',
  'وين بتركب ووين بتنزل؟': 'Where do you board and get off?', 'نقطة الركوب': 'Boarding point', 'نقطة النزول': 'Drop-off point',
  '🔄 خليها تذكرة مرنة': '🔄 Make it a flexible ticket', 'التذكرة المرنة': 'Flexible ticket', 'وجبات ومشروبات للرحلة': 'Meals & drinks for the trip',
  'اطلبها هسي مع التذكرة وتدفعها مع المبلغ، والشركة بتسلّمها ليك في الرحلة': 'Order now with your ticket and pay together; the company hands them to you on board',
  '🍱 وجبات': '🍱 Meals', '☕ مشروبات ساخنة': '☕ Hot drinks', '🥤 مشروبات باردة': '🥤 Cold drinks', '🍪 سناكات': '🍪 Snacks', 'الوجبات والمشروبات': 'Meals & drinks',
  'المجموع': 'Total', 'احجز وادفع': 'Book & pay', 'بعد الضغط يُحجز لك المقعد مؤقتاً حتى ترسل إيصال التحويل': 'Your seat is held while you send the transfer receipt',
  'رسوم «احجز لأهلك»': '“Book for family” fee', 'نحجز لك المقعد…': 'Holding your seat…', 'أنقص': 'Less', 'زِد': 'More',
  // الدفع
  'الدفع': 'Payment', 'حوّل المبلغ لحساب الشركة': "Transfer to the company's account", 'المقعد محجوز لك لمدة': 'Your seat is held for', 'لحين إرسال الإيصال': 'until you send the receipt',
  'ارفع صورة إيصال التحويل': 'Upload the transfer receipt', 'رقم العملية (من إشعار التحويل)': 'Transaction number (from the transfer notice)', 'أرسل الإيصال ورقم العملية': 'Send receipt & transaction number',
  'نسخ الرقم': 'Copy number', 'اكتب رقم الحجز في خانة التعليق': 'Write the booking number in the transfer note', 'رقم الحجز': 'Booking number', 'رقم الحساب': 'Account number',
  'اسم صاحب الحساب': 'Account holder', 'اسم البنك': 'Bank', 'المبلغ المطلوب': 'Amount due', 'تم نسخ رقم الحساب': 'Account number copied', 'نرسل الإيصال…': 'Sending receipt…',
  'وصل الإيصال، نراجعه الآن': 'Receipt received — under review', 'اضغط لتغيير الصورة': 'Tap to change the photo', 'اكتب رقم العملية كما يظهر في إشعار التحويل': 'Type the transaction number as shown in the transfer notice',
  'استلمنا الإيصال ورقم العملية، والشركة تراجعه الآن. التذكرة تظهر هنا بعد التأكيد، والصفحة تتحدّث تلقائياً.': 'We received your receipt; the company is reviewing it. Your ticket appears here once confirmed — this page refreshes automatically.',
  'انتهت مهلة الدفع وتحرّر المقعد. تقدر تحجز من جديد.': 'Payment time ran out and the seat was released. You can book again.', 'احجز من جديد': 'Book again',
  // التذكرة
  'تذكرتك جاهزة': 'Your ticket is ready', 'تذاكرك جاهزة': 'Your tickets are ready', 'تذكرة إلكترونية': 'E-ticket', 'الاسم': 'Name', 'الوجهة': 'Route', 'التاريخ': 'Date',
  'المقعد': 'Seat', 'الحضور': 'Check-in', 'قيمة التذكرة': 'Fare', 'رقم اللوحة': 'Plate no.', 'الهاتف': 'Phone', 'المحطة': 'Station', 'الحجز:': 'Booking:', 'تم الدفع ✓': 'Paid ✓',
  'صعد الراكب ✓': 'Boarded ✓', 'رمز المضيف': 'Host code', 'يرسل يوم الرحلة': 'Sent on travel day', 'ما في كاميرا؟ قول الرمز للمضيف وبس': 'No camera? Just tell the host the code',
  'أرسل التذكرة على واتساب': 'Send ticket on WhatsApp', 'مشاركة رابط التذكرة': 'Share ticket link', 'طباعة': 'Print', '📅 أضف للتقويم': '📅 Add to calendar',
  '↩︎ احجز رحلة العودة': '↩︎ Book the return trip', '🧭 وريني الطريق للمحطة': '🧭 Directions to the station', '🍽️ طلباتك في الرحلة': '🍽️ Your on-board order',
  'ألغت الشركة هذه الرحلة. سنتواصل معك لإرجاع المبلغ.': 'The company cancelled this trip. We will contact you about your refund.', 'ألغت الشركة هذه الرحلة.': 'The company cancelled this trip.',
  'بدون إنترنت': 'Offline', 'باصات': 'Buses', 'قطارات': 'Trains',
  // بعد الحجز
  'حالة الرحلة': 'Trip status', 'افتح على الخريطة': 'Open map', 'الموقع بيظهر هنا لما جوال المضيف يرسله.': "The location shows here once the host's phone sends it.",
  '🔔 نبهني قبل الوصول': '🔔 Alert me before arrival', 'تمام، بنبهك لما تقرب توصل': "OK — we'll alert you when you're close", 'شارك الرحلة مع أهلك': 'Share the trip with family',
  'رابط فيه حالة الرحلة وموقع البص أثناء الطريق ووقت الوصول المتوقع — بدون بياناتك الشخصية.': 'A link with trip status, live bus location and ETA — without your personal data.',
  'إرسال على واتساب': 'Send on WhatsApp', 'مشاركة': 'Share', 'قيّم رحلتك': 'Rate your trip', 'تعليقك (اختياري)': 'Your comment (optional)', 'إرسال التقييم': 'Send rating',
  'تقييمك بيساعد المسافرين يختاروا، وبيظهر باسمك الأول فقط.': 'Your rating helps others choose and shows your first name only.', 'تقييمك': 'Your rating', 'شكراً على تقييمك': 'Thanks for your rating',
  'رد الشركة:': 'Company reply:', 'طلب الإلغاء': 'Cancellation request', 'طلب إلغاء الحجز': 'Cancel booking', 'طلب إلغاء الحجز واسترداد المبلغ': 'Request cancellation & refund',
  'سبب الإلغاء': 'Reason', 'ترجّع الفلوس على (البنك ورقم الحساب أو المحفظة)': 'Refund to (bank & account number or wallet)', 'إرسال الطلب': 'Send request', 'رجوع': 'Back',
  'تحت المراجعة': 'Under review', 'اتوافق — الشركة بترجع المبلغ': 'Approved — the company will refund you', 'المبلغ اترجع': 'Refunded', 'مرفوض': 'Rejected',
  'المبلغ المسترد': 'Refund amount', 'رقم التحويل': 'Transfer number', 'وصل طلبك للشركة': 'Your request reached the company',
  'الشركة بتراجع طلبك حسب سياسة الإلغاء، ولو اتوافق بترجع ليك المبلغ مباشرة على الحساب اللي تكتبه. التذكرة بتفضل شغالة لحدي ما الشركة توافق.': 'The company reviews your request under its cancellation policy and, if approved, refunds you directly. Your ticket stays valid until then.',
  '🔄 تذكرة مرنة': '🔄 Flexible ticket', 'اختار موعد جديد': 'Pick a new time', 'اختار الموعد الجديد': 'Pick the new time', 'تقدر تغيّر': 'Changeable', 'مقفولة': 'Locked',
  'اتغيّر الموعد': 'Time changed', 'غيّر الموعد': 'Change time', 'تأكيد تغيير الموعد؟ بيتغير رمز المضيف والـ QR، والتغيير ما بيتكرر.': 'Confirm the change? Your host code and QR will change, and you can only change once.',
  'ما في رحلات متاحة بنفس السعر أو أقل في الـ30 يوم الجاية.': 'No trips at the same price or less in the next 30 days.', 'تأكيد': 'Confirm',
  '🧳 المفقودات': '🧳 Lost & found', 'نسيت حاجة في البص؟ بلّغ هنا': 'Left something on the bus? Report it', 'بلاغ غرض مفقود': 'Report a lost item', 'وصف الغرض': 'Item description',
  'اوصف الغرض كويس (اللون، النوع، وين كان قاعد). الشركة والمضيف بيشوفوا البلاغ ويردوا عليك هنا.': 'Describe the item (colour, type, where it was). The company and host will see it and reply here.',
  'إرسال البلاغ': 'Send report', 'وصل بلاغك للشركة': 'Your report reached the company', 'قيد البحث': 'Searching', 'لقيناه': 'Found', 'اتسلّم': 'Returned', 'ما لقيناه': 'Not found',
  // حجوزاتي
  'حجوزاتي': 'My bookings', 'القادمة': 'Upcoming', 'السابقة': 'Past', 'الملغية': 'Cancelled', 'ابحث عن حجز': 'Find a booking', 'ابحث عن حجز برقمه': 'Find a booking by number',
  'رقم الهاتف المستخدم في الحجز': 'Phone used for booking', 'اعرض الحجز': 'Show booking', 'ما عندك حجوزات على هذا الموبايل': 'No bookings on this phone',
  'لما تحجز، حجزك بيتحفظ هنا تلقائياً. لو حجزت من جوال تاني، ابحث عنه برقم الحجز تحت.': 'Your bookings are saved here automatically. Booked on another phone? Search by booking number below.',
  'احجز رحلة': 'Book a trip', 'ما عندك رحلات قادمة': 'No upcoming trips', 'ما في رحلات سابقة': 'No past trips', 'ما في حجوزات ملغية': 'No cancelled bookings',
  'الحجوزات المحفوظة على هذا الموبايل': 'Bookings saved on this phone', 'افتح التذكرة ←': 'Open ticket →', 'أكمل الدفع ←': 'Complete payment →', 'نراجع إيصالك ←': 'Reviewing your receipt →',
  'قيّم رحلتك ←': 'Rate your trip →', 'صعد': 'Boarded', 'مكتملة': 'Completed', 'الحجوزات': 'Bookings',
  // المجتمع
  'اقتراحاتكم وآراؤكم بتطوّر زول سيوبر': 'Your ideas make Zol Super better', 'عندك اقتراح أو رأي؟ اكتبه هنا…': 'Got an idea or opinion? Write it here…', 'اكتب منشورك': 'Write your post',
  'نوع المنشور': 'Post type', '💡 اقتراح': '💡 Idea', '❤️ شكر': '❤️ Thanks', '❓ سؤال': '❓ Question', '⚠️ شكوى': '⚠️ Complaint', 'اسمك (يظهر للناس)': 'Your name (public)',
  'مسافر': 'Traveler', 'انشر': 'Post', 'ننشر…': 'Posting…', 'الأحدث': 'Newest', 'الأكثر إعجاباً': 'Most liked', 'ترتيب المنشورات': 'Sort posts', 'تصفية': 'Filter', 'الكل': 'All',
  'اقتراحات': 'Ideas', 'شكر': 'Thanks', 'أسئلة': 'Questions', 'شكاوى': 'Complaints', 'اقتراح': 'Idea', 'سؤال': 'Question', 'شكوى': 'Complaint', 'إعجاب': 'likes', 'تعليق': 'comments',
  'لسه ما في منشورات هنا': 'No posts yet', 'كن أول واحد يكتب اقتراحه 👆': 'Be the first to share an idea 👆', 'ما في تعليقات بعد': 'No comments yet', 'إرسال': 'Send',
  'اكتب تعليقك…': 'Write a comment…', 'اعرض أكثر': 'Show more', 'هسي': 'just now', 'أمس': 'yesterday', 'اتنشر — شكراً على مشاركتك': 'Posted — thanks for sharing',
  'ما تكتب رقم جوالك أو بيانات حجزك هنا — للمشاكل الخاصة استخدم «الدعم».': "Don't post your phone or booking details here — use Contact us for private issues.",
  '📌 مثبّت': '📌 Pinned',
  // ركن المسافر
  'كل اللي تحتاجه في مكان واحد': 'Everything you need in one place', 'رحلة جديدة بين المدن': 'A new intercity trip', 'تذاكري وحجوزاتي': 'My tickets & bookings',
  'القادمة والسابقة والملغية': 'Upcoming, past & cancelled', 'لو حجزت من جوال تاني': 'If you booked on another phone', 'اكتب اقتراحك وشوف آراء المسافرين': "Share ideas and read other travelers' views",
  'سارة وفريقها يردوا عليك فوراً': 'Sara and team reply instantly', 'شارك زول سيوبر مع أهلك وأصحابك': 'Share Zol Super with family & friends', 'رابط التطبيق على واتساب': 'App link on WhatsApp',
  'عندك شركة نقل؟': 'Own a bus company?', 'سجّل شركتك وبيع تذاكرك أونلاين': 'Register and sell tickets online', 'نزّل التطبيق على جوالك': 'Install the app on your phone',
  'يفتح أسرع ويشتغل بدون إنترنت في الطريق': 'Opens faster and works offline on the road', 'كيف تحجز؟': 'How to book?',
  'اختار من وين لوين واليوم والشركة': 'Choose from, to, date and company', 'اختار مقعدك من خريطة البص، وأضف وجبتك لو داير': 'Pick your seat on the bus map and add a meal if you like',
  'حوّل المبلغ لحساب الشركة وارفع الإيصال ورقم العملية': "Transfer to the company's account and upload the receipt & transaction number",
  'تجيك التذكرة فيها QR ورمز المضيف، وتقدر تشاركها على واتساب': 'Get a ticket with QR and host code — share it on WhatsApp',
  'زول سيوبر · تذاكر السفر بين مدن السودان': 'Zol Super · Intercity travel tickets in Sudan',
  'احجز مقعدك في البصات والقطارات بين مدن السودان، وادفع لحساب الشركة مباشرة.': "Book bus and train seats between Sudan's cities and pay the company directly.",
  'اللغة': 'Language', 'اختار': 'Pick', '0912345678 أو +966…': '0912345678 or +966…', 'مثال: 1234567890': 'e.g. 1234567890', 'اللغة: English': 'Language: English', 'اللغة: العربية': 'Language: Arabic',
  // الدعم
  'تتبع الرحلة': 'Track trip', 'اكتب سؤالك هنا…': 'Type your question…', 'رسالتك': 'Your message', 'تحويل للإدارة': 'Contact admin', 'متابعة حجزي': 'Track my booking',
  'داير أحجز رحلة': 'I want to book a trip', 'داير أتابع حجزي': 'Track my booking', 'داير أحجز لأهلي': 'Book for my family',
  'أهلاً وسهلاً بيك في زول سيوبر 🌊 أنا سارة من الاستقبال. معاي عمر للرحلات والشكاوى، ونورة لاحجز لأهلك والمرافقين والتذاكر. اسألنا أي حاجة.': "Welcome to Zol Super 🌊 I'm Sara from reception, with Omar for trips & complaints, and Noura for family bookings, companions & tickets. Ask us anything.",
  'سارة': 'Sara', 'عمر': 'Omar', 'نورة': 'Noura', 'يحيى': 'Yahya', 'خالد': 'Khalid', 'الرحلات والشكاوى': 'Trips & complaints', 'احجز لأهلك والتذاكر': 'Family & tickets', 'التذاكر والشكاوى': 'Tickets & complaints', 'الاستقبال والدفع': 'Front desk & payments',
  'الرحلات': 'Trips', 'الشركات': 'Companies', 'يكتب…': 'typing…',
  // عام
  'حصل خطأ، حاول تاني': 'Something went wrong, try again', 'ما في اتصال بالإنترنت، حاول تاني': 'No internet connection, try again', 'حاول تاني': 'Try again',
  'لحظة…': 'One moment…', 'تمام': 'OK', 'حفظ': 'Save', 'اختر': 'Choose', 'الشركة': 'Company', 'غير محدد': 'Not set', 'أقل من دقيقة': 'less than a minute',
  'تم نسخ الرابط': 'Link copied', 'إضافة إلى الشاشة الرئيسية': 'Add to Home Screen', 'تثبيت التطبيق': 'Install app', 'زول سيوبر': 'Zol Super',
  'الحجز مقفول لهذه الرحلة': 'Booking is closed for this trip', 'الحجز مقفول': 'Booking closed', 'اختار مدينتين مختلفتين': 'Choose two different cities',
  'رحلة واحدة': '1 trip', 'رحلتان': '2 trips', 'موقف البصات': 'Bus station', 'تابع رحلتك': 'Follow your trip', 'حالة الرحلة ووقت الوصول، وشاركها مع أهلك': 'Trip status and ETA — share it with family',
};
// كلمات وعبارات داخل نصوص متغيرة (الأطول أولاً)
const PARTS = [
  ['مقعد فاضي', 'seats left'], ['مقعد محجوز', 'seat taken'], ['أقرب رحلة', 'Next trip'], ['وصول متوقع', 'expected arrival'], ['مدة الرحلة حوالي', 'Trip duration about'],
  ['رقم اللوحة', 'plate'], ['المحطة الرئيسية في', 'Main station in'], ['المحطة الرئيسية', 'Main station'], ['للمقعد', 'per seat'], ['كل الشركات', 'All companies'],
  ['ركوب:', 'Board:'], ['نزول:', 'Drop-off:'], ['تقدر تطلب وجبات ومشروبات مع التذكرة', 'You can order meals & drinks with your ticket'], ['تستلمها في البص', 'served on the bus'],
  ['تذكرة مرنة متاحة: غيّر موعدك مرة واحدة لحدي 8 ساعات قبل القيام', 'Flexible ticket available: change once up to 8h before departure'],
  ['تقدر تغيّر الموعد مرة واحدة بدون رسوم، لحدي 8 ساعات قبل القيام', 'Change the time once for free, up to 8h before departure'],
  ['باقي', 'left:'], ['ساعة', 'h'], ['دقيقة', 'min'], ['يوم على الرحلة', 'days to the trip'], ['على القيام', 'to departure'], ['قبل', 'ago'],
  ['الخرطوم', 'Khartoum'], ['أمدرمان', 'Omdurman'], ['بحري', 'Bahri'], ['بورتسودان', 'Port Sudan'], ['عطبرة', 'Atbara'], ['الدامر', 'Ad-Damir'], ['شندي', 'Shendi'],
  ['ود مدني', 'Wad Madani'], ['سنار', 'Sennar'], ['كوستي', 'Kosti'], ['ربك', 'Rabak'], ['القضارف', 'Gedaref'], ['كسلا', 'Kassala'], ['دنقلا', 'Dongola'], ['كريمة', 'Karima'],
  ['مروي', 'Merowe'], ['وادي حلفا', 'Wadi Halfa'], ['الأبيض', 'El Obeid'], ['الدمازين', 'Ad-Damazin'], ['الميناء البري', 'Land Port'],
  ['السبت', 'Sat'], ['الأحد', 'Sun'], ['الاثنين', 'Mon'], ['الثلاثاء', 'Tue'], ['الأربعاء', 'Wed'], ['الخميس', 'Thu'], ['الجمعة', 'Fri'],
  ['يناير', 'Jan'], ['فبراير', 'Feb'], ['مارس', 'Mar'], ['أبريل', 'Apr'], ['مايو', 'May'], ['يونيو', 'Jun'], ['يوليو', 'Jul'], ['أغسطس', 'Aug'], ['سبتمبر', 'Sep'],
  ['أكتوبر', 'Oct'], ['نوفمبر', 'Nov'], ['ديسمبر', 'Dec'], ['راكب واحد', '1 passenger'], ['ركاب', 'passengers'], ['مقاعد', 'seats'], ['مقعد', 'Seat'], ['محجوز', 'taken'],
  ['منشور', 'posts'], ['إعجاب', 'likes'], ['تعليق', 'comments'], ['لوحة', 'Plate'], ['بص', 'Bus'], ['قطار', 'Train'], ['شركة', 'Company'], ['مليون', 'M'], ['ألف', 'k'], ['من', 'from'],
];
const END = '(?=$|[^\\u0600-\\u06FF])';
const TIME = [[new RegExp('(\\d)\\s*ص' + END, 'g'), '$1 AM'], [new RegExp('(\\d)\\s*م' + END, 'g'), '$1 PM'], [new RegExp('(\\d[\\d,]*)\\s*ج' + END, 'g'), '$1 SDG'],
  [new RegExp('(\\d+)\\s*س' + END, 'g'), '$1h'], [new RegExp('(\\d+)\\s*د' + END, 'g'), '$1m'], [/←/g, '→'], [/،/g, ','], [/؟/g, '?']];
// استبدال العبارة كاملة فقط (مش جزء من كلمة)
const PART_RE = PARTS.map(([a, b]) => [new RegExp('(^|[^\\u0600-\\u06FF])' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + END, 'g'), b]);
const AR = /[\u0600-\u06FF]/;
function tr(text) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t || !AR.test(t)) return null;
  if (Object.prototype.hasOwnProperty.call(EXACT, t)) return EXACT[t];
  let out = t;
  for (const [re, b] of PART_RE) out = out.replace(re, (m, pre) => pre + b);
  for (const [re, b] of TIME) out = out.replace(re, b);
  return out === t ? null : out;
}
const ATTRS = ['placeholder', 'aria-label', 'title'];
function walk(root) {
  if (root.nodeType === 3) { const v = tr(root.nodeValue); if (v !== null) root.nodeValue = root.nodeValue.replace(/\S[\s\S]*\S|\S/, v); return; }
  if (root.nodeType !== 1 || root.closest('[data-no-i18n], input, textarea, script, style')) return;
  for (const a of ATTRS) { const v = root.getAttribute && root.getAttribute(a); if (v && AR.test(v)) { const x = tr(v); if (x !== null) root.setAttribute(a, x); } }
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n;
  while ((n = w.nextNode())) {
    if (n.nodeType === 1) {
      if (n.matches('[data-no-i18n], textarea, script, style')) continue;
      for (const a of ATTRS) { const v = n.getAttribute(a); if (v && AR.test(v)) { const x = tr(v); if (x !== null) n.setAttribute(a, x); } }
    } else if (n.parentElement && !n.parentElement.closest('[data-no-i18n], textarea, script, style')) {
      const v = tr(n.nodeValue); if (v !== null) n.nodeValue = n.nodeValue.replace(/\S[\s\S]*\S|\S/, v);
    }
  }
}
export function initI18n() {
  if (lang() !== 'en') return;
  document.documentElement.lang = 'en';
  document.documentElement.dir = 'ltr';
  document.documentElement.classList.add('lang-en');
  walk(document.body);
  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'characterData') { if (AR.test(m.target.nodeValue)) walk(m.target); continue; }
      if (m.type === 'attributes') { walk(m.target); continue; }
      m.addedNodes.forEach((x) => walk(x));
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  // رسائل المتصفح المنبثقة (toast) تمر بنفس الترجمة لأنها عناصر في الصفحة
}
export const t = (s) => (lang() === 'en' ? (tr(s) ?? s) : s);
