const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { authenticateToken } = require('../middleware/auth');
const { processFile } = require('../services/fileProcessor');
const jobs = require('../services/compareJobs');
const { getDB } = require('../db/init');

const { logRequest } = require('../services/eventLog');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = file.originalname.toLowerCase().split('.').pop();
    if (['pdf', 'doc', 'docx', 'txt'].includes(ext)) cb(null, true);
    else cb(new Error('Используйте PDF, DOC, DOCX или TXT'));
  },
});

const MAX_TESTS = 5;

// Pages poll while a comparison is running, so these reads skip the global limit (index.js)
const readLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  message: { error: 'Слишком много запросов. Попробуйте позже.' },
});

// multer decodes multipart file names as latin1; turn them back into UTF-8 (Cyrillic names)
function decodeFileName(name) {
  try {
    const decoded = Buffer.from(name, 'latin1').toString('utf8');
    return decoded.includes('\uFFFD') ? name : decoded;
  } catch {
    return name;
  }
}

function parseTestIds(raw) {
  if (raw == null || raw === '') return [];
  let list = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      list = raw.split(',');
    }
  }
  if (!Array.isArray(list)) list = [list];
  return [...new Set(list.map((v) => parseInt(v, 10)).filter((n) => Number.isInteger(n) && n > 0))];
}

// GET /api/compare — my comparisons, newest first (without reports)
router.get('/', readLimiter, authenticateToken, (req, res) => {
  res.json({ items: jobs.listJobs(req.user.id) });
});

// GET /api/compare/status — how many are running / finished but not opened yet
router.get('/status', readLimiter, authenticateToken, (req, res) => {
  res.json(jobs.jobsStatus(req.user.id));
});

// GET /api/compare/:id — progress or the finished report
router.get('/:id', readLimiter, authenticateToken, (req, res) => {
  const job = jobs.openJob(req.params.id, req.user.id);
  if (!job) return res.status(404).json({ error: 'Сравнение не найдено' });
  res.json({ job });
});

// DELETE /api/compare/:id — also stops a running one
router.delete('/:id', authenticateToken, (req, res) => {
  if (!jobs.deleteJob(req.params.id, req.user.id)) {
    return res.status(404).json({ error: 'Сравнение не найдено' });
  }
  res.json({ message: 'Сравнение удалено' });
});

// POST /api/compare — start comparing files and/or existing tests in the background
// multipart fields: files[] (0..10), test_ids (JSON array or comma list, 0..5)
router.post('/', authenticateToken, upload.array('files', 10), async (req, res) => {
  const uploaded = req.files || [];
  const testIds = parseTestIds(req.body.test_ids);

  if (testIds.length > MAX_TESTS) {
    return res.status(400).json({ error: `Можно выбрать не больше ${MAX_TESTS} тестов` });
  }
  if (uploaded.length + testIds.length < 2) {
    return res.status(400).json({ error: 'Добавьте минимум 2 источника: файлы или тесты' });
  }
  if (jobs.runningCount(req.user.id) >= jobs.MAX_RUNNING_PER_USER) {
    return res.status(429).json({
      error: `Уже идёт ${jobs.MAX_RUNNING_PER_USER} сравнения. Дождитесь, пока закончится хотя бы одно.`,
    });
  }

  const db = getDB();
  const tests = [];
  for (const id of testIds) {
    // Private tests open to anyone with the link, so any non-blocked test can be compared.
    const test = db.prepare('SELECT id, title FROM tests WHERE id = ? AND is_blocked = 0').get(id);
    if (!test) return res.status(404).json({ error: `Тест #${id} не найден` });
    const questions = db
      .prepare('SELECT text, options, correct_answers FROM questions WHERE test_id = ? ORDER BY order_num, id')
      .all(id)
      .map((q) => ({
        text: q.text,
        options: JSON.parse(q.options),
        correct_answers: JSON.parse(q.correct_answers),
        confidence: 100,
      }));
    tests.push({ id: test.id, name: test.title, questions });
  }

  const files = [];
  for (const file of uploaded) {
    const name = decodeFileName(file.originalname);
    try {
      const { text } = await processFile(file.buffer, file.mimetype, file.originalname);
      files.push({ name, size: file.size, text });
    } catch (err) {
      console.error('Compare: file read error:', err.message);
      // Our own messages are in Russian; anything else comes from a parser library
      const reason = /[а-яё]/i.test(err.message) ? err.message : 'Не удалось прочитать файл.';
      return res.status(400).json({ error: `«${name}»: ${reason}` });
    }
  }

  try {
    res.status(202).json({ id: jobs.startCompareJob({ userId: req.user.id, tests, files }) });
  } catch (err) {
    console.error('Compare start error:', err.message);
    res.status(500).json({ error: 'Не удалось запустить сравнение' });
  }
});

// POST /api/compare/create-test — create test from unique questions
router.post('/create-test', authenticateToken, async (req, res) => {
  const { title, university, access_type, question_type, questions, compare_id } = req.body;

  if (!title || !title.trim()) {
    return res.status(400).json({ error: 'Название теста обязательно' });
  }
  if (!Array.isArray(questions) || questions.length === 0) {
    return res.status(400).json({ error: 'Нет вопросов для создания теста' });
  }

  const db = getDB();
  const result = db
    .prepare(
      `INSERT INTO tests (title, university, author_id, access_type, question_type)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(
      title.trim(),
      (university || '').trim(),
      req.user.id,
      access_type === 'private' ? 'private' : 'public',
      question_type === 'multiple' ? 'multiple' : 'single'
    );

  const testId = result.lastInsertRowid;

  const insertQ = db.prepare(
    `INSERT INTO questions (test_id, text, options, correct_answers, order_num)
     VALUES (?, ?, ?, ?, ?)`
  );
  questions.forEach((q, i) => {
    insertQ.run(
      testId,
      q.text.trim(),
      JSON.stringify(q.options),
      JSON.stringify(q.correct_answers || [0]),
      i
    );
  });

  logRequest(req, 'compare_create_test', { title, total: questions.length }, testId);

  if (compare_id) jobs.setCreatedTest(String(compare_id), req.user.id, testId);

  res.status(201).json({ id: testId, message: 'Тест создан' });
});

module.exports = router;
