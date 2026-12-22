const { getDB } = require('../db/init');
const { findAnswersPhase2, normalizeQuestionText, CONFIDENCE_THRESHOLD } = require('./aiService');
const { logEvent } = require('./eventLog');

/**
 * From a finished comparison: a new test, or missing questions added to a compared test. Comparing
 * needs no answers, so they are looked for only here and only for the questions being saved.
 *
 * Progress lives in memory, one job per comparison. Found answers are saved into the stored report
 * batch by batch: after a server restart or for a second test they are not paid for again.
 */

const FINISHED_TTL_MS = 60 * 60 * 1000;
/** comparison id -> { kind: 'create' | 'append', status: 'running' | 'done' | 'error', test_id, title, done, total, added, pending, error } */
const active = new Map();

/** What the comparison page shows: the running job, an error or the result of adding; null when there is none. */
function testCreation(compareId) {
  return active.get(compareId) || null;
}

function readReport(compareId, userId) {
  const row = getDB()
    .prepare("SELECT result FROM compare_jobs WHERE id = ? AND user_id = ? AND status = 'done'")
    .get(compareId, userId);
  return row ? JSON.parse(row.result) : null;
}

/** Unique questions of the report that the test doesn't have now (it may have changed since the comparison). */
function missingQuestions(report, sourceIndex, testId) {
  const db = getDB();
  const has = new Set(
    [
      ...db.prepare('SELECT text FROM questions WHERE test_id = ?').all(testId),
      ...db.prepare('SELECT text FROM pending_questions WHERE test_id = ?').all(testId),
    ].map((r) => normalizeQuestionText(r.text))
  );
  return report.unique_questions.filter(
    (q) => !q.sources.includes(sourceIndex) && !has.has(normalizeQuestionText(q.text))
  );
}

/** Compared tests this user may edit (author or admin), with the number of questions each one lacks. */
function appendTargets(report, user) {
  if (!report) return [];
  const targets = [];
  report.files.forEach((source, index) => {
    if (source.kind !== 'test' || !source.id) return;
    const test = getDB().prepare('SELECT id, title, author_id FROM tests WHERE id = ?').get(source.id);
    if (!test || (test.author_id !== user.id && user.role !== 'admin')) return;
    targets.push({ id: test.id, title: test.title, missing: missingQuestions(report, index, test.id).length });
  });
  return targets;
}

const isRunning = (compareId) => active.get(compareId)?.status === 'running';
const BUSY = { status: 409, error: 'Вопросы из этого сравнения уже сохраняются' };

/**
 * indexes: positions in unique_questions of the report.
 * Returns { status, error } when the creation can't start, otherwise { status: 202 }.
 */
function startTestCreation({ userId, compareId, meta, indexes }) {
  const report = readReport(compareId, userId);
  if (!report) return { status: 404, error: 'Сравнение не найдено' };
  if (isRunning(compareId)) return BUSY;

  const all = report.unique_questions;
  const picked = [...new Set(indexes)].filter((i) => Number.isInteger(i) && all[i]).map((i) => all[i]);
  if (picked.length === 0) return { status: 400, error: 'Нет вопросов для создания теста' };

  start({ userId, compareId, report, picked, kind: 'create', failText: 'Не удалось создать тест. Попробуйте ещё раз.' }, (state) => {
    const type = picked.some((q) => q.correct_answers.length > 1) ? 'multiple' : 'single';
    const { confirmed, pending } = splitByConfidence(picked, type);
    const db = getDB();
    const testId = Number(
      db.prepare('INSERT INTO tests (title, university, author_id, access_type, question_type) VALUES (?, ?, ?, ?, ?)')
        .run(meta.title, meta.university, userId, meta.access_type, type).lastInsertRowid
    );
    insertQuestions(testId, confirmed, pending);
    db.prepare('UPDATE compare_jobs SET created_test_id = ? WHERE id = ?').run(testId, compareId);
    state.test_id = testId;
    return {
      action: 'compare_create_test',
      testId,
      details: { title: meta.title, total: picked.length, pending: pending.length },
    };
  });
  return { status: 202 };
}

