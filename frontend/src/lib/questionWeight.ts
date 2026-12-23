// Подбор вопросов быстрого теста и состояние «Выучен» по ответам пользователя (question_stats).

export interface QuestionStat {
  correct_streak: number;
  wrong_streak: number;
  total_answers: number;
  last_correct: number | null;
}

type Stats = Record<number, QuestionStat | undefined>;

export const SPRINT_COUNT = 30;

// Столько верных ответов подряд нужно, чтобы вопрос стал выученным.
const LEARNED_STREAK = 3;
const LEARNED_STREAK_AFTER_MISTAKE = 5;

const WEIGHT_MISTAKE = 1000; // ошибка ещё не закрыта: почти в каждом тесте, даже если вопросов сотни
const WEIGHT_ANSWERED = 10;
const WEIGHT_LEARNED = 1;

export const isNew = (s: QuestionStat | undefined): boolean => !s || s.total_answers === 0;

/** Ответов больше, чем верных подряд: значит, до этой серии была ошибка. */
const hadMistake = (s: QuestionStat) => s.total_answers > s.correct_streak;

export const isLearned = (s: QuestionStat): boolean =>
  s.correct_streak >= (hadMistake(s) ? LEARNED_STREAK_AFTER_MISTAKE : LEARNED_STREAK);

function weightOf(s: QuestionStat): number {
  if (isLearned(s)) return WEIGHT_LEARNED;
  return hadMistake(s) ? WEIGHT_MISTAKE : WEIGHT_ANSWERED;
}

export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function weightedSample<T>(items: T[], weights: number[], count: number): T[] {
  const result: T[] = [];
  const rem = [...items];
  const remW = [...weights];

  for (let i = 0; i < Math.min(count, items.length); i++) {
    const total = remW.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    let idx = 0;
    for (; idx < remW.length - 1; idx++) {
      r -= remW[idx];
      if (r <= 0) break;
    }
    result.push(rem[idx]);
    rem.splice(idx, 1);
    remW.splice(idx, 1);
  }

  return result;
}

/** Сначала все вопросы без ответа; по весам добираются только оставшиеся места. */
export function pickSprint<T extends { id: number }>(questions: T[], stats: Stats, count = SPRINT_COUNT): T[] {
  const fresh = shuffle(questions.filter((q) => isNew(stats[q.id]))).slice(0, count);
  const seen = questions.filter((q) => !isNew(stats[q.id]));
  const rest = weightedSample(seen, seen.map((q) => weightOf(stats[q.id]!)), count - fresh.length);
  return shuffle([...fresh, ...rest]);
}
