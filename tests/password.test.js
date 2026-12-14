'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, db } = require('./helpers');
const demo = require('../src/demo');

let app;
test.before(async () => { app = await startApp(); });
test.after(async () => { await app.close(); });

test('تغيير كلمة مرور الإدارة يخرج الأجهزة الأخرى', async () => {
  const a = client(app.base);
  const b = client(app.base);
  await a.login('boss@example.com', 'admin-pass-123');
  await b.login('boss@example.com', 'admin-pass-123');
  assert.equal((await a.post('/api/auth/password', { current: 'wrong-one', next: 'new-strong-pass-1' })).status, 400);
  assert.equal((await a.post('/api/auth/password', { current: 'admin-pass-123', next: 'short' })).status, 400);
  assert.equal((await a.post('/api/auth/password', { current: 'admin-pass-123', next: 'new-strong-pass-1' })).status, 200);
  assert.equal((await a.get('/api/admin/dashboard')).status, 200);
  assert.equal((await b.get('/api/admin/dashboard')).status, 401);
  assert.equal((await client(app.base).post('/api/auth/login', { phone: 'boss@example.com', password: 'admin-pass-123' })).status, 401);
  await client(app.base).login('boss@example.com', 'new-strong-pass-1');
  assert.equal((await client(app.base).post('/api/auth/password', { current: 'x', next: 'yyyyyyyyyyyy' })).status, 401);
});

test('الحسابات التجريبية تُنشأ مرة واحدة وتعمل', async () => {
  assert.equal(demo.ensureDemo('demo-password-1'), true);
  assert.equal(demo.ensureDemo('demo-password-1'), false);
  const co = client(app.base);
  await co.login(demo.OWNER_PHONE, 'demo-password-1');
  const trips = await co.get('/api/company/trips');
  assert.ok(trips.data.trips.length >= 15);
  const ins = client(app.base);
  await ins.login(demo.INSPECTOR_PHONE, 'demo-password-1');
  assert.equal((await ins.get('/api/inspector/trips')).status, 200);
  assert.equal(db.get().prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get().n, 1);
});
