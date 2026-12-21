import { useEffect, useRef, useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { EXAM_THEMES, type ExamThemeId } from './registry';

/**
 * Небольшая кнопка с палитрой: меню выбора дизайна экзамена.
 * tone="atlas" — в цветах сайта, tone="light" — светлая, для светлых дизайнов вроде Platonus.
 */
export default function ExamThemePicker({ value, onChange, tone = 'atlas', align = 'right' }: {
  value: ExamThemeId;
  onChange: (id: ExamThemeId) => void;
  tone?: 'atlas' | 'light';
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  return (
    <div ref={root} className={`exam-theme-picker exam-theme-picker--${tone}`}>
      <button
        type="button"
        className="exam-theme-btn"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Дизайн экзамена"
        title="Дизайн экзамена"
      >
        <Palette size={15} />
      </button>
      {open && (
        <div className={`exam-theme-menu exam-theme-menu--${align}`} role="menu" aria-label="Дизайн экзамена">
          <div className="exam-theme-menu-title">Дизайн экзамена</div>
          {EXAM_THEMES.map((t) => {
            const active = t.id === value;
            return (
              <button
                key={t.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={`exam-theme-item${active ? ' is-active' : ''}`}
                onClick={() => { onChange(t.id); setOpen(false); }}
              >
                <span className="exam-theme-swatch" style={{ background: t.swatch[0] }}>
                  <span style={{ background: t.swatch[1] }} />
                </span>
                <span className="exam-theme-text">
                  <span className="exam-theme-label">{t.label}</span>
                  <span className="exam-theme-hint">{t.hint}</span>
                </span>
                {active && <Check size={14} className="exam-theme-check" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
