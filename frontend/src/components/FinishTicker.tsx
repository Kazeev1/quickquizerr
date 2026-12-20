import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/client';

export interface FinishItem {
  id: number;
  username: string;
  test_id: number;
  title: string;
  pct: number;
  mode: string;
  finished_at: string;
}

/** Fire after saving a result so the ticker shows it right away. */
export const FEED_REFRESH_EVENT = 'atlas:feed-refresh';

const POLL_MS = 60 * 1000;
const SPEED_PX_S = 45;
const FRESH_MS = 2 * 60 * 1000;

const MODE_LABEL: Record<string, string> = {
  sprint: 'быстрый',
  exam: 'экзамен',
  mistakes: 'ошибки',
};

function ago(iso: string, now: number) {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'только что';
  if (min < 60) return `${min} мин назад`;
  return `${Math.floor(min / 60)} ч назад`;
}

function pctTone(pct: number) {
  if (pct >= 80) return 'text-atlas-success';
  if (pct >= 50) return 'text-atlas-accent';
  return 'text-atlas-danger';
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

export default function FinishTicker() {
  const [items, setItems] = useState<FinishItem[]>([]);
  const [paused, setPaused] = useState(false);
  const [now, setNow] = useState(Date.now());
  const reduced = useReducedMotion();
  const sig = useRef('');

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<{ items: FinishItem[] }>('/feed/finished');
      const next = data.items || [];
      const nextSig = next.map((i) => i.id).join(',');
      setNow(Date.now());
      if (nextSig === sig.current) return; // nothing new: keep the strip running smoothly
      sig.current = nextSig;
      setItems(next);
    } catch { /* the ticker is decoration: stay quiet on errors */ }
  }, []);

  useEffect(() => {
    load();
    const tick = () => { if (document.visibilityState === 'visible') load(); };
    const id = window.setInterval(tick, POLL_MS);
    const onRefresh = () => window.setTimeout(load, 300);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener(FEED_REFRESH_EVENT, onRefresh);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener(FEED_REFRESH_EVENT, onRefresh);
    };
  }, [load]);

  if (items.length === 0) return null;

  return (
    <div className="finish-ticker border-b border-atlas-border" role="region" aria-label="Только что завершили тесты">
      <div className="container-atlas flex items-center h-9 sm:h-10 gap-3">
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          className="finish-ticker-label shrink-0"
          aria-pressed={paused}
          title={paused ? 'Продолжить' : 'Пауза'}
        >
          <span className={`finish-ticker-dot ${paused ? 'is-paused' : ''}`} />
          <span className="hidden sm:inline">Только что</span>
        </button>
        <Marquee items={items} now={now} paused={paused} reduced={reduced} />
      </div>
    </div>
  );
}

function Marquee({ items, now, paused, reduced }: { items: FinishItem[]; now: number; paused: boolean; reduced: boolean }) {
  const viewport = useRef<HTMLDivElement>(null);
  const unit = useRef<HTMLDivElement>(null);
  const [repeat, setRepeat] = useState(1);
  const [duration, setDuration] = useState(30);

  // One "unit" must be at least as wide as the strip, so the loop never shows a gap
  useLayoutEffect(() => {
    if (reduced) return;
    const measure = () => {
      const vw = viewport.current?.clientWidth || 0;
      const uw = unit.current?.scrollWidth || 0;
      if (!vw || !uw) return;
      const single = uw / repeat;
      const need = Math.max(1, Math.ceil(vw / single));
      if (need !== repeat) setRepeat(need);
      setDuration(Math.max(12, (single * need) / SPEED_PX_S));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (viewport.current) ro.observe(viewport.current);
    return () => ro.disconnect();
  }, [items, repeat, reduced]);

  const row = (copy: number) =>
    items.map((it) => (
      <TickerItem key={`${copy}-${it.id}`} item={it} now={now} hidden={copy > 0} />
    ));

  if (reduced) {
    return (
      <div className="finish-ticker-viewport is-static" ref={viewport}>
        <div className="finish-ticker-track">{row(0)}</div>
      </div>
    );
  }

  const unitRow = Array.from({ length: repeat }, (_, r) => row(r));
  return (
    <div className="finish-ticker-viewport" ref={viewport}>
      <div
        key={items.map((i) => i.id).join(',')}
        className={`finish-ticker-track is-moving ${paused ? 'is-paused' : ''}`}
        style={{ animationDuration: `${duration}s` }}
      >
        <div className="finish-ticker-unit" ref={unit}>{unitRow}</div>
        <div className="finish-ticker-unit" aria-hidden="true">
          {Array.from({ length: repeat }, (_, r) => row(r + repeat))}
        </div>
      </div>
    </div>
  );
}

function TickerItem({ item, now, hidden }: { item: FinishItem; now: number; hidden: boolean }) {
  const fresh = now - new Date(item.finished_at).getTime() < FRESH_MS;
  const mode = MODE_LABEL[item.mode];
  return (
    <Link
      to={`/tests/${item.test_id}`}
      className={`finish-ticker-item ${fresh ? 'is-fresh' : ''}`}
      tabIndex={hidden ? -1 : undefined}
      aria-hidden={hidden || undefined}
    >
      <span className="font-medium text-atlas-ink">{item.username}</span>
      <span className="text-atlas-ink-3">завершил</span>
      <span className="text-atlas-ink-2 max-w-[220px] sm:max-w-[320px] truncate">«{item.title}»</span>
      {mode && <span className="finish-ticker-mode">{mode}</span>}
      <span className={`font-mono font-semibold ${pctTone(item.pct)}`}>{item.pct}%</span>
      <span className="font-mono text-[11px] text-atlas-ink-3">{ago(item.finished_at, now)}</span>
    </Link>
  );
}
