import { EXAM_THEMES, type ExamThemeId } from './registry';
import './picker.css';

/** Exam design next to the question count, before the exam starts. In the exam itself: ExamThemePicker. */
export default function ExamThemeSwitch({ value, onChange }: { value: ExamThemeId; onChange: (id: ExamThemeId) => void }) {
  return (
    <div>
      <div className="mb-2 text-[13px] text-atlas-ink-2">Тема экзамена</div>
      <div className="exam-presets" role="radiogroup" aria-label="Тема экзамена">
        {EXAM_THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={t.id === value}
            title={t.hint}
            className={`exam-preset exam-theme-option ${t.id === value ? 'is-active' : ''}`}
            onClick={() => onChange(t.id)}
          >
            <span className="exam-theme-swatch" style={{ background: t.swatch[0] }}>
              <span style={{ background: t.swatch[1] }} />
            </span>
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}
