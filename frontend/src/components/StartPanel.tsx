import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { TestProgressSummary } from '../types';
import { MODE_LABEL, progressPercent, resumeUrl, timeAgo } from '../lib/testProgress';
import ProgressRing from './ProgressRing';

export interface StartMode {
  key: string;
  to: string;
  /** Short name on the switch. */
  name: string;
  title: string;
  desc: string;
  icon: ReactNode;
  /** Settings of this mode, one block each. */
  settings?: ReactNode[];
}

/**
 * The one place to start a test, built from the catalog's parts: the same switch, a card, one button.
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
    return (
      <section className="card p-[18px]" aria-label="Продолжить тест">
        <div className="flex items-center gap-3.5">
          <ProgressRing pct={progressPercent(progress)} />
          <div className="min-w-0">
            <div className="font-display text-[19.5px] leading-[1.22] text-atlas-ink">
              Вопрос {Math.min(progress.current + 1, progress.total)} из {progress.total}
            </div>
            <div className="mt-1 text-[13px] text-atlas-ink-2">{MODE_LABEL[progress.mode]}, {timeAgo(progress.updated_at)}</div>
          </div>
        </div>
        <div className="mt-4 flex flex-col gap-2">
          <Link to={resumeUrl(testId, progress.mode)} className="btn-primary btn-lg justify-center min-h-[48px]">
            Продолжить <ArrowRight size={14} />
          </Link>
          <button type="button" className="btn-secondary btn-lg justify-center min-h-[48px]" onClick={() => setRestart(true)}>
            Начать заново
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Начать тест">
      {modes.length > 1 && (
        <div className="seg start-seg mb-2.5" role="radiogroup" aria-label="Режим">
          {modes.map((m) => (
            <button
              key={m.key}
              type="button"
              role="radio"
              aria-checked={m === mode}
              className={`seg-btn ${m === mode ? 'is-active' : ''}`}
              onClick={() => setPicked(m.key)}
            >
              {m.name}
            </button>
          ))}
        </div>
      )}
      <div className="card p-[18px]">
        <div className="flex items-center gap-2 font-display text-[19.5px] leading-[1.22] text-atlas-ink">
          <span className="text-atlas-accent">{mode.icon}</span> {mode.title}
        </div>
        <p className="mt-2 mb-0 text-[13.5px] leading-relaxed text-atlas-ink-2">{mode.desc}</p>
        {mode.settings?.map((s, i) => (
          <div key={i} className="mt-3.5 pt-3.5 border-t border-atlas-border">{s}</div>
        ))}
        <Link to={mode.to} className="btn-primary btn-lg w-full justify-center min-h-[48px] mt-4">
          Начать <ArrowRight size={14} />
        </Link>
        {progress && (
          <>
            <button type="button" className="btn-ghost w-full justify-center min-h-[44px] mt-1.5" onClick={() => setRestart(false)}>
              Вернуться к незаконченному
            </button>
            <p className="m-0 mt-1 text-center text-[12.5px] text-atlas-ink-2">Он заменится после первого нового ответа.</p>
          </>
        )}
      </div>
    </section>
  );
}
