const crypto = require('crypto');
const { getDB } = require('../db/init');
const { MIN_CHARS, TOO_SHORT, charsOf } = require('./fileProcessor');
const {
  extractQuestionsPhase1,
  readFilePictures,
  findAnswersPhase2,
  createUsageBucket,
  addUsage,
  combineUsage,
  CONFIDENCE_THRESHOLD,
} = require('./aiService');
const { questionKey, mapAnswers, sameSet, testQuestionKeys } = require('./questionDedupe');
const { TYPES, allIndexes, cleanAccepted, normalizeAnswer, syncTestType } = require('./questionTypes');
const { logEvent } = require('./eventLog');
const { logAppend } = require('./modLog');

/**
 * Background jobs that turn one or more uploaded files into a single test.
 * Jobs live in memory: the client polls GET /api/tests/upload-jobs/:id for status.
 * A server restart loses running jobs (the client then shows an error).
 */

const JOB_TTL_MS = 60 * 60 * 1000;
const PHASE1_CONCURRENCY = 2;
const jobs = new Map();

setInterval(() => {
  const now = Date.now();
  for (const [id, job] of jobs) {
    if (now - job.updatedAt > JOB_TTL_MS) jobs.delete(id);
  }
}, 10 * 60 * 1000).unref();

// Tokens of every call of this job go to ai_usage as «извлечение вопросов из файлов»
function jobMeter(job) {
  return { userId: job.userId, testId: job.target ? job.target.testId : null, kind: 'extract' };
}

function getJob(id, userId) {
  const job = jobs.get(id);
  if (!job || job.userId !== userId) return null;
  return job;
}

/** What the client sees: everything except texts and internal question data. */
function publicJob(job) {
  return {
    id: job.id,
    status: job.status,
    stage: job.stage,
    message: job.message,
    title: job.title,
    mode: job.mode,
    test_id: job.target ? job.target.testId : null,
    preview: job.preview,
    files: job.files.map((f) => ({
      name: f.name,
      size: f.size,
      doc_mode: f.doc_mode,
      status: f.status,
      error: f.error || null,
      warnings: f.warnings || [],
      questions: f.questions,
      duplicates: f.duplicates,
      pictures: f.pictures_total ? { done: f.pictures_done, total: f.pictures_total, read: f.pictures_read } : null,
      format: f.format,
      answers: f.answers,
    })),
    counters: job.counters,
    result: job.result,
    error: job.error,
  };
}

function touch(job, patch) {
  Object.assign(job, patch);
  job.updatedAt = Date.now();
}

/**
 * files: [{ name, size, hash, text, pictures, doc_mode, warnings }] — from processFile(). The job
 *   reads the pictures and closes them.
 * target: { testId } — add the questions to an existing test instead of creating one.
 *   Such a job stops after the duplicate check with status 'preview' and waits for confirmJob().
 * Returns the public job; processing continues in the background.
 */
function startUploadJob({ userId, meta, files, fileHash, target = null }) {
  const job = {
    id: crypto.randomUUID(),
    userId,
    mode: target ? 'append' : 'create',
    target,
    title: meta.title,
    status: 'running',
    stage: 'extract',
    message: 'Ищу вопросы в файлах…',
    files: files.map((f) => ({
      name: f.name,
      size: f.size,
      hash: f.hash,
      text: f.text,
      source_pictures: f.pictures || null,
      pictures_done: 0,
      pictures_total: 0,
      pictures_read: 0,
      doc_mode: f.doc_mode,
      warnings: f.warnings || [],
      status: f.error ? 'error' : 'queued',
      error: f.error || null,
      questions: 0,
      duplicates: 0,
      format: null,
      answers: null,
    })),
    counters: {
      found: 0,
      duplicates: 0,
      existing: 0,
      unique: 0,
      from_file: 0,
      from_other_file: 0,
      ai: 0,
      pending: 0,
      answers_done: 0,
      answers_total: 0,
    },
    preview: null,
    result: null,
    error: null,
    updatedAt: Date.now(),
  };
  jobs.set(job.id, job);
  logEvent({
    userId,
    action: 'upload.start',
    testId: target ? target.testId : null,
    details: {
      mode: job.mode,
      title: meta.title,
      files: files.length,
      size_kb: Math.round(files.reduce((s, f) => s + (f.size || 0), 0) / 1024),
    },
  });

  runJob(job, meta, fileHash).catch((err) => failJob(job, err));

  return publicJob(job);
}

