const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { authenticateToken } = require('../middleware/auth');
const { processFile } = require('../services/fileProcessor');
const jobs = require('../services/compareJobs');
const { startTestCreation, startTestAppend, testCreation, appendTargets } = require('../services/compareTestJobs');
const { getDB } = require('../db/init');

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
  res.json({ job: { ...job, creating: testCreation(job.id), append_targets: appendTargets(job.result, req.user) } });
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
      .prepare('SELECT type, text, options, correct_answers FROM questions WHERE test_id = ? ORDER BY order_num, id')
      .all(id)
      .map((q) => ({
        type: q.type,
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
      const { text, pictures } = await processFile(file.buffer, file.mimetype, name);
      pictures?.close();
      files.push({ name, size: file.size, text, file: pictures ? file.buffer : null });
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

// POST /api/compare/:id/test — create a test from unique questions of the report, in the background.
// Body: { title, university, access_type, questions: [index in unique_questions] }.
// Progress is `creating` in GET /api/compare/:id, the finished test is its `created_test_id`.
router.post('/:id/test', authenticateToken, (req, res) => {
  const { title, university, access_type, questions } = req.body;
  if (typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ error: 'Название теста обязательно' });
  }
  const { status, error } = startTestCreation({
    userId: req.user.id,
    compareId: req.params.id,
    meta: {
      title: title.trim(),
      university: String(university || '').trim(),
      access_type: access_type === 'private' ? 'private' : 'public',
    },
    indexes: Array.isArray(questions) ? questions : [],
  });
  res.status(status).json(error ? { error } : { message: 'Тест создаётся' });
});

// POST /api/compare/:id/append — add the questions a compared test lacks to that test (author or admin).
// Body: { test_id }. Progress and the result are `creating` in GET /api/compare/:id.
router.post('/:id/append', authenticateToken, (req, res) => {
  const { status, error } = startTestAppend({
    user: req.user,
    ip: req.ip,
    compareId: req.params.id,
    testId: Number(req.body.test_id),
  });
  res.status(status).json(error ? { error } : { message: 'Вопросы добавляются' });
});

module.exports = router;
