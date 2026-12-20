const express = require('express');
const multer = require('multer');
const { authenticateToken } = require('../middleware/auth');
const { processFile } = require('../services/fileProcessor');
const { extractUniqueQuestions } = require('../services/aiService');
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

// POST /api/compare — compare files and/or existing tests, find unique questions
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

  try {
    const files = [];
    for (const file of uploaded) {
      const { text } = await processFile(file.buffer, file.mimetype, file.originalname);
      files.push({ name: decodeFileName(file.originalname), text });
    }

    const result = await extractUniqueQuestions(files, tests, { userId: req.user?.id, kind: 'compare' });
    logRequest(req, 'compare.run', {
      files: files.length,
      tests: tests.map((t) => t.id),
      unique: result?.unique_count,
    });
    res.json(result);
  } catch (err) {
    console.error('Compare error:', err.message);
    res.status(500).json({ error: err.message || 'Ошибка сравнения файлов' });
  }
});

// POST /api/compare/create-test — create test from unique questions
router.post('/create-test', authenticateToken, async (req, res) => {
  const { title, university, access_type, question_type, questions } = req.body;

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

  res.status(201).json({ id: testId, message: 'Тест создан' });
});

module.exports = router;
