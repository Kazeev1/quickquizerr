// Подбор вопросов быстрого теста и состояние «Выучен» по ответам пользователя (question_stats).

export interface QuestionStat {
  correct_streak: number;
  wrong_streak: number;
  total_answers: number;
  last_correct: number | null;
  /** UTC, «YYYY-MM-DD HH:MM:SS»; пусто у ответов, данных до появления поля */
  last_answered_at?: string | null;
}

type Stats = Record<number, QuestionStat | undefined>;

export const SPRINT_COUNT = 30;
const MAX_MISTAKES = 15;

// Столько верных ответов подряд нужно, чтобы вопрос стал выученным.
const LEARNED_STREAK = 2;

export const isNew = (s: QuestionStat | undefined): boolean => !s || s.total_answers === 0;

export const isLearned = (s: QuestionStat): boolean => s.correct_streak >= LEARNED_STREAK;

/** Незакрытая ошибка. Ответов больше, чем верных подряд: значит, до этой серии была ошибка. */
const isOpenMistake = (s: QuestionStat) => !isLearned(s) && s.total_answers > s.correct_streak;

export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Вопросы быстрого теста. previous — id вопросов прошлого быстрого теста: сразу они не повторяются,
 * даже если в них ошиблись.
 *
 * До MAX_MISTAKES мест занимают незакрытые ошибки, остальные: вопросы без ответа, потом случайные из
 * давно не попадавшихся (выученные в конце). Лишние ошибки и вопросы прошлого теста берём, только если
 * иначе тест не набрать.
 */
export function pickSprint<T extends { id: number }>(
  questions: T[], stats: Stats, previous: number[], count = SPRINT_COUNT,
): T[] {
  const justShown = new Set(previous);
  const fresh: T[] = [], mistakes: T[] = [], answered: T[] = [], learned: T[] = [], repeated: T[] = [];
  for (const q of shuffle(questions)) {
    const s = stats[q.id];
    if (justShown.has(q.id)) repeated.push(q);
    else if (!s || isNew(s)) fresh.push(q);
    else if (isOpenMistake(s)) mistakes.push(q);
    else (isLearned(s) ? learned : answered).push(q);
  }
  // Сортировка устойчивая: при одинаковом времени остаётся случайный порядок.
  const lastSeen = (q: T) => stats[q.id]?.last_answered_at ?? '';
  const oldestFirst = (list: T[]) =>
    list.sort((a, b) => (lastSeen(a) < lastSeen(b) ? -1 : lastSeen(a) > lastSeen(b) ? 1 : 0));

  oldestFirst(mistakes);
  const picked = [...mistakes.slice(0, MAX_MISTAKES), ...fresh].slice(0, count);
  // На N мест берём 2N самых давних и выбираем из них случайно: по строгой очереди вопросы одного
  // прохождения всегда возвращались бы той же группой.
  for (const list of [answered, learned]) {
    const places = count - picked.length;
    picked.push(...shuffle(oldestFirst(list).slice(0, places * 2)).slice(0, places));
  }
  return shuffle([...picked, ...mistakes.slice(MAX_MISTAKES), ...repeated].slice(0, count));
}
