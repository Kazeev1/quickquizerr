import { useState, type ReactNode } from 'react';
import { ArrowRight, History } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { TestProgressSummary } from '../types';
import { MODE_LABEL, progressPercent, resumeUrl, timeAgo } from '../lib/testProgress';

export interface StartMode {
  key: string;
  to: string;
  title: string;
  /** Short name and count for the small tile. */
  name: string;
  note: string;
  desc: string;
  cta: string;
  icon: ReactNode;
  settings?: ReactNode;
}

/**
 * Starting a test: the chosen mode is a big card, the others are small tiles under it; a tap on a tile
 * swaps them. An unfinished attempt is one more choice and comes first.
 */
export default function StartPanel({ testId, modes, progress }: {
  testId: number;
  modes: StartMode[];
  progress: TestProgressSummary | null;
}) {
  const [picked, setPicked] = useState<string | null>(null);

  const all: StartMode[] = progress ? [{
    key: 'resume',
    to: resumeUrl(testId, progress.mode),
    title: 'Вы не закончили тест',
    name: 'Продолжить',
    note: `${progress.answered} из ${progress.total}`,
    desc: `${MODE_LABEL[progress.mode]}, отвечено ${progress.answered} из ${progress.total}, ${timeAgo(progress.updated_at)}.`,
    cta: `Продолжить с вопроса ${Math.min(progress.current + 1, progress.total)}`,
    icon: <History size={15} />,
  }, ...modes] : modes;
  const chosen = all.find((m) => m.key === picked) ?? all[0];
  const others = all.filter((m) => m !== chosen);

  return (
    <section aria-label="Начать тест">
      {/* The link covers the card, so a tap anywhere starts; the settings lie above it. */}
      <div className="start-card group">
        <div className="flex items-center gap-2 text-[15px] font-medium text-atlas-accent">
          {chosen.icon} {chosen.title}
        </div>
        <p className="mt-1.5 mb-0 text-[13px] leading-relaxed text-atlas-ink-2">{chosen.desc}</p>
        {chosen.key === 'resume' && progress && (
          <div className="mt-3 h-1.5 rounded-full bg-atlas-surface-3 overflow-hidden" aria-hidden>
            <div className="h-full rounded-full bg-atlas-accent" style={{ width: `${Math.max(progressPercent(progress), 2)}%` }} />
          </div>
        )}
        {chosen.settings && <div className="start-settings">{chosen.settings}</div>}
        <Link to={chosen.to} className="start-link">
          {chosen.cta} <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>

      {progress && chosen.key !== 'resume' && (
        <p className="mt-2 mb-0 px-1 text-[12.5px] text-atlas-ink-2">Незаконченный тест заменится после первого ответа.</p>
      )}

      {others.length > 0 && (
        <div className={`mt-2 grid gap-2 ${others.length === 3 ? 'grid-cols-3' : others.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
          {others.map((m) => (
            <button key={m.key} type="button" className="start-tile" onClick={() => setPicked(m.key)}>
              {m.icon}
              <span className="start-tile-name">{m.name}</span>
              <span className="start-tile-note">{m.note}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
