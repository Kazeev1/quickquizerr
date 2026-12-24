const express = require('express');
const multer = require('multer');
const { getDB } = require('../db/init');
const { authenticateToken, optionalAuth, requireEmailVerified } = require('../middleware/auth');
const { processFile } = require('../services/fileProcessor');
const { withoutPictureIds } = require('../services/pictureStore');
const { startUploadJob, getJob, publicJob, confirmJob, cancelJob } = require('../services/uploadJobs');
const crypto = require('crypto');
const { listUniversities } = require('../services/universities');
const { logRequest } = require('../services/eventLog');
const { catalogFolders, hiddenFolders } = require('../services/folders');
const { invalidate: invalidateFeed } = require('../services/finishFeed');
const { MAX_ANSWER_CHARS, cleanQuestion, syncTestType } = require('../services/questionTypes');
const { checkAnswers, forgetChecks } = require('../services/answerCheck');
const { costUsd, MODEL_LUNA, MODEL_SOL } = require('../services/aiUsage');
const { can } = require('../services/permissions');
const { cut, questionContent, testSnapshot, logModRequest, logQuestionEdit, logFieldEdit } = require('../services/modLog');
const { canEditTest, canDeleteTest, canChangeAccess } = require('../services/testAccess');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain',
    ];
    const ext = file.originalname.toLowerCase().split('.').pop();
    if (allowed.includes(file.mimetype) || ['pdf', 'doc', 'docx', 'txt'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Неподдерживаемый формат. Используйте PDF, DOC, DOCX или TXT.'));
    }
  },
});

