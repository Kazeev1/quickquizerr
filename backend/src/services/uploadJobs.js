const crypto = require('crypto');
const { getDB } = require('../db/init');
const {
  extractQuestionsPhase1,
  findAnswersPhase2,
  createUsageBucket,
  addUsage,
  combineUsage,
  normalizeQuestionText,
  CONFIDENCE_THRESHOLD,
} = require('./aiService');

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
    files: job.files.map((f) => ({
      name: f.name,
      size: f.size,
      doc_mode: f.doc_mode,
      status: f.status,
      error: f.error || null,
      warnings: f.warnings || [],
      questions: f.questions,
      duplicates: f.duplicates,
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

/** Key for "same question": normalized text + set of normalized options (order ignored). */
function questionKey(q) {
  const opts = q.options.map(normalizeQuestionText).sort();
  return `${normalizeQuestionText(q.text)}||${opts.join('|')}`;
}

/** Translate answer indices from one option order to another, by normalized option text. */
function mapAnswers(fromQ, toQ, answers) {
  const toIndex = new Map(toQ.options.map((o, i) => [normalizeQuestionText(o), i]));
  const mapped = answers
    .map((i) => toIndex.get(normalizeQuestionText(fromQ.options[i])))
    .filter((i) => Number.isInteger(i));
  return [...new Set(mapped)].sort((a, b) => a - b);
}

const sameSet = (a, b) => a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i]);

/**
 * files: [{ name, size, hash, text, doc_mode, warnings }]  — text already extracted.
 * Returns the public job; processing continues in the background.
 */
function startUploadJob({ userId, meta, files, fileHash }) {
  const job = {
    id: crypto.randomUUID(),
    userId,
    title: meta.title,
    status: 'running',
    stage: 'extract',
    message: 'Ищу вопросы в файлах…',
    files: files.map((f) => ({
      name: f.name,
      size: f.size,
      hash: f.hash,
      text: f.text,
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
      unique: 0,
      from_file: 0,
      from_other_file: 0,
      ai: 0,
      pending: 0,
      answers_done: 0,
      answers_total: 0,
    },
    result: null,
    error: null,
    updatedAt: Date.now(),
  };
  jobs.set(job.id, job);

  runJob(job, meta, fileHash).catch((err) => {
    console.error('[uploadJobs] job failed:', err);
    touch(job, { status: 'error', error: err.message || 'Ошибка обработки файлов', message: '' });
    try {
      getDB()
        .prepare(`INSERT INTO ai_logs (user_id, status, error_message) VALUES (?, 'error', ?)`)
        .run(userId, err.message);
    } catch { /* ignore */ }
  });

  return publicJob(job);
}

async function runJob(job, meta, fileHash) {
  const questionType = meta.question_type === 'multiple' ? 'multiple' : 'single';
  const lunaUsage = createUsageBucket();

  // ── Stage 1: extract questions from each file (Luna), a few files at a time ──
  const perFile = new Array(job.files.length).fill(null);
  const queue = job.files.map((f, i) => i).filter((i) => job.files[i].status !== 'error');

  const worker = async () => {
    while (queue.length > 0) {
      const i = queue.shift();
      const file = job.files[i];
      file.status = 'extracting';
      job.updatedAt = Date.now();
      try {
        const { questions, usage, truncated } = await extractQuestionsPhase1(file.text, questionType, file.doc_mode);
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
          : 'ИИ не смог обработать файл';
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
  touch(job, { stage: 'dedupe', message: 'Сравниваю вопросы между файлами…' });
  await new Promise((r) => setTimeout(r, 400)); // let the client show the stage

  const unique = []; // { q, key, ownerFile, markedBy: [{fileIdx, answers}], conflict }
  const byKey = new Map();
  const occurrences = []; // { fileIdx, entry, ownMarked }

  perFile.forEach((questions, fileIdx) => {
    if (!questions) return;
    for (const q of questions) {
      const key = questionKey(q);
      let entry = byKey.get(key);
      if (!entry) {
        entry = { q: { ...q, correct_answers: [], confidence: 0 }, ownerFile: fileIdx, marks: [], conflict: false, source: null };
        byKey.set(key, entry);
        unique.push(entry);
      } else {
        job.files[fileIdx].duplicates += 1;
        job.counters.duplicates += 1;
      }
      if (q.has_marked_answer && q.confidence >= CONFIDENCE_THRESHOLD) {
        const answers = entry.q === q ? q.correct_answers : mapAnswers(q, entry.q, q.correct_answers);
        if (answers.length > 0) entry.marks.push({ fileIdx, answers, confidence: q.confidence });
      }
      occurrences.push({ fileIdx, entry, ownMarked: q.has_marked_answer && q.confidence >= CONFIDENCE_THRESHOLD });
    }
  });
  job.counters.unique = unique.length;

  // Answers marked in the files: agree → take it; disagree → conflict (goes to review)
  for (const entry of unique) {
    if (entry.marks.length === 0) continue;
    const first = entry.marks[0].answers;
    if (entry.marks.every((m) => sameSet(m.answers, first))) {
      entry.q.correct_answers = first;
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

  // ── Stage 3: find answers for the rest (Sol) ──
  const needAnswers = unique.filter((e) => !e.source);
  job.counters.answers_total = needAnswers.length;
  touch(job, {
    stage: 'answers',
    message: needAnswers.length > 0 ? `Ищу ответы: 0 из ${needAnswers.length}` : 'Все ответы найдены в файлах',
  });
  const { usage: solUsage } = await findAnswersPhase2(
    needAnswers.map((e) => e.q),
    questionType,
    (done, total) => {
      job.counters.answers_done = done;
      touch(job, { message: `Ищу ответы: ${done} из ${total}` });
    }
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
    const answers = { file: 0, other_file: 0, ai: 0, pending: 0 };
    const markerCounts = {};
    perFile[fileIdx].forEach((q) => {
      if (q.has_marked_answer && q.marker) markerCounts[q.marker] = (markerCounts[q.marker] || 0) + 1;
    });
    occurrences.filter((o) => o.fileIdx === fileIdx).forEach((o) => {
      const e = o.entry;
      if (!isConfirmed(e)) answers.pending += 1;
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


  // ── Stage 4: save the test ──
  touch(job, { stage: 'save', message: 'Сохраняю тест…' });
  await new Promise((r) => setTimeout(r, 300));

  const confirmed = unique.filter(isConfirmed).map((e) => e.q);
  const pending = unique.filter((e) => !isConfirmed(e)).map((e) => e.q);
  const usage = combineUsage(lunaUsage, solUsage);

  const db = getDB();
  const testId = db
    .prepare(
      `INSERT INTO tests (title, university, author_id, access_type, question_type, file_hash)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      meta.title.trim(),
      (meta.university || '').trim(),
      job.userId,
      meta.access_type === 'private' ? 'private' : 'public',
      questionType,
      fileHash
    ).lastInsertRowid;

  const insertQ = db.prepare(
    `INSERT INTO questions (test_id, text, options, correct_answers, order_num) VALUES (?, ?, ?, ?, ?)`
  );
  confirmed.forEach((q, i) => {
    insertQ.run(testId, q.text, JSON.stringify(q.options), JSON.stringify(q.correct_answers), i);
  });

  const insertP = db.prepare(
    `INSERT INTO pending_questions (test_id, text, options, confidence) VALUES (?, ?, ?, ?)`
  );
  pending.forEach((q) => {
    insertP.run(testId, q.text, JSON.stringify(q.options), q.confidence);
  });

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
  db.prepare(`INSERT INTO user_logs (user_id, action, details) VALUES (?, 'upload_test', ?)`).run(
    job.userId,
    JSON.stringify({ test_id: Number(testId), title: meta.title, total: confirmed.length + pending.length, files: job.files.length })
  );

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

module.exports = { startUploadJob, getJob, publicJob };
