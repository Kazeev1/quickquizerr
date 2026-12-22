import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import type { TestProgressSummary } from '../types';
import { MODE_LABEL, progressPercent, resumeUrl, timeAgo } from '../lib/testProgress';
import { plural } from './ExamCountPicker';

export interface StartMode {
  key: string;
  to: string;
  /** Short name on the switch. */
  name: string;
  icon: ReactNode;
  count: number;
  desc: string;
  /** Replaces the «N вопросов» line when the number can be changed. */
  countControl?: ReactNode;
  setting?: ReactNode;
}

/**
 * The one place to start a test: pick a mode, see what it is, press the button.
 * An unfinished attempt comes first; «Начать заново» opens the choice of mode.
 */
export default function StartPanel({ testId, modes, progress }: {
  testId: number;
  modes: StartMode[];
  progress: TestProgressSummary | null;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [restart, setRestart] = useState(false);
  const mode = modes.find((m) => m.key === picked) ?? modes[0];

  if (progress && !restart) {
    const pct = Math.max(progressPercent(progress), 2);
    return (
      <section className="start-panel" aria-label="Продолжить тест">
        <div className="start-count">
          Вопрос {Math.min(progress.current + 1, progress.total)} <span>из {progress.total}</span>
        </div>
        <div className="start-track" aria-hidden><span style={{ width: `${pct}%` }} /></div>
        <p className="start-desc">{MODE_LABEL[progress.mode]}, {timeAgo(progress.updated_at)}. Ответы сохранены.</p>
        <Link to={resumeUrl(testId, progress.mode)} className="btn-primary start-btn">
          <Play size={16} fill="currentColor" /> Продолжить
        </Link>
        <button type="button" className="start-alt" onClick={() => setRestart(true)}>Начать заново</button>
      </section>
    );
  }

  return (
    <section className="start-panel" aria-label="Начать тест">
      {modes.length > 1 && (
        <div className="start-modes" role="radiogroup" aria-label="Режим">
          {modes.map((m) => (
            <button
              key={m.key}
              type="button"
              role="radio"
              aria-checked={m === mode}
              className={`start-mode ${m === mode ? 'is-active' : ''}`}
              onClick={() => setPicked(m.key)}
            >
              {m.icon}
              {m.name}
            </button>
          ))}
        </div>
      )}
      <div className="start-body" key={mode.key}>
        {mode.countControl ?? (
          <div className="start-count">{mode.count} <span>{plural(mode.count, 'вопрос', 'вопроса', 'вопросов')}</span></div>
        )}
        <p className="start-desc">{mode.desc}</p>
        {mode.setting}
      </div>
      <Link to={mode.to} className="btn-primary start-btn">
        <Play size={16} fill="currentColor" /> Начать
      </Link>
      {progress && (
        <>
          <p className="start-note">Прошлые ответы заменятся после первого нового ответа.</p>
          <button type="button" className="start-alt" onClick={() => setRestart(false)}>Вернуться к незаконченному</button>
        </>
      )}
    </section>
  );
}
