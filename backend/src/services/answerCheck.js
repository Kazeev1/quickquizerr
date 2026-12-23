const { getDB } = require('../db/init');
const { judgeAnswers } = require('./aiService');
const { normalizeAnswer, isNumber, MAX_ANSWER_CHARS } = require('./questionTypes');

/**
 * Checks typed answers («Письменный»). First by text; what doesn't match goes to the AI, which
 * accepts synonyms and typos. AI verdicts are kept in answer_checks: the same answer to the same
 * question is not paid for twice and always gets the same verdict. Editing the question clears them.
 */

/**
 * items: [{ question_id, answer }], all from one test.
 * Returns [{ question_id, correct, unchecked? }] in the same order. unchecked: the text doesn't
 * match and the AI was unavailable, so the meaning was not checked (correct is false, not kept).
 */
async function checkAnswers({ testId, items, userId }) {
  const db = getDB();
  const getQuestion = db.prepare("SELECT id, text, options FROM questions WHERE id = ? AND test_id = ? AND type = 'text'");
  const getKept = db.prepare('SELECT correct FROM answer_checks WHERE question_id = ? AND answer = ?');

  const toJudge = [];
  const results = items.map(({ question_id, answer }) => {
    const result = { question_id, correct: false };
    const q = getQuestion.get(question_id, testId);
    const typed = String(answer ?? '').trim().slice(0, MAX_ANSWER_CHARS);
    const key = normalizeAnswer(typed);
    if (!q || !key) return result;

    const accepted = JSON.parse(q.options);
    const keys = accepted.map(normalizeAnswer);
    if (keys.includes(key)) {
      result.correct = true;
    } else if (isNumber(key) && keys.every(isNumber)) {
      // Another number is simply wrong, there is no meaning to compare
    } else {
      const kept = getKept.get(q.id, key);
      if (kept) result.correct = !!kept.correct;
      else toJudge.push({ result, key, options: q.options, question: q.text, accepted, answer: typed });
    }
    return result;
  });

  if (toJudge.length > 0) {
    const verdicts = await judgeAnswers(toJudge, { userId, testId, kind: 'check' });
    // The question may have been edited while the AI was thinking: such a verdict is not kept
    const keep = db.prepare(
      `INSERT OR REPLACE INTO answer_checks (question_id, answer, correct)
       SELECT id, ?, ? FROM questions WHERE id = ? AND options = ? AND text = ?`
    );
    toJudge.forEach((item, i) => {
      if (verdicts[i] === null) {
        item.result.unchecked = true;
        return;
      }
      item.result.correct = verdicts[i];
      keep.run(item.key, verdicts[i] ? 1 : 0, item.result.question_id, item.options, item.question);
    });
  }
  return results;
}

/** Forget AI verdicts of a question whose text or answers changed. */
function forgetChecks(questionId) {
  getDB().prepare('DELETE FROM answer_checks WHERE question_id = ?').run(questionId);
}

module.exports = { checkAnswers, forgetChecks };
