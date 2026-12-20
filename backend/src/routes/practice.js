const express = require('express');
const rateLimit = require('express-rate-limit');
const { getDB } = require('../db/init');
const { authenticateToken, optionalAuth } = require('../middleware/auth');
const { checkCode } = require('../services/practiceChecker');
const practiceData = require('../data/practiceData');

const { logRequest } = require('../services/eventLog');

const router = express.Router();

const MAX_CODE_LENGTH = 100_000;

// The editor autosaves drafts while typing; they skip the global limiter and get their own.
const draftLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 900,
  message: { error: 'Слишком много сохранений. Попробуйте позже.' },
});

const parse = (s, fallback) => {
  try { return JSON.parse(s); } catch { return fallback; }
};

function getTask(id) {
  return getDB().prepare('SELECT * FROM practice_tasks WHERE id = ? AND is_visible = 1').get(id);
}

function getProgress(userId, taskId) {
  return getDB()
    .prepare('SELECT * FROM practice_progress WHERE user_id = ? AND task_id = ?')
    .get(userId, taskId);
}

/** Insert or update the user's progress row for a task with the given columns. */
function saveProgress(userId, taskId, fields) {
  const db = getDB();
  const cols = Object.keys(fields);
  db.prepare('INSERT OR IGNORE INTO practice_progress (user_id, task_id) VALUES (?, ?)').run(userId, taskId);
  db.prepare(
    `UPDATE practice_progress SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP
     WHERE user_id = ? AND task_id = ?`
  ).run(...cols.map((c) => fields[c]), userId, taskId);
  return getProgress(userId, taskId);
}

function publicProgress(p) {
  return {
    draft: p?.draft || '',
    last_check: p?.last_check ? parse(p.last_check, null) : null,
    completed: !!p?.completed,
    hints_shown: p?.hints_shown || 0,
    solution_visible: !!p?.solution_visible,
    updated_at: p?.updated_at || null,
  };
}

function taskPayload(task, progress) {
  const hints = parse(task.hints, []);
  const p = publicProgress(progress);
  return {
    id: task.id,
    code: task.code,
    order_num: task.order_num,
    title: task.title,
    topic: task.topic,
    difficulty: task.difficulty,
    statement_en: task.statement_en,
    statement_ru: task.statement_ru,
    requirements: parse(task.requirements, []),
    starter: task.starter,
    hints_total: hints.length,
    hints: hints.slice(0, p.hints_shown),
    check_labels: parse(task.checks, []).map((c) => c.label),
    // Tables this task works with; the full schema reference comes with the task (see GET /tasks/:id).
    tables: parse(task.tables, []),
    // The example solution is only sent once the user chose to open it.
    solution: p.solution_visible ? task.solution : null,
    progress: p,
  };
}

function loadTaskOr404(req, res) {
  const task = getTask(parseInt(req.params.id));
  if (!task) res.status(404).json({ error: 'Задание не найдено' });
  return task;
}

// GET /api/practice/tasks — list of tasks, with the user's progress when logged in
router.get('/tasks', optionalAuth, (req, res) => {
  const db = getDB();
  const tasks = db
    .prepare(
      `SELECT id, code, set_code, order_num, title, topic, difficulty, statement_ru
       FROM practice_tasks WHERE is_visible = 1 ORDER BY set_code, order_num, id`
    )
    .all();

  const byTask = new Map();
  if (req.user) {
    db.prepare('SELECT task_id, draft, completed, last_check, updated_at FROM practice_progress WHERE user_id = ?')
      .all(req.user.id)
      .forEach((p) => byTask.set(p.task_id, p));
  }

  res.json({
    tasks: tasks.map((t) => {
      const p = byTask.get(t.id);
      const check = p?.last_check ? parse(p.last_check, null) : null;
      return {
        ...t,
        progress: p
          ? {
              completed: !!p.completed,
              has_draft: !!(p.draft || '').trim(),
              passed: check?.passed ?? null,
              total: check?.total ?? null,
              updated_at: p.updated_at,
            }
          : null,
      };
    }),
  });
});

