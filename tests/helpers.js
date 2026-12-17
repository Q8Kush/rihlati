'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// بيئة معزولة لكل ملف اختبار
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rihlati-test-'));
process.env.DATA_DIR = dir;
process.env.APP_SECRET = 'test-secret-'.padEnd(40, 'x');
process.env.ADMIN_PHONE = 'Boss@Example.com';
process.env.ADMIN_PASSWORD = 'admin-pass-123';
process.env.HOLD_MINUTES = '15';

const db = require('../src/db');
const { createServer, bootstrapAdmin } = require('../server');
const { sudanNow, addDays } = require('../src/util');

async function startApp() {
  db.open();
  bootstrapAdmin();
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    async close() { await new Promise((r) => server.close(r)); db.close(); fs.rmSync(dir, { recursive: true, force: true }); },
  };
}

// عميل HTTP بسيط يحتفظ بالكوكي
function client(base) {
  let cookie = '';
  async function call(method, url, body, extraHeaders = {}) {
    const headers = { 'x-requested-with': 'rihlati', ...extraHeaders };
    let payload;
    if (Buffer.isBuffer(body)) payload = body;
    else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    if (cookie) headers.cookie = cookie;
    const res = await fetch(base + url, { method, headers, body: payload });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data };
  }
  return {
    get: (u, h) => call('GET', u, undefined, h),
    post: (u, b, h) => call('POST', u, b, h),
    put: (u, b) => call('PUT', u, b),
    patch: (u, b) => call('PATCH', u, b),
    del: (u) => call('DELETE', u),
    cookie: () => cookie,
    async login(phone, password) {
      const r = await call('POST', '/api/auth/login', { phone, password });
      if (r.status !== 200) throw new Error('login failed: ' + JSON.stringify(r.data));
      return r.data.user;
    },
  };
}

// صورة PNG صغيرة صالحة
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf000000030101005d2ad3f40000000049454e44ae426082', 'hex');

module.exports = { startApp, client, PNG, sudanNow, addDays, db };
