const { getDB } = require('../db/init');

/**
 * Default universities: the names offered in the university field and in the catalog filter.
 * Only admins change this list. A name a user types in lives on that test alone
 * (tests.university) and never gets here.
 */

const MAX_NAME = 120;

const cleanName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

function listUniversities() {
  return getDB().prepare('SELECT id, name FROM universities ORDER BY id').all();
}

/** @returns {{ university?: {id: number, name: string}, error?: string, status?: number }} */
function addUniversity(rawName) {
  const name = cleanName(rawName);
  if (!name) return { status: 400, error: 'Введите название университета' };
  if (name.length > MAX_NAME) return { status: 400, error: `Название длиннее ${MAX_NAME} символов` };
  // Compared in JS: SQLite's LOWER() does not fold Cyrillic.
  const key = name.toLowerCase();
  if (listUniversities().some((u) => u.name.toLowerCase() === key)) {
    return { status: 409, error: 'Такой университет уже есть в списке' };
  }
  const { lastInsertRowid } = getDB().prepare('INSERT INTO universities (name) VALUES (?)').run(name);
  return { university: { id: Number(lastInsertRowid), name } };
}

/** Removes the name from the list; tests that use it keep it. Returns the removed row or null. */
function removeUniversity(id) {
  const db = getDB();
  const row = db.prepare('SELECT id, name FROM universities WHERE id = ?').get(id);
  if (!row) return null;
  db.prepare('DELETE FROM universities WHERE id = ?').run(row.id);
  return row;
}

module.exports = { listUniversities, addUniversity, removeUniversity };
