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
const AGE_BIAS = 2; // больше: ближе к строгой очереди, 0: давность не важна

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
 * Порядок, в котором берём давно не попадавшиеся: чем давнее, тем вероятнее раньше, но не строго
 * по очереди. Иначе вопросы одного прохождения всегда возвращались бы той же группой.
 * list отсортирован от давних к недавним.
 */
function mixByAge<T>(list: T[]): T[] {
  return list
    .map((q, i) => {
      const weight = (list.length - i) ** AGE_BIAS;
      // Случайная выборка без повторов с весами: меньше ключ, раньше вопрос
      return { q, key: -Math.log(1 - Math.random()) / weight };
    })
    .sort((a, b) => a.key - b.key)
    .map(({ q }) => q);
}

/**
 * Вопросы быстрого теста. previous — id вопросов прошлого быстрого теста: сразу они не повторяются,
 * даже если в них ошиблись.
 *
 * До MAX_MISTAKES мест занимают незакрытые ошибки, остальные: вопросы без ответа, потом давно не
 * попадавшиеся вперемешку (выученные в конце). Лишние ошибки и вопросы прошлого теста берём, только если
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
  return shuffle([
    ...mistakes.slice(0, MAX_MISTAKES),
    ...fresh, ...mixByAge(oldestFirst(answered)), ...mixByAge(oldestFirst(learned)),
    ...mistakes.slice(MAX_MISTAKES), ...repeated,
  ].slice(0, count));
}
