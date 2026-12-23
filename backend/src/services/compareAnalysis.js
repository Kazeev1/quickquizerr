const { normalizeQuestionText } = require('./aiService');
const { mapAnswers } = require('./questionDedupe');
const { typeOf } = require('./questionTypes');

/**
 * How the compared sources overlap, question by question (normalized text).
 * sources: [{ kind, id?, name, questions: [{ type, text, options, correct_answers, confidence }] }]
 *
 * Per source: count, distinct (after its own repeats), only_here, shared (also in
 * another source), internal_dupes, overlaps [{ index, count }], contained_in
 * (every question of it is in that source), identical_to (same question set).
 * unique_questions: first occurrence of each question + every source it is in.
 *   Its answer comes from any source that has one; correct_answers is empty if none does.
 * duplicates: questions that occur more than once, with where and how often.
 */
function analyzeSources(sources) {
  const keySets = [];
  const groups = new Map(); // key -> { text, q, first, counts: Map(index -> n) }

  sources.forEach((src, si) => {
    const keys = new Set();
    for (const q of src.questions) {
      const key = normalizeQuestionText(q.text);
      if (!key) continue;
      keys.add(key);
      let g = groups.get(key);
      if (!g) {
        g = { q, first: si, counts: new Map() };
        groups.set(key, g);
      } else if (!g.q.correct_answers.length && q.correct_answers.length) {
        // Another source has the answer marked: take it, if the options are the same
        const isText = typeOf(q) === 'text';
        const answers = isText ? [] : mapAnswers(q, g.q, q.correct_answers);
        if (isText && typeOf(g.q) === 'text') {
          g.q = q;
        } else if (!isText && answers.length === q.correct_answers.length) {
          g.q = { ...g.q, type: typeOf(q), correct_answers: answers, confidence: q.confidence };
        }
      }
      g.counts.set(si, (g.counts.get(si) || 0) + 1);
    }
    keySets.push(keys);
  });

  const files = sources.map((src, i) => {
    const keys = keySets[i];
    let onlyHere = 0;
    const overlapCounts = new Array(sources.length).fill(0);
    for (const key of keys) {
      const g = groups.get(key);
      if (g.counts.size === 1) onlyHere++;
      for (const j of g.counts.keys()) if (j !== i) overlapCounts[j]++;
    }
    const overlaps = [];
    const containedIn = [];
    const identicalTo = [];
    overlapCounts.forEach((count, j) => {
      if (j === i || count === 0) return;
      overlaps.push({ index: j, count });
      if (count === keys.size) {
        containedIn.push(j);
        if (count === keySets[j].size) identicalTo.push(j);
      }
    });
    overlaps.sort((a, b) => b.count - a.count);
    return {
      name: src.name,
      count: src.questions.length,
      kind: src.kind,
      ...(src.id ? { id: src.id } : {}),
      distinct: keys.size,
      only_here: onlyHere,
      shared: keys.size - onlyHere,
      internal_dupes: src.questions.length - keys.size,
      overlaps,
      contained_in: containedIn,
      identical_to: identicalTo,
    };
  });

  const uniqueQuestions = [];
  const duplicates = [];
  for (const g of groups.values()) {
    const src = sources[g.first];
    const indexes = [...g.counts.keys()].sort((a, b) => a - b);
    uniqueQuestions.push({
      type: typeOf(g.q),
      text: g.q.text,
      options: g.q.options,
      correct_answers: g.q.correct_answers,
      confidence: g.q.confidence ?? 100,
      source: src.name,
      source_kind: src.kind,
      source_index: g.first,
      sources: indexes,
    });
    const total = [...g.counts.values()].reduce((s, n) => s + n, 0);
    if (total > 1) {
      duplicates.push({
        text: g.q.text,
        total,
        sources: indexes.map((index) => ({ index, count: g.counts.get(index) })),
      });
    }
  }

  return { files, uniqueQuestions, duplicates };
}

module.exports = { analyzeSources };