// GET /api/tests — list tests
router.get('/', optionalAuth, (req, res) => {
  const { search, university, sort = 'newest', page = 1, limit = 20 } = req.query;
  const favoritesOnly = req.query.favorites === '1' || req.query.favorites === 'true';
  const hiddenOnly = req.query.hidden === '1' || req.query.hidden === 'true';
  const db = getDB();

  if ((favoritesOnly || hiddenOnly) && !req.user) {
    return res.status(401).json({ error: 'Требуется авторизация' });
  }

  let where = 'WHERE t.is_blocked = 0';
  const params = [];

  if (favoritesOnly) {
    // A favorited private test stays listed: the user opened it by its link.
    where += ` AND EXISTS (SELECT 1 FROM test_favorites f WHERE f.test_id = t.id AND f.user_id = ?)`;
    params.push(req.user.id);
  } else if (hiddenOnly) {
    where += ` AND EXISTS (SELECT 1 FROM test_hidden h WHERE h.test_id = t.id AND h.user_id = ?)`;
    params.push(req.user.id);
  } else if (req.user) {
    // Tests the user hid stay out of the catalog; they are listed under «Скрытые».
    where += ` AND (t.access_type = 'public' OR t.author_id = ?)
               AND NOT EXISTS (SELECT 1 FROM test_hidden h WHERE h.test_id = t.id AND h.user_id = ?)`;
    params.push(req.user.id, req.user.id);
  } else {
    where += ` AND t.access_type = 'public'`;
  }

  if (search) {
    where += ` AND (INSTR(FOLD(t.title), FOLD(?)) > 0 OR INSTR(FOLD(t.university), FOLD(?)) > 0)`;
    params.push(String(search), String(search));
  }
  if (university) {
    // Case-insensitive, so the «IITU» chip also finds tests saved as «iitu».
    where += ` AND FOLD(t.university) = FOLD(?)`;
    params.push(university);
  }

  // Catalog grid with folders: tests in the user's own folders and in anyone's public
  // folder are shown inside the folder, not in the grid. `in_folders` counts them so
  // the catalog total stays whole.
  let inFolders = 0;
  if (req.query.hide_foldered === '1' || req.query.hide_foldered === 'true') {
    const foldered = `EXISTS (SELECT 1 FROM test_folder_items fi JOIN test_folders f ON f.id = fi.folder_id
                      WHERE fi.test_id = t.id AND (fi.user_id = ? OR f.is_public = 1))`;
    const uid = req.user ? req.user.id : -1;
    inFolders = db.prepare(`SELECT COUNT(*) as cnt FROM tests t ${where} AND ${foldered}`).get(...params, uid).cnt;
    where += ` AND NOT ${foldered}`;
    params.push(uid);
  }

  const orderCol = sort === 'name' ? 't.title' : 't.created_at';
  const orderDir = sort === 'oldest' ? 'ASC' : 'DESC';

  const countRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM tests t LEFT JOIN users u ON t.author_id = u.id ${where}`
    )
    .get(...params);

  const offset = (parseInt(page) - 1) * parseInt(limit);

  // ?with_folders=1: folders take their place among the tests and share the pages with
  // them. A folder's date is its newest test. `items` is the order of cards on the page.
  let folderPart = null;
  if (req.query.with_folders === '1') {
    const all = hiddenOnly ? hiddenFolders(db, req.user) : catalogFolders(db, req.user);
    const key = (f) => (sort === 'name' ? f.name : f.newest_test_at);
    const items = db
      .prepare(
        `SELECT 'test' AS type, t.id AS id, ${orderCol} AS sort_key FROM tests t ${where}
         UNION ALL SELECT 'folder', value ->> 'id', value ->> 'key' FROM json_each(?)
         ORDER BY sort_key ${orderDir}, type, id ${orderDir} LIMIT ? OFFSET ?`
      )
      .all(...params, JSON.stringify(all.map((f) => ({ id: f.id, key: key(f) }))), parseInt(limit), offset)
      .map(({ type, id }) => ({ type, id }));
    const ids = (type) => items.filter((i) => i.type === type).map((i) => i.id);
    const onPage = new Set(ids('folder'));
    folderPart = {
      items,
      folders: all.filter((f) => onPage.has(f.id)),
      folders_total: all.length,
      has_own_folders: all.some((f) => f.is_own),
    };
    const testIds = ids('test');
    where = `WHERE t.id IN (${testIds.map(() => '?').join(',')})`;
    params.splice(0, params.length, ...testIds);
  }

  const favSelect = req.user
    ? 'EXISTS (SELECT 1 FROM test_favorites f WHERE f.test_id = t.id AND f.user_id = ?)'
    : '0';
  const favParams = req.user ? [req.user.id] : [];
  const tests = db
    .prepare(
      `SELECT t.*, u.username as author_name,
       (SELECT COUNT(*) FROM questions WHERE test_id = t.id) as question_count,
       ${favSelect} as is_favorite
       FROM tests t LEFT JOIN users u ON t.author_id = u.id
       ${where} ORDER BY ${orderCol} ${orderDir} LIMIT ? OFFSET ?`
    )
    .all(...favParams, ...params, parseInt(limit), folderPart ? 0 : offset)
    .map((t) => ({ ...t, is_favorite: !!t.is_favorite, is_hidden: hiddenOnly }));

  // Unfinished attempts of these tests, for the «Продолжить» button on the cards
  if (req.user && tests.length > 0) {
    const ids = tests.map((t) => t.id);
    const rows = db
      .prepare(
        `SELECT test_id, mode, answered, total, current_idx, updated_at FROM test_progress
         WHERE user_id = ? AND test_id IN (${ids.map(() => '?').join(',')})`
      )
      .all(req.user.id, ...ids);
    const byTest = new Map(rows.map((r) => [r.test_id, progressSummary(r)]));
    for (const t of tests) t.progress = byTest.get(t.id) || null;
  }

  res.json({ tests, total: countRow.cnt, in_folders: inFolders, ...folderPart });
});

// GET /api/tests/universities — default universities for the university field.
// ?with_tests=1 leaves only those with tests the viewer can see (the catalog filter).
router.get('/universities', optionalAuth, (req, res) => {
  let universities = listUniversities().map((u) => u.name);
  if (req.query.with_tests === '1') {
    // Same visibility and name matching as GET /api/tests, so a shown name never opens an empty list.
    const viewer = req.user ? req.user.id : null;
    const hasTests = getDB().prepare(
      `SELECT 1 FROM tests t
       WHERE t.is_blocked = 0 AND (t.access_type = 'public' OR t.author_id = ?)
         AND NOT EXISTS (SELECT 1 FROM test_hidden h WHERE h.test_id = t.id AND h.user_id = ?)
         AND FOLD(t.university) = FOLD(?) LIMIT 1`
    );
    universities = universities.filter((name) => hasTests.get(viewer, viewer, name));
  }
  res.json({ universities });
});

function progressSummary(r) {
  return {
    mode: r.mode,
    answered: r.answered,
    total: r.total,
    current: r.current_idx,
    updated_at: r.updated_at,
  };
}

// GET /api/tests/progress — the user's unfinished attempts, newest first
router.get('/progress', authenticateToken, (req, res) => {
  const db = getDB();
  const rows = db
    .prepare(
      `SELECT p.test_id, p.mode, p.answered, p.total, p.current_idx, p.updated_at,
              t.title, t.university, t.question_type
       FROM test_progress p JOIN tests t ON t.id = p.test_id
       WHERE p.user_id = ? AND t.is_blocked = 0
       ORDER BY p.updated_at DESC
       LIMIT 20`
    )
    .all(req.user.id);
  res.json({
    progress: rows.map((r) => ({
      ...progressSummary(r),
      test_id: r.test_id,
      title: r.title,
      university: r.university,
      question_type: r.question_type,
    })),
  });
});

// GET /api/tests/:id — get test by id
router.get('/:id', optionalAuth, (req, res) => {
  const db = getDB();
  const test = db
    .prepare(
      `SELECT t.*, u.username as author_name,
       (SELECT COUNT(*) FROM questions WHERE test_id = t.id) as question_count
       FROM tests t LEFT JOIN users u ON t.author_id = u.id
       WHERE t.id = ? AND t.is_blocked = 0`
    )
    .get(req.params.id);

  if (!test) return res.status(404).json({ error: 'Тест не найден' });

  test.is_favorite = req.user
    ? !!db.prepare('SELECT 1 FROM test_favorites WHERE user_id = ? AND test_id = ?').get(req.user.id, test.id)
    : false;

  // Private tests are hidden from the catalog but open to anyone who has the link.

  const questions = db
    .prepare('SELECT * FROM questions WHERE test_id = ? ORDER BY order_num, id')
    .all(test.id);

  const parsedQuestions = questions.map((q) => ({
    ...q,
    options: JSON.parse(q.options),
    correct_answers: JSON.parse(q.correct_answers),
  }));

  res.json({ test, questions: parsedQuestions });
});

// POST /api/tests — create test manually
router.post('/', authenticateToken, (req, res) => {
  const { title, university, access_type, question_type, questions } = req.body;
  // Questions without a type of their own take the one set for the whole test
  const fallbackType = question_type === 'multiple' ? 'multiple' : 'single';

  if (!title || !title.trim()) {
    return res.status(400).json({ error: 'Название теста обязательно' });
  }

  const db = getDB();
  const result = db
    .prepare(
      `INSERT INTO tests (title, university, author_id, access_type)
       VALUES (?, ?, ?, ?)`
    )
    .run(
      title.trim(),
      (university || '').trim(),
      req.user.id,
      access_type === 'private' ? 'private' : 'public'
    );

  const testId = result.lastInsertRowid;

  if (Array.isArray(questions) && questions.length > 0) {
    const insertQ = db.prepare(
      `INSERT INTO questions (test_id, type, text, options, correct_answers, order_num)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    questions.forEach((q, i) => {
      const { question } = cleanQuestion(q, fallbackType);
      if (question) {
        insertQ.run(
          testId, question.type, question.text,
          JSON.stringify(question.options), JSON.stringify(question.correct_answers), i
        );
      }
    });
    syncTestType(db, testId);
  }

  logRequest(req, 'create_test', { title, questions: Array.isArray(questions) ? questions.length : 0 }, testId);

  res.status(201).json({ id: testId, message: 'Тест создан' });
});

const MAX_FILES = 10;
const MAX_TOTAL_SIZE = 100 * 1024 * 1024;

// multer decodes multipart file names as latin1; turn them back into UTF-8 (Cyrillic names)
function decodeFileName(name) {
  try {
    const decoded = Buffer.from(name, 'latin1').toString('utf8');
    return decoded.includes('�') ? name : decoded;
  } catch {
    return name;
  }
}

function parseDocModes(body, count) {
  let modes = [];
  try {
    modes = JSON.parse(body.doc_modes || '[]');
  } catch { /* ignore */ }
  const fallback = body.doc_mode === 'without_answers' ? 'without_answers' : 'with_answers';
  return Array.from({ length: count }, (_, i) =>
    modes[i] === 'without_answers' || modes[i] === 'with_answers' ? modes[i] : fallback
  );
}

function checkUploadLimits(uploaded) {
  if (uploaded.length === 0) return { status: 400, error: 'Файлы не загружены' };
  if (uploaded.length > MAX_FILES) return { status: 400, error: `Можно загрузить не больше ${MAX_FILES} файлов` };
  const totalSize = uploaded.reduce((s, f) => s + f.size, 0);
  if (totalSize > MAX_TOTAL_SIZE) {
    return { status: 413, error: 'Слишком большой объём: все файлы вместе должны быть не больше 100 MB' };
  }
  return null;
}

