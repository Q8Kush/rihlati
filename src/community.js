'use strict';
// مجتمع زول سيوبر: المسافرون يكتبون اقتراحاتهم وآراءهم، يعجبون ويعلّقون، والإدارة ترد وتخفي المسيء
const crypto = require('node:crypto');
const db = require('./db');
const config = require('./config');
const { bad, notFound, int } = require('./util');

const KINDS = { suggestion: 'اقتراح', praise: 'شكر', complaint: 'شكوى', question: 'سؤال' };
Object.setPrototypeOf(KINDS, null);
const OFFICIAL = 'فريق زول سيوبر';

// معرف الجهاز (عشوائي محفوظ في الجوال) يُخزّن كبصمة فقط: لا نعرف صاحبه
function deviceHash(raw) {
  const s = typeof raw === 'string' ? raw : '';
  if (!/^[A-Za-z0-9]{16,64}$/.test(s)) throw bad('حدّث الصفحة وحاول تاني', 'bad_device');
  return crypto.createHmac('sha256', config.secret).update('dev:' + s).digest('hex').slice(0, 32);
}

// نص حر: نحذف رموز التحكم والمحارف الخفية، نحافظ على الأسطر، ونمنع الروابط (سبام)
function cleanText(v, field, { min, max }) {
  if (typeof v !== 'string') throw bad(`اكتب ${field}`);
  const s = v.normalize('NFC')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (s.length < min) throw bad(`${field} قصير جداً`);
  if (s.length > max) throw bad(`${field} طويل جداً (أقصى ${max} حرف)`);
  if (/(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|me|sd|xyz|link)\b)/i.test(s)) throw bad('الروابط غير مسموحة في المجتمع', 'no_links');
  return s;
}
function cleanName(v) {
  if (v === undefined || v === null || String(v).trim() === '') return 'مسافر';
  return cleanText(String(v), 'الاسم', { min: 2, max: 40 }).replace(/\n/g, ' ');
}

const postRow = (r, liked) => ({
  id: r.id, author: r.author, kind: r.kind, kindText: KINDS[r.kind], body: r.body, likes: r.likes, comments: r.comments,
  pinned: Boolean(r.pinned), createdAt: r.created_at, liked: liked ? liked.has(r.id) : false,
  official: r.official_reply ? { body: r.official_reply } : null,
});

function feed({ sort = 'new', kind = '', before = 0, device = '' } = {}) {
  const where = ['p.hidden = 0'];
  const args = [];
  if (kind) {
    if (!Object.prototype.hasOwnProperty.call(KINDS, kind)) throw bad('نوع غير معروف');
    where.push('p.kind = ?'); args.push(kind);
  }
  const b = Number(before);
  if (sort === 'new' && Number.isInteger(b) && b > 0) { where.push('p.id < ?'); args.push(b); }
  const order = sort === 'top' ? 'p.pinned DESC, p.likes DESC, p.id DESC' : 'p.pinned DESC, p.id DESC';
  const rows = db.get().prepare(`SELECT p.*,
      (SELECT body FROM post_comments c WHERE c.post_id = p.id AND c.official = 1 AND c.hidden = 0 ORDER BY c.id DESC LIMIT 1) AS official_reply
    FROM posts p WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 30`).all(...args);
  let liked = null;
  if (device && rows.length) {
    let h = null;
    try { h = deviceHash(device); } catch { h = null; }
    if (h) {
      liked = new Set(db.get().prepare(`SELECT post_id FROM post_likes WHERE device_hash = ? AND post_id IN (${rows.map(() => '?').join(',')})`)
        .all(h, ...rows.map((r) => r.id)).map((x) => x.post_id));
    }
  }
  const stats = db.get().prepare('SELECT COUNT(*) AS posts, COALESCE(SUM(likes), 0) AS likes FROM posts WHERE hidden = 0').get();
  return { posts: rows.map((r) => postRow(r, liked)), stats, kinds: KINDS };
}

