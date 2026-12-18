'use strict';
// هوية الشركة على التذكرة (اللون والشعار ووقت الحضور) + قائمة الوجبات والمشروبات مع الحجز
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const db = require('./db');
const config = require('./config');
const { bad, notFound, conflict, str, int } = require('./util');

const logosDir = path.join(config.dataDir, 'logos');
fs.mkdirSync(logosDir, { recursive: true });

const IMG = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
Object.setPrototypeOf(IMG, null);
function looksLikeImage(buf, type) {
  if (type === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8;
  if (type === 'image/png') return buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (type === 'image/webp') return buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
  return false;
}

// ألوان جاهزة تختار منها الشركة (أو أي لون بصيغة #RRGGBB)
const PALETTE = ['#C62828', '#1565C0', '#2E7D32', '#EF6C00', '#6A1B9A', '#00838F', '#AD1457', '#4E342E', '#102C46', '#0F9D94'];
const DEFAULT_COLOR = '#102C46';
const colorOf = (c) => (/^#[0-9a-fA-F]{6}$/.test(c || '') ? c : DEFAULT_COLOR);
const logoUrl = (companyId, logo) => (logo ? `/api/companies/${companyId}/logo?v=${encodeURIComponent(logo.slice(-12))}` : '');

function brandFor(companyId) {
  const c = db.get().prepare('SELECT id, brand_color, logo, checkin_min FROM companies WHERE id = ?').get(companyId);
  if (!c) return { color: DEFAULT_COLOR, logo: '', checkinMin: 60 };
  return { color: colorOf(c.brand_color), logo: logoUrl(c.id, c.logo), checkinMin: c.checkin_min };
}

function setBrand(companyId, { color, checkinMin }) {
  const out = {};
  if (color !== undefined) {
    if (color !== '' && !/^#[0-9a-fA-F]{6}$/.test(String(color))) throw bad('اللون غير صالح');
    out.brand_color = String(color).toUpperCase();
  }
  if (checkinMin !== undefined) out.checkin_min = int(checkinMin, 'وقت الحضور قبل القيام', { min: 0, max: 240 });
  const keys = Object.keys(out);
  if (!keys.length) return brandFor(companyId);
  db.get().prepare(`UPDATE companies SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => out[k]), companyId);
  return brandFor(companyId);
}

function setLogo(companyId, buf, type) {
  const ext = IMG[type];
  if (!ext || !buf || !buf.length || !looksLikeImage(buf, type)) throw bad('ارفع الشعار بصيغة JPG أو PNG أو WEBP', 'bad_image');
  const old = db.get().prepare('SELECT logo FROM companies WHERE id = ?').get(companyId);
  const file = `${companyId}-${crypto.randomBytes(8).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(logosDir, file), buf, { mode: 0o600 });
  db.get().prepare('UPDATE companies SET logo = ? WHERE id = ?').run(file, companyId);
  if (old && old.logo) { try { fs.unlinkSync(path.join(logosDir, path.basename(old.logo))); } catch { /* */ } }
  return brandFor(companyId);
}

function removeLogo(companyId) {
  const old = db.get().prepare('SELECT logo FROM companies WHERE id = ?').get(companyId);
  if (old && old.logo) { try { fs.unlinkSync(path.join(logosDir, path.basename(old.logo))); } catch { /* */ } }
  db.get().prepare("UPDATE companies SET logo = '' WHERE id = ?").run(companyId);
  return brandFor(companyId);
}

function logoFile(companyId) {
  const c = db.get().prepare('SELECT logo FROM companies WHERE id = ?').get(companyId);
  if (!c || !c.logo) throw notFound('لا يوجد شعار');
  const file = path.join(logosDir, path.basename(c.logo));
  if (!fs.existsSync(file)) throw notFound('لا يوجد شعار');
  const type = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[path.extname(file).slice(1)];
  return { __raw: true, buffer: fs.readFileSync(file), headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' } };
}

// ---------- قائمة الوجبات والمشروبات ----------
const CATEGORIES = { meal: 'وجبات', hot: 'مشروبات ساخنة', cold: 'مشروبات باردة', snack: 'سناكات' };
Object.setPrototypeOf(CATEGORIES, null);
const MAX_ITEMS = 40;
const MAX_QTY_PER_ITEM = 10;
const MAX_QTY_PER_ORDER = 30;

const itemRow = (r) => ({ id: r.id, name: r.name, category: r.category, categoryText: CATEGORIES[r.category], price: r.price, active: Boolean(r.active) });

function listMenu(companyId, { all = false } = {}) {
  return db.get().prepare(`SELECT * FROM menu_items WHERE company_id = ? AND deleted = 0 ${all ? '' : 'AND active = 1'}
    ORDER BY CASE category WHEN 'meal' THEN 0 WHEN 'hot' THEN 1 WHEN 'cold' THEN 2 ELSE 3 END, price, id`).all(companyId).map(itemRow);
}

function parseItem(body) {
  const name = str(body.name, 'اسم الصنف', { min: 2, max: 40 });
  if (!Object.prototype.hasOwnProperty.call(CATEGORIES, body.category)) throw bad('اختار نوع الصنف');
  const price = int(body.price, 'السعر', { min: 100, max: 1000000 });
  return { name, category: body.category, price };
}

function ownItem(companyId, id) {
  const r = db.get().prepare('SELECT * FROM menu_items WHERE id = ? AND company_id = ? AND deleted = 0').get(id, companyId);
  if (!r) throw notFound('الصنف غير موجود');
  return r;
}

function createItem(companyId, body) {
  const n = db.get().prepare('SELECT COUNT(*) AS n FROM menu_items WHERE company_id = ? AND deleted = 0').get(companyId).n;
  if (n >= MAX_ITEMS) throw conflict(`أقصى عدد ${MAX_ITEMS} صنف في القائمة`, 'menu_full');
  const it = parseItem(body);
  const id = db.get().prepare('INSERT INTO menu_items (company_id, name, category, price, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(companyId, it.name, it.category, it.price, Date.now()).lastInsertRowid;
  return itemRow(ownItem(companyId, Number(id)));
}

function updateItem(companyId, id, body) {
  ownItem(companyId, id);
  if (body.active !== undefined && Object.keys(body).length === 1) {
    db.get().prepare('UPDATE menu_items SET active = ? WHERE id = ?').run(body.active ? 1 : 0, id);
  } else {
    const it = parseItem(body);
    db.get().prepare('UPDATE menu_items SET name = ?, category = ?, price = ?, active = ? WHERE id = ?')
      .run(it.name, it.category, it.price, body.active === false ? 0 : 1, id);
  }
  return itemRow(ownItem(companyId, id));
}

function deleteItem(companyId, id) {
  ownItem(companyId, id);
  db.get().prepare('UPDATE menu_items SET deleted = 1, active = 0 WHERE id = ?').run(id);
  return { ok: true };
}

// يتحقق من طلب المسافر داخل معاملة الحجز: الصنف لنفس الشركة ومتاح، والكميات معقولة
function priceItems(d, companyId, raw) {
  if (raw === undefined || raw === null) return { items: [], total: 0 };
  if (!Array.isArray(raw)) throw bad('طلبات الوجبات غير صالحة');
  if (raw.length > MAX_ITEMS) throw bad('طلبات كثيرة جداً');
  const merged = new Map();
  for (const x of raw) {
    const id = int(x && x.itemId, 'الصنف', { min: 1 });
    const qty = int(x && x.qty, 'الكمية', { min: 0, max: MAX_QTY_PER_ITEM });
    if (!qty) continue;
    merged.set(id, Math.min(MAX_QTY_PER_ITEM, (merged.get(id) || 0) + qty));
  }
  const q = d.prepare('SELECT id, name, price FROM menu_items WHERE id = ? AND company_id = ? AND active = 1 AND deleted = 0');
  const items = [];
  let count = 0;
  for (const [id, qty] of merged) {
    const r = q.get(id, companyId);
    if (!r) throw conflict('صنف من طلبك ما متاح هسي — حدّث الصفحة واختار تاني', 'menu_item_unavailable');
    count += qty;
    items.push({ itemId: r.id, name: r.name, price: r.price, qty });
  }
  if (count > MAX_QTY_PER_ORDER) throw bad(`أقصى عدد ${MAX_QTY_PER_ORDER} صنف في الحجز الواحد`);
  return { items, total: items.reduce((a, i) => a + i.price * i.qty, 0) };
}

function saveItems(d, orderId, items) {
  const ins = d.prepare('INSERT INTO order_items (order_id, item_id, name, price, qty) VALUES (?, ?, ?, ?, ?)');
  for (const i of items) ins.run(orderId, i.itemId, i.name, i.price, i.qty);
}

function orderItems(orderId) {
  return db.get().prepare('SELECT name, price, qty FROM order_items WHERE order_id = ? ORDER BY id').all(orderId)
    .map((r) => ({ name: r.name, price: r.price, qty: r.qty }));
}
const itemsText = (items) => items.map((i) => `${i.qty} ${i.name}`).join('، ');

module.exports = {
  PALETTE, DEFAULT_COLOR, colorOf, logoUrl, brandFor, setBrand, setLogo, removeLogo, logoFile,
  CATEGORIES, listMenu, createItem, updateItem, deleteItem, priceItems, saveItems, orderItems, itemsText,
};
