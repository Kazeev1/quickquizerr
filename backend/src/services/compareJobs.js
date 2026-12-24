const crypto = require('crypto');
const { getDB } = require('../db/init');
const { processFile, charsOf, MIN_CHARS, TOO_SHORT } = require('./fileProcessor');
const { extractQuestionsPhase1, readFilePictures, CONFIDENCE_THRESHOLD } = require('./aiService');
const { analyzeSources } = require('./compareAnalysis');
const { logEvent } = require('./eventLog');

/**
 * «Сравнить»: comparisons run in the background and are kept in the database.
 *
 * compare_jobs     one row per comparison: progress of every source, then the report.
 * compare_sources  working data of a running comparison (file texts, extracted questions).
 *                  Every finished step is saved here, so after a server restart the job goes on
 *                  from the last step instead of paying for the AI again. Removed at the end.
 */

const KEEP_PER_USER = 20;
const MAX_RUNNING_PER_USER = 3;
const FILE_CONCURRENCY = 2;
// A job that was interrupted this many times probably crashes the server itself: give up.
const MAX_ATTEMPTS = 5;

/** Thrown inside a running job when its row is gone (the user deleted the comparison). */
class JobDeleted extends Error {}

const parse = (s, fallback) => {
  try { return JSON.parse(s) ?? fallback; } catch { return fallback; }
};

function runningCount(userId) {
  return getDB()
    .prepare("SELECT COUNT(*) AS n FROM compare_jobs WHERE user_id = ? AND status = 'running'")
    .get(userId).n;
}

/**
 * tests: [{ id, name, questions }], files: [{ name, size, text, file }]: text already extracted,
 * file is the file itself (Buffer) if it has pictures, they are read in the background.
 * Tests come first, so a file question that repeats a test question counts as a duplicate.
 */