/** Adds the questions a compared test lacks to that test. Same return value as startTestCreation. */
function startTestAppend({ user, compareId, testId }) {
  const report = readReport(compareId, user.id);
  if (!report) return { status: 404, error: 'Сравнение не найдено' };
  const sourceIndex = report.files.findIndex((s) => s.kind === 'test' && s.id === testId);
  const test = sourceIndex < 0 ? null : getDB().prepare('SELECT * FROM tests WHERE id = ?').get(testId);
  if (!test) return { status: 404, error: 'Тест не найден' };
  if (test.author_id !== user.id && user.role !== 'admin') {
    return { status: 403, error: 'Дополнять тест могут только его автор и администратор' };
  }
  if (isRunning(compareId)) return BUSY;

  const picked = missingQuestions(report, sourceIndex, testId);
  if (picked.length === 0) return { status: 400, error: 'В тесте уже есть все эти вопросы' };

  const type = test.question_type === 'multiple' ? 'multiple' : 'single';
  start({
    userId: user.id, compareId, report, picked, kind: 'append', type, testId, title: test.title,
    failText: 'Не удалось дополнить тест. Попробуйте ещё раз.',
  }, (state) => {
    if (!getDB().prepare('SELECT 1 FROM tests WHERE id = ?').get(testId)) throw new Error('the test was deleted');
    // The test could get some of these questions while the answers were looked for
    const { confirmed, pending } = splitByConfidence(missingQuestions(report, sourceIndex, testId), type);
    insertQuestions(testId, confirmed, pending);
    state.added = confirmed.length + pending.length;
    state.pending = pending.length;
    return { action: 'append_test', testId, details: { added: state.added, pending: state.pending, from: 'compare' } };
  });
  return { status: 202 };
}

/** Finds missing answers, then calls save(state) in a transaction; it returns the journal event. */
function start({ userId, compareId, report, picked, kind, type = 'single', testId = null, title = null, failText }, save) {
  const need = picked.filter((q) => !q.correct_answers?.length);
  const state = { kind, status: 'running', test_id: testId, title, done: 0, total: need.length, added: 0, pending: 0, error: null };
  active.set(compareId, state);

  const work = async () => {
    const db = getDB();
    if (need.length > 0) {
      await findAnswersPhase2(need, type, (done) => {
        const { changes } = db.prepare('UPDATE compare_jobs SET result = ? WHERE id = ?').run(JSON.stringify(report), compareId);
        if (!changes) throw new Error('the comparison was deleted');
        state.done = done;
      }, { userId, testId, kind: 'compare' });
    }
    let event;
    db.exec('BEGIN');
    try {
      event = save(state);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    state.status = 'done';
    logEvent({ userId, ...event });
  };

  work()
    .catch((err) => {
      console.error('[compareTestJobs] failed:', err.message);
      state.status = 'error';
      state.error = failText;
      logEvent({ userId, action: 'compare.error', testId, details: { stage: kind, error: err.message } });
    })
    .finally(() => {
      setTimeout(() => {
        if (active.get(compareId) === state) active.delete(compareId);
      }, FINISHED_TTL_MS).unref();
    });
}

/** Like a test made from files: what the AI is not sure about waits for the author's review. */
function splitByConfidence(questions, type) {
  const isConfirmed = (q) =>
    q.correct_answers?.length > 0 &&
    q.confidence >= CONFIDENCE_THRESHOLD &&
    (type === 'multiple' || q.correct_answers.length === 1);
  return { confirmed: questions.filter(isConfirmed), pending: questions.filter((q) => !isConfirmed(q)) };
}

function insertQuestions(testId, confirmed, pending) {
  const db = getDB();
  const { next } = db
    .prepare('SELECT COALESCE(MAX(order_num), -1) + 1 AS next FROM questions WHERE test_id = ?')
    .get(testId);
  const insertQ = db.prepare(
    'INSERT INTO questions (test_id, text, options, correct_answers, order_num) VALUES (?, ?, ?, ?, ?)'
  );
  confirmed.forEach((q, i) => {
    insertQ.run(testId, q.text.trim(), JSON.stringify(q.options), JSON.stringify(q.correct_answers), next + i);
  });
  const insertP = db.prepare('INSERT INTO pending_questions (test_id, text, options, confidence) VALUES (?, ?, ?, ?)');
  pending.forEach((q) => insertP.run(testId, q.text.trim(), JSON.stringify(q.options), q.confidence || 0));
}

module.exports = { startTestCreation, startTestAppend, testCreation, appendTargets };
