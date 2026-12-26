'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const config = require('./src/config');
const db = require('./src/db');
const auth = require('./src/auth');
const booking = require('./src/booking');
const { Router, handleApi } = require('./src/http');
const { loginId } = require('./src/util');

const PUBLIC_DIR = path.join(__dirname, 'public');
const PAGES = { '/': 'index.html', '/company': 'company.html', '/admin': 'admin.html', '/inspector': 'inspector.html' };
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  // الموقع مسموح لصفحاتنا فقط (تطبيق المضيف يرسل موقع البص) — كان مقفولاً بالكامل ويعطّل التتبع
  'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  ...(config.isProd ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
  'X-Frame-Options': 'DENY',
};

function buildRouter() {
  const r = new Router();
  require('./src/routes/public')(r);
  require('./src/routes/admin')(r);
  require('./src/routes/company')(r);
  require('./src/routes/inspector')(r);
  return r;
}

function serveStatic(req, res, url) {
  let rel = PAGES[url.pathname.replace(/\/+$/, '') || '/'];
  if (!rel) { try { rel = decodeURIComponent(url.pathname).replace(/^\/+/, ''); } catch { res.writeHead(400); res.end(); return; } }
  if (rel.includes('\0')) { res.writeHead(400); res.end(); return; }
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(400); res.end(); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
      res.end('الصفحة غير موجودة');
      return;
    }
    const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const headers = {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      ETag: etag,
      ...SECURITY_HEADERS,
    };
    if (path.basename(file) === 'sw.js') headers['Service-Worker-Allowed'] = '/';
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return; }
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  });
}

// أول حساب للإدارة يُنشأ من متغيرات البيئة عند أول تشغيل
function bootstrapAdmin() {
  const d = db.get();
  const hasAdmin = d.prepare("SELECT 1 FROM users WHERE role = 'admin'").get();
  if (hasAdmin) return;
  if (!config.adminPhone || !config.adminPassword) {
    console.warn('تنبيه: لا يوجد حساب إدارة. اضبط ADMIN_PHONE و ADMIN_PASSWORD ثم أعد التشغيل.');
    return;
  }
  d.prepare("INSERT INTO users (role, name, phone, password_hash, created_at) VALUES ('admin', 'الإدارة', ?, ?, ?)")
    .run(loginId(config.adminPhone), auth.hashPassword(config.adminPassword), Date.now());
  console.log('تم إنشاء حساب الإدارة.');
}

function createServer() {
  const router = buildRouter();
  return http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); res.end(); return; }
    if (url.pathname.startsWith('/api/')) {
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
      handleApi(router, req, res, url);
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, url);
    } else {
      res.writeHead(405); res.end();
    }
  });
}

function start() {
  db.open();
  bootstrapAdmin();
  if (process.env.DEMO_PASSWORD) require('./src/demo').ensureDemo(process.env.DEMO_PASSWORD);
  const server = createServer();
  const timer = setInterval(() => {
    try { booking.expireHolds(); } catch (e) { console.error('expireHolds', e); }
    try { db.get().prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now()); } catch (e) { console.error('sessions', e); }
  }, 30000);
  timer.unref();
  require('./src/backup').schedule();
  server.listen(config.port, () => console.log(`زول سيوبر يعمل على المنفذ ${config.port}`));
  const shutdown = () => { server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 5000).unref(); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  return server;
}

if (require.main === module) start();
module.exports = { createServer, bootstrapAdmin };
