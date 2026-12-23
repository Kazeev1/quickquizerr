const express = require('express');
const { explainQuestion, askAboutQuestion, translateText } = require('../services/aiService');
const { typeOf } = require('../services/questionTypes');
const { optionalAuth, authenticateToken } = require('../middleware/auth');
const { getDB } = require('../db/init');
const { logRequest } = require('../services/eventLog');

// Which question an AI request was about (optional, sent by the client) — for the admin journal
function aiContext(body) {
  const ctx = {};
  const qid = Number(body.question_id);
  if (Number.isInteger(qid) && qid > 0) ctx.question_id = qid;
  return ctx;
}

// Its test: the client's test_id, else the test of the question
function aiTestId(body) {
  if (body.test_id) return body.test_id;
  const qid = Number(body.question_id);
  if (!Number.isInteger(qid) || qid <= 0) return null;
  return getDB().prepare('SELECT test_id FROM questions WHERE id = ?').get(qid)?.test_id ?? null;
}

// Who pays for this AI call and what for — tokens go to ai_usage (admin money statistics)
function aiMeter(req, kind) {
  let testId = null;
  try { testId = aiTestId(req.body); } catch {}
  return { userId: req.user?.id || null, testId, kind };
}

const router = express.Router();

// POST /api/ai/explain — generate explanation for a question
router.post('/explain', optionalAuth, async (req, res) => {
  const { text, options, correct_answers } = req.body;

  if (!text || !Array.isArray(options) || !Array.isArray(correct_answers)) {
    return res.status(400).json({ error: 'Неверные данные вопроса' });
  }

  try {
    const explanation = await explainQuestion(
      { type: typeOf(req.body), text, options, correctAnswers: correct_answers }, aiMeter(req, 'explain')
    );

    logRequest(req, req.user ? 'explain.request' : 'anon_explain_ai', {
      ...aiContext(req.body),
      question: String(text).substring(0, 120),
    }, aiTestId(req.body));

    res.json({ explanation });
  } catch (err) {
    console.error('Explain error:', err.message);
    logRequest(req, 'ai.error', { kind: 'explain', ...aiContext(req.body), error: err.message }, aiTestId(req.body));
    res.status(500).json({ error: 'Не удалось получить объяснение от ИИ' });
  }
});

// «Задайте вопрос по теме» is a chat about one question.
// - The model sees the earlier messages of the chat.
// - At most CHAT_USER_LIMIT questions from the user in one chat.
// - For a signed-in user a chat with CHAT_SAVE_FROM+ questions is kept on the server and
//   removed CHAT_TTL_HOURS after its last message (or when the user deletes it).
const CHAT_USER_LIMIT = 10;
const CHAT_SAVE_FROM = 3;
const CHAT_TTL_HOURS = 4;
const MAX_QUESTION_CHARS = 1000;
const MAX_STORED_CHARS = 6000;

function purgeExpiredChats() {
  try {
    getDB().prepare(`DELETE FROM ai_chats WHERE expires_at <= datetime('now')`).run();
  } catch (err) {
    console.error('AI chat cleanup error:', err.message);
  }
}
// Expired chats are filtered out on every read; this also deletes them from the database.
setInterval(purgeExpiredChats, 10 * 60 * 1000).unref();

// SQLite 'YYYY-MM-DD HH:MM:SS' (UTC) -> ISO string for the client.
const toIso = (d) => (d ? `${String(d).replace(' ', 'T')}Z` : null);

function cleanHistory(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-CHAT_USER_LIMIT * 2)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_STORED_CHARS) }));
}

function loadChat(userId, questionId) {
  const row = getDB()
    .prepare(
      `SELECT messages, user_count, expires_at FROM ai_chats
       WHERE user_id = ? AND question_id = ? AND expires_at > datetime('now')`
    )
    .get(userId, questionId);
  if (!row) return null;
  let messages = [];
  try { messages = cleanHistory(JSON.parse(row.messages)); } catch { /* broken row: treat as empty */ }
  return { messages, user_count: row.user_count, expires_at: toIso(row.expires_at) };
}

// GET /api/ai/chats?test_id= — the user's kept chats for the questions of one test
router.get('/chats', authenticateToken, (req, res) => {
  const testId = Number(req.query.test_id);
  if (!Number.isInteger(testId) || testId <= 0) return res.status(400).json({ error: 'Неверный тест' });
  const rows = getDB()
    .prepare(
      `SELECT c.question_id, c.messages, c.user_count, c.expires_at
       FROM ai_chats c JOIN questions q ON q.id = c.question_id
       WHERE c.user_id = ? AND q.test_id = ? AND c.expires_at > datetime('now')`
    )
    .all(req.user.id, testId);
  const chats = rows.map((r) => {
    let messages = [];
    try { messages = cleanHistory(JSON.parse(r.messages)); } catch { /* ignore */ }
    return { question_id: r.question_id, messages, user_count: r.user_count, expires_at: toIso(r.expires_at) };
  });
  res.json({ chats, limit: CHAT_USER_LIMIT, save_from: CHAT_SAVE_FROM, ttl_hours: CHAT_TTL_HOURS });
});