function failJob(job, err) {
  console.error('[uploadJobs] job failed:', err);
  touch(job, { status: 'error', error: err.message || 'Ошибка обработки файлов', message: '' });
  try {
    getDB()
      .prepare(`INSERT INTO ai_logs (test_id, user_id, status, error_message) VALUES (?, ?, 'error', ?)`)
      .run(job.target ? job.target.testId : null, job.userId, err.message);
  } catch { /* ignore */ }
  logEvent({
    userId: job.userId,
    action: 'upload.error',
    testId: job.target ? job.target.testId : null,
    details: { mode: job.mode, title: job.title, files: job.files.length, error: err.message },
  });
}

/**
 * Continue an append job the user confirmed after the preview.
 * The test may have changed meanwhile, so duplicates are checked again before saving.
 * actor: { user, ip } of the confirming request, for the log of moderators' actions.
 */
function confirmJob(job, actor) {
  if (job.status !== 'preview' || !job.stash) return false;
  job.actor = actor;
  touch(job, { status: 'running', stage: 'answers', message: 'Готовлю вопросы…' });
  const { unique, occurrences, perFile, lunaUsage } = job.stash;
  job.stash = null;
  const existing = testQuestionKeys(getDB(), job.target.testId);
  unique.forEach((e) => { if (existing.has(e.key)) e.existing = true; });
  job.counters.existing += unique.filter((e) => e.existing).length;
  const fresh = unique.filter((e) => !e.existing);
  job.counters.unique = fresh.length;
  finishJob(job, { unique: fresh, occurrences, perFile, lunaUsage }).catch((err) => failJob(job, err));
  return true;
}

function cancelJob(job) {
  jobs.delete(job.id);
}

/** Two files give the same typed answer when at least one accepted variant is common. */
function shareAnswer(a, b) {
  const keys = new Set(a.map(normalizeAnswer));
  return b.some((x) => keys.has(normalizeAnswer(x)));
}

/** Replaces the pictures of a file with their text. */
async function readJobPictures(job, file, lunaUsage) {
  file.status = 'pictures';
  try {
    const { text, read, failed, skipped, usage } = await readFilePictures(
      { text: file.text, pictures: file.source_pictures },
      (done, total) => {
        file.pictures_done = done;
        file.pictures_total = total;
        job.updatedAt = Date.now();
      },
      jobMeter(job)
    );
    addUsage(lunaUsage, usage);
    file.text = text;
    file.pictures_read = read;
    if (failed) file.warnings.push(`Не удалось прочитать картинок: ${failed}`);
    if (skipped) file.warnings.push(`Картинок слишком много, пропущено: ${skipped}`);
  } finally {
    file.source_pictures.close();
    file.source_pictures = null;
  }
  if (charsOf(file.text) < MIN_CHARS) throw new Error(TOO_SHORT);
}