/**
 * Read text from every uploaded file (fast, no AI). A broken file does not stop the others.
 * findTestByHash: optional statement to flag files that already became a test.
 */
async function readUploadedFiles(uploaded, docModes, findTestByHash) {
  const seenHashes = new Map();
  const files = [];
  for (let i = 0; i < uploaded.length; i++) {
    const f = uploaded[i];
    const name = decodeFileName(f.originalname);
    const entry = { name, size: f.size, doc_mode: docModes[i], warnings: [], duplicate: null, error: null };
    try {
      const { text, pictures, hash } = await processFile(f.buffer, f.mimetype, name);
      if (seenHashes.has(hash)) {
        pictures?.close();
        entry.error = `Тот же файл, что и «${seenHashes.get(hash)}», пропущен`;
        entry.skipped = true;
      } else {
        seenHashes.set(hash, name);
        Object.assign(entry, { text, pictures, hash });
        entry.duplicate = findTestByHash ? findTestByHash.get(hash) || null : null;
      }
    } catch (err) {
      entry.error = err.message || 'Не удалось прочитать файл';
    }
    files.push(entry);
  }
  return files;
}

const fileReportOf = (files) =>
  files.map(({ name, size, doc_mode, warnings, duplicate, error }) => ({ name, size, doc_mode, warnings, duplicate, error }));

const jobFilesOf = (files) =>
  files
    .filter((f) => !f.skipped)
    .map((f) => ({ name: f.name, size: f.size, hash: f.hash, text: f.text, pictures: f.pictures, doc_mode: f.doc_mode, warnings: f.warnings, error: f.error }));

const skippedOf = (files) => files.filter((f) => f.skipped).map((f) => ({ name: f.name, error: f.error }));

// POST /api/tests/upload — upload one or more files; starts a background job.
// Fields: files[] (or legacy single "file"), title, university, access_type,
// question_type (one type for all questions, or 'mixed'), doc_modes (JSON array, one per file) or doc_mode, force ("true" = skip warnings).
// Responses: 200 { needs_confirmation, files } | 202 { job } | 400 { error, files }
router.post(
  '/upload',
  authenticateToken,
  upload.fields([{ name: 'files', maxCount: MAX_FILES }, { name: 'file', maxCount: 1 }]),
  async (req, res) => {
    const uploaded = [...(req.files?.files || []), ...(req.files?.file || [])];
    const limitError = checkUploadLimits(uploaded);
    if (limitError) return res.status(limitError.status).json({ error: limitError.error });

    const { title, university, access_type, question_type } = req.body;
    if (!title || !title.trim()) {
      return res.status(400).json({ error: 'Название теста обязательно' });
    }

    const db = getDB();
    const docModes = parseDocModes(req.body, uploaded.length);
    const force = req.body.force === 'true';
    const findTestByHash = db.prepare(`SELECT id, title FROM tests WHERE file_hash = ? AND is_blocked = 0`);

    const files = await readUploadedFiles(uploaded, docModes, findTestByHash);

    const okFiles = files.filter((f) => !f.error);
    const fileReport = fileReportOf(files);

    if (okFiles.length === 0) {
      return res.status(400).json({ error: 'Не удалось прочитать ни один файл', files: fileReport });
    }

    const hashes = okFiles.map((f) => f.hash);
    const fileHash = hashes.length === 1
      ? hashes[0]
      : crypto.createHash('sha256').update([...hashes].sort().join(':')).digest('hex');
    const setDuplicate = hashes.length > 1 ? findTestByHash.get(fileHash) || null : null;

    const needsConfirmation =
      okFiles.some((f) => f.warnings.length > 0 || f.duplicate) || setDuplicate;
    if (needsConfirmation && !force) {
      files.forEach((f) => f.pictures?.close());
      return res.status(200).json({ needs_confirmation: true, files: fileReport, set_duplicate: setDuplicate });
    }

    const job = startUploadJob({
      userId: req.user.id,
      meta: { title, university, access_type, question_type },
      files: jobFilesOf(files),
      fileHash,
    });
    res.status(202).json({ job, skipped: skippedOf(files) });
  }
);

// POST /api/tests/:id/append-upload — add questions from files to an existing test (author, moderator or admin).
// Same fields as /upload except the test meta. The job stops at status 'preview' with counts of new
// questions and duplicates; nothing is saved until POST /upload-jobs/:jobId/confirm.
// Responses: 200 { needs_confirmation, files } | 202 { job } | 400 { error, files }
router.post(
  '/:id/append-upload',
  authenticateToken,
  (req, res, next) => {
    // Check access before accepting up to 100 MB of files
    const test = getDB().prepare('SELECT id, author_id, access_type FROM tests WHERE id = ?').get(req.params.id);
    if (!test) return res.status(404).json({ error: 'Тест не найден' });
    if (!canEditTest(test, req.user)) return res.status(403).json({ error: 'Дополнять тест могут только его автор и модератор' });
    req.targetTest = test;
    next();
  },
  upload.fields([{ name: 'files', maxCount: MAX_FILES }]),
  async (req, res) => {
    const uploaded = req.files?.files || [];
    const limitError = checkUploadLimits(uploaded);
    if (limitError) return res.status(limitError.status).json({ error: limitError.error });

    const test = req.targetTest;
    const docModes = parseDocModes(req.body, uploaded.length);
    const files = await readUploadedFiles(uploaded, docModes, null);
    const okFiles = files.filter((f) => !f.error);
    if (okFiles.length === 0) {
      return res.status(400).json({ error: 'Не удалось прочитать ни один файл', files: fileReportOf(files) });
    }
    if (okFiles.some((f) => f.warnings.length > 0) && req.body.force !== 'true') {
      files.forEach((f) => f.pictures?.close());
      return res.status(200).json({ needs_confirmation: true, files: fileReportOf(files) });
    }

    const job = startUploadJob({
      userId: req.user.id,
      meta: { title: '' },
      files: jobFilesOf(files),
      fileHash: null,
      target: { testId: test.id },
    });
    res.status(202).json({ job, skipped: skippedOf(files) });
  }
);