// DELETE /api/ai/chats/:questionId — delete the chat history of one question
router.delete('/chats/:questionId', authenticateToken, (req, res) => {
  const questionId = Number(req.params.questionId);
  if (!Number.isInteger(questionId)) return res.status(400).json({ error: 'Неверный вопрос' });
  getDB().prepare('DELETE FROM ai_chats WHERE user_id = ? AND question_id = ?').run(req.user.id, questionId);
  res.json({ ok: true });
});

// POST /api/ai/ask — a message in the chat about a quiz question
router.post('/ask', optionalAuth, async (req, res) => {
  const { text, options, correct_answers, user_question } = req.body;
  const question = String(user_question || '').trim().slice(0, MAX_QUESTION_CHARS);

  if (!text || !Array.isArray(options) || !question) {
    return res.status(400).json({ error: 'Неверные данные' });
  }

  const db = getDB();
  // Chats are kept only for signed-in users and real questions of a test.
  let questionId = Number(req.body.question_id);
  if (!req.user || !Number.isInteger(questionId) ||
      !db.prepare('SELECT 1 FROM questions WHERE id = ?').get(questionId)) {
    questionId = null;
  }

  // A kept chat on the server is the source of truth; otherwise the client sends the chat so far.
  const stored = questionId ? loadChat(req.user.id, questionId) : null;
  const history = stored ? stored.messages : cleanHistory(req.body.history);
  const asked = history.filter((m) => m.role === 'user').length;
  if (asked >= CHAT_USER_LIMIT) {
    return res.status(400).json({
      error: `В одном чате можно задать не больше ${CHAT_USER_LIMIT} вопросов. Удалите историю, чтобы начать заново.`,
      code: 'CHAT_LIMIT',
    });
  }

  try {
    const answer = await askAboutQuestion(
      { type: typeOf(req.body), text, options, correctAnswers: correct_answers }, question, history, aiMeter(req, 'ask')
    );
    const userCount = asked + 1;
    let expiresAt = null;

    if (questionId && userCount >= CHAT_SAVE_FROM) {
      const messages = [...history, { role: 'user', content: question }, { role: 'assistant', content: answer }];
      db.prepare(
        `INSERT INTO ai_chats (user_id, question_id, messages, user_count, updated_at, expires_at)
         VALUES (?, ?, ?, ?, datetime('now'), datetime('now', '+${CHAT_TTL_HOURS} hours'))
         ON CONFLICT(user_id, question_id) DO UPDATE SET
           messages = excluded.messages, user_count = excluded.user_count,
           updated_at = excluded.updated_at, expires_at = excluded.expires_at`
      ).run(req.user.id, questionId, JSON.stringify(messages), userCount);
      expiresAt = toIso(
        db.prepare('SELECT expires_at FROM ai_chats WHERE user_id = ? AND question_id = ?')
          .get(req.user.id, questionId)?.expires_at
      );
    }

    logRequest(req, req.user ? 'question.ask' : 'anon_question_ask', {
      ...aiContext(req.body),
      question: String(text).substring(0, 120),
      user_question: question.substring(0, 120),
      n: userCount,
    }, aiTestId(req.body));

    res.json({ answer, user_count: userCount, saved: !!expiresAt, expires_at: expiresAt });
  } catch (err) {
    console.error('Ask error:', err.message);
    logRequest(req, 'ai.error', { kind: 'ask', ...aiContext(req.body), error: err.message }, aiTestId(req.body));
    res.status(500).json({ error: 'Не удалось получить ответ от ИИ' });
  }
});

// POST /api/ai/translate — translate explanation text
router.post('/translate', optionalAuth, async (req, res) => {
  const { text, lang } = req.body;

  if (!text || !lang) {
    return res.status(400).json({ error: 'Неверные данные' });
  }

  const validLangs = ['RU', 'KZ', 'EN'];
  if (!validLangs.includes(lang)) {
    return res.status(400).json({ error: 'Неподдерживаемый язык' });
  }

  try {
    const translated = await translateText(text, lang, aiMeter(req, 'translate'));

    logRequest(req, req.user ? 'translate.request' : 'anon_translate', { ...aiContext(req.body), lang }, aiTestId(req.body));

    res.json({ translated });
  } catch (err) {
    console.error('Translate error:', err.message);
    logRequest(req, 'ai.error', { kind: 'translate', ...aiContext(req.body), error: err.message }, aiTestId(req.body));
    res.status(500).json({ error: 'Не удалось выполнить перевод' });
  }
});

module.exports = router;
