const express = require('express');
const { getDB } = require('../db/init');
const { authenticateToken, requireAdmin, requirePermission } = require('../middleware/auth');
const { overview, listEvents, parseTz } = require('../services/adminStats');
const { logRequest } = require('../services/eventLog');
const { countedAttempt } = require('../services/countedAttempts');
const { listUniversities, addUniversity, removeUniversity } = require('../services/universities');
const { universityStats } = require('../services/universityStats');
const { can, isAdmin, cleanPermissions, readPermissions } = require('../services/permissions');
const { invalidate: invalidateFeed } = require('../services/finishFeed');
const { canBlockTest, canDeleteTest } = require('../services/testAccess');
const {
  cut, testSnapshot, logModRequest, logRights, logFieldEdit, logView, markDenied, listModLog, getModEntry, restoreModEntry,
} = require('../services/modLog');

const router = express.Router();
const periodDays = (v) => ([7, 30, 90, 365].includes(Number(v)) ? Number(v) : 30);
// Every route names the right it needs; the admin has them all.
router.use(authenticateToken);

// GET /api/admin/tests
router.get('/tests', requirePermission('tests.block', 'tests.edit', 'tests.delete', 'tests.private'), logView('tests'), (req, res) => {
  const { page = 1, limit = 20, search } = req.query;
  const db = getDB();

  let where = can(req.user, 'tests.private') ? 'WHERE 1=1' : `WHERE t.access_type = 'public'`;
  const params = [];
  if (search) {
    where += ' AND (INSTR(FOLD(t.title), FOLD(?)) > 0 OR INSTR(FOLD(t.university), FOLD(?)) > 0)';
    params.push(String(search), String(search));
  }

  const total = db
    .prepare(`SELECT COUNT(*) as cnt FROM tests t ${where}`)
    .get(...params).cnt;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  const tests = db
    .prepare(
      `SELECT t.*, u.username as author_name,
       (SELECT COUNT(*) FROM questions WHERE test_id = t.id) as question_count
       FROM tests t LEFT JOIN users u ON t.author_id = u.id
       ${where} ORDER BY t.created_at DESC LIMIT ? OFFSET ?`
    )
    .all(...params, parseInt(limit), offset);

  res.json({ tests, total });
});

// PUT /api/admin/tests/:id/block
router.put('/tests/:id/block', requirePermission('tests.block'), (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT * FROM tests WHERE id = ?').get(req.params.id);
  if (!test || !canBlockTest(test, req.user)) {
    if (test) markDenied(res);
    return res.status(404).json({ error: 'Тест не найден' });
  }

  db.prepare('UPDATE tests SET is_blocked = ? WHERE id = ?').run(test.is_blocked ? 0 : 1, test.id);
  logRequest(req, 'admin_block_test', { title: test.title, blocked: !test.is_blocked }, test.id);
  logModRequest(req, test.is_blocked ? 'test.unblock' : 'test.block', { test });
  res.json({ is_blocked: !test.is_blocked });
});

// GET /api/admin/overview?days=30&tz=300 — numbers for «Обзор» (tz: minutes to add to UTC)
router.get('/overview', requirePermission('overview'), logView('overview'), (req, res) => {
  const data = overview(getDB(), { days: periodDays(req.query.days), tz: parseTz(req.query.tz) });
  if (!can(req.user, 'ai')) data.ai_cost = null;
  res.json(data);
});

// GET /api/admin/events — event journal with filters and pagination (see services/adminStats.js)
router.get('/events', requirePermission('events'), logView('events'), (req, res) => {
  // Moderators don't see each other's work here
  res.json(listEvents(getDB(), req.query, parseTz(req.query.tz), { hideStaff: !isAdmin(req.user) }));
});

// GET /api/admin/mod-log?group=&user_id=&foreign=1&from=&to=&page= — what moderators did (services/modLog.js).
// Admin only: there is deliberately no right that opens it and no way to delete entries.
router.get('/mod-log', requireAdmin, (req, res) => {
  res.json(listModLog(req.query, parseTz(req.query.tz)));
});