async function runJob(job, meta, fileHash) {
  // «Гибрид» (or no choice): the type of each question is found in the file
  const onlyType = TYPES.includes(meta.question_type) ? meta.question_type : null;
  const lunaUsage = createUsageBucket();

  // ── Stage 1: extract questions from each file (Luna), a few files at a time ──
  const perFile = new Array(job.files.length).fill(null);
  const queue = job.files.map((f, i) => i).filter((i) => job.files[i].status !== 'error');

  const worker = async () => {
    while (queue.length > 0) {
      const i = queue.shift();
      const file = job.files[i];
      job.updatedAt = Date.now();
      try {
        if (file.source_pictures) await readJobPictures(job, file, lunaUsage);
        file.status = 'extracting';
        job.updatedAt = Date.now();
        const { questions, usage, truncated } = await extractQuestionsPhase1(file.text, file.doc_mode, jobMeter(job), onlyType);
        addUsage(lunaUsage, usage);
        perFile[i] = questions;
        file.questions = questions.length;
        if (truncated) file.warnings.push('Файл очень большой: обработана только первая часть текста');
        file.status = 'extracted';
        job.counters.found += questions.length;
      } catch (err) {
        console.error(`[uploadJobs] extraction failed for ${file.name}:`, err.message);
        file.status = 'error';
        file.error = /No questions|valid questions/i.test(err.message)
          ? 'В файле не найдено вопросов'
          : err.message === TOO_SHORT ? TOO_SHORT : 'ИИ не смог обработать файл';
      }
      file.text = null; // free memory
      job.updatedAt = Date.now();
    }
  };
  await Promise.all(Array.from({ length: Math.min(PHASE1_CONCURRENCY, queue.length) }, worker));
  job.files.forEach((f) => { f.text = null; });

  if (perFile.every((qs) => !qs || qs.length === 0)) {
    throw new Error('Не удалось найти вопросы ни в одном файле');
  }

  // ── Stage 2: merge duplicates across all files ──
  touch(job, {
    stage: 'dedupe',
    message: job.target ? 'Сравниваю с вопросами теста…' : 'Сравниваю вопросы между файлами…',
  });
  await new Promise((r) => setTimeout(r, 400)); // let the client show the stage

  let unique = []; // { q, key, ownerFile, marks: [{fileIdx, answers}], conflict, existing }
  const byKey = new Map();
  const occurrences = []; // { fileIdx, entry, ownMarked }

  perFile.forEach((questions, fileIdx) => {
    if (!questions) return;
    for (const q of questions) {
      const key = questionKey(q);
      let entry = byKey.get(key);
      if (!entry) {
        entry = { q: { ...q, options: q.type === 'text' ? [] : q.options, correct_answers: [], confidence: 0 }, key, ownerFile: fileIdx, marks: [], conflict: false, source: null, existing: false };
        byKey.set(key, entry);
        unique.push(entry);
      } else {
        job.files[fileIdx].duplicates += 1;
        job.counters.duplicates += 1;
      }
      if (q.has_marked_answer && q.confidence >= CONFIDENCE_THRESHOLD) {
        // A typed answer is kept as text, a choice as indexes of the entry's options
        const answers = q.type === 'text' ? q.options : mapAnswers(q, entry.q, q.correct_answers);
        if (answers.length > 0) {
          entry.marks.push({ fileIdx, answers, confidence: q.confidence });
          // The same options, but another file marks several of them
          if (answers.length > 1 && q.type === 'multiple') entry.q.type = 'multiple';
        }
      }
      occurrences.push({ fileIdx, entry, ownMarked: q.has_marked_answer && q.confidence >= CONFIDENCE_THRESHOLD });
    }
  });

  // Appending: questions the test already has are skipped (the test itself is not changed)
  if (job.target) {
    const existing = testQuestionKeys(getDB(), job.target.testId);
    unique.forEach((e) => { if (existing.has(e.key)) e.existing = true; });
    job.counters.existing = unique.filter((e) => e.existing).length;
    unique = unique.filter((e) => !e.existing);
  }
  job.counters.unique = unique.length;

  // Answers marked in the files: agree → take it; disagree → conflict (goes to review)
  for (const entry of unique) {
    if (entry.marks.length === 0) continue;
    const first = entry.marks[0].answers;
    const isText = entry.q.type === 'text';
    const agree = isText
      ? entry.marks.every((m) => shareAnswer(m.answers, first))
      : entry.marks.every((m) => sameSet(m.answers, first));
    // Accepted variants of every file; in a conflict the author sees all of them when reviewing
    if (isText) entry.q.options = cleanAccepted(entry.marks.flatMap((m) => m.answers));
    if (agree) {
      entry.q.correct_answers = isText ? allIndexes(entry.q.options) : first;
      entry.q.confidence = Math.max(...entry.marks.map((m) => m.confidence));
      entry.source = 'file';
    } else {
      entry.conflict = true;
      entry.q.correct_answers = [];
      entry.q.confidence = 0;
      entry.source = 'conflict';
    }
  }

  for (const e of unique) {
    if (e.source === 'conflict') job.counters.pending += 1;
    else if (e.source === 'file') {
      // "from another file" when the question's first file had no marked answer
      if (e.marks.some((m) => m.fileIdx === e.ownerFile)) job.counters.from_file += 1;
      else job.counters.from_other_file += 1;
    }
  }

  if (job.target) {
    // Wait for the user: show how many questions are new before spending tokens on answers
    job.stash = { unique, occurrences, perFile, lunaUsage };
    touch(job, {
      status: 'preview',
      stage: 'preview',
      message: unique.length > 0 ? 'Проверьте, что добавится' : 'Новых вопросов нет',
      preview: {
        new: unique.length,
        existing: job.counters.existing,
        file_duplicates: job.counters.duplicates,
        found: job.counters.found,
        questions: unique.slice(0, 300).map((e) => ({ type: e.q.type, text: e.q.text, options: e.q.options })),
      },
    });
    return;
  }

  await finishJob(job, { unique, occurrences, perFile, lunaUsage, meta, fileHash });
}

