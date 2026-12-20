const express = require('express');
const { getDB } = require('../db/init');
const { authenticateToken, optionalAuth } = require('../middleware/auth');

// Folders of tests in the catalog. A folder belongs to one user and only groups
// tests: the tests themselves are not changed. The owner can make a folder public;
// then everyone (guests too) sees it read-only, its tests leave everyone's catalog
// grid and are shown only inside it, and anyone signed in can hide it from their
// own catalog. An admin can rename any folder.
const { logRequest } = require('../services/eventLog');

const router = express.Router();

const NAME_MAX = 60;

function cleanName(name) {
  return typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '';
}

// Tests the user may put in a folder: the ones the catalog shows them, plus private
// tests they keep in favorites (they opened those by link).
function findAllowedTest(db, userId, testId) {
  return db
    .prepare(
      `SELECT id FROM tests t WHERE t.id = ? AND t.is_blocked = 0 AND (
         t.access_type = 'public' OR t.author_id = ?
         OR EXISTS (SELECT 1 FROM test_favorites f WHERE f.test_id = t.id AND f.user_id = ?)
       )`
    )
    .get(testId, userId, userId);
}

const isAdmin = (user) => !!user && user.role === 'admin';

function getOwnFolder(db, userId, folderId) {
  return db.prepare('SELECT * FROM test_folders WHERE id = ? AND user_id = ?').get(folderId, userId);
}

// The folder as `viewerId` may see it (null for guests), or null.
function getVisibleFolder(db, viewerId, folderId) {
  return db
    .prepare(
      `SELECT f.*, u.username AS owner_name FROM test_folders f LEFT JOIN users u ON u.id = f.user_id
       WHERE f.id = ? AND (f.user_id = ? OR f.is_public = 1)`
    )
    .get(folderId, viewerId ?? -1);
}

// Which of the folder's tests a viewer sees: the owner all of them; anyone else only
// public tests (and their own), so a public folder never reveals a private test.
function visibleItemsSql(folder, viewerId) {
  if (viewerId != null && folder.user_id === viewerId) return { sql: 't.is_blocked = 0', params: [] };
  return { sql: `t.is_blocked = 0 AND (t.access_type = 'public' OR t.author_id = ?)`, params: [viewerId ?? -1] };
}

function folderView(db, folder, viewer) {
  const viewerId = viewer ? viewer.id : null;
  const vis = visibleItemsSql(folder, viewerId);
  const preview = db
    .prepare(
      `SELECT t.id, t.title FROM test_folder_items fi JOIN tests t ON t.id = fi.test_id
       WHERE fi.folder_id = ? AND ${vis.sql} ORDER BY fi.added_at, fi.rowid LIMIT 4`
    )
    .all(folder.id, ...vis.params);
  const { cnt } = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM test_folder_items fi JOIN tests t ON t.id = fi.test_id
       WHERE fi.folder_id = ? AND ${vis.sql}`
    )
    .get(folder.id, ...vis.params);
  const isOwn = viewerId != null && folder.user_id === viewerId;
  return {
    id: folder.id,
    name: folder.name,
    created_at: folder.created_at,
    is_public: !!folder.is_public,
    is_own: isOwn,
    can_rename: isOwn || isAdmin(viewer),
    owner_name: folder.owner_name ?? null,
    test_count: cnt,
    preview,
  };
}

function ownFolderView(db, user, folderId) {
  const folder = getVisibleFolder(db, user.id, folderId);
  return folder ? folderView(db, folder, user) : null;
}

// Moves a test into a folder (out of any other folder of this user). Folders left
// empty are removed. Returns the ids of removed folders.
function placeTest(db, userId, testId, folderId) {
  const prev = db.prepare('SELECT folder_id FROM test_folder_items WHERE user_id = ? AND test_id = ?').get(userId, testId);
  db.prepare(
    `INSERT INTO test_folder_items (user_id, test_id, folder_id) VALUES (?, ?, ?)
     ON CONFLICT(user_id, test_id) DO UPDATE SET folder_id = excluded.folder_id, added_at = CURRENT_TIMESTAMP`
  ).run(userId, testId, folderId);
  return prev && prev.folder_id !== folderId ? dropIfEmpty(db, prev.folder_id) : [];
}

function dropIfEmpty(db, folderId) {
  const left = db.prepare('SELECT 1 FROM test_folder_items WHERE folder_id = ? LIMIT 1').get(folderId);
  if (left) return [];
  db.prepare('DELETE FROM test_folders WHERE id = ?').run(folderId);
  return [folderId];
}

// GET /api/folders — the user's own folders, then other people's public folders
// (minus the ones this user hid). Guests get public folders only.
router.get('/', optionalAuth, (req, res) => {
  const db = getDB();
  const uid = req.user ? req.user.id : null;
  const rows = db
    .prepare(
      `SELECT f.*, u.username AS owner_name FROM test_folders f LEFT JOIN users u ON u.id = f.user_id
       WHERE f.user_id = ?
          OR (f.is_public = 1 AND NOT EXISTS (SELECT 1 FROM test_folder_hidden h WHERE h.folder_id = f.id AND h.user_id = ?))
       ORDER BY (f.user_id = ?) DESC, f.created_at, f.id`
    )
    .all(uid ?? -1, uid ?? -1, uid ?? -1);
  const folders = rows.map((f) => folderView(db, f, req.user)).filter((f) => f.test_count > 0);
  const hidden = uid
    ? db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM test_folder_hidden h JOIN test_folders f ON f.id = h.folder_id
           WHERE h.user_id = ? AND f.is_public = 1 AND f.user_id != ?`
        )
        .get(uid, uid).cnt
    : 0;
  res.json({ folders, hidden_count: hidden });
});