// POST /api/tests/upload-jobs/:jobId/confirm — add the previewed questions to the test
router.post('/upload-jobs/:jobId/confirm', authenticateToken, (req, res) => {
  const job = getJob(req.params.jobId, req.user.id);
  if (!job) return res.status(404).json({ error: 'Задача не найдена. Возможно, сервер перезапустился — загрузите файлы ещё раз.' });
  if (job.mode !== 'append' || job.status !== 'preview') {
    return res.status(409).json({ error: 'Эту задачу нельзя подтвердить' });
  }
  // Access could have changed since the upload (role, author): check again
  const test = getDB().prepare('SELECT id, author_id, access_type FROM tests WHERE id = ?').get(job.target.testId);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });
  if (!canEditTest(test, req.user)) return res.status(403).json({ error: 'Нет доступа' });
  if (!job.preview || job.preview.new === 0) {
    return res.status(400).json({ error: 'Новых вопросов нет — добавлять нечего' });
  }
  confirmJob(job, { user: req.user, ip: req.ip });
  res.json({ job: publicJob(job) });
});

// DELETE /api/tests/upload-jobs/:jobId — drop a job waiting for confirmation
router.delete('/upload-jobs/:jobId', authenticateToken, (req, res) => {
  const job = getJob(req.params.jobId, req.user.id);
  if (job && job.status !== 'running') cancelJob(job);
  res.json({ ok: true });
});

// GET /api/tests/upload-jobs/:jobId — status of a background upload job
router.get('/upload-jobs/:jobId', authenticateToken, (req, res) => {
  const job = getJob(req.params.jobId, req.user.id);
  if (!job) return res.status(404).json({ error: 'Задача не найдена. Возможно, сервер перезапустился — загрузите файлы ещё раз.' });
  res.json({ job: publicJob(job) });
});

// GET /api/tests/:id/pending — get pending questions for review
router.get('/:id/pending', authenticateToken, (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT * FROM tests WHERE id = ?').get(req.params.id);

  if (!test) return res.status(404).json({ error: 'Тест не найден' });
  if (!canEditTest(test, req.user)) {
    return res.status(403).json({ error: 'Нет доступа' });
  }

  const pending = db
    .prepare('SELECT * FROM pending_questions WHERE test_id = ? ORDER BY id')
    .all(test.id);

  res.json({
    pending: pending.map((p) => ({ ...p, options: JSON.parse(p.options) })),
  });
});

// POST /api/tests/:id/pending/:pqId — resolve pending question.
// Body: correct_answers; type and options when the author changed them (typed answers are options).
router.post('/:id/pending/:pqId', authenticateToken, (req, res) => {
  const db = getDB();

  const test = db.prepare('SELECT * FROM tests WHERE id = ?').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });
  if (!canEditTest(test, req.user)) {
    return res.status(403).json({ error: 'Нет доступа' });
  }

  const pq = db
    .prepare('SELECT * FROM pending_questions WHERE id = ? AND test_id = ?')
    .get(req.params.pqId, req.params.id);
  if (!pq) return res.status(404).json({ error: 'Вопрос не найден' });

  const { question, error } = cleanQuestion({
    type: req.body.type ?? pq.type,
    text: pq.text,
    options: req.body.options ?? JSON.parse(pq.options),
    correct_answers: req.body.correct_answers ?? [],
  });
  if (error) return res.status(400).json({ error });

  const count = db
    .prepare('SELECT COUNT(*) as cnt FROM questions WHERE test_id = ?')
    .get(req.params.id).cnt;

  db.prepare(
    `INSERT INTO questions (test_id, type, text, options, correct_answers, order_num)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    test.id, question.type, question.text, JSON.stringify(question.options), JSON.stringify(question.correct_answers), count
  );

  db.prepare('DELETE FROM pending_questions WHERE id = ?').run(pq.id);
  syncTestType(db, test.id);
  logModRequest(req, 'question.add', { test, after: question, details: { question: cut(question.text), from_pending: true } });

  res.json({ message: 'Вопрос добавлен в тест' });
});

// DELETE /api/tests/:id/pending/:pqId — skip pending question
router.delete('/:id/pending/:pqId', authenticateToken, (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT * FROM tests WHERE id = ?').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });
  if (!canEditTest(test, req.user)) {
    return res.status(403).json({ error: 'Нет доступа' });
  }
  const pq = db.prepare('SELECT * FROM pending_questions WHERE id = ? AND test_id = ?').get(req.params.pqId, test.id);
  if (pq) {
    db.prepare('DELETE FROM pending_questions WHERE id = ?').run(pq.id);
    logModRequest(req, 'question.skip', { test, before: questionContent(pq), details: { question: cut(pq.text) } });
  }
  res.json({ message: 'Вопрос пропущен' });
});

// PUT /api/tests/:id — update test metadata
router.put('/:id', authenticateToken, (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT * FROM tests WHERE id = ?').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });
  if (!canEditTest(test, req.user)) {
    return res.status(403).json({ error: 'Нет доступа' });
  }

  const { title, university, access_type } = req.body;
  const mayChangeAccess = canChangeAccess(test, req.user);
  const after = {
    title: title || test.title,
    university: university !== undefined ? String(university || '').trim() : test.university,
    access_type: (mayChangeAccess && access_type) || test.access_type,
  };
  db.prepare(
    `UPDATE tests SET title=?, university=?, access_type=? WHERE id=?`
  ).run(after.title, after.university, after.access_type, test.id);
  logRequest(req, 'test.update', { title: after.title }, test.id);
  logFieldEdit(req, 'test.update', { test, before: test, after });
  if (access_type && access_type !== test.access_type && !mayChangeAccess) {
    logModRequest(req, 'denied', {
      test, details: { method: req.method, path: req.originalUrl, error: 'Нет права менять доступ к тесту' },
    });
  }

  res.json({ message: 'Тест обновлён' });
});

// DELETE /api/tests/:id — delete test
router.delete('/:id', authenticateToken, (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT * FROM tests WHERE id = ?').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });
  if (!canDeleteTest(test, req.user)) {
    return res.status(403).json({ error: 'Нет доступа' });
  }
  const before = testSnapshot(test.id);
  db.prepare('DELETE FROM tests WHERE id = ?').run(test.id);
  logRequest(req, 'test.delete', { title: test.title }, test.id);
  logModRequest(req, 'test.delete', { test, before, details: { questions: before.questions.length } });
  res.json({ message: 'Тест удалён' });
});

// POST /api/tests/:id/favorite — add test to the user's favorites
router.post('/:id/favorite', authenticateToken, (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT id FROM tests WHERE id = ? AND is_blocked = 0').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });
  const added = db.prepare('INSERT OR IGNORE INTO test_favorites (user_id, test_id) VALUES (?, ?)').run(req.user.id, test.id);
  if (added.changes) logRequest(req, 'favorite.add', {}, test.id);
  res.json({ is_favorite: true });
});

// DELETE /api/tests/:id/favorite — remove test from the user's favorites
router.delete('/:id/favorite', authenticateToken, (req, res) => {
  const db = getDB();
  const removed = db.prepare('DELETE FROM test_favorites WHERE user_id = ? AND test_id = ?').run(req.user.id, req.params.id);
  if (removed.changes) logRequest(req, 'favorite.remove', {}, req.params.id);
  res.json({ is_favorite: false });
});

// POST /api/tests/:id/hide — hide a test from the user's catalog
router.post('/:id/hide', authenticateToken, (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT id FROM tests WHERE id = ? AND is_blocked = 0').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });
  db.prepare('INSERT OR IGNORE INTO test_hidden (user_id, test_id) VALUES (?, ?)').run(req.user.id, test.id);
  res.json({ is_hidden: true });
});

// DELETE /api/tests/:id/hide — show it in the catalog again
router.delete('/:id/hide', authenticateToken, (req, res) => {
  const db = getDB();
  db.prepare('DELETE FROM test_hidden WHERE user_id = ? AND test_id = ?').run(req.user.id, req.params.id);
  res.json({ is_hidden: false });
});

// POST /api/tests/:id/questions — add question
router.post('/:id/questions', authenticateToken, (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT * FROM tests WHERE id = ?').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });
  if (!canEditTest(test, req.user)) {
    return res.status(403).json({ error: 'Нет доступа' });
  }

  const { question, error } = cleanQuestion(req.body);
  if (error) return res.status(400).json({ error });

  const count = db
    .prepare('SELECT COUNT(*) as cnt FROM questions WHERE test_id = ?')
    .get(test.id).cnt;

  const result = db
    .prepare(
      `INSERT INTO questions (test_id, type, text, options, correct_answers, order_num)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      test.id,
      question.type,
      question.text,
      JSON.stringify(question.options),
      JSON.stringify(question.correct_answers),
      count
    );
  syncTestType(db, test.id);
  logRequest(req, 'question.add', { question_id: Number(result.lastInsertRowid) }, test.id);
  logModRequest(req, 'question.add', {
    test, after: question, details: { question_id: Number(result.lastInsertRowid), question: cut(question.text) },
  });

  res.status(201).json({ id: result.lastInsertRowid, question });
});