async function finishJob(job, { unique, occurrences, perFile, lunaUsage, meta, fileHash }) {
  // ── Stage 3: find answers for the rest (Sol) ──
  const needAnswers = unique.filter((e) => !e.source);
  job.counters.answers_total = needAnswers.length;
  touch(job, {
    stage: 'answers',
    message: needAnswers.length > 0 ? `Ищу ответы: 0 из ${needAnswers.length}` : 'Все ответы найдены в файлах',
  });
  const { usage: solUsage } = await findAnswersPhase2(
    needAnswers.map((e) => e.q),
    (done, total) => {
      job.counters.answers_done = done;
      touch(job, { message: `Ищу ответы: ${done} из ${total}` });
    },
    jobMeter(job)
  );
  const isConfirmed = (e) => !e.conflict && e.q.correct_answers.length > 0 && e.q.confidence >= CONFIDENCE_THRESHOLD;
  needAnswers.forEach((e) => {
    e.source = 'ai';
    if (isConfirmed(e)) job.counters.ai += 1;
    else job.counters.pending += 1;
  });
  job.updatedAt = Date.now();

  // ── Per-file summary: where did the answer to each of this file's questions come from ──
  job.files.forEach((file, fileIdx) => {
    if (!perFile[fileIdx]) return;
    const answers = { file: 0, other_file: 0, ai: 0, pending: 0, existing: 0 };
    const markerCounts = {};
    perFile[fileIdx].forEach((q) => {
      if (q.has_marked_answer && q.marker) markerCounts[q.marker] = (markerCounts[q.marker] || 0) + 1;
    });
    occurrences.filter((o) => o.fileIdx === fileIdx).forEach((o) => {
      const e = o.entry;
      if (e.existing) answers.existing += 1;
      else if (!isConfirmed(e)) answers.pending += 1;
      else if (e.source === 'file') answers[o.ownMarked ? 'file' : 'other_file'] += 1;
      else answers.ai += 1;
    });
    const sorted = Object.entries(markerCounts).sort((a, b) => b[1] - a[1]);
    const markedTotal = sorted.reduce((s, [, n]) => s + n, 0);
    file.answers = answers;
    file.format = {
      marker: sorted.length > 0 ? sorted[0][0] : null,
      count: sorted.length > 0 ? sorted[0][1] : 0,
      other: sorted.length > 0 ? markedTotal - sorted[0][1] : 0,
    };
    file.status = 'done';
  });


  // ── Stage 4: save ──
  const confirmed = unique.filter(isConfirmed).map((e) => e.q);
  const pending = unique.filter((e) => !isConfirmed(e)).map((e) => e.q);
  const usage = combineUsage(lunaUsage, solUsage);
  if (job.target) {
    saveAppend(job, { confirmed, pending, usage });
    return;
  }

  touch(job, { stage: 'save', message: 'Сохраняю тест…' });
  await new Promise((r) => setTimeout(r, 300));


  const db = getDB();
  const testId = db
    .prepare(
      `INSERT INTO tests (title, university, author_id, access_type, file_hash)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(
      meta.title.trim(),
      (meta.university || '').trim(),
      job.userId,
      meta.access_type === 'private' ? 'private' : 'public',
      fileHash
    ).lastInsertRowid;

  const insertQ = db.prepare(
    `INSERT INTO questions (test_id, type, text, options, correct_answers, order_num) VALUES (?, ?, ?, ?, ?, ?)`
  );
  confirmed.forEach((q, i) => {
    insertQ.run(testId, q.type, q.text, JSON.stringify(q.options), JSON.stringify(q.correct_answers), i);
  });

  const insertP = db.prepare(
    `INSERT INTO pending_questions (test_id, type, text, options, confidence) VALUES (?, ?, ?, ?, ?)`
  );
  pending.forEach((q) => {
    insertP.run(testId, q.type, q.text, JSON.stringify(q.options), q.confidence);
  });
  syncTestType(db, testId);

  db.prepare(`INSERT INTO ai_logs (test_id, user_id, status, details) VALUES (?, ?, 'success', ?)`).run(
    testId,
    job.userId,
    JSON.stringify({
      files: job.files.map((f) => ({ name: f.name, questions: f.questions, status: f.status })),
      total: job.counters.found,
      confirmed: confirmed.length,
      pending: pending.length,
      duplicates_removed: job.counters.duplicates,
      tokens: usage,
    })
  );
  logEvent({
    userId: job.userId,
    action: 'upload_test',
    testId,
    details: {
      title: meta.title,
      total: confirmed.length + pending.length,
      files: job.files.length,
      tokens: usage?.total_tokens || 0,
    },
  });

  touch(job, {
    status: 'done',
    stage: 'done',
    message: 'Тест создан',
    result: {
      test_id: Number(testId),
      total: confirmed.length + pending.length,
      confirmed: confirmed.length,
      pending: pending.length,
    },
  });
}

function saveAppend(job, { confirmed, pending, usage }) {
  touch(job, { stage: 'save', message: 'Добавляю вопросы в тест…' });
  const db = getDB();
  const testId = job.target.testId;
  const { next } = db
    .prepare('SELECT COALESCE(MAX(order_num), -1) + 1 AS next FROM questions WHERE test_id = ?')
    .get(testId);

  const insertQ = db.prepare(
    `INSERT INTO questions (test_id, type, text, options, correct_answers, order_num) VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertP = db.prepare(
    `INSERT INTO pending_questions (test_id, type, text, options, confidence) VALUES (?, ?, ?, ?, ?)`
  );
  db.exec('BEGIN');
  try {
    confirmed.forEach((q, i) => {
      insertQ.run(testId, q.type, q.text, JSON.stringify(q.options), JSON.stringify(q.correct_answers), next + i);
    });
    pending.forEach((q) => {
      insertP.run(testId, q.type, q.text, JSON.stringify(q.options), q.confidence);
    });
    syncTestType(db, testId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  db.prepare(`INSERT INTO ai_logs (test_id, user_id, status, details) VALUES (?, ?, 'success', ?)`).run(
    testId,
    job.userId,
    JSON.stringify({
      mode: 'append',
      files: job.files.map((f) => ({ name: f.name, questions: f.questions, status: f.status })),
      total: job.counters.found,
      confirmed: confirmed.length,
      pending: pending.length,
      duplicates_removed: job.counters.duplicates,
      already_in_test: job.counters.existing,
      tokens: usage,
    })
  );
  logEvent({
    userId: job.userId,
    action: 'append_test',
    testId,
    details: {
      added: confirmed.length + pending.length,
      skipped: job.counters.existing,
      files: job.files.length,
      tokens: usage?.total_tokens || 0,
    },
  });
  logAppend({ ...job.actor, testId, confirmed, pending, details: { files: job.files.map((f) => f.name) } });

  touch(job, {
    status: 'done',
    stage: 'done',
    message: 'Вопросы добавлены',
    result: {
      test_id: testId,
      total: confirmed.length + pending.length,
      confirmed: confirmed.length,
      pending: pending.length,
      existing: job.counters.existing,
    },
  });
}

module.exports = { startUploadJob, getJob, publicJob, confirmJob, cancelJob };