function createPost({ author, body, kind, device }) {
  const h = deviceHash(device);
  const k = Object.prototype.hasOwnProperty.call(KINDS, kind) ? kind : 'suggestion';
  const text = cleanText(body, 'المنشور', { min: 5, max: 600 });
  const name = cleanName(author);
  const d = db.get();
  // نفس الجهاز ما يكرر نفس الكلام
  if (d.prepare('SELECT 1 FROM posts WHERE device_hash = ? AND body = ? AND created_at > ?').get(h, text, Date.now() - 86400000)) {
    throw bad('نشرت نفس الكلام قبل شوية', 'duplicate');
  }
  const id = Number(d.prepare('INSERT INTO posts (author, kind, body, device_hash, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(name, k, text, h, Date.now()).lastInsertRowid);
  return { post: postRow(d.prepare('SELECT *, NULL AS official_reply FROM posts WHERE id = ?').get(id)) };
}

function visiblePost(id) {
  const p = db.get().prepare('SELECT * FROM posts WHERE id = ? AND hidden = 0').get(id);
  if (!p) throw notFound('المنشور غير موجود');
  return p;
}

// إعجاب أو إلغاء الإعجاب: مرة واحدة لكل جهاز
function toggleLike(postId, device) {
  const h = deviceHash(device);
  return db.tx((d) => {
    visiblePost(postId);
    const had = d.prepare('SELECT 1 FROM post_likes WHERE post_id = ? AND device_hash = ?').get(postId, h);
    if (had) {
      d.prepare('DELETE FROM post_likes WHERE post_id = ? AND device_hash = ?').run(postId, h);
    } else {
      d.prepare('INSERT INTO post_likes (post_id, device_hash, created_at) VALUES (?, ?, ?)').run(postId, h, Date.now());
    }
    const n = d.prepare('SELECT COUNT(*) AS n FROM post_likes WHERE post_id = ?').get(postId).n;
    d.prepare('UPDATE posts SET likes = ? WHERE id = ?').run(n, postId);
    return { liked: !had, likes: n };
  });
}

const commentRow = (c) => ({ id: c.id, author: c.author, body: c.body, official: Boolean(c.official), createdAt: c.created_at });

function listComments(postId) {
  visiblePost(postId);
  return { comments: db.get().prepare('SELECT * FROM post_comments WHERE post_id = ? AND hidden = 0 ORDER BY official DESC, id LIMIT 200').all(postId).map(commentRow) };
}

function syncCount(d, postId) {
  d.prepare('UPDATE posts SET comments = (SELECT COUNT(*) FROM post_comments WHERE post_id = ? AND hidden = 0) WHERE id = ?').run(postId, postId);
}

function addComment(postId, { author, body, device }) {
  const h = deviceHash(device);
  const text = cleanText(body, 'التعليق', { min: 2, max: 400 });
  const name = cleanName(author);
  return db.tx((d) => {
    visiblePost(postId);
    if (name === OFFICIAL) throw bad('اختار اسماً آخر');
    const id = Number(d.prepare('INSERT INTO post_comments (post_id, author, body, device_hash, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(postId, name, text, h, Date.now()).lastInsertRowid);
    syncCount(d, postId);
    return { comment: commentRow(d.prepare('SELECT * FROM post_comments WHERE id = ?').get(id)) };
  });
}

// ---------- الإدارة ----------
function adminFeed({ status = 'all' } = {}) {
  const where = status === 'hidden' ? 'WHERE p.hidden = 1' : status === 'visible' ? 'WHERE p.hidden = 0' : '';
  const posts = db.get().prepare(`SELECT p.*,
      (SELECT body FROM post_comments c WHERE c.post_id = p.id AND c.official = 1 AND c.hidden = 0 ORDER BY c.id DESC LIMIT 1) AS official_reply
    FROM posts p ${where} ORDER BY p.id DESC LIMIT 200`).all();
  const cm = db.get().prepare('SELECT * FROM post_comments WHERE post_id = ? ORDER BY id');
  return {
    posts: posts.map((p) => ({ ...postRow(p), hidden: Boolean(p.hidden), allComments: cm.all(p.id).map((c) => ({ ...commentRow(c), hidden: Boolean(c.hidden) })) })),
  };
}

function setPostFlag(adminId, postId, flag, value) {
  if (!['hidden', 'pinned'].includes(flag)) throw bad('عملية غير معروفة');
  const p = db.get().prepare('SELECT id FROM posts WHERE id = ?').get(postId);
  if (!p) throw notFound('المنشور غير موجود');
  db.get().prepare(`UPDATE posts SET ${flag} = ? WHERE id = ?`).run(value ? 1 : 0, postId);
  db.audit(adminId, `community.${flag}`, `#${postId} ${value ? 'on' : 'off'}`);
  return { ok: true };
}

function officialReply(adminId, postId, body) {
  const text = cleanText(body, 'الرد', { min: 2, max: 600 });
  return db.tx((d) => {
    if (!d.prepare('SELECT 1 FROM posts WHERE id = ?').get(postId)) throw notFound('المنشور غير موجود');
    d.prepare('INSERT INTO post_comments (post_id, author, body, official, created_at) VALUES (?, ?, ?, 1, ?)').run(postId, OFFICIAL, text, Date.now());
    syncCount(d, postId);
    db.audit(adminId, 'community.reply', `#${postId}`);
    return { ok: true };
  });
}

function hideComment(adminId, commentId, hidden) {
  const id = int(commentId, 'التعليق', { min: 1 });
  return db.tx((d) => {
    const c = d.prepare('SELECT post_id FROM post_comments WHERE id = ?').get(id);
    if (!c) throw notFound('التعليق غير موجود');
    d.prepare('UPDATE post_comments SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id);
    syncCount(d, c.post_id);
    db.audit(adminId, 'community.comment_hide', `#${id} ${hidden ? 'on' : 'off'}`);
    return { ok: true };
  });
}

module.exports = { KINDS, deviceHash, cleanText, feed, createPost, toggleLike, listComments, addComment, adminFeed, setPostFlag, officialReply, hideComment };
