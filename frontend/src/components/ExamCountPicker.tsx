import type { CSSProperties } from 'react';
import { Timer } from 'lucide-react';

// Выбор количества вопросов для режима экзамена.
// Выбор запоминается в localStorage: число или 'all' («все вопросы теста»).

export const EXAM_COUNT_KEY = 'examQuestionCount';
export const EXAM_DEFAULT = 30;
export const EXAM_MIN = 5;
const PRESETS = [10, 20, 30, 50];
const SECONDS_PER_QUESTION = 40;

export type ExamPick = number | 'all';

export function loadExamPick(): ExamPick {
  const raw = localStorage.getItem(EXAM_COUNT_KEY);
  if (raw === 'all') return 'all';
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : EXAM_DEFAULT;
}

export function saveExamPick(pick: ExamPick) {
  localStorage.setItem(EXAM_COUNT_KEY, String(pick));
}

/** Сколько вопросов реально будет в экзамене для теста из `total` вопросов. */
export function resolveExamCount(pick: ExamPick, total: number): number {
  if (total <= 0) return 0;
  if (pick === 'all') return total;
  return Math.min(Math.max(pick, Math.min(EXAM_MIN, total)), total);
}

export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

function formatDuration(questions: number) {
  const min = Math.max(1, Math.round((questions * SECONDS_PER_QUESTION) / 60));
  if (min < 60) return `≈ ${min} мин`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `≈ ${h} ч ${m} мин` : `≈ ${h} ч`;
}

export default function ExamCountPicker({ total, pick, onChange }: {
  total: number;
  pick: ExamPick;
  onChange: (pick: ExamPick) => void;
}) {
  const count = resolveExamCount(pick, total);
  const min = Math.min(EXAM_MIN, total);
  const presets = PRESETS.filter((p) => p < total);
  const isAll = count === total;
  const fill = total > min ? ((count - min) / (total - min)) * 100 : 100;

  return (
    <div className="exam-picker">
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-[12px] font-medium text-atlas-ink-2">Количество вопросов</div>
          <div className="mt-0.5 inline-flex items-center gap-1 text-[12px] text-atlas-ink-3">
            <Timer size={12} /> {formatDuration(count)}
          </div>
        </div>
        <div className="text-right leading-none" aria-live="polite">
          <span key={count} className="exam-count font-mono text-[28px] font-semibold text-atlas-accent tabular-nums">
            {count}
          </span>
          <span className="ml-1 text-[12px] text-atlas-ink-3">из {total}</span>
        </div>
      </div>

      <div className="exam-presets mt-3" role="radiogroup" aria-label="Количество вопросов">
        {presets.map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={!isAll && count === p}
            className={`exam-preset ${!isAll && count === p ? 'is-active' : ''}`}
            onClick={() => onChange(p)}
          >
            {p}
          </button>
        ))}
        <button
          type="button"
          role="radio"
          aria-checked={isAll}
          className={`exam-preset ${isAll ? 'is-active' : ''}`}
          onClick={() => onChange('all')}
        >
          Все
        </button>
      </div>

      {total > min && (
        <input
          type="range"
          className="exam-range mt-4"
          min={min}
          max={total}
          step={1}
          value={count}
          aria-label="Точное количество вопросов"
          aria-valuetext={`${count} ${plural(count, 'вопрос', 'вопроса', 'вопросов')}`}
          style={{ '--fill': `${fill}%` } as CSSProperties}
          onChange={(e) => {
            const n = Number(e.target.value);
            onChange(n >= total ? 'all' : n);
          }}
        />
      )}
    </div>
  );
}
