const { getDB } = require('../db/init');
const { findAnswersPhase2, CONFIDENCE_THRESHOLD } = require('./aiService');
const { logEvent } = require('./eventLog');

/**
 * «Создать тест» from a finished comparison. Comparing needs no answers, so they are looked for
 * only here and only for the questions that go into the test.
 *
 * Progress lives in memory, one creation per comparison. Found answers are saved into the stored
 * report batch by batch: after a server restart or for a second test they are not paid for again.
 */

const ERROR_TTL_MS = 60 * 60 * 1000;
const active = new Map(); // comparison id -> { status: 'running' | 'error', done, total, error }

/** Progress of the creation for the comparison page; null when there is none. */
function testCreation(compareId) {
  return active.get(compareId) || null;
}

function readQuestions(compareId, userId) {
  const row = getDB()
    .prepare("SELECT result FROM compare_jobs WHERE id = ? AND user_id = ? AND status = 'done'")
    .get(compareId, userId);
  return row ? JSON.parse(row.result) : null;
}

/**
 * indexes: positions in unique_questions of the report.
 * Returns { status, error } when the creation can't start, otherwise { status: 202 }.
 */
function startTestCreation({ userId, compareId, meta, indexes }) {
  const result = readQuestions(compareId, userId);
  if (!result) return { status: 404, error: 'Сравнение не найдено' };
  if (active.get(compareId)?.status === 'running') return { status: 409, error: 'Тест уже создаётся' };

  const all = result.unique_questions;
  const picked = [...new Set(indexes)].filter((i) => Number.isInteger(i) && all[i]).map((i) => all[i]);
  if (picked.length === 0) return { status: 400, error: 'Нет вопросов для создания теста' };

  const need = picked.filter((q) => !q.correct_answers?.length);
  const state = { status: 'running', done: 0, total: need.length, error: null };
  active.set(compareId, state);
  run({ userId, compareId, meta, result, picked, need, state })
    .then(() => active.delete(compareId))
    .catch((err) => {
      console.error('[compareTestJobs] failed:', err.message);
      state.status = 'error';
      state.error = 'Не удалось создать тест. Попробуйте ещё раз.';
      setTimeout(() => {
        if (active.get(compareId) === state) active.delete(compareId);
      }, ERROR_TTL_MS).unref();
      logEvent({ userId, action: 'compare.error', details: { stage: 'create_test', error: err.message } });
    });
  return { status: 202 };
}

async function run({ userId, compareId, meta, result, picked, need, state }) {
  const db = getDB();
  if (need.length > 0) {
    await findAnswersPhase2(need, 'single', (done) => {
      const { changes } = db.prepare('UPDATE compare_jobs SET result = ? WHERE id = ?').run(JSON.stringify(result), compareId);
      if (!changes) throw new Error('the comparison was deleted');
      state.done = done;
    }, { userId, kind: 'compare' });
  }

  // Like a test made from files: what the AI is not sure about waits for the author's review
  const isConfirmed = (q) => q.correct_answers?.length > 0 && q.confidence >= CONFIDENCE_THRESHOLD;
  const confirmed = picked.filter(isConfirmed);
  const pending = picked.filter((q) => !isConfirmed(q));

  let testId;
  db.exec('BEGIN');
  try {
    testId = db
      .prepare(
        `INSERT INTO tests (title, university, author_id, access_type, question_type)
         VALUES (?, ?, ?, ?, 'single')`
      )
      .run(meta.title, meta.university, userId, meta.access_type).lastInsertRowid;
    const insertQ = db.prepare(
      'INSERT INTO questions (test_id, text, options, correct_answers, order_num) VALUES (?, ?, ?, ?, ?)'
    );
    confirmed.forEach((q, i) => {
      insertQ.run(testId, q.text.trim(), JSON.stringify(q.options), JSON.stringify(q.correct_answers), i);
    });
    const insertP = db.prepare('INSERT INTO pending_questions (test_id, text, options, confidence) VALUES (?, ?, ?, ?)');
    pending.forEach((q) => insertP.run(testId, q.text.trim(), JSON.stringify(q.options), q.confidence || 0));
    db.prepare('UPDATE compare_jobs SET created_test_id = ? WHERE id = ?').run(testId, compareId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  logEvent({
    userId,
    action: 'compare_create_test',
    testId,
    details: { title: meta.title, total: picked.length, pending: pending.length },
  });
}

module.exports = { startTestCreation, testCreation };
