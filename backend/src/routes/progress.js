const express = require('express');
const { getDB } = require('../db/init');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

const MAX_ATTEMPTS = 2000;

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
       WHERE r.user_id = ?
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

  // Questions answered at least twice, ranked by error rate. question_stats keeps only streaks,
  // so the error rate is estimated from total answers and the current streaks.
  const hardQuestions = db
    .prepare(
      `SELECT qs.question_id, qs.total_answers, qs.wrong_streak, qs.correct_streak, qs.last_correct,
              q.text, q.test_id, t.title AS test_title
       FROM question_stats qs
       JOIN questions q ON q.id = qs.question_id
       JOIN tests t ON t.id = q.test_id AND t.is_blocked = 0
       WHERE qs.user_id = ? AND qs.last_correct = 0 AND qs.total_answers >= 1
       ORDER BY qs.wrong_streak DESC, qs.total_answers DESC
       LIMIT 6`
    )
    .all(req.user.id)
    .map((q) => ({
      question_id: q.question_id,
      test_id: q.test_id,
      test_title: q.test_title,
      text: q.text,
      total_answers: q.total_answers,
      wrong_streak: q.wrong_streak,
    }));

  res.json({ attempts, hard_questions: hardQuestions, truncated: attempts.length >= MAX_ATTEMPTS });
});

module.exports = router;
