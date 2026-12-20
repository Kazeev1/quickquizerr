const express = require('express');
const { explainQuestion, askAboutQuestion, translateText } = require('../services/aiService');
const { optionalAuth } = require('../middleware/auth');
const { logRequest } = require('../services/eventLog');

// Which test/question an AI request was about (optional, sent by the client) — for the admin journal
function aiContext(body) {
  const ctx = {};
  const qid = Number(body.question_id);
  if (Number.isInteger(qid) && qid > 0) ctx.question_id = qid;
  return ctx;
}

const router = express.Router();

// POST /api/ai/explain — generate explanation for a question
router.post('/explain', optionalAuth, async (req, res) => {
  const { text, options, correct_answers } = req.body;

  if (!text || !Array.isArray(options) || !Array.isArray(correct_answers)) {
    return res.status(400).json({ error: 'Неверные данные вопроса' });
  }

  try {
    const explanation = await explainQuestion(text, options, correct_answers);

    logRequest(req, req.user ? 'explain.request' : 'anon_explain_ai', {
      ...aiContext(req.body),
      question: String(text).substring(0, 120),
    }, req.body.test_id);

    res.json({ explanation });
  } catch (err) {
    console.error('Explain error:', err.message);
    logRequest(req, 'ai.error', { kind: 'explain', ...aiContext(req.body), error: err.message }, req.body.test_id);
    res.status(500).json({ error: 'Не удалось получить объяснение от ИИ' });
  }
});

// POST /api/ai/ask — user asks a custom question about a quiz question
router.post('/ask', optionalAuth, async (req, res) => {
  const { text, options, correct_answers, user_question } = req.body;

  if (!text || !Array.isArray(options) || !user_question?.trim()) {
    return res.status(400).json({ error: 'Неверные данные' });
  }

  try {
    const answer = await askAboutQuestion(text, options, correct_answers, user_question.trim());

    logRequest(req, req.user ? 'question.ask' : 'anon_question_ask', {
      ...aiContext(req.body),
      question: String(text).substring(0, 120),
      user_question: String(user_question).substring(0, 120),
    }, req.body.test_id);

    res.json({ answer });
  } catch (err) {
    console.error('Ask error:', err.message);
    logRequest(req, 'ai.error', { kind: 'ask', ...aiContext(req.body), error: err.message }, req.body.test_id);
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
    const translated = await translateText(text, lang);

    logRequest(req, req.user ? 'translate.request' : 'anon_translate', { ...aiContext(req.body), lang }, req.body.test_id);

    res.json({ translated });
  } catch (err) {
    console.error('Translate error:', err.message);
    logRequest(req, 'ai.error', { kind: 'translate', ...aiContext(req.body), error: err.message }, req.body.test_id);
    res.status(500).json({ error: 'Не удалось выполнить перевод' });
  }
});

module.exports = router;
