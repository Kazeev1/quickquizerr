import { EXAM_THEMES, type ExamThemeId } from './registry';
import './picker.css';

/** Exam design next to the question count, before the exam starts. In the exam itself: ExamThemePicker. */
export default function ExamThemeSwitch({ value, onChange }: { value: ExamThemeId; onChange: (id: ExamThemeId) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[13px] text-atlas-ink-2">Тема</span>
      <div className="flex gap-1.5" role="radiogroup" aria-label="Тема экзамена">
        {EXAM_THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={t.id === value}
            title={t.hint}
            className={`exam-theme-option ${t.id === value ? 'is-active' : ''}`}
            onClick={() => onChange(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}