// PUT /api/tests/:id/questions/:qId — update question
router.put('/:id/questions/:qId', authenticateToken, (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT * FROM tests WHERE id = ?').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });
  if (!canEditTest(test, req.user)) {
    return res.status(403).json({ error: 'Нет доступа' });
  }

  const q = db
    .prepare('SELECT * FROM questions WHERE id = ? AND test_id = ?')
    .get(req.params.qId, req.params.id);
  if (!q) return res.status(404).json({ error: 'Вопрос не найден' });

  // Only the sent fields change
  const { question, error } = cleanQuestion({
    type: req.body.type ?? q.type,
    text: req.body.text || q.text,
    options: req.body.options ?? JSON.parse(q.options),
    correct_answers: req.body.correct_answers ?? JSON.parse(q.correct_answers),
  });
  if (error) return res.status(400).json({ error });
  const options = JSON.stringify(question.options);
  const correctAnswers = JSON.stringify(question.correct_answers);

  db.prepare(
    `UPDATE questions SET type=?, text=?, options=?, correct_answers=? WHERE id=?`
  ).run(question.type, question.text, options, correctAnswers, q.id);
  if (question.text !== q.text || options !== q.options) forgetChecks(q.id);
  if (question.type !== q.type) syncTestType(db, test.id);
  logRequest(req, 'question.edit', {
    question_id: q.id,
    answer_changed: correctAnswers !== q.correct_answers || (question.type === 'text' && options !== q.options),
  }, test.id);
  logQuestionEdit(req, test, q.id, questionContent(q), question);

  res.json({ message: 'Вопрос обновлён', question });
});

// DELETE /api/tests/:id/questions/:qId — delete question
router.delete('/:id/questions/:qId', authenticateToken, (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT * FROM tests WHERE id = ?').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });
  if (!canEditTest(test, req.user)) {
    return res.status(403).json({ error: 'Нет доступа' });
  }
  const q = db.prepare('SELECT * FROM questions WHERE id = ? AND test_id = ?').get(req.params.qId, test.id);
  if (q) {
    db.prepare('DELETE FROM questions WHERE id = ?').run(q.id);
    syncTestType(db, test.id);
    logRequest(req, 'question.delete', { question_id: q.id }, test.id);
    logModRequest(req, 'question.delete', {
      test, before: questionContent(q), details: { question_id: q.id, question: cut(q.text), order_num: q.order_num },
    });
  }
  res.json({ message: 'Вопрос удалён' });
});

// GET /api/tests/:id/token-usage — token usage for test owner
router.get('/:id/token-usage', authenticateToken, (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT * FROM tests WHERE id = ?').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });
  if (test.author_id !== req.user.id && !can(req.user, 'ai')) {
    return res.status(403).json({ error: 'Нет доступа' });
  }

  const logs = db
    .prepare(`SELECT details FROM ai_logs WHERE test_id = ? AND status = 'success'`)
    .all(req.params.id);

  if (logs.length === 0) {
    return res.json({ has_logs: false, prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, cost_usd: 0, cost_kzt: 0 });
  }

  let prompt_tokens = 0;
  let completion_tokens = 0;
  let cost_usd = 0;
  const luna = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
  const sol = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };

  for (const log of logs) {
    try {
      const d = JSON.parse(log.details || '{}');
      if (d.tokens) {
        const pt = d.tokens.prompt_tokens || 0;
        const ct = d.tokens.completion_tokens || 0;
        prompt_tokens += pt;
        completion_tokens += ct;

        if (d.tokens.by_model) {
          const l = d.tokens.by_model.luna || {};
          const s = d.tokens.by_model.sol || {};
          luna.prompt_tokens += l.prompt_tokens || 0;
          luna.completion_tokens += l.completion_tokens || 0;
          luna.total_tokens += l.total_tokens || 0;
          sol.prompt_tokens += s.prompt_tokens || 0;
          sol.completion_tokens += s.completion_tokens || 0;
          sol.total_tokens += s.total_tokens || 0;

          // Prices: services/aiUsage.js (env OPENAI_PRICE_LUNA / OPENAI_PRICE_SOL)
          cost_usd += costUsd(l.model || MODEL_LUNA, l.prompt_tokens || 0, l.cached_tokens || 0, l.completion_tokens || 0) || 0;
          cost_usd += costUsd(s.model || MODEL_SOL, s.prompt_tokens || 0, s.cached_tokens || 0, s.completion_tokens || 0) || 0;
        } else {
          // Legacy fallback (gpt-4.1-nano: $0.10/1M in, $0.40/1M out)
          cost_usd += (pt * 0.10 + ct * 0.40) / 1_000_000;
        }
      }
    } catch {/* skip malformed */}
  }

  const total_tokens = prompt_tokens + completion_tokens;
  const cost_kzt = cost_usd * 500;

  res.json({
    has_logs: true,
    prompt_tokens,
    completion_tokens,
    total_tokens,
    cost_usd,
    cost_kzt,
    by_model: (luna.total_tokens > 0 || sol.total_tokens > 0) ? { luna, sol } : null,
  });
});

