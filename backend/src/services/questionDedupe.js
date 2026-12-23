const { normalizeQuestionText } = require('./aiService');
const { typeOf } = require('./questionTypes');

/**
 * Shared "is this the same question?" logic: used when merging several uploaded files
 * and when checking new questions against an existing test.
 */

/**
 * Key for "same question": normalized text + set of normalized options (order ignored).
 * A typed question has no options to compare, its accepted answers may differ between files.
 */
function questionKey(q) {
  if (typeOf(q) === 'text') return `${normalizeQuestionText(q.text)}||#text`;
  const opts = (q.options || []).map(normalizeQuestionText).sort();
  return `${normalizeQuestionText(q.text)}||${opts.join('|')}`;
}

/** Translate answer indices from one option order to another, by normalized option text. */
function mapAnswers(fromQ, toQ, answers) {
  const toIndex = new Map(toQ.options.map((o, i) => [normalizeQuestionText(o), i]));
  const mapped = answers
    .map((i) => toIndex.get(normalizeQuestionText(fromQ.options[i])))
    .filter((i) => Number.isInteger(i));
  return [...new Set(mapped)].sort((a, b) => a - b);
}

const sameSet = (a, b) => a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i]);

function parseOptions(raw) {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Keys of every question already in a test, including questions waiting for review. */
function testQuestionKeys(db, testId) {
  const rows = [
    ...db.prepare('SELECT type, text, options FROM questions WHERE test_id = ?').all(testId),
    ...db.prepare('SELECT type, text, options FROM pending_questions WHERE test_id = ?').all(testId),
  ];
  return new Set(rows.map((r) => questionKey({ type: r.type, text: r.text, options: parseOptions(r.options) })));
}

module.exports = { questionKey, mapAnswers, sameSet, testQuestionKeys };
