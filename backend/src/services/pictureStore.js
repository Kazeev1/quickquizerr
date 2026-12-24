const crypto = require('crypto');
const { getDB } = require('../db/init');

/**
 * Maps, schemes and graphs that belong to questions. The text of a question or an option refers to
 * its picture: [Рисунок 1a2b3c4d5e6f: описание]; the description is for the AI and screen readers.
 * The same picture is stored once. Nobody has to delete pictures: the ones that no text refers to
 * any more go away by themselves (purge).
 */

const REFERENCE = /\[Рисунок ([0-9a-f]{12}):\s*([^\]]*)\]/g;
const PURGE_EVERY_MS = 24 * 60 * 60 * 1000;

/** Saves an encoded picture, returns its id. */
function savePicture(data, mime) {
  const id = crypto.createHash('sha256').update(data).digest('hex').slice(0, 12);
  // A repeated upload makes an old picture fresh again, so purge() leaves it until the test is saved
  getDB()
    .prepare(
      `INSERT INTO question_pictures (id, mime, data) VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET created_at = CURRENT_TIMESTAMP`
    )
    .run(id, mime, data);
  return id;
}

const getPicture = (id) => getDB().prepare('SELECT mime, data FROM question_pictures WHERE id = ?').get(id);

/** Text for the AI and for .txt files: the description without the id. */
const withoutPictureIds = (text) => String(text ?? '').replace(REFERENCE, '[Рисунок: $2]');

/** Everywhere a question can live, including deleted ones a moderator can bring back. */
const SOURCES = [
  ['questions', ['text', 'options']],
  ['pending_questions', ['text', 'options']],
  ['compare_sources', ['text', 'questions']],
  ['compare_jobs', ['result']],
  ['mod_log', ['before', 'after']],
];

function purge() {
  try {
    const db = getDB();
    // A day: files being processed and previews waiting for a confirmation are not in the database yet
    const old = db.prepare("SELECT id FROM question_pictures WHERE created_at < datetime('now', '-1 day')").all();
    if (!old.length) return;
    const used = new Set();
    for (const [table, columns] of SOURCES) {
      for (const column of columns) {
        for (const row of db.prepare(`SELECT ${column} AS value FROM ${table} WHERE ${column} LIKE '%[Рисунок %'`).iterate()) {
          for (const [, id] of row.value.matchAll(REFERENCE)) used.add(id);
        }
      }
    }
    const remove = db.prepare('DELETE FROM question_pictures WHERE id = ?');
    for (const { id } of old) if (!used.has(id)) remove.run(id);
  } catch (err) {
    console.error('[pictureStore] failed to purge', err.message);
  }
}

function startPicturePurge() {
  purge();
  setInterval(purge, PURGE_EVERY_MS).unref();
}

module.exports = { savePicture, getPicture, withoutPictureIds, startPicturePurge };