function startCompareJob({ userId, tests, files }) {
  const db = getDB();
  const id = crypto.randomUUID();
  const sources = [
    ...tests.map((t) => ({ kind: 'test', id: t.id, name: t.name, status: 'done', questions: t.questions.length })),
    ...files.map((f) => ({ kind: 'file', name: f.name, size: f.size, status: 'queued', questions: 0 })),
  ];

  db.exec('BEGIN');
  try {
    db.prepare("INSERT INTO compare_jobs (id, user_id, status, sources) VALUES (?, ?, 'running', ?)")
      .run(id, userId, JSON.stringify(sources));
    const insert = db.prepare('INSERT INTO compare_sources (job_id, idx, text, questions, file) VALUES (?, ?, ?, ?, ?)');
    tests.forEach((t, i) => insert.run(id, i, null, JSON.stringify(t.questions), null));
    files.forEach((f, i) => insert.run(id, tests.length + i, f.text, null, f.file || null));
    db.prepare(
      `DELETE FROM compare_jobs WHERE user_id = ? AND status != 'running' AND id NOT IN (
         SELECT id FROM compare_jobs WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?
       )`
    ).run(userId, userId, KEEP_PER_USER);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  launch(id);
  return id;
}

/** Called once at startup: continue comparisons the previous process did not finish. */
function resumeCompareJobs() {
  const db = getDB();
  db.prepare("UPDATE compare_jobs SET attempts = attempts + 1 WHERE status = 'running'").run();
  const rows = db.prepare("SELECT id, attempts FROM compare_jobs WHERE status = 'running'").all();
  for (const row of rows) {
    if (row.attempts >= MAX_ATTEMPTS) {
      failJob(row.id, new Error('Сравнение несколько раз прерывалось. Запустите его ещё раз.'));
    } else {
      launch(row.id);
    }
  }
}

function launch(id) {
  // setImmediate: the request (or the server start) is answered before the job does any work
  setImmediate(() => {
    runJob(id).catch((err) => {
      if (err instanceof JobDeleted) return;
      try {
        failJob(id, err);
      } catch (e) {
        console.error('[compareJobs] failed to save the error:', e.message);
      }
    });
  });
}

function failJob(id, err) {
  console.error('[compareJobs] job failed:', err.message);
  const db = getDB();
  const job = db.prepare('SELECT user_id, sources FROM compare_jobs WHERE id = ?').get(id);
  if (!job) return;
  // Our own messages are in Russian; anything else is internal and stays in the log
  const shown = /[а-яё]/i.test(err.message) ? err.message : 'Не удалось закончить сравнение. Запустите его ещё раз.';
  db.prepare(
    `UPDATE compare_jobs SET status = 'error', error = ?, finished_at = CURRENT_TIMESTAMP WHERE id = ?`
  ).run(shown, id);
  db.prepare('DELETE FROM compare_sources WHERE job_id = ?').run(id);
  const sources = parse(job.sources, []);
  logEvent({
    userId: job.user_id,
    action: 'compare.error',
    details: { files: sources.filter((s) => s.kind === 'file').length, error: err.message },
  });
}

async function runJob(id) {
  const db = getDB();
  const job = db.prepare('SELECT * FROM compare_jobs WHERE id = ?').get(id);
  if (!job) return;
  const sources = parse(job.sources, []);
  const meter = { userId: job.user_id, kind: 'compare' };

  const saveSources = () => {
    const { changes } = db.prepare('UPDATE compare_jobs SET sources = ? WHERE id = ?').run(JSON.stringify(sources), id);
    if (!changes) throw new JobDeleted();
  };

  /** Text of a file together with its pictures; the text is saved, so a restart does not read them again. */
  const readPictureFile = async (src, file) => {
    src.status = 'pictures';
    saveSources();
    const { text, pictures } = await processFile(Buffer.from(file), '', src.name);
    try {
      const { text: full, failed, skipped } = await readFilePictures({ text, pictures }, undefined, meter);
      if (failed + skipped) src.pictures_missed = failed + skipped;
      if (charsOf(full) < MIN_CHARS) throw new Error(TOO_SHORT);
      db.prepare('UPDATE compare_sources SET text = ?, file = NULL WHERE job_id = ? AND idx = ?')
        .run(full, id, sources.indexOf(src));
      return full;
    } finally {
      pictures?.close();
    }
  };

  const processSource = async (idx) => {
    const src = sources[idx];
    const row = db.prepare('SELECT text, questions, file FROM compare_sources WHERE job_id = ? AND idx = ?').get(id, idx);
    if (!row) throw new JobDeleted();

    if (!row.questions) {
      let questions, truncated;
      try {
        const text = row.file ? await readPictureFile(src, row.file) : row.text;
        src.status = 'extracting';
        saveSources();
        ({ questions, truncated } = await extractQuestionsPhase1(text, 'with_answers', meter));
      } catch (err) {
        if (err instanceof JobDeleted) throw err;
        console.error('[compareJobs] extraction failed:', err.message);
        src.status = 'error';
        src.error = /No questions|valid questions/i.test(err.message)
          ? 'В файле не найдено вопросов'
          : err.message === TOO_SHORT ? TOO_SHORT : 'ИИ не смог обработать файл';
        saveSources();
        return;
      }
      // Doubtful marks count as no answer: it is found when a test is made (compareTestJobs.js)
      questions.forEach((q) => {
        if (q.confidence < CONFIDENCE_THRESHOLD) {
          q.correct_answers = [];
          q.confidence = 0;
          if (q.type === 'text') q.options = [];
        }
      });
      src.questions = questions.length;
      if (truncated) src.truncated = true;
      db.prepare('UPDATE compare_sources SET questions = ?, text = NULL, file = NULL WHERE job_id = ? AND idx = ?')
        .run(JSON.stringify(questions), id, idx);
    }
    src.status = 'done';
    saveSources();
  };

  const queue = sources.map((s, i) => i).filter((i) => !['done', 'error'].includes(sources[i].status));
  const worker = async () => {
    while (queue.length > 0) await processSource(queue.shift());
  };
  await Promise.all(Array.from({ length: Math.min(FILE_CONCURRENCY, queue.length) }, worker));

  finishJob(id, job.user_id, sources);
}

function finishJob(id, userId, sources) {
  const db = getDB();
  const rows = db.prepare('SELECT idx, questions FROM compare_sources WHERE job_id = ?').all(id);
  const byIdx = new Map(rows.map((r) => [r.idx, r.questions]));
  // Files the AI could not read are left out of the report; the page names them separately
  const ready = sources
    .map((s, i) => ({ kind: s.kind, id: s.id, name: s.name, status: s.status, questions: parse(byIdx.get(i), []) }))
    .filter((s) => s.status === 'done');
  if (ready.length < 2) {
    throw new Error('Сравнивать нечего: вопросы нашлись меньше чем в двух источниках');
  }

  const { files, uniqueQuestions, duplicates } = analyzeSources(ready);
  const total = ready.reduce((sum, s) => sum + s.questions.length, 0);
  const hasBoth = ready.some((s) => s.kind === 'test') && ready.some((s) => s.kind === 'file');
  const summary = {
    unique_count: uniqueQuestions.length,
    total_count: total,
    duplicate_count: total - uniqueQuestions.length,
    // How many file questions the selected tests don't have; null when there is nothing to compare with
    new_count: hasBoth ? uniqueQuestions.filter((q) => q.source_kind === 'file').length : null,
  };
  const result = { ...summary, files, unique_questions: uniqueQuestions, duplicates };

  db.prepare(
    `UPDATE compare_jobs SET status = 'done', summary = ?, result = ?, finished_at = CURRENT_TIMESTAMP WHERE id = ?`
  ).run(JSON.stringify(summary), JSON.stringify(result), id);
  db.prepare('DELETE FROM compare_sources WHERE job_id = ?').run(id);
  logEvent({
    userId,
    action: 'compare.run',
    details: {
      files: sources.filter((s) => s.kind === 'file').length,
      tests: sources.filter((s) => s.kind === 'test').map((s) => s.id),
      unique: summary.unique_count,
    },
  });
}

// ── Reading ──────────────────────────────────────────────

const LIST_COLUMNS = `
  j.id, j.status, j.sources, j.summary, j.error, j.seen, j.created_at, j.finished_at,
  t.id AS created_test_id,
  (SELECT COUNT(*) FROM pending_questions p WHERE p.test_id = t.id) AS created_pending`;

function publicJob(row) {
  return {
    id: row.id,
    status: row.status,
    sources: parse(row.sources, []),
    summary: parse(row.summary, null),
    error: row.error,
    seen: !!row.seen,
    created_at: row.created_at,
    finished_at: row.finished_at,
    created_test_id: row.created_test_id, // null once that test is deleted
    created_pending: row.created_pending, // its questions waiting for review
  };
}

function listJobs(userId) {
  return getDB()
    .prepare(
      `SELECT ${LIST_COLUMNS} FROM compare_jobs j LEFT JOIN tests t ON t.id = j.created_test_id
       WHERE j.user_id = ? ORDER BY j.created_at DESC, j.rowid DESC`
    )
    .all(userId)
    .map(publicJob);
}

/** One comparison with its report. Opening a finished one marks it as seen. */
function openJob(id, userId) {
  const db = getDB();
  const row = db
    .prepare(
      `SELECT ${LIST_COLUMNS}, j.result FROM compare_jobs j LEFT JOIN tests t ON t.id = j.created_test_id
       WHERE j.id = ? AND j.user_id = ?`
    )
    .get(id, userId);
  if (!row) return null;
  if (row.status !== 'running' && !row.seen) {
    db.prepare('UPDATE compare_jobs SET seen = 1 WHERE id = ?').run(id);
  }
  return { ...publicJob(row), result: parse(row.result, null) };
}

/** Counts for the mark next to «Сравнить» in the header. */
function jobsStatus(userId) {
  const row = getDB()
    .prepare(
      `SELECT COALESCE(SUM(status = 'running'), 0) AS running,
              COALESCE(SUM(status = 'done' AND seen = 0), 0) AS ready,
              COALESCE(SUM(status = 'error' AND seen = 0), 0) AS failed
       FROM compare_jobs WHERE user_id = ?`
    )
    .get(userId);
  return { running: row.running, ready: row.ready, failed: row.failed };
}

function deleteJob(id, userId) {
  return getDB().prepare('DELETE FROM compare_jobs WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
}

module.exports = {
  startCompareJob, resumeCompareJobs, runningCount, listJobs, openJob, jobsStatus, deleteJob,
  MAX_RUNNING_PER_USER,
};
