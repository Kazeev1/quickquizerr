import { lazy, useCallback, useEffect, useState, type ComponentType, type LazyExoticComponent } from 'react';
import type { ExamViewProps } from './types';

// Дизайны экрана экзамена. Чтобы добавить новый:
//   1. сделайте компонент в src/examThemes/<Name>Exam.tsx, который принимает ExamViewProps
//      (данные и действия экзамена приходят из TakeTest, логика остаётся там);
//   2. добавьте запись в EXAM_THEMES ниже: id, название, цвета для значка и lazy(() => import(...)).
// Выбор хранится в localStorage (EXAM_THEME_KEY) и относится только к режиму экзамена.

export type ExamThemeId = 'standard' | 'platonus';

export interface ExamTheme {
  id: ExamThemeId;
  label: string;
  hint: string;
  /** Два цвета для маленького образца в меню выбора. */
  swatch: [string, string];
  /** Компонент дизайна; у стандартного его нет — TakeTest рисует его сам. */
  view: LazyExoticComponent<ComponentType<ExamViewProps>> | null;
}

export const EXAM_THEMES: ExamTheme[] = [
  {
    id: 'standard',
    label: 'Стандарт',
    hint: 'Обычный вид Atlas',
    swatch: ['#16171b', '#d6a878'],
    view: null,
  },
  {
    id: 'platonus',
    label: 'Platonus',
    hint: 'Как экран тестирования в вузе',
    swatch: ['#eef1f5', '#1f6db5'],
    view: lazy(() => import('./PlatonusExam')),
  },
];

export const EXAM_THEME_KEY = 'examTheme';
const CHANGE_EVENT = 'atlas:exam-theme';

export function getExamTheme(id: string | null | undefined): ExamTheme {
  return EXAM_THEMES.find((t) => t.id === id) ?? EXAM_THEMES[0];
}

function loadThemeId(): ExamThemeId {
  try {
    return getExamTheme(localStorage.getItem(EXAM_THEME_KEY)).id;
  } catch {
    return 'standard';
  }
}

/** Выбранный дизайн экзамена; меняется сразу во всех местах, где используется. */
export function useExamTheme() {
  const [id, setId] = useState<ExamThemeId>(loadThemeId);

  useEffect(() => {
    const sync = () => setId(loadThemeId());
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const setTheme = useCallback((next: ExamThemeId) => {
    try { localStorage.setItem(EXAM_THEME_KEY, next); } catch { /* private mode */ }
    setId(next);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return { theme: getExamTheme(id), setTheme };
}
