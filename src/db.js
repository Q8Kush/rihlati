'use strict';
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cities (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  commission_pct REAL NOT NULL DEFAULT 5 CHECK (commission_pct >= 0 AND commission_pct <= 50),
  active INTEGER NOT NULL DEFAULT 1,
  pay_bank TEXT NOT NULL DEFAULT '',
  pay_account TEXT NOT NULL DEFAULT '',
  pay_holder TEXT NOT NULL DEFAULT '',
  pay_note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('admin','company','inspector')),
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  company_id INTEGER REFERENCES companies(id),
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  CHECK ((role = 'admin' AND company_id IS NULL) OR (role <> 'admin' AND company_id IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS vehicles (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  kind TEXT NOT NULL CHECK (kind IN ('bus','train')),
  label TEXT NOT NULL,
  seat_count INTEGER NOT NULL CHECK (seat_count BETWEEN 4 AND 600),
  active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (company_id, label)
);

CREATE TABLE IF NOT EXISTS trips (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
  from_city_id INTEGER NOT NULL REFERENCES cities(id),
  to_city_id INTEGER NOT NULL REFERENCES cities(id),
  depart_at TEXT NOT NULL,            -- توقيت السودان المحلي: YYYY-MM-DDTHH:MM
  depart_date TEXT NOT NULL,          -- YYYY-MM-DD
  base_price INTEGER NOT NULL CHECK (base_price > 0),
  station TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','cancelled')),
  created_at INTEGER NOT NULL,
  CHECK (from_city_id <> to_city_id)
);
CREATE INDEX IF NOT EXISTS trips_search ON trips (from_city_id, to_city_id, depart_date);
CREATE INDEX IF NOT EXISTS trips_company ON trips (company_id, depart_date);

CREATE TABLE IF NOT EXISTS surcharges (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  label TEXT NOT NULL,
  percent INTEGER NOT NULL CHECK (percent BETWEEN -50 AND 100),
  starts_on TEXT NOT NULL,
  ends_on TEXT NOT NULL,
  CHECK (ends_on >= starts_on)
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  ref TEXT NOT NULL UNIQUE,
  trip_id INTEGER NOT NULL REFERENCES trips(id),
  contact_name TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  for_other INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('held','pending_review','confirmed','rejected','expired','cancelled')),
  hold_expires_at INTEGER,
  receipt_file TEXT,
  payment_ref TEXT,
  reject_reason TEXT,
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  reviewed_by INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS orders_status ON orders (status, hold_expires_at);
CREATE INDEX IF NOT EXISTS orders_trip ON orders (trip_id);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  trip_id INTEGER NOT NULL REFERENCES trips(id),
  seat_no INTEGER NOT NULL CHECK (seat_no >= 1),
  passenger_name TEXT NOT NULL,
  passenger_phone TEXT NOT NULL,
  id_type TEXT NOT NULL DEFAULT '',
  id_number TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','void')),
  travel_date TEXT NOT NULL,
  code TEXT,
  qr_token TEXT,
  boarded_at INTEGER,
  boarded_by INTEGER REFERENCES users(id)
);
-- مقعد واحد لراكب واحد في الرحلة الواحدة
CREATE UNIQUE INDEX IF NOT EXISTS tickets_seat_unique ON tickets (trip_id, seat_no) WHERE status = 'active';
-- رمز المضيف لا يتكرر في نفس يوم السفر على مستوى النظام كله
CREATE UNIQUE INDEX IF NOT EXISTS tickets_code_unique ON tickets (travel_date, code) WHERE code IS NOT NULL;
CREATE INDEX IF NOT EXISTS tickets_order ON tickets (order_id);

CREATE TABLE IF NOT EXISTS settlements (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  day TEXT NOT NULL,
  gross INTEGER NOT NULL,
  commission INTEGER NOT NULL,
  net INTEGER NOT NULL,
  paid_at INTEGER NOT NULL,
  paid_by INTEGER NOT NULL REFERENCES users(id),
  note TEXT NOT NULL DEFAULT '',
  UNIQUE (company_id, day)
);

-- محفظة الشركة: كل حركة رصيد (موجب = إضافة، سالب = خصم) بالجنيه السوداني
CREATE TABLE IF NOT EXISTS wallet_tx (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  amount INTEGER NOT NULL CHECK (amount <> 0),
  kind TEXT NOT NULL CHECK (kind IN ('topup','commission','family_fee','subscription','verification','promotion','refund','adjust')),
  ref_id INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  created_by INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS wallet_company ON wallet_tx (company_id, created_at);
CREATE INDEX IF NOT EXISTS wallet_kind ON wallet_tx (kind, created_at);

-- طلبات شحن المحفظة (تحويل لحساب زول سيوبر + إيصال ورقم عملية)
CREATE TABLE IF NOT EXISTS topups (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  payment_ref TEXT NOT NULL,
  receipt_file TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reject_reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  created_by INTEGER REFERENCES users(id),
  reviewed_at INTEGER,
  reviewed_by INTEGER REFERENCES users(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS topups_ref_unique ON topups (payment_ref) WHERE status <> 'rejected';

-- رسائل حوّلها الموظفون الإلكترونيون للإدارة
CREATE TABLE IF NOT EXISTS support_tickets (
  id INTEGER PRIMARY KEY,
  employee TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  audience TEXT NOT NULL DEFAULT 'passenger',
  message TEXT NOT NULL,
  transcript TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  created_at INTEGER NOT NULL,
  closed_at INTEGER
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  user_id INTEGER,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);
`;

const DEFAULT_CITIES = [
  'الخرطوم', 'أمدرمان', 'بحري', 'بورتسودان', 'عطبرة', 'الدامر', 'شندي', 'ود مدني', 'سنار',
  'كوستي', 'ربك', 'القضارف', 'كسلا', 'دنقلا', 'كريمة', 'مروي', 'وادي حلفا', 'الأبيض', 'الدمازين',
];

let db;

// ترقية قاعدة بيانات موجودة بدون فقدان أي بيانات
function migrate(d) {
  const cols = new Set(d.prepare('PRAGMA table_info(tickets)').all().map((c) => c.name));
  if (!cols.has('id_type')) d.exec("ALTER TABLE tickets ADD COLUMN id_type TEXT NOT NULL DEFAULT ''");
  if (!cols.has('id_number')) d.exec("ALTER TABLE tickets ADD COLUMN id_number TEXT NOT NULL DEFAULT ''");
  const ccols = new Set(d.prepare('PRAGMA table_info(companies)').all().map((c) => c.name));
  for (const c of ['pay_bank', 'pay_account', 'pay_holder', 'pay_note']) {
    if (!ccols.has(c)) d.exec(`ALTER TABLE companies ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`);
  }
  const ocols = new Set(d.prepare('PRAGMA table_info(orders)').all().map((c) => c.name));
  if (!ocols.has('payment_ref')) d.exec('ALTER TABLE orders ADD COLUMN payment_ref TEXT');
  // الاشتراك والتوثيق والإبراز: تواريخ انتهاء (ميلي ثانية)
  for (const c of ['subscription_until', 'verified_until', 'featured_until']) {
    if (!ccols.has(c)) d.exec(`ALTER TABLE companies ADD COLUMN ${c} INTEGER NOT NULL DEFAULT 0`);
  }
  // الشركات الموجودة قبل نظام الاشتراك تأخذ شهراً مجانياً من الآن
  if (!ccols.has('subscription_until')) d.prepare('UPDATE companies SET subscription_until = ?').run(Date.now() + 30 * 86400000);
  for (const c of ['family_fee', 'commission']) {
    if (!ocols.has(c)) d.exec(`ALTER TABLE orders ADD COLUMN ${c} INTEGER NOT NULL DEFAULT 0`);
  }
  // البصات: رقم اللوحة والصورة والحذف المنطقي (الرحلات القديمة تبقى مرتبطة بالبص)
  const vcols = new Set(d.prepare('PRAGMA table_info(vehicles)').all().map((c) => c.name));
  if (!vcols.has('plate')) d.exec("ALTER TABLE vehicles ADD COLUMN plate TEXT NOT NULL DEFAULT ''");
  if (!vcols.has('photo')) d.exec("ALTER TABLE vehicles ADD COLUMN photo TEXT NOT NULL DEFAULT ''");
  if (!vcols.has('deleted')) d.exec('ALTER TABLE vehicles ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0');
  // معلومات الرحلة التشغيلية: المدة المتوقعة، الخدمات، حالة التشغيل، وآخر موقع
  const tcols = new Set(d.prepare('PRAGMA table_info(trips)').all().map((c) => c.name));
  const addT = (c, def) => { if (!tcols.has(c)) d.exec(`ALTER TABLE trips ADD COLUMN ${c} ${def}`); };
  addT('duration_min', 'INTEGER NOT NULL DEFAULT 0');
  addT('amenities', "TEXT NOT NULL DEFAULT ''");
  addT('op_status', "TEXT NOT NULL DEFAULT ''");          // '' | boarding | departed | delayed | arrived
  addT('delay_min', 'INTEGER NOT NULL DEFAULT 0');
  addT('op_note', "TEXT NOT NULL DEFAULT ''");
  addT('op_updated_at', 'INTEGER');
  addT('departed_at', 'INTEGER');
  addT('arrived_at', 'INTEGER');
  addT('loc_lat', 'REAL');
  addT('loc_lng', 'REAL');
  addT('loc_acc', 'REAL');
  addT('loc_at', 'INTEGER');
  // سياسات الشركة الظاهرة للمسافر
  const ccols2 = new Set(d.prepare('PRAGMA table_info(companies)').all().map((c) => c.name));
  for (const c of ['baggage_policy', 'cancel_policy', 'about']) {
    if (!ccols2.has(c)) d.exec(`ALTER TABLE companies ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`);
  }
  // الحجز: مفتاح منع التكرار، ورمز تتبع يُشارك مع الأهل
  const ocols2 = new Set(d.prepare('PRAGMA table_info(orders)').all().map((c) => c.name));
  if (!ocols2.has('idem_key')) d.exec('ALTER TABLE orders ADD COLUMN idem_key TEXT');
  if (!ocols2.has('track_token')) d.exec('ALTER TABLE orders ADD COLUMN track_token TEXT');
  d.exec(`CREATE UNIQUE INDEX IF NOT EXISTS orders_idem ON orders (idem_key) WHERE idem_key IS NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS orders_track ON orders (track_token) WHERE track_token IS NOT NULL;
  CREATE TABLE IF NOT EXISTS trip_events (
    id INTEGER PRIMARY KEY,
    trip_id INTEGER NOT NULL REFERENCES trips(id),
    status TEXT NOT NULL,
    delay_min INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    user_id INTEGER REFERENCES users(id),
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS trip_events_trip ON trip_events (trip_id, id);
  CREATE TABLE IF NOT EXISTS tracking_points (
    id INTEGER PRIMARY KEY,
    trip_id INTEGER NOT NULL REFERENCES trips(id),
    lat REAL NOT NULL, lng REAL NOT NULL, acc REAL,
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tracking_trip ON tracking_points (trip_id, at);
  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id),
    trip_id INTEGER NOT NULL REFERENCES trips(id),
    company_id INTEGER NOT NULL REFERENCES companies(id),
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment TEXT NOT NULL DEFAULT '',
    author TEXT NOT NULL DEFAULT '',
    hidden INTEGER NOT NULL DEFAULT 0,
    reply TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS reviews_company ON reviews (company_id, hidden, created_at);
  CREATE TABLE IF NOT EXISTS cancel_requests (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id),
    company_id INTEGER NOT NULL REFERENCES companies(id),
    reason TEXT NOT NULL,
    refund_to TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','refunded','rejected')),
    refund_amount INTEGER NOT NULL DEFAULT 0,
    refund_ref TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    decided_at INTEGER,
    decided_by INTEGER REFERENCES users(id),
    refunded_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS cancel_company ON cancel_requests (company_id, status);`);
  // من بدأ الإلغاء: المسافر (العمولة ترجع بنسبة المسترد) أو الشركة/الإدارة (استرداد كامل)
  if (!new Set(d.prepare('PRAGMA table_info(cancel_requests)').all().map((c) => c.name)).has('initiator')) {
    d.exec("ALTER TABLE cancel_requests ADD COLUMN initiator TEXT NOT NULL DEFAULT 'passenger'");
    d.exec("UPDATE cancel_requests SET initiator = 'company' WHERE reason = 'ألغت الشركة الرحلة'"); // سجلات قديمة من إلغاء الرحلة
  }
  // مين بيستلم فلوس الحجز: الشركة مباشرة (العادي) أو زول سيوبر («احجز لأهلك») ثم نحوّل للشركة
  if (!new Set(d.prepare('PRAGMA table_info(orders)').all().map((c) => c.name)).has('collect')) {
    d.exec("ALTER TABLE orders ADD COLUMN collect TEXT NOT NULL DEFAULT 'company'");
  }
  // تحويلات زول سيوبر للشركات (حق تذاكر «احجز لأهلك»): كل تحويل ومعاه الحجوزات اللي غطاها — لا يُعدّل ولا يُحذف
  d.exec(`CREATE TABLE IF NOT EXISTS payouts (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id),
    amount INTEGER NOT NULL,
    items TEXT NOT NULL DEFAULT '[]',
    transfer_ref TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    created_by INTEGER REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS payouts_company ON payouts (company_id, created_at);
  CREATE TRIGGER IF NOT EXISTS payouts_no_update BEFORE UPDATE ON payouts BEGIN SELECT RAISE(ABORT, 'payouts is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS payouts_no_delete BEFORE DELETE ON payouts BEGIN SELECT RAISE(ABORT, 'payouts is append-only'); END;`);
  // سجل عمل الموظفين الإلكترونيين: كل رد = سطر (بدون نص المحادثة، للخصوصية). منه يتبني المكتب الإلكتروني وتقرير يحيى
  d.exec(`CREATE TABLE IF NOT EXISTS ai_log (
    id INTEGER PRIMARY KEY,
    employee TEXT NOT NULL,
    audience TEXT NOT NULL DEFAULT 'passenger',
    intent TEXT NOT NULL DEFAULT '',
    handoff INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ai_log_emp ON ai_log (employee, created_at);`);

  // دفتر المحافظ وسجل العمليات للإضافة فقط: لا تعديل ولا حذف حتى لو حصل اختراق للتطبيق
  d.exec(`CREATE TRIGGER IF NOT EXISTS wallet_tx_no_update BEFORE UPDATE ON wallet_tx BEGIN SELECT RAISE(ABORT, 'wallet_tx is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS wallet_tx_no_delete BEFORE DELETE ON wallet_tx BEGIN SELECT RAISE(ABORT, 'wallet_tx is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;`);
  const tpcols = new Set(d.prepare('PRAGMA table_info(topups)').all().map((c) => c.name));
  if (!tpcols.has('approved_amount')) d.exec('ALTER TABLE topups ADD COLUMN approved_amount INTEGER');

  // بلاغات الرحلة من المضيف (تأخير، راكب، عطل، سلامة)
  d.exec(`CREATE TABLE IF NOT EXISTS trip_reports (
    id INTEGER PRIMARY KEY,
    trip_id INTEGER NOT NULL REFERENCES trips(id),
    company_id INTEGER NOT NULL REFERENCES companies(id),
    user_id INTEGER REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('passenger','vehicle','safety','delay','other')),
    note TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
    created_at INTEGER NOT NULL,
    closed_at INTEGER,
    closed_by INTEGER REFERENCES users(id),
    reply TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS trip_reports_company ON trip_reports (company_id, status, created_at);`);

  // تنبيهات الشركة للمضيف (مقاعد ما صعد ركابها بعد التحرك)
  d.exec(`CREATE TABLE IF NOT EXISTS trip_alerts (
    id INTEGER PRIMARY KEY,
    trip_id INTEGER NOT NULL REFERENCES trips(id),
    company_id INTEGER NOT NULL REFERENCES companies(id),
    seats TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    created_by INTEGER REFERENCES users(id),
    created_at INTEGER NOT NULL,
    ack_at INTEGER,
    ack_by INTEGER REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS trip_alerts_open ON trip_alerts (company_id, ack_at);`);

  // هوية الشركة على التذكرة: اللون والشعار ووقت الحضور قبل القيام (بالدقائق)
  const ccols3 = new Set(d.prepare('PRAGMA table_info(companies)').all().map((c) => c.name));
  if (!ccols3.has('brand_color')) d.exec("ALTER TABLE companies ADD COLUMN brand_color TEXT NOT NULL DEFAULT ''");
  if (!ccols3.has('logo')) d.exec("ALTER TABLE companies ADD COLUMN logo TEXT NOT NULL DEFAULT ''");
  if (!ccols3.has('checkin_min')) d.exec('ALTER TABLE companies ADD COLUMN checkin_min INTEGER NOT NULL DEFAULT 60');

  // الوجبات والمشروبات والسناكات: قائمة كل شركة، وما يطلبه المسافر مع الحجز (بسعره وقت الطلب)
  d.exec(`CREATE TABLE IF NOT EXISTS menu_items (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id),
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('meal','hot','cold','snack')),
    price INTEGER NOT NULL CHECK (price > 0),
    active INTEGER NOT NULL DEFAULT 1,
    deleted INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS menu_company ON menu_items (company_id, deleted, active);
  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    item_id INTEGER NOT NULL REFERENCES menu_items(id),
    name TEXT NOT NULL,
    price INTEGER NOT NULL CHECK (price > 0),
    qty INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 10)
  );
  CREATE INDEX IF NOT EXISTS order_items_order ON order_items (order_id);`);
  // التذكرة المرنة، ونقاط الركوب والنزول، والمفقودات
  const ccols4 = new Set(d.prepare('PRAGMA table_info(companies)').all().map((c) => c.name));
  if (!ccols4.has('flexi_fee')) d.exec('ALTER TABLE companies ADD COLUMN flexi_fee INTEGER NOT NULL DEFAULT 0');
  const ocols4 = new Set(d.prepare('PRAGMA table_info(orders)').all().map((c) => c.name));
  for (const [c, def] of [['flexi', 'INTEGER NOT NULL DEFAULT 0'], ['flexi_fee', 'INTEGER NOT NULL DEFAULT 0'], ['flexi_used', 'INTEGER NOT NULL DEFAULT 0'], ['flexi_from', "TEXT NOT NULL DEFAULT ''"],
    ['board_point', "TEXT NOT NULL DEFAULT ''"], ['board_offset', 'INTEGER NOT NULL DEFAULT 0'], ['board_map', "TEXT NOT NULL DEFAULT ''"], ['drop_point', "TEXT NOT NULL DEFAULT ''"]]) {
    if (!ocols4.has(c)) d.exec(`ALTER TABLE orders ADD COLUMN ${c} ${def}`);
  }
  d.exec(`CREATE TABLE IF NOT EXISTS company_points (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id),
    city_id INTEGER NOT NULL REFERENCES cities(id),
    kind TEXT NOT NULL CHECK (kind IN ('board','drop')),
    name TEXT NOT NULL,
    offset_min INTEGER NOT NULL DEFAULT 0,
    map_query TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    deleted INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS company_points_lookup ON company_points (company_id, city_id, kind, deleted, active);
  CREATE TABLE IF NOT EXISTS lost_items (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id),
    trip_id INTEGER NOT NULL REFERENCES trips(id),
    order_id INTEGER REFERENCES orders(id),
    source TEXT NOT NULL CHECK (source IN ('passenger','host')),
    description TEXT NOT NULL,
    seat TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','found','returned','closed')),
    reply TEXT NOT NULL DEFAULT '',
    reporter_id INTEGER REFERENCES users(id),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS lost_company ON lost_items (company_id, status);`);

  // مقعد السيدات: الجنس اختياري، يُستخدم فقط لإظهار المقاعد المحجوزة لسيدات في خريطة المقاعد
  const tcols3 = new Set(d.prepare('PRAGMA table_info(tickets)').all().map((c) => c.name));
  if (!tcols3.has('gender')) d.exec("ALTER TABLE tickets ADD COLUMN gender TEXT NOT NULL DEFAULT ''");
  const ocols3 = new Set(d.prepare('PRAGMA table_info(orders)').all().map((c) => c.name));
  if (!ocols3.has('items_total')) d.exec('ALTER TABLE orders ADD COLUMN items_total INTEGER NOT NULL DEFAULT 0');

  // مجتمع زول سيوبر: اقتراحات وآراء المسافرين، الإعجابات، والتعليقات (مع إشراف الإدارة)
  d.exec(`CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY,
    author TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'suggestion' CHECK (kind IN ('suggestion','praise','complaint','question')),
    body TEXT NOT NULL,
    likes INTEGER NOT NULL DEFAULT 0,
    comments INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    device_hash TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS posts_feed ON posts (hidden, pinned, created_at);
  CREATE TABLE IF NOT EXISTS post_comments (
    id INTEGER PRIMARY KEY,
    post_id INTEGER NOT NULL REFERENCES posts(id),
    author TEXT NOT NULL,
    body TEXT NOT NULL,
    official INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0,
    device_hash TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS post_comments_post ON post_comments (post_id, hidden, id);
  CREATE TABLE IF NOT EXISTS post_likes (
    post_id INTEGER NOT NULL REFERENCES posts(id),
    device_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (post_id, device_hash)
  );`);
}

function open(file = config.dbFile) {
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  migrate(db);
  const count = db.prepare('SELECT COUNT(*) AS n FROM cities').get().n;
  if (count === 0) {
    const ins = db.prepare('INSERT INTO cities (name) VALUES (?)');
    for (const c of DEFAULT_CITIES) ins.run(c);
  }
  return db;
}

function get() {
  if (!db) throw new Error('database not opened');
  return db;
}

// معاملة كاملة: إما تنجح كلها أو لا يتغير شيء
// معاملة ذرّية: إما كل التغييرات أو لا شيء. المعاملة داخل معاملة تستخدم SAVEPOINT
let txDepth = 0;
function tx(fn) {
  const d = get();
  if (txDepth > 0) {
    const sp = `sp${txDepth}`;
    d.exec(`SAVEPOINT ${sp}`);
    txDepth++;
    try {
      const result = fn(d);
      d.exec(`RELEASE ${sp}`);
      return result;
    } catch (err) {
      d.exec(`ROLLBACK TO ${sp}`); d.exec(`RELEASE ${sp}`);
      throw err;
    } finally { txDepth--; }
  }
  d.exec('BEGIN IMMEDIATE');
  txDepth = 1;
  try {
    const result = fn(d);
    d.exec('COMMIT');
    return result;
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  } finally { txDepth = 0; }
}

function close() {
  if (db) { db.close(); db = undefined; }
}

function getSetting(key, fallback = '') {
  const row = get().prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function setSetting(key, value) {
  get().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value));
}

function audit(userId, action, detail = '') {
  get().prepare('INSERT INTO audit_log (at, user_id, action, detail) VALUES (?, ?, ?, ?)')
    .run(Date.now(), userId ?? null, action, typeof detail === 'string' ? detail : JSON.stringify(detail));
}

module.exports = { open, get, tx, close, getSetting, setSetting, audit };
