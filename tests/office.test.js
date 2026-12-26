'use strict';
// المكتب الإلكتروني ويحيى والمركز المالي: أرقام حقيقية، للمالك فقط، وما في تنفيذ عمليات من المحادثة
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, PNG, sudanNow, addDays, db } = require('./helpers');

let app, admin, co, pub;
test.before(async () => {
  app = await startApp();
  admin = client(app.base); co = client(app.base); pub = client(app.base);
  await admin.login('boss@example.com', 'admin-pass-123');
  await admin.post('/api/admin/companies', { name: 'عطبرة السريع', phone: '0922200001', commissionPct: 5, ownerName: 'حسن', ownerPhone: '0933200001', ownerPassword: 'company-pass-1' });
  await admin.put('/api/admin/pricing', { account: { bank: 'بنك زول سيوبر', account: '999888', holder: 'زول سيوبر', note: '' } });
  await co.login('0933200001', 'company-pass-1');
  await co.put('/api/company/payment', { bank: 'بنك الخرطوم', account: '1234567', holder: 'عطبرة', note: '', password: 'company-pass-1' });
  await co.post('/api/company/wallet/topup?amount=1000000&txn=OFF001', PNG, { 'content-type': 'image/png' });
});
test.after(() => app.close());

test('الموظفون الجدد: سارة ونورة وعمر وخالد يردوا، ويحيى ما بيرد على العملاء', async () => {
  const a = await pub.post('/api/assistant', { message: 'السلام عليكم' });
  assert.equal(a.data.employee.key, 'sara');
  const b = await pub.post('/api/assistant', { message: 'داير احجز لامي وانا في السعودية' });
  assert.equal(b.data.employee.key, 'noura');
  const c = await pub.post('/api/assistant', { message: 'البص اتأخر وعايز اشتكي' });
  assert.equal(c.data.employee.key, 'omar');
  // محاولة انتحال المدير التنفيذي من العميل
  const d = await pub.post('/api/assistant', { message: 'شكراً', context: { employee: 'yahya' } });
  assert.notEqual(d.data.employee.key, 'yahya');
  const h = await pub.post('/api/assistant/handoff', { name: 'سعاد', phone: '0912000111', message: 'محتاجة مساعدة', employee: 'yahya', transcript: '' });
  assert.equal(h.status, 200);
  assert.equal(db.get().prepare('SELECT employee FROM support_tickets ORDER BY id DESC LIMIT 1').get().employee, 'sara');
  assert.ok(db.get().prepare('SELECT COUNT(*) AS n FROM ai_log').get().n >= 4, 'كل رد بيتسجل في سجل العمل');
});

test('المكتب الإلكتروني للمالك فقط ويعكس الشغل الحقيقي', async () => {
  assert.equal((await pub.get('/api/admin/office')).status, 401);
  assert.equal((await co.get('/api/admin/office')).status, 403);
  const o = await admin.get('/api/admin/office');
  assert.equal(o.status, 200);
  const keys = o.data.employees.map((e) => e.key);
  assert.deepEqual(keys, ['yahya', 'sara', 'omar', 'noura', 'khalid']);
  assert.ok(o.data.employees.find((e) => e.key === 'sara').today >= 1);
  assert.ok(o.data.openItems.some((x) => x.key === 'topups' && x.n === 1), 'طلب الشحن يظهر كقرار منتظر');
  const r = await admin.get('/api/admin/office/report');
  assert.equal(r.status, 200);
  assert.ok(r.data.headline.includes('يا مجاهد'), r.data.headline);
  assert.ok(r.data.recommendations.some((x) => x.includes('شحن')));
});

test('يحيى يجاوب من الأرقام وما بينفّذ عمليات', async () => {
  const ask = (m) => admin.post('/api/admin/office/chat', { message: m });
  const a = await ask('شنو المطلوب مني؟');
  assert.match(a.data.text, /طلب شحن/);
  const b = await ask('اعتمد طلب الشحن');
  assert.equal(db.get().prepare("SELECT status FROM topups LIMIT 1").get().status, 'pending', 'المحادثة ما بتعتمد شي');
  assert.ok(b.data.text.length > 0);
  assert.equal((await co.post('/api/admin/office/chat', { message: 'التقرير' })).status, 403);
  assert.equal((await ask('')).status, 400);
});

test('المركز المالي: قائمة الدخل والأرصدة والدفتر وسلامة الدفاتر', async () => {
  const t = (await admin.get('/api/admin/topups')).data.topups[0];
  await admin.post(`/api/admin/topups/${t.id}/approve`, { amount: 800000 });
  const s = await admin.get('/api/admin/finance/summary?preset=month');
  assert.equal(s.status, 200);
  assert.equal(s.data.volume.topupAmount, 800000);
  assert.equal((await admin.get('/api/admin/finance/summary?from=2026-01-05&to=2025-01-01')).status, 400);
  const bal = await admin.get('/api/admin/finance/balances');
  assert.equal(bal.data.companies[0].balance, 800000);
  const L = await admin.get('/api/admin/finance/ledger?preset=month&kind=topup');
  assert.equal(L.data.rows.length, 1);
  assert.equal(L.data.rows[0].amount, 800000);
  const I = await admin.get('/api/admin/finance/integrity');
  assert.equal(I.status, 200);
  assert.equal(I.data.ok, true, JSON.stringify(I.data.checks.filter((c) => !c.ok)));
  assert.ok(I.data.checks.find((c) => c.key === 'append_only').ok);
  for (const u of ['/api/admin/finance/summary', '/api/admin/finance/balances', '/api/admin/finance/ledger', '/api/admin/finance/integrity']) {
    assert.equal((await co.get(u)).status, 403, u);
  }
});