// GET /api/tests/:id/export?format=txt — download question bank as text file
router.get('/:id/export', optionalAuth, (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT * FROM tests WHERE id = ? AND is_blocked = 0').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });

  const questions = db
    .prepare('SELECT * FROM questions WHERE test_id = ? ORDER BY order_num')
    .all(req.params.id);

  if (questions.length === 0) {
    return res.status(400).json({ error: 'В тесте нет вопросов' });
  }

  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const createdAt = new Date(test.created_at).toLocaleDateString('ru-RU', {
    day: 'numeric', month: 'long', year: 'numeric',
  });

  const lines = [];
  const sep = '═'.repeat(60);
  const thin = '─'.repeat(60);

  lines.push(sep);
  lines.push(`  ${test.title}`);
  if (test.university) lines.push(`  Университет: ${test.university}`);
  lines.push(`  Автор: ${test.author_name || '—'}`);
  lines.push(`  Дата создания: ${createdAt}`);
  lines.push(`  Всего вопросов: ${questions.length}`);
  const typeLabel = { multiple: 'Несколько правильных', text: 'Письменный', mixed: 'Гибрид' }[test.question_type] || 'Один правильный';
  lines.push(`  Тип ответов: ${typeLabel}`);
  lines.push(sep);
  lines.push('');

  questions.forEach((q, idx) => {
    let options, correctAnswers;
    try { options = JSON.parse(q.options); } catch { options = []; }
    try { correctAnswers = JSON.parse(q.correct_answers); } catch { correctAnswers = [0]; }

    lines.push(`${idx + 1}. ${q.text}`);
    lines.push('');

    const isText = q.type === 'text';
    if (!isText) options.forEach((opt, oi) => {
      const letter = LETTERS[oi] || String(oi + 1);
      const isCorrect = correctAnswers.includes(oi);
      if (isCorrect) {
        lines.push(`   ${letter}) ${opt}  ✓  ← ПРАВИЛЬНЫЙ ОТВЕТ`);
      } else {
        lines.push(`   ${letter}) ${opt}`);
      }
    });

    // Summary line for correct answers
    const correctTexts = correctAnswers
      .map((ci) => `${LETTERS[ci] || ci + 1}) ${options[ci] || '?'}`)
      .join(', ');
    if (!isText) lines.push('');
    lines.push(`   Ответ: ${isText ? options.join(' / ') : correctTexts}`);

    if (idx < questions.length - 1) {
      lines.push('');
      lines.push(thin);
      lines.push('');
    }
  });

  lines.push('');
  lines.push(sep);
  lines.push(`  Экспортировано из Atlas — quizify.org`);
  lines.push(sep);

  const content = withoutPictureIds(lines.join('\n'));
  const filename = `${test.title.replace(/[^\p{L}\p{N}\s\-_]/gu, '').trim() || 'test'}.txt`;

  logRequest(req, req.user ? 'test.export' : 'anon_export', { title: test.title, questions: questions.length }, req.params.id);

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.send(content);
});

// Режимы прохождения и размер экзамена (число вопросов выбирает пользователь).
const TEST_MODES = new Set(['normal', 'sprint', 'exam', 'mistakes']);
const EXAM_DEFAULT_COUNT = 30;
const EXAM_MAX_COUNT = 1000;

function normalizeMode(mode) {
  return TEST_MODES.has(mode) ? mode : 'normal';
}

function countQuestions(db, testId) {
  return db.prepare('SELECT COUNT(*) AS n FROM questions WHERE test_id = ?').get(testId).n;
}

/** Текст ошибки, если число вопросов экзамена недопустимо, иначе null. */
function examCountError(count, available) {
  if (!Number.isInteger(count) || count < 1 || count > EXAM_MAX_COUNT) {
    return 'Неверное количество вопросов для экзамена';
  }
  if (count > available) {
    const m10 = available % 10, m100 = available % 100;
    const word = m10 === 1 && m100 !== 11 ? 'вопрос'
      : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'вопроса' : 'вопросов';
    return `В тесте только ${available} ${word}`;
  }
  return null;
}

// POST /api/tests/:id/start — log test.start (or test.resume for a saved attempt) event (requires auth)
router.post('/:id/start', authenticateToken, (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT id, title FROM tests WHERE id = ? AND is_blocked = 0').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });

  const mode = normalizeMode(req.body.mode);
  const details = { title: test.title, mode };
  const questions = Number(req.body.questions);
  if (Number.isInteger(questions) && questions > 0) details.questions = questions;
  if (typeof req.body.shuffle === 'boolean') details.shuffle = req.body.shuffle;

  if (req.body.resume) {
    const p = db.prepare('SELECT answered, total FROM test_progress WHERE user_id = ? AND test_id = ?').get(req.user.id, test.id);
    if (p) Object.assign(details, { answered: p.answered, questions: p.total });
    logRequest(req, 'test.resume', details, test.id);
    return res.json({ ok: true });
  }

  if (mode === 'exam') {
    const count = Number(req.body.count ?? Math.min(EXAM_DEFAULT_COUNT, countQuestions(db, test.id)));
    const err = examCountError(count, countQuestions(db, test.id));
    if (err) return res.status(400).json({ error: err });
    details.count = count;
  }

  logRequest(req, 'test.start', details, test.id);

  res.json({ ok: true });
});