// GET /api/practice/tasks/:id — one task with the user's draft and progress
router.get('/tasks/:id', authenticateToken, (req, res) => {
  const task = loadTaskOr404(req, res);
  if (!task) return;
  const db = getDB();
  const siblings = db
    .prepare('SELECT id FROM practice_tasks WHERE is_visible = 1 AND set_code = ? ORDER BY order_num, id')
    .all(task.set_code)
    .map((r) => r.id);
  const idx = siblings.indexOf(task.id);
  const done = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM practice_progress p JOIN practice_tasks t ON t.id = p.task_id
       WHERE p.user_id = ? AND p.completed = 1 AND t.is_visible = 1 AND t.set_code = ?`
    )
    .get(req.user.id, task.set_code).cnt;

  res.json({
    task: taskPayload(task, getProgress(req.user.id, task.id)),
    schema: practiceData.schemaFor(task.set_code),
    nav: {
      index: idx + 1,
      total: siblings.length,
      done,
      prev_id: idx > 0 ? siblings[idx - 1] : null,
      next_id: idx < siblings.length - 1 ? siblings[idx + 1] : null,
    },
  });
});

function readCode(req, res) {
  const code = req.body?.code;
  if (typeof code !== 'string') {
    res.status(400).json({ error: 'Нет кода' });
    return null;
  }
  if (code.length > MAX_CODE_LENGTH) {
    res.status(413).json({ error: 'Слишком длинный код' });
    return null;
  }
  return code;
}

// PUT /api/practice/tasks/:id/draft — autosave; editing the code drops the previous check result
router.put('/tasks/:id/draft', draftLimiter, authenticateToken, (req, res) => {
  const task = loadTaskOr404(req, res);
  if (!task) return;
  const code = readCode(req, res);
  if (code === null) return;
  const p = saveProgress(req.user.id, task.id, { draft: code, last_check: null });
  res.json({ progress: publicProgress(p) });
});

// POST /api/practice/tasks/:id/check — static structure check, saved with the draft
router.post('/tasks/:id/check', authenticateToken, (req, res) => {
  const task = loadTaskOr404(req, res);
  if (!task) return;
  const code = readCode(req, res);
  if (code === null) return;
  const result = checkCode({ checks: parse(task.checks, []), warnings: parse(task.warnings, []) }, code);
  const p = saveProgress(req.user.id, task.id, { draft: code, last_check: JSON.stringify(result) });
  logRequest(req, 'practice.check', { task: task.code, title: task.title, passed: result.passed, total: result.total });
  res.json({ result, progress: publicProgress(p) });
});

// POST /api/practice/tasks/:id/hint — reveal the next hint
router.post('/tasks/:id/hint', authenticateToken, (req, res) => {
  const task = loadTaskOr404(req, res);
  if (!task) return;
  const total = parse(task.hints, []).length;
  const shown = getProgress(req.user.id, task.id)?.hints_shown || 0;
  const p = saveProgress(req.user.id, task.id, { hints_shown: Math.min(total, shown + 1) });
  res.json({ task: taskPayload(task, p) });
});

// POST /api/practice/tasks/:id/solution — { visible: boolean }
router.post('/tasks/:id/solution', authenticateToken, (req, res) => {
  const task = loadTaskOr404(req, res);
  if (!task) return;
  const p = saveProgress(req.user.id, task.id, { solution_visible: req.body?.visible ? 1 : 0 });
  res.json({ task: taskPayload(task, p) });
});

// POST /api/practice/tasks/:id/complete — { completed: boolean }, a manual mark set by the user
router.post('/tasks/:id/complete', authenticateToken, (req, res) => {
  const task = loadTaskOr404(req, res);
  if (!task) return;
  const p = saveProgress(req.user.id, task.id, { completed: req.body?.completed ? 1 : 0 });
  if (req.body?.completed) logRequest(req, 'practice.complete', { task: task.code, title: task.title });
  res.json({ progress: publicProgress(p) });
});

module.exports = router;
