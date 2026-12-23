import type { QuestionType, Test } from '../types';

export const QUESTION_TYPES: { id: QuestionType; label: string }[] = [
  { id: 'single', label: 'Один ответ' },
  { id: 'multiple', label: 'Несколько ответов' },
  { id: 'text', label: 'Письменный' },
];

/** Types for a whole test; in a hybrid one every question has its own. */
export const TEST_TYPES: { id: Test['question_type']; label: string }[] = [...QUESTION_TYPES, { id: 'mixed', label: 'Гибрид' }];

/** After the question count on cards: «40 вопросов, один ответ». Same words in backend ogMeta.js. */
export function testTypeLabel(type: Test['question_type']) {
  return { single: 'один ответ', multiple: 'несколько ответов', text: 'письменный', mixed: 'гибрид' }[type] ?? 'один ответ';
}

/** The part of a question that depends on its type. */
export interface QuestionBody {
  type: QuestionType;
  options: string[];
  correct_answers: number[];
}

const indexes = (list: unknown[]) => list.map((_, i) => i);

/** Accepted answers of a typed question: every one of them counts as right. */
export const acceptedBody = (options: string[]) => ({ options, correct_answers: indexes(options) });

/**
 * The question after its type was changed. The right answers go over to the new type.
 * before: the body it had the last time with (or without) options, so switching back restores it.
 */
export function changeType(q: QuestionBody, type: QuestionType, before?: QuestionBody): QuestionBody {
  if (type === q.type) return q;
  if (type === 'text') {
    if (before?.type === 'text') return before;
    const right = q.correct_answers.map((i) => q.options[i]).filter((o) => o?.trim());
    // Several right options are one answer («2, 3»), not alternatives
    return { type, ...acceptedBody([right.join(', ')]) };
  }
  let base = q;
  if (q.type === 'text') {
    base = before && before.type !== 'text'
      ? before
      : { type, options: [q.options[0] ?? '', '', '', ''], correct_answers: [0] };
  }
  return { ...base, type, correct_answers: type === 'single' ? base.correct_answers.slice(0, 1) : base.correct_answers };
}

/** Why the question can't be saved yet, or null. The server checks the same. */
export function bodyError(q: QuestionBody): string | null {
  if (q.type === 'text') return q.options.some((o) => o.trim()) ? null : 'Впишите правильный ответ';
  if (q.options.filter((o) => o.trim()).length < 2) return 'Нужно минимум два варианта ответа';
  if (q.correct_answers.length === 0) return 'Отметьте правильный ответ';
  if (q.correct_answers.some((i) => !q.options[i]?.trim())) return 'Правильный вариант не заполнен';
  return null;
}