// GET /api/folders/hidden — public folders this user hid from their catalog
router.get('/hidden', authenticateToken, (req, res) => {
  const db = getDB();
  const rows = db
    .prepare(
      `SELECT f.*, u.username AS owner_name FROM test_folder_hidden h
       JOIN test_folders f ON f.id = h.folder_id LEFT JOIN users u ON u.id = f.user_id
       WHERE h.user_id = ? AND f.is_public = 1 AND f.user_id != ? ORDER BY h.created_at DESC`
    )
    .all(req.user.id, req.user.id);
  res.json({ folders: rows.map((f) => folderView(db, f, req.user)) });
});

// POST /api/folders — create a folder from tests: { name?, test_ids: [a, b] }
router.post('/', authenticateToken, (req, res) => {
  const db = getDB();
  const testIds = [...new Set((Array.isArray(req.body.test_ids) ? req.body.test_ids : []).map(Number))].filter(
    (n) => Number.isInteger(n) && n > 0
  );
  if (testIds.length === 0) return res.status(400).json({ error: 'Выберите тесты для папки' });
  for (const id of testIds) {
    if (!findAllowedTest(db, req.user.id, id)) return res.status(404).json({ error: 'Тест не найден' });
  }
  const name = cleanName(req.body.name) || 'Новая папка';

  db.exec('BEGIN');
  try {
    const { lastInsertRowid } = db.prepare('INSERT INTO test_folders (user_id, name) VALUES (?, ?)').run(req.user.id, name);
    const folderId = Number(lastInsertRowid);
    const removed = [];
    for (const id of testIds) removed.push(...placeTest(db, req.user.id, id, folderId));
    db.exec('COMMIT');
    logRequest(req, 'folder.create', { folder_id: folderId, name, tests: testIds.length });
    res.status(201).json({ folder: ownFolderView(db, req.user, folderId), removed_folders: removed });
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
});

// GET /api/folders/:id — folder with its tests (same shape as the catalog list)
router.get('/:id', optionalAuth, (req, res) => {
  const db = getDB();
  const uid = req.user ? req.user.id : null;
  const folder = getVisibleFolder(db, uid, req.params.id);
  if (!folder) return res.status(404).json({ error: 'Папка не найдена' });
  const vis = visibleItemsSql(folder, uid);
  const tests = db
    .prepare(
      `SELECT t.*, u.username as author_name,
       (SELECT COUNT(*) FROM questions WHERE test_id = t.id) as question_count,
       EXISTS (SELECT 1 FROM test_favorites f WHERE f.test_id = t.id AND f.user_id = ?) as is_favorite
       FROM test_folder_items fi
       JOIN tests t ON t.id = fi.test_id
       LEFT JOIN users u ON t.author_id = u.id
       WHERE fi.folder_id = ? AND ${vis.sql}
       ORDER BY fi.added_at, fi.rowid`
    )
    .all(uid ?? -1, folder.id, ...vis.params)
    .map((t) => ({ ...t, is_favorite: !!t.is_favorite }));
  const isHidden = uid
    ? !!db.prepare('SELECT 1 FROM test_folder_hidden WHERE user_id = ? AND folder_id = ?').get(uid, folder.id)
    : false;
  const { preview, ...view } = folderView(db, folder, req.user);
  res.json({ folder: { ...view, is_hidden: isHidden }, tests });
});

// PATCH /api/folders/:id — rename and/or make public: { name?, is_public? }.
// An admin may rename anyone's folder; only the owner makes it public or private.
router.patch('/:id', authenticateToken, (req, res) => {
  const db = getDB();
  const folder = db.prepare('SELECT * FROM test_folders WHERE id = ?').get(req.params.id);
  const isOwn = !!folder && folder.user_id === req.user.id;
  if (!folder || (!isOwn && !isAdmin(req.user))) return res.status(404).json({ error: 'Папка не найдена' });
  if (!isOwn && req.body.is_public !== undefined) {
    return res.status(403).json({ error: 'Открыть или закрыть папку может только её владелец' });
  }
  if (req.body.name !== undefined) {
    const name = cleanName(req.body.name);
    if (!name) return res.status(400).json({ error: 'Введите название папки' });
    db.prepare('UPDATE test_folders SET name = ? WHERE id = ?').run(name, folder.id);
    if (name !== folder.name) {
      logRequest(req, 'folder.rename', { folder_id: folder.id, from: folder.name, name, ...(isOwn ? {} : { by_admin: true }) });
    }
  }
  if (req.body.is_public !== undefined) {
    db.prepare('UPDATE test_folders SET is_public = ? WHERE id = ?').run(req.body.is_public ? 1 : 0, folder.id);
    if (!!req.body.is_public !== !!folder.is_public) {
      logRequest(req, req.body.is_public ? 'folder.public' : 'folder.private', { folder_id: folder.id, name: folder.name });
    }
  }
  const fresh = db
    .prepare('SELECT f.*, u.username AS owner_name FROM test_folders f LEFT JOIN users u ON u.id = f.user_id WHERE f.id = ?')
    .get(folder.id);
  res.json({ folder: folderView(db, fresh, req.user) });
});

// DELETE /api/folders/:id — remove the folder; its tests go back to the catalog
router.delete('/:id', authenticateToken, (req, res) => {
  const db = getDB();
  const folder = getOwnFolder(db, req.user.id, req.params.id);
  if (!folder) return res.status(404).json({ error: 'Папка не найдена' });
  db.prepare('DELETE FROM test_folders WHERE id = ?').run(folder.id);
  res.json({ message: 'Папка удалена' });
});

// POST /api/folders/:id/hide — hide someone else's public folder from my catalog
router.post('/:id/hide', authenticateToken, (req, res) => {
  const db = getDB();
  const folder = getVisibleFolder(db, req.user.id, req.params.id);
  if (!folder || !folder.is_public || folder.user_id === req.user.id) {
    return res.status(404).json({ error: 'Папка не найдена' });
  }
  db.prepare('INSERT OR IGNORE INTO test_folder_hidden (user_id, folder_id) VALUES (?, ?)').run(req.user.id, folder.id);
  res.json({ is_hidden: true });
});

// DELETE /api/folders/:id/hide — show it in my catalog again
router.delete('/:id/hide', authenticateToken, (req, res) => {
  const db = getDB();
  db.prepare('DELETE FROM test_folder_hidden WHERE user_id = ? AND folder_id = ?').run(req.user.id, req.params.id);
  res.json({ is_hidden: false });
});

// POST /api/folders/:id/tests — put a test in the folder: { test_id }
router.post('/:id/tests', authenticateToken, (req, res) => {
  const db = getDB();
  const folder = getOwnFolder(db, req.user.id, req.params.id);
  if (!folder) return res.status(404).json({ error: 'Папка не найдена' });
  const test = findAllowedTest(db, req.user.id, Number(req.body.test_id));
  if (!test) return res.status(404).json({ error: 'Тест не найден' });
  const removed = placeTest(db, req.user.id, test.id, folder.id);
  res.json({ folder: ownFolderView(db, req.user, folder.id), removed_folders: removed });
});

// DELETE /api/folders/:id/tests/:testId — take a test out; an emptied folder is removed
router.delete('/:id/tests/:testId', authenticateToken, (req, res) => {
  const db = getDB();
  const folder = getOwnFolder(db, req.user.id, req.params.id);
  if (!folder) return res.status(404).json({ error: 'Папка не найдена' });
  db.prepare('DELETE FROM test_folder_items WHERE folder_id = ? AND test_id = ?').run(folder.id, req.params.testId);
  const removed = dropIfEmpty(db, folder.id);
  res.json({ folder: removed.length ? null : ownFolderView(db, req.user, folder.id), removed_folders: removed });
});

module.exports = router;
