const express = require('express');
const { getDB } = require('../db/init');
const { authenticateToken } = require('../middleware/auth');
const { countedAttempt } = require('../services/countedAttempts');

const router = express.Router();

const MAX_ATTEMPTS = 2000;

const HARD_HISTORY = 500;
const HARD_LIMIT = 6;

/**
 * Questions the user got wrong the last time, longest run of mistakes first.
 * Built from saved attempts, not question_stats: that table also holds answers from
 * «Работа над ошибками», which must not affect the statistics.
 */
function findHardQuestions(db, userId) {
  const rows = db
    .prepare(
      `SELECT r.answers FROM test_results r
       WHERE r.user_id = ? AND ${countedAttempt('r')}
       ORDER BY r.created_at DESC, r.id DESC LIMIT ?`
    )
    .all(userId, HARD_HISTORY);

  const byQuestion = new Map();
  for (const row of rows) {
    let answers;
    try { answers = JSON.parse(row.answers); } catch { continue; }
    if (!Array.isArray(answers)) continue;
    for (const a of answers) {
      // Skipped questions are neither an answer nor a mistake
      if (!a || !(a.selected?.length || a.text)) continue;
      const s = byQuestion.get(a.question_id) || { wrong_streak: 0, total_answers: 0, open: true };
      s.total_answers += 1;
      // Newest first: the run of mistakes ends at the latest correct answer
      if (a.correct) s.open = false;
      else if (s.open) s.wrong_streak += 1;
      byQuestion.set(a.question_id, s);
    }
  }

  const findQuestion = db.prepare(
    `SELECT q.id AS question_id, q.test_id, t.title AS test_title, q.text
     FROM questions q JOIN tests t ON t.id = q.test_id AND t.is_blocked = 0
     WHERE q.id = ?`
  );
  const hard = [];
  const ranked = [...byQuestion]
    .filter(([, s]) => s.wrong_streak > 0)
    .sort(([, a], [, b]) => b.wrong_streak - a.wrong_streak || b.total_answers - a.total_answers);
  for (const [id, s] of ranked) {
    const q = findQuestion.get(id); // gone if the question or test was deleted
    if (q) hard.push({ ...q, total_answers: s.total_answers, wrong_streak: s.wrong_streak });
    if (hard.length >= HARD_LIMIT) break;
  }
  return hard;
}

// GET /api/progress — the signed-in user's attempt history plus the questions they miss most.
// Aggregation by day/week happens on the client, so days follow the user's own time zone.
router.get('/', authenticateToken, (req, res) => {
  const db = getDB();

  const attempts = db
    .prepare(
      `SELECT r.id, r.test_id, r.score, r.total, r.time_spent, r.mode, r.created_at,
              t.title AS test_title, t.is_blocked AS test_blocked
       FROM test_results r
       LEFT JOIN tests t ON t.id = r.test_id
       WHERE r.user_id = ? AND ${countedAttempt('r')}
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT ?`
    )
    .all(req.user.id, MAX_ATTEMPTS)
    .map((a) => ({
      id: a.id,
      test_id: a.test_id,
      test_title: a.test_title || 'Удалённый тест',
      test_available: !!a.test_id && !!a.test_title && !a.test_blocked,
      score: a.score || 0,
      total: a.total || 0,
      time_spent: a.time_spent || 0,
      mode: a.mode === 'exam' || a.mode === 'sprint' ? a.mode : 'normal',
      // SQLite CURRENT_TIMESTAMP is UTC without a zone marker.
      created_at: a.created_at ? `${String(a.created_at).replace(' ', 'T')}Z` : null,
    }));

  const hardQuestions = findHardQuestions(db, req.user.id);

  res.json({ attempts, hard_questions: hardQuestions, truncated: attempts.length >= MAX_ATTEMPTS });
});

module.exports = router;
