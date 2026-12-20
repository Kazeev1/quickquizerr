const express = require('express');
const { getDB } = require('../db/init');
const { authenticateToken } = require('../middleware/auth');

// Personal folders of tests in the catalog. A folder belongs to one user and only
// groups tests for that user: the tests themselves are not changed.
const router = express.Router();
router.use(authenticateToken);

const NAME_MAX = 60;

function cleanName(name) {
  const s = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '';
  return s;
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

function getOwnFolder(db, userId, folderId) {
  return db.prepare('SELECT * FROM test_folders WHERE id = ? AND user_id = ?').get(folderId, userId);
}

function folderSummary(db, userId, folderId) {
  const folder = db.prepare('SELECT id, name, created_at FROM test_folders WHERE id = ? AND user_id = ?').get(folderId, userId);
  if (!folder) return null;
  const preview = db
    .prepare(
      `SELECT t.id, t.title FROM test_folder_items fi JOIN tests t ON t.id = fi.test_id
       WHERE fi.folder_id = ? AND t.is_blocked = 0 ORDER BY fi.added_at, fi.rowid LIMIT 4`
    )
    .all(folder.id);
  const { cnt } = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM test_folder_items fi JOIN tests t ON t.id = fi.test_id
       WHERE fi.folder_id = ? AND t.is_blocked = 0`
    )
    .get(folder.id);
  return { ...folder, test_count: cnt, preview };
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

// GET /api/folders — the user's folders, with a preview of the first tests
router.get('/', (req, res) => {
  const db = getDB();
  const ids = db.prepare('SELECT id FROM test_folders WHERE user_id = ? ORDER BY created_at, id').all(req.user.id);
  const folders = ids
    .map(({ id }) => folderSummary(db, req.user.id, id))
    .filter((f) => f && f.test_count > 0);
  res.json({ folders });
});

// POST /api/folders — create a folder from tests: { name?, test_ids: [a, b] }
router.post('/', (req, res) => {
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
    res.status(201).json({ folder: folderSummary(db, req.user.id, folderId), removed_folders: removed });
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
});

// GET /api/folders/:id — folder with its tests (same shape as the catalog list)
router.get('/:id', (req, res) => {
  const db = getDB();
  const folder = getOwnFolder(db, req.user.id, req.params.id);
  if (!folder) return res.status(404).json({ error: 'Папка не найдена' });
  const tests = db
    .prepare(
      `SELECT t.*, u.username as author_name,
       (SELECT COUNT(*) FROM questions WHERE test_id = t.id) as question_count,
       EXISTS (SELECT 1 FROM test_favorites f WHERE f.test_id = t.id AND f.user_id = ?) as is_favorite
       FROM test_folder_items fi
       JOIN tests t ON t.id = fi.test_id
       LEFT JOIN users u ON t.author_id = u.id
       WHERE fi.folder_id = ? AND t.is_blocked = 0
       ORDER BY fi.added_at, fi.rowid`
    )
    .all(req.user.id, folder.id)
    .map((t) => ({ ...t, is_favorite: !!t.is_favorite }));
  res.json({ folder: { id: folder.id, name: folder.name, created_at: folder.created_at, test_count: tests.length }, tests });
});

// PATCH /api/folders/:id — rename: { name }
router.patch('/:id', (req, res) => {
  const db = getDB();
  const folder = getOwnFolder(db, req.user.id, req.params.id);
  if (!folder) return res.status(404).json({ error: 'Папка не найдена' });
  const name = cleanName(req.body.name);
  if (!name) return res.status(400).json({ error: 'Введите название папки' });
  db.prepare('UPDATE test_folders SET name = ? WHERE id = ?').run(name, folder.id);
  res.json({ folder: folderSummary(db, req.user.id, folder.id) });
});

// DELETE /api/folders/:id — remove the folder; its tests go back to the catalog
router.delete('/:id', (req, res) => {
  const db = getDB();
  const folder = getOwnFolder(db, req.user.id, req.params.id);
  if (!folder) return res.status(404).json({ error: 'Папка не найдена' });
  db.prepare('DELETE FROM test_folders WHERE id = ?').run(folder.id);
  res.json({ message: 'Папка удалена' });
});

// POST /api/folders/:id/tests — put a test in the folder: { test_id }
router.post('/:id/tests', (req, res) => {
  const db = getDB();
  const folder = getOwnFolder(db, req.user.id, req.params.id);
  if (!folder) return res.status(404).json({ error: 'Папка не найдена' });
  const test = findAllowedTest(db, req.user.id, Number(req.body.test_id));
  if (!test) return res.status(404).json({ error: 'Тест не найден' });
  const removed = placeTest(db, req.user.id, test.id, folder.id);
  res.json({ folder: folderSummary(db, req.user.id, folder.id), removed_folders: removed });
});

// DELETE /api/folders/:id/tests/:testId — take a test out; an emptied folder is removed
router.delete('/:id/tests/:testId', (req, res) => {
  const db = getDB();
  const folder = getOwnFolder(db, req.user.id, req.params.id);
  if (!folder) return res.status(404).json({ error: 'Папка не найдена' });
  db.prepare('DELETE FROM test_folder_items WHERE folder_id = ? AND test_id = ?').run(folder.id, req.params.testId);
  const removed = dropIfEmpty(db, folder.id);
  res.json({ folder: removed.length ? null : folderSummary(db, req.user.id, folder.id), removed_folders: removed });
});

module.exports = router;