// POST /api/tests/:id/check-answers — check typed answers («Письменный»): one while learning, all of
// them at the end of an exam. Body: { answers: [{ question_id, answer }] }.
// Response: { results: [{ question_id, correct, unchecked? }] }, see services/answerCheck.js.
const MAX_CHECKED_ANSWERS = 1000;
router.post('/:id/check-answers', optionalAuth, async (req, res) => {
  const { answers } = req.body;
  if (
    !Array.isArray(answers) || answers.length === 0 || answers.length > MAX_CHECKED_ANSWERS ||
    !answers.every((a) => a && Number.isInteger(a.question_id) && typeof a.answer === 'string')
  ) {
    return res.status(400).json({ error: 'Неверные данные' });
  }
  const test = getDB().prepare('SELECT id FROM tests WHERE id = ? AND is_blocked = 0').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });
  try {
    const results = await checkAnswers({ testId: test.id, items: answers, userId: req.user?.id || null });
    const unchecked = results.filter((r) => r.unchecked).length;
    if (unchecked) logRequest(req, 'ai.error', { kind: 'check', error: `Не проверено ответов: ${unchecked}` }, test.id);
    res.json({ results });
  } catch (err) {
    console.error('Check answers error:', err.message);
    res.status(500).json({ error: 'Не удалось проверить ответ. Попробуйте ещё раз.' });
  }
});

/** Вопросы прошлого быстрого теста, включая пропущенные: в следующий они не попадают. */
function previousSprintIds(db, userId, testId) {
  const row = db
    .prepare(
      `SELECT answers FROM test_results
       WHERE user_id = ? AND test_id = ? AND mode = 'sprint' ORDER BY id DESC LIMIT 1`
    )
    .get(userId, testId);
  try {
    return JSON.parse(row?.answers || '[]').map((a) => a.question_id);
  } catch {
    return [];
  }
}

// GET /api/tests/:id/question-stats — get question stats for authenticated user
router.get('/:id/question-stats', authenticateToken, (req, res) => {
  const db = getDB();
  const stats = db
    .prepare(
      `SELECT qs.question_id, qs.correct_streak, qs.wrong_streak, qs.total_answers, qs.last_correct,
              qs.last_answered_at
       FROM question_stats qs
       JOIN questions q ON qs.question_id = q.id
       WHERE qs.user_id = ? AND q.test_id = ?`
    )
    .all(req.user.id, req.params.id);

  const statsMap = {};
  for (const s of stats) {
    statsMap[s.question_id] = s;
  }

  res.json({ stats: statsMap, previous_sprint: previousSprintIds(db, req.user.id, req.params.id) });
});

// Вопрос считается выученным, если на него ответили верно столько раз подряд.
const MISTAKES_LEARNED_STREAK = 3;

// GET /api/tests/:id/mistakes — вопросы, где пользователь ошибается чаще всего, по всем его сохранённым попыткам.
// Пропущенные вопросы (без выбранного ответа) не считаются ни ошибкой, ни ответом.
router.get('/:id/mistakes', authenticateToken, (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT id FROM tests WHERE id = ? AND is_blocked = 0').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });

  const existing = new Set(
    db.prepare('SELECT id FROM questions WHERE test_id = ?').all(test.id).map((r) => r.id)
  );
  const results = db
    .prepare('SELECT answers, created_at FROM test_results WHERE user_id = ? AND test_id = ? ORDER BY created_at, id')
    .all(req.user.id, test.id);

  const byQuestion = new Map();
  for (const r of results) {
    let answers;
    try { answers = JSON.parse(r.answers); } catch { continue; }
    if (!Array.isArray(answers)) continue;
    for (const a of answers) {
      const qid = Number(a && a.question_id);
      if (!existing.has(qid) || !(a.selected?.length || a.text)) continue;
      const s = byQuestion.get(qid) || { question_id: qid, wrong: 0, seen: 0, streak: 0, last_wrong_at: null };
      s.seen += 1;
      if (a.correct) {
        s.streak += 1;
      } else {
        s.wrong += 1;
        s.streak = 0;
        s.last_wrong_at = r.created_at;
      }
      byQuestion.set(qid, s);
    }
  }

  const mistakes = [...byQuestion.values()]
    .filter((s) => s.wrong > 0 && s.streak < MISTAKES_LEARNED_STREAK)
    .map((s) => ({ ...s, rate: s.wrong / s.seen }))
    .sort((a, b) =>
      b.wrong - a.wrong ||
      b.rate - a.rate ||
      String(b.last_wrong_at).localeCompare(String(a.last_wrong_at))
    );

  res.json({ mistakes, attempts: results.length });
});

// POST /api/tests/:id/question-stats/batch — update stats for multiple questions
router.post('/:id/question-stats/batch', authenticateToken, (req, res) => {
  const { updates } = req.body;
  if (!Array.isArray(updates) || updates.length === 0) {
    return res.status(400).json({ error: 'Неверные данные' });
  }

  const db = getDB();

  for (const { question_id, is_correct } of updates) {
    if (!question_id || typeof is_correct !== 'boolean') continue;

    const existing = db
      .prepare('SELECT * FROM question_stats WHERE user_id = ? AND question_id = ?')
      .get(req.user.id, question_id);

    if (existing) {
      if (is_correct) {
        db.prepare(
          `UPDATE question_stats
           SET correct_streak = correct_streak + 1, wrong_streak = 0,
               total_answers = total_answers + 1, last_correct = 1,
               last_answered_at = CURRENT_TIMESTAMP
           WHERE user_id = ? AND question_id = ?`
        ).run(req.user.id, question_id);
      } else {
        db.prepare(
          `UPDATE question_stats
           SET wrong_streak = wrong_streak + 1, correct_streak = 0,
               total_answers = total_answers + 1, last_correct = 0,
               last_answered_at = CURRENT_TIMESTAMP
           WHERE user_id = ? AND question_id = ?`
        ).run(req.user.id, question_id);
      }
    } else {
      db.prepare(
        `INSERT INTO question_stats (user_id, question_id, correct_streak, wrong_streak, total_answers, last_correct, last_answered_at)
         VALUES (?, ?, ?, ?, 1, ?, CURRENT_TIMESTAMP)`
      ).run(
        req.user.id,
        question_id,
        is_correct ? 1 : 0,
        is_correct ? 0 : 1,
        is_correct ? 1 : 0
      );
    }
  }

  res.json({ message: 'Статистика обновлена' });
});

const PROGRESS_MODES = ['normal', 'sprint', 'exam', 'mistakes'];
const MAX_PROGRESS_BYTES = 256 * 1024;

const isIndexList = (v) => Array.isArray(v) && v.every((x) => Number.isInteger(x) && x >= 0);

