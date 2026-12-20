import api from '../api/client';

// Сколько самых частых ошибок берём в «Работу над ошибками» по всем попыткам.
export const MISTAKES_LIMIT = 20;

export interface MistakeStat {
  question_id: number;
  wrong: number;
  seen: number;
  streak: number;
  rate: number;
  last_wrong_at: string | null;
}

/** Вопросы теста, где пользователь ошибается чаще всего (сервер уже отсортировал и убрал выученные). */
export async function fetchMistakes(testId: string | number): Promise<MistakeStat[]> {
  const { data } = await api.get(`/tests/${testId}/mistakes`);
  return data.mistakes;
}

/** id вопросов с ошибкой (или без ответа) в одной попытке. */
export async function wrongIdsFromResult(testId: string, resultId: string): Promise<number[]> {
  const { data } = await api.get(`/tests/${testId}/results/${resultId}`);
  return (data.result.answers as { question_id: number; correct: boolean }[])
    .filter((a) => !a.correct)
    .map((a) => a.question_id);
}

export async function frequentMistakeIds(testId: string, limit = MISTAKES_LIMIT): Promise<number[]> {
  return (await fetchMistakes(testId)).slice(0, limit).map((m) => m.question_id);
}

/** Ссылка на прохождение только неверных вопросов попытки или самых частых ошибок. */
export function mistakesUrl(testId: string | number, resultId?: string | number) {
  return `/tests/${testId}/take?mode=mistakes${resultId != null ? `&from=${resultId}` : ''}`;
}
