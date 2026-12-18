'use strict';
const auth = require('./auth');
const config = require('./config');
const { HttpError, bad, forbidden } = require('./util');

class Router {
  constructor() { this.routes = []; }
  add(method, pattern, opts, handler) {
    if (typeof opts === 'function') { handler = opts; opts = {}; }
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    this.routes.push({ method, re, keys, handler, role: opts.role || null, raw: opts.raw || false });
  }
  get(p, o, h) { this.add('GET', p, o, h); }
  post(p, o, h) { this.add('POST', p, o, h); }
  patch(p, o, h) { this.add('PATCH', p, o, h); }
  put(p, o, h) { this.add('PUT', p, o, h); }
  delete(p, o, h) { this.add('DELETE', p, o, h); }
  match(method, pathname) {
    let pathMatched = false;
    for (const r of this.routes) {
      const m = r.re.exec(pathname);
      if (!m) continue;
      pathMatched = true;
      if (r.method !== method) continue;
      const params = {};
      try { r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); }); } catch { return { badRequest: true }; }
      return { route: r, params };
    }
    return pathMatched ? { methodNotAllowed: true } : null;
  }
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > limit) { reject(new HttpError(413, 'الملف كبير جداً', 'too_large')); req.resume(); return; }
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'الملف كبير جداً', 'too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const payload = isBuf ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': isBuf ? (headers['Content-Type'] || 'application/octet-stream') : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(payload);
}

function clientIp(req) {
  // العنوان الحقيقي: Railway يضعه في X-Real-IP، ويضيفه آخر X-Forwarded-For.
  // أول قيمة في X-Forwarded-For يكتبها المهاجم بنفسه، فما نعتمد عليها (كانت تسمح بتجاوز حدود المحاولات)
  const real = req.headers['x-real-ip'];
  if (real && /^[0-9a-fA-F:.]{3,45}$/.test(String(real).trim())) return String(real).trim();
  const xf = req.headers['x-forwarded-for'];
  if (xf) { const parts = String(xf).split(',').map((s) => s.trim()).filter(Boolean); if (parts.length) return parts[parts.length - 1]; }
  return String(req.socket.remoteAddress || '').trim();
}

// حماية من طلبات المواقع الأخرى (CSRF): كل طلب يغيّر بيانات يجب أن يأتي من صفحاتنا
function checkCsrf(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return;
  if (req.headers['x-requested-with'] !== 'rihlati') throw forbidden('طلب غير مسموح');
  const origin = req.headers.origin;
  if (origin) {
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    let ok = false;
    try { ok = new URL(origin).host === host; } catch { ok = false; }
    if (!ok) throw forbidden('طلب غير مسموح');
  }
}

async function handleApi(router, req, res, url) {
  try {
    const found = router.match(req.method, url.pathname);
    if (!found) throw new HttpError(404, 'غير موجود', 'not_found');
    if (found.methodNotAllowed) throw new HttpError(405, 'غير مسموح', 'method_not_allowed');
    if (found.badRequest) throw bad('رابط غير صالح');
    checkCsrf(req);
    const { route, params } = found;
    const cookies = auth.parseCookies(req.headers.cookie);
    const user = auth.userFromToken(cookies.rh_session);
    if (route.role) {
      if (!user) throw new HttpError(401, 'سجّل الدخول أولاً', 'unauthenticated');
      if (user.role !== route.role) throw forbidden();
    }
    let body = {};
    if (req.method !== 'GET' && req.method !== 'DELETE') {
      if (route.raw) {
        body = await readBody(req, config.maxReceiptBytes);
      } else {
        const buf = await readBody(req, 64 * 1024);
        if (buf.length) {
          try { body = JSON.parse(buf.toString('utf8')); } catch { throw bad('بيانات غير صالحة'); }
          if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('بيانات غير صالحة');
        }
      }
    }
    const ctx = { req, res, url, params, query: Object.fromEntries(url.searchParams), body, user, cookies, ip: clientIp(req) };
    const result = await route.handler(ctx);
    if (res.headersSent) return;
    if (result && result.__raw) { send(res, 200, result.buffer, result.headers); return; }
    send(res, 200, result === undefined ? { ok: true } : result, ctx.setCookie ? { 'Set-Cookie': ctx.setCookie } : {});
  } catch (err) {
    if (err instanceof HttpError) {
      send(res, err.status, { error: err.message, code: err.code });
    } else {
      console.error(new Date().toISOString(), req.method, url.pathname, err);
      send(res, 500, { error: 'حصل خطأ في الخادم، حاول مرة أخرى', code: 'server_error' });
    }
  }
}

module.exports = { Router, handleApi, send, readBody };