// GET /api/admin/mod-log/:id — with the full content before and after
router.get('/mod-log/:id', requireAdmin, (req, res) => {
  const entry = getModEntry(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Запись не найдена' });
  res.json({ entry });
});

// POST /api/admin/mod-log/:id/restore { force? } — «Вернуть как было».
// 409 with code CONFIRM: something newer would be lost, ask and send force.
router.post('/mod-log/:id/restore', requireAdmin, (req, res) => {
  const { entry, status, error, code } = restoreModEntry(req.params.id, req.body?.force === true);
  if (error) return res.status(status).json({ error, code });
  if (entry.action === 'test.update') invalidateFeed();
  logRequest(req, 'admin_restore', { log_id: entry.id, target_name: entry.user.username, title: entry.test?.title }, entry.test?.id);
  res.json({ entry });
});

// Moderators (and themselves) are out of each other's reach
const isProtected = (target, actor) => !isAdmin(actor) && readPermissions(target.permissions).length > 0;

// GET /api/admin/users?search=&role=moderator
router.get('/users', requirePermission('users.view'), logView('users'), (req, res) => {
  const { page = 1, limit = 20, search, role } = req.query;
  const db = getDB();

  let where = role === 'moderator' ? `WHERE role != 'admin' AND permissions != '[]'` : `WHERE role != 'admin'`;
  const params = [];
  if (search) {
    where += ' AND (INSTR(FOLD(email), FOLD(?)) > 0 OR INSTR(FOLD(username), FOLD(?)) > 0)';
    params.push(String(search), String(search));
  }

  const total = db.prepare(`SELECT COUNT(*) as cnt FROM users ${where}`).get(...params).cnt;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  const users = db
    .prepare(
      `SELECT id, email, username, role, permissions, is_blocked, email_verified, created_at, last_seen_at,
         (SELECT COUNT(*) FROM test_results r WHERE r.user_id = users.id AND ${countedAttempt('r')}) AS attempts,
         (SELECT ROUND(AVG(CASE WHEN r.total > 0 THEN r.score * 100.0 / r.total END)) FROM test_results r WHERE r.user_id = users.id AND ${countedAttempt('r')}) AS avg_pct,
         (SELECT COUNT(*) FROM tests t WHERE t.author_id = users.id) AS tests_created,
         (SELECT MAX(created_at) FROM user_logs l WHERE l.user_id = users.id AND l.action NOT IN ('login_failed', 'login_blocked')) AS last_event_at
       FROM users ${where}
       ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
    )
    .all(...params, parseInt(limit), offset);

  res.json({ users: users.map((u) => ({ ...u, permissions: readPermissions(u.permissions) })), total });
});

// PUT /api/admin/users/:id/block
router.put('/users/:id/block', requirePermission('users.block'), (req, res) => {
  const db = getDB();
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
  if (isAdmin(user)) return res.status(403).json({ error: 'Нельзя заблокировать администратора' });
  if (isProtected(user, req.user)) return res.status(403).json({ error: 'Модератора может заблокировать только администратор' });

  db.prepare('UPDATE users SET is_blocked = ? WHERE id = ?').run(user.is_blocked ? 0 : 1, user.id);
  logRequest(req, 'admin_block_user', { target_id: user.id, target_name: user.username, blocked: !user.is_blocked });
  logModRequest(req, user.is_blocked ? 'user.unblock' : 'user.block', {
    details: { target_id: user.id, target_name: user.username, target_email: user.email },
  });

  res.json({ is_blocked: !user.is_blocked });
});

// PUT /api/admin/users/:id { username?, email? }. Admin only: whoever sets the email controls the account.
router.put('/users/:id', requireAdmin, (req, res) => {
  const db = getDB();
  const user = db.prepare('SELECT id, username, email, role FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
  // The admin account is found by ADMIN_EMAIL on start (db/init.js)
  if (isAdmin(user)) return res.status(403).json({ error: 'Данные администратора здесь не меняются' });

  const username = req.body?.username === undefined ? user.username : String(req.body.username).trim();
  const email = req.body?.email === undefined ? user.email : String(req.body.email).trim().toLowerCase();
  if (username.length < 2) return res.status(400).json({ error: 'Имя пользователя слишком короткое' });
  if (username.length > 60) return res.status(400).json({ error: 'Имя пользователя слишком длинное' });
  if (email !== user.email) {
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Неверный формат email' });
    if (db.prepare('SELECT 1 FROM users WHERE email = ? AND id != ?').get(email, user.id)) {
      return res.status(409).json({ error: 'Этот email уже занят другим пользователем' });
    }
    // The new address is not confirmed, and the link sent to the old one must not confirm it
    db.prepare(
      'UPDATE users SET email = ?, email_verified = 0, email_verify_token = NULL, email_verify_expires = NULL WHERE id = ?'
    ).run(email, user.id);
  }
  if (username !== user.username) {
    db.prepare('UPDATE users SET username = ? WHERE id = ?').run(username, user.id);
    invalidateFeed();
  }
  if (email !== user.email || username !== user.username) {
    logRequest(req, 'admin_edit_user', {
      target_id: user.id, target_name: username,
      ...(username !== user.username && { old_name: user.username }),
      ...(email !== user.email && { target_email: email, old_email: user.email }),
    });
  }
  res.json({ username, email });
});

// PUT /api/admin/users/:id/permissions { permissions: ['tests.edit', …] }: the full new list, [] takes everything away
router.put('/users/:id/permissions', requireAdmin, (req, res) => {
  if (!Array.isArray(req.body?.permissions)) return res.status(400).json({ error: 'Не указан список прав' });
  const db = getDB();
  const user = db.prepare('SELECT id, username, role, permissions FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
  if (isAdmin(user)) return res.status(403).json({ error: 'У администратора уже есть все права' });

  const before = readPermissions(user.permissions);
  const permissions = cleanPermissions(req.body.permissions);
  const granted = permissions.filter((p) => !before.includes(p));
  const revoked = before.filter((p) => !permissions.includes(p));
  if (granted.length || revoked.length) {
    db.prepare('UPDATE users SET permissions = ? WHERE id = ?').run(JSON.stringify(permissions), user.id);
    logRequest(req, 'admin_set_permissions', { target_id: user.id, target_name: user.username, granted, revoked });
    logRights(req, { target_id: user.id, target_name: user.username, granted, revoked });
  }
  res.json({ permissions });
});

// Tests stay for the people who take them, without an author. Everything personal goes: results here,
// the rest (progress, favorites, folders, chats) by ON DELETE CASCADE. The journals keep their entries.
function deleteUserData(db, userId) {
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE tests SET author_id = NULL WHERE author_id = ?').run(userId);
    db.prepare('DELETE FROM test_results WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM practice_progress_archive WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// DELETE /api/admin/users/:id
router.delete('/users/:id', requirePermission('users.delete'), (req, res) => {
  const db = getDB();
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
  if (isAdmin(user)) return res.status(403).json({ error: 'Нельзя удалить администратора' });
  if (isProtected(user, req.user)) return res.status(403).json({ error: 'Модератора может удалить только администратор' });

  deleteUserData(db, user.id);
  invalidateFeed();
  logRequest(req, 'admin_delete_user', { target_id: user.id, target_name: user.username, target_email: user.email });
  logModRequest(req, 'user.delete', {
    details: { target_id: user.id, target_name: user.username, target_email: user.email },
    before: { username: user.username, email: user.email, created_at: user.created_at, is_blocked: user.is_blocked },
  });

  res.json({ message: 'Пользователь удалён' });
});

// DELETE /api/admin/tests/:id
router.delete('/tests/:id', requirePermission('tests.delete'), (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT id, title, author_id, access_type FROM tests WHERE id = ?').get(req.params.id);
  if (!test || !canDeleteTest(test, req.user)) {
    if (test) markDenied(res);
    return res.status(404).json({ error: 'Тест не найден' });
  }
  const before = testSnapshot(test.id);
  db.prepare('DELETE FROM tests WHERE id = ?').run(test.id);
  logRequest(req, 'admin_delete_test', { title: test.title }, test.id);
  logModRequest(req, 'test.delete', { test, before, details: { questions: before.questions.length } });
  res.json({ message: 'Тест удалён' });
});

// GET /api/admin/ai-logs
router.get('/ai-logs', requirePermission('ai'), logView('ai-logs'), (req, res) => {
  const { page = 1, limit = 30 } = req.query;
  const db = getDB();
  const total = db.prepare('SELECT COUNT(*) as cnt FROM ai_logs').get().cnt;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  const logs = db
    .prepare(
      `SELECT al.*, u.username, t.title as test_title
       FROM ai_logs al
       LEFT JOIN users u ON al.user_id = u.id
       LEFT JOIN tests t ON al.test_id = t.id
       ORDER BY al.created_at DESC LIMIT ? OFFSET ?`
    )
    .all(parseInt(limit), offset);

  res.json({ logs, total });
});

// GET /api/admin/patch-notes
router.get('/patch-notes', requirePermission('patch_notes'), logView('patch-notes'), (req, res) => {
  const db = getDB();
  const notes = db.prepare('SELECT * FROM patch_notes ORDER BY published_at DESC').all();
  res.json({ notes });
});

// POST /api/admin/patch-notes
router.post('/patch-notes', requirePermission('patch_notes'), (req, res) => {
  const { title, body, is_visible } = req.body;
  if (!title?.trim() || !body?.trim()) {
    return res.status(400).json({ error: 'Заголовок и текст обязательны' });
  }

  const db = getDB();
  const result = db
    .prepare('INSERT INTO patch_notes (title, body, is_visible) VALUES (?, ?, ?)')
    .run(title.trim(), body.trim(), is_visible !== false ? 1 : 0);

  logModRequest(req, 'patch_note.add', {
    details: { note_id: Number(result.lastInsertRowid), title: cut(title.trim()) },
    after: { title: title.trim(), body: body.trim(), is_visible: is_visible !== false ? 1 : 0 },
  });

  res.status(201).json({ id: result.lastInsertRowid });
});

// PUT /api/admin/patch-notes/:id
router.put('/patch-notes/:id', requirePermission('patch_notes'), (req, res) => {
  const { title, body, is_visible } = req.body;
  const db = getDB();

  const note = db.prepare('SELECT * FROM patch_notes WHERE id = ?').get(req.params.id);
  if (!note) return res.status(404).json({ error: 'Запись не найдена' });

  const after = {
    title: title !== undefined ? title.trim() : note.title,
    body: body !== undefined ? body.trim() : note.body,
    is_visible: is_visible !== undefined ? (is_visible ? 1 : 0) : note.is_visible,
  };
  db.prepare('UPDATE patch_notes SET title = ?, body = ?, is_visible = ? WHERE id = ?').run(
    after.title, after.body, after.is_visible, note.id
  );
  logFieldEdit(req, 'patch_note.edit', { before: note, after, details: { note_id: note.id, title: cut(after.title) } });

  res.json({ message: 'Запись обновлена' });
});

// DELETE /api/admin/patch-notes/:id
router.delete('/patch-notes/:id', requirePermission('patch_notes'), (req, res) => {
  const db = getDB();
  const note = db.prepare('SELECT * FROM patch_notes WHERE id = ?').get(req.params.id);
  db.prepare('DELETE FROM patch_notes WHERE id = ?').run(req.params.id);
  if (note) {
    logModRequest(req, 'patch_note.delete', {
      details: { note_id: note.id, title: cut(note.title) },
      before: { title: note.title, body: note.body, is_visible: note.is_visible, published_at: note.published_at },
    });
  }
  res.json({ message: 'Запись удалена' });
});

// GET /api/admin/universities — default universities (see services/universities.js)
router.get('/universities', requirePermission('universities'), logView('universities'), (req, res) => {
  res.json({ universities: listUniversities() });
});

// GET /api/admin/universities/stats?days=30&tz=300 — numbers per university, from its tests
router.get('/universities/stats', requirePermission('universities'), (req, res) => {
  res.json(universityStats(getDB(), {
    days: periodDays(req.query.days), tz: parseTz(req.query.tz), withPrivate: can(req.user, 'tests.private'),
  }));
});

// POST /api/admin/universities
router.post('/universities', requirePermission('universities'), (req, res) => {
  const { university, error, status } = addUniversity(req.body.name);
  if (error) return res.status(status).json({ error });
  logRequest(req, 'admin_add_university', { name: university.name });
  logModRequest(req, 'university.add', { details: { name: university.name } });
  res.status(201).json({ university });
});

// DELETE /api/admin/universities/:id
router.delete('/universities/:id', requirePermission('universities'), (req, res) => {
  const removed = removeUniversity(req.params.id);
  if (!removed) return res.status(404).json({ error: 'Университет не найден' });
  logRequest(req, 'admin_delete_university', { name: removed.name });
  logModRequest(req, 'university.delete', { details: { name: removed.name } });
  res.json({ message: 'Университет удалён из списка' });
});

// GET /api/admin/pending
router.get('/pending', requireAdmin, (req, res) => {
  const db = getDB();
  const pending = db
    .prepare(
      `SELECT pq.*, t.title as test_title, u.username as author_name
       FROM pending_questions pq
       LEFT JOIN tests t ON pq.test_id = t.id
       LEFT JOIN users u ON t.author_id = u.id
       ORDER BY pq.created_at DESC`
    )
    .all();

  res.json({ pending: pending.map((p) => ({ ...p, options: JSON.parse(p.options) })) });
});

module.exports = router;
