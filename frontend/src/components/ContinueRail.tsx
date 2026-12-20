import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, GraduationCap, History, PlayCircle, RotateCcw, X, Zap } from 'lucide-react';
import api from '../api/client';
import type { TestMode, TestProgressItem } from '../types';
import { MODE_LABEL, dropAttempt, progressPercent, resumeUrl, timeAgo } from '../lib/testProgress';

const MODE_ICON: Record<TestMode, JSX.Element> = {
  normal: <PlayCircle size={11} />,
  sprint: <Zap size={11} />,
  exam: <GraduationCap size={11} />,
  mistakes: <RotateCcw size={11} />,
};

const COLLAPSED = 3;

/** «Продолжить»: the user's unfinished tests, on the home page above the catalog. */
export default function ContinueRail({ userId }: { userId: number }) {
  const [items, setItems] = useState<TestProgressItem[]>([]);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.get('/tests/progress')
      .then(({ data }) => { if (!cancelled) setItems(data.progress || []); })
      .catch(() => { /* the rail just stays hidden */ });
    return () => { cancelled = true; };
  }, [userId]);

  if (items.length === 0) return null;

  const drop = (testId: number) => {
    setItems((list) => list.filter((p) => p.test_id !== testId));
    dropAttempt(userId, testId).catch(() => { /* ignore */ });
  };

  const visible = showAll ? items : items.slice(0, COLLAPSED);

  return (
    <section className="container-atlas mt-10" aria-labelledby="continue-title">
      <div className="flex items-end justify-between gap-3 mb-3.5">
        <div>
          <div className="eyebrow mb-1.5 flex items-center gap-1.5">
            <History size={12} className="text-atlas-accent" /> Продолжить
          </div>
          <h2 id="continue-title" className="text-[22px] leading-[1.2] text-atlas-ink m-0">Незаконченные тесты</h2>
        </div>
        {items.length > COLLAPSED && (
          <button className="btn-ghost btn-sm text-[12px] hidden sm:inline-flex" onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Свернуть' : `Показать все · ${items.length}`}
          </button>
        )}
      </div>

      {/* On phones every card is in one swipeable row, so all of them are shown there */}
      <div className="continue-track">
        {items.map((p, i) => (
          <div key={p.test_id} className={i >= visible.length ? 'sm:hidden' : ''}>
            <ContinueCard item={p} index={i} onDrop={() => drop(p.test_id)} />
          </div>
        ))}
      </div>
    </section>
  );
}

function ContinueCard({ item, index, onDrop }: { item: TestProgressItem; index: number; onDrop: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const pct = progressPercent(item);
  const r = 19;
  const c = 2 * Math.PI * r;
  const nextQ = Math.min(item.current + 1, item.total);

  if (confirming) {
    return (
      <div className="continue-card h-full justify-between" style={{ animationDelay: '0ms' }}>
        <div>
          <div className="text-[14px] font-medium text-atlas-ink">Сбросить прогресс?</div>
          <p className="text-[12.5px] text-atlas-ink-2 mt-1 leading-relaxed">
            Ответы в «{item.title}» будут удалены. Тест можно будет пройти заново.
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn-danger btn-sm flex-1 justify-center" onClick={onDrop}>Сбросить</button>
          <button className="btn-secondary btn-sm flex-1 justify-center" onClick={() => setConfirming(false)} autoFocus>
            Отмена
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="continue-card h-full" style={{ animationDelay: `${index * 60}ms` }}>
      <div className="flex items-center gap-2 text-[11.5px] text-atlas-ink-3 -mt-0.5">
        <span className="chip-accent whitespace-nowrap">{MODE_ICON[item.mode]} {MODE_LABEL[item.mode]}</span>
        <span className="truncate">{timeAgo(item.updated_at)}</span>
        <button
          type="button"
          className="continue-x relative z-10 ml-auto -mr-1.5 shrink-0"
          onClick={() => setConfirming(true)}
          aria-label="Сбросить прогресс"
          title="Сбросить прогресс"
        >
          <X size={14} />
        </button>
      </div>

      <div className="flex items-center gap-3.5">
        <div className="relative w-[48px] h-[48px] shrink-0" aria-hidden>
          <svg viewBox="0 0 46 46" className="continue-ring w-full h-full">
            <circle className="track" cx="23" cy="23" r={r} />
            <circle className="arc" cx="23" cy="23" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center metric text-[11.5px] font-medium text-atlas-ink">
            {pct}%
          </span>
        </div>
        <Link
          to={resumeUrl(item.test_id, item.mode)}
          className="min-w-0 flex-1 font-display text-[18px] leading-[1.25] text-atlas-ink line-clamp-2 hover:text-atlas-accent-2 transition-colors after:absolute after:inset-0 after:content-['']"
        >
          {item.title}
        </Link>
      </div>

      <div className="mt-auto flex items-center justify-between gap-3">
        <div className="text-[12.5px] text-atlas-ink-2 whitespace-nowrap">
          <span className="metric text-atlas-ink">{item.answered}</span>
          <span className="text-atlas-ink-3"> из </span>
          <span className="metric text-atlas-ink">{item.total}</span>
          <span className="text-atlas-ink-3"> · вопрос {nextQ}</span>
        </div>
        <span className="continue-cta" aria-hidden>
          Продолжить <ArrowRight size={14} />
        </span>
      </div>
    </div>
  );
}
