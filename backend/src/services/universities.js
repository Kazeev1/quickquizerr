const { getDB } = require('../db/init');
const { countedAttempt } = require('./countedAttempts');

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

/**
 * Numbers per university, taken from the tests that name it. Case, «ё» and outer spaces do not matter.
 * `universities`: the default list; `others`: names people typed in themselves; `none`: tests without
 * a university (null if there are none). Guests count in attempts, but not in users.
 */
function universityStats({ withPrivate }) {
  const db = getDB();
  const tests = `t AS MATERIALIZED (
    SELECT id, TRIM(university) AS name, FOLD(university) AS key FROM tests
    ${withPrivate ? '' : "WHERE access_type = 'public'"})`;
  // With MIN(id) SQLite takes `name` from the same row: the spelling of the oldest test
  const groups = db.prepare(`WITH ${tests} SELECT key, name, MIN(id), COUNT(*) AS tests FROM t GROUP BY key`).all();
  const results = new Map(
    db
      .prepare(
        `WITH ${tests}
         SELECT t.key, COUNT(*) AS attempts, COUNT(DISTINCT r.user_id) AS users,
                ROUND(AVG(CASE WHEN r.total > 0 THEN r.score * 100.0 / r.total END)) AS avg_pct
         FROM t JOIN test_results r ON r.test_id = t.id
         WHERE ${countedAttempt('r')} GROUP BY t.key`
      )
      .all()
      .map((r) => [r.key, r])
  );
  const byKey = new Map(groups.map((g) => [g.key, g]));
  const stats = (key) => {
    const r = results.get(key);
    return {
      tests: byKey.get(key)?.tests || 0,
      attempts: r?.attempts || 0,
      users: r?.users || 0,
      avg_pct: r?.avg_pct ?? null,
    };
  };
  const popularFirst = (a, b) => b.attempts - a.attempts || b.tests - a.tests;

  const listed = db.prepare('SELECT id, name, FOLD(name) AS key FROM universities ORDER BY id').all();
  const listedKeys = new Set(listed.map((u) => u.key));
  return {
    universities: listed.map((u) => ({ id: u.id, name: u.name, ...stats(u.key) })).sort(popularFirst),
    others: groups
      .filter((g) => g.key && !listedKeys.has(g.key))
      .map((g) => ({ name: g.name, ...stats(g.key) }))
      .sort(popularFirst),
    none: byKey.has('') ? stats('') : null,
  };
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

module.exports = { listUniversities, universityStats, addUniversity, removeUniversity };
