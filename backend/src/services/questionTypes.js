/**
 * Every question has its own type, so one test can mix them:
 *   single    one correct option
 *   multiple  several correct options
 *   text      «Письменный»: the student types the answer. `options` holds the accepted answers
 *             (the first one is shown as the right answer) and correct_answers lists all of them.
 *
 * tests.question_type is only a summary for cards and filters: one of these types or 'mixed'.
 * Call syncTestType() after questions of a test were added, changed or deleted.
 */
const TYPES = ['single', 'multiple', 'text'];
const MAX_ACCEPTED = 20;
const MAX_ANSWER_CHARS = 300;

/** Type of a question from anywhere; data saved before types existed has none. */
function typeOf(q, fallback = 'single') {
  if (TYPES.includes(q?.type)) return q.type;
  return Array.isArray(q?.correct_answers) && q.correct_answers.length > 1 ? 'multiple' : fallback;
}

const allIndexes = (list) => list.map((_, i) => i);

/** Trimmed accepted answers without empty ones and repeats. */
function cleanAccepted(list) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (typeof raw !== 'string' && typeof raw !== 'number') continue;
    const value = String(raw).replace(/\s+/g, ' ').trim().slice(0, MAX_ANSWER_CHARS);
    const key = normalizeAnswer(value);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out.slice(0, MAX_ACCEPTED);
}

/**
 * Form for comparing typed answers: letter case, extra spaces, ё/е, kinds of quotes and dashes,
 * a full stop at the end and the decimal comma don't matter; 5,0 equals 5.
 */
function normalizeAnswer(text) {
  let s = String(text ?? '')
    .replace(/\\[()]/g, '') // a formula: students type it without \( \)
    .replace(/[⁰¹²³⁴-⁹]+/g, (p) => `^${p}`) // x² is x^2, not x2
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/["'`«»„“”‘’]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([,;])\s*/g, '$1')
    .trim()
    .replace(/[.,;]+$/, '')
    .trim();
  const number = /^[+-]?\d{1,3}( \d{3})+([.,]\d+)?$/.test(s) ? s.replace(/ /g, '') : s;
  const m = number.match(/^([+-]?)(\d+)(?:[.,](\d+))?$/);
  if (m) {
    const fraction = (m[3] || '').replace(/0+$/, '');
    s = `${m[1] === '-' ? '-' : ''}${m[2].replace(/^0+(?=\d)/, '')}${fraction ? `.${fraction}` : ''}`;
  }
  return s;
}

const isNumber = (normalized) => /^-?\d+(\.\d+)?$/.test(normalized);

/**
 * Checks and tidies a question sent by the client. Empty options are dropped.
 * Returns { error } or { question: { type, text, options, correct_answers } }.
 */
function cleanQuestion(raw, fallbackType = 'single') {
  const text = typeof raw?.text === 'string' ? raw.text.trim() : '';
  if (!text) return { error: 'Введите текст вопроса' };
  const type = typeOf(raw, fallbackType);

  if (type === 'text') {
    const options = cleanAccepted(raw.options);
    if (options.length === 0) return { error: 'Впишите правильный ответ' };
    return { question: { type, text, options, correct_answers: allIndexes(options) } };
  }

  if (!Array.isArray(raw.options)) return { error: 'Неверные данные вопроса' };
  const kept = raw.options.map((o, i) => ({ i, value: String(o ?? '').trim() })).filter((o) => o.value);
  if (kept.length < 2) return { error: 'Нужно минимум два варианта ответа' };
  const marked = raw.correct_answers === undefined ? [0] : raw.correct_answers;
  const valid =
    Array.isArray(marked) && marked.length > 0 && new Set(marked).size === marked.length &&
    marked.every((i) => Number.isInteger(i) && i >= 0 && i < raw.options.length);
  if (!valid) return { error: 'Некорректный правильный ответ' };
  const correct = marked.map((i) => kept.findIndex((o) => o.i === i));
  if (correct.includes(-1)) return { error: 'Правильный вариант не заполнен' };
  if (type === 'single' && correct.length > 1) return { error: 'В вопросе с одним ответом отметьте один вариант' };
  return { question: { type, text, options: kept.map((o) => o.value), correct_answers: correct } };
}

/** Recounts tests.question_type from the questions of the test. */
function syncTestType(db, testId) {
  const types = db.prepare('SELECT DISTINCT type FROM questions WHERE test_id = ?').all(testId).map((r) => r.type);
  if (types.length === 0) return;
  db.prepare('UPDATE tests SET question_type = ? WHERE id = ?').run(types.length === 1 ? types[0] : 'mixed', testId);
}

module.exports = {
  TYPES, MAX_ANSWER_CHARS, typeOf, allIndexes, cleanAccepted, normalizeAnswer, isNumber, cleanQuestion, syncTestType,
};