// Checks the saved attempt sent by the client; returns a clean copy or null.
function parseProgress(body) {
  const { mode, keep_order, questions, answers, typed, verdicts, confirmed, current, elapsed } = body || {};
  if (!PROGRESS_MODES.includes(mode)) return null;
  if (!Array.isArray(questions) || questions.length === 0 || questions.length > 5000) return null;
  if (!questions.every((q) => q && Number.isInteger(q.id) && isIndexList(q.order))) return null;
  const n = questions.length;
  const cleanAnswers = {};
  for (const [k, v] of Object.entries(answers && typeof answers === 'object' ? answers : {})) {
    const i = Number(k);
    if (Number.isInteger(i) && i >= 0 && i < n && isIndexList(v) && v.length > 0) cleanAnswers[i] = v;
  }
  // Typed questions: the text and, once checked, whether it was right
  const cleanTyped = {};
  for (const [k, v] of Object.entries(typed && typeof typed === 'object' ? typed : {})) {
    const i = Number(k);
    if (Number.isInteger(i) && i >= 0 && i < n && typeof v === 'string' && v.trim()) cleanTyped[i] = v.slice(0, MAX_ANSWER_CHARS);
  }
  const cleanVerdicts = {};
  for (const [k, v] of Object.entries(verdicts && typeof verdicts === 'object' ? verdicts : {})) {
    const i = Number(k);
    if (cleanTyped[i] && typeof v?.correct === 'boolean') {
      cleanVerdicts[i] = { correct: v.correct, ...(v.unchecked === true ? { unchecked: true } : {}) };
    }
  }
  const cleanConfirmed = {};
  for (const [k, v] of Object.entries(confirmed && typeof confirmed === 'object' ? confirmed : {})) {
    const i = Number(k);
    if (v === true && Number.isInteger(i) && i >= 0 && i < n) cleanConfirmed[i] = true;
  }
  return {
    mode,
    keep_order: !!keep_order,
    questions: questions.map((q) => ({ id: q.id, order: q.order })),
    answers: cleanAnswers,
    typed: cleanTyped,
    verdicts: cleanVerdicts,
    confirmed: cleanConfirmed,
    current: Number.isInteger(current) ? Math.min(Math.max(current, 0), n - 1) : 0,
    elapsed: Number.isFinite(elapsed) ? Math.max(0, Math.floor(elapsed)) : 0,
  };
}

// GET /api/tests/:id/progress — the user's unfinished attempt of this test
router.get('/:id/progress', authenticateToken, (req, res) => {
  const db = getDB();
  const row = db
    .prepare('SELECT * FROM test_progress WHERE user_id = ? AND test_id = ?')
    .get(req.user.id, req.params.id);
  if (!row) return res.json({ progress: null });
  let data = null;
  try { data = JSON.parse(row.data); } catch { /* broken row */ }
  if (!data) return res.json({ progress: null });
  res.json({ progress: { ...progressSummary(row), data } });
});

// PUT /api/tests/:id/progress — save (replace) the unfinished attempt
router.put('/:id/progress', authenticateToken, (req, res) => {
  const db = getDB();
  const test = db.prepare('SELECT id FROM tests WHERE id = ? AND is_blocked = 0').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });

  const data = parseProgress(req.body);
  if (!data) return res.status(400).json({ error: 'Неверные данные прогресса' });
  const json = JSON.stringify(data);
  if (json.length > MAX_PROGRESS_BYTES) return res.status(413).json({ error: 'Слишком большой прогресс' });

  // In exam mode an answer only counts once chosen; elsewhere once confirmed.
  const answered = data.mode === 'exam'
    ? Object.keys(data.answers).length + Object.keys(data.typed).length
    : Object.keys(data.confirmed).length;

  db.prepare(
    `INSERT INTO test_progress (user_id, test_id, mode, answered, total, current_idx, data, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(user_id, test_id) DO UPDATE SET
       mode = excluded.mode, answered = excluded.answered, total = excluded.total,
       current_idx = excluded.current_idx, data = excluded.data, updated_at = CURRENT_TIMESTAMP`
  ).run(req.user.id, test.id, data.mode, answered, data.questions.length, data.current, json);

  res.json({ ok: true });
});

// DELETE /api/tests/:id/progress — drop the unfinished attempt
router.delete('/:id/progress', authenticateToken, (req, res) => {
  getDB().prepare('DELETE FROM test_progress WHERE user_id = ? AND test_id = ?').run(req.user.id, req.params.id);
  res.json({ ok: true });
});

// POST /api/tests/:id/results — save result (requires auth)
router.post('/:id/results', authenticateToken, (req, res) => {
  const { score, total, time_spent, answers } = req.body;
  const db = getDB();
  const test = db.prepare('SELECT id, title FROM tests WHERE id = ? AND is_blocked = 0').get(req.params.id);
  if (!test) return res.status(404).json({ error: 'Тест не найден' });

  const mode = normalizeMode(req.body.mode);
  if (mode === 'exam') {
    const err = examCountError(Number(total), countQuestions(db, test.id));
    if (err) return res.status(400).json({ error: err });
  }
  if (score != null && (!Number.isInteger(score) || score < 0 || (Number.isInteger(total) && score > total))) {
    return res.status(400).json({ error: 'Неверный результат' });
  }

  const result = db
    .prepare(
      `INSERT INTO test_results (user_id, test_id, score, total, time_spent, answers, mode)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user ? req.user.id : null,
      test.id,
      score || 0,
      total || 0,
      time_spent || 0,
      JSON.stringify(answers || []),
      mode
    );

  // The attempt is finished: nothing to resume any more
  db.prepare('DELETE FROM test_progress WHERE user_id = ? AND test_id = ?').run(req.user.id, test.id);

  invalidateFeed();

  logRequest(req, 'test.finish', {
    title: test.title,
    mode,
    result_id: Number(result.lastInsertRowid),
    score: score || 0,
    total: total || 0,
    pct: total ? Math.round(((score || 0) / total) * 100) : 0,
    time_spent: Number(time_spent) || 0,
  }, test.id);

  res.status(201).json({ id: result.lastInsertRowid });
});

// GET /api/tests/:id/results/:resultId — get specific result
router.get('/:id/results/:resultId', (req, res) => {
  const db = getDB();
  const result = db
    .prepare('SELECT * FROM test_results WHERE id = ? AND test_id = ?')
    .get(req.params.resultId, req.params.id);
  if (!result) return res.status(404).json({ error: 'Результат не найден' });

  const test = db.prepare('SELECT * FROM tests WHERE id = ?').get(result.test_id);
  const questions = db
    .prepare('SELECT * FROM questions WHERE test_id = ? ORDER BY order_num, id')
    .all(result.test_id);

  res.json({
    result: { ...result, answers: JSON.parse(result.answers) },
    test,
    questions: questions.map((q) => ({
      ...q,
      options: JSON.parse(q.options),
      correct_answers: JSON.parse(q.correct_answers),
    })),
  });
});

module.exports = router;
