import type { ReactNode } from 'react';
import type { Question, Test } from '../types';

/**
 * Всё, что дизайн экзамена получает от TakeTest. Дизайн только рисует:
 * выбор вопросов, ответы, таймер, сохранение и отправка остаются в TakeTest.
 */
export interface ExamViewProps {
  test: Test;
  questions: Question[];
  current: number;
  onGo: (index: number) => void;
  answers: Record<number, number[]>;
  /** Выбрать (или снять, если вопрос с несколькими ответами) вариант `option` в вопросе `index`. */
  onAnswer: (index: number, option: number) => void;
  /** Введённый текст письменных вопросов (`type: 'text'`): у них вместо вариантов поле ввода. */
  typed: Record<number, string>;
  onType: (index: number, text: string) => void;
  /** Секунды с начала попытки. */
  elapsed: number;
  onSubmit: () => void;
  submitting: boolean;
  username: string;
  /** Для управления с клавиатуры (↑/↓/Enter): кнопки вариантов текущего вопроса. */
  registerOption: (option: number, el: HTMLButtonElement | null) => void;
  /** Строка о сохранении прогресса («Прогресс сохранён», ошибка с повтором). */
  saveIndicator: ReactNode;
  /** Сообщение «Продолжаем с вопроса N», если попытка восстановлена. */
  resumedAt: number | null;
  onDismissResumed: () => void;
  /** Кнопка выбора дизайна, её место выбирает сам дизайн. */
  themePicker: ReactNode;
}
