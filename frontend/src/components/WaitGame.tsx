import { useEffect, useRef, useState } from 'react';
import { Heart, Play, Pause, RotateCcw } from 'lucide-react';

// «Лови яблоки»: a small canvas game shown while a long request (file
// comparison) is running. Catch the apples, dodge the dark bombs. Keyboard
// (← → / A D, space = pause) on desktop, drag a finger across the board on
// touch screens. No libraries; the parent unmounts it when the wait is over.

const W = 300; // logical board size, scaled to the canvas
const H = 400;
const BASKET_W = 64;
const BASKET_H = 16;
const BASKET_Y = H - 34;
const LIVES = 3;
const BEST_KEY = 'waitGameApplesBest';

type State = 'idle' | 'running' | 'paused' | 'over';
type Item = { x: number; y: number; vy: number; bad: boolean; r: number };

function readBest() {
  const v = Number(localStorage.getItem(BEST_KEY));
  return Number.isFinite(v) ? v : 0;
}

export default function WaitGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>('idle');
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(LIVES);
  const [best, setBest] = useState(readBest);

  const stateRef = useRef<State>('idle');
  stateRef.current = state;
  const g = useRef({
    x: W / 2, // basket centre
    items: [] as Item[],
    score: 0,
    lives: LIVES,
    spawnIn: 0.4,
    elapsed: 0,
    left: false,
    right: false,
    flash: 0, // seconds of "hit" feedback left
  });

  const draw = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => css.getPropertyValue(n).trim();

    const cssW = canvas.clientWidth;
    const dpr = window.devicePixelRatio || 1;
    const px = Math.round(cssW * dpr);
    if (canvas.width !== px) {
      canvas.width = px;
      canvas.height = Math.round(px * (H / W));
    }
    const k = canvas.width / W;
    ctx.setTransform(k, 0, 0, k, 0, 0);

    ctx.fillStyle = v('--surface-2');
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = v('--surface-3'); // ground
    ctx.fillRect(0, H - 14, W, 14);

    for (const it of g.current.items) {
      if (it.bad) {
        ctx.fillStyle = v('--ink');
        ctx.beginPath();
        ctx.arc(it.x, it.y, it.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = v('--surface');
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        const d = it.r * 0.4;
        ctx.beginPath();
        ctx.moveTo(it.x - d, it.y - d); ctx.lineTo(it.x + d, it.y + d);
        ctx.moveTo(it.x + d, it.y - d); ctx.lineTo(it.x - d, it.y + d);
        ctx.stroke();
      } else {
        ctx.fillStyle = v('--danger');
        ctx.beginPath();
        ctx.arc(it.x, it.y, it.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = v('--accent-2'); // stem
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(it.x, it.y - it.r + 2);
        ctx.lineTo(it.x + 2, it.y - it.r - 5);
        ctx.stroke();
        ctx.fillStyle = v('--success'); // leaf
        ctx.beginPath();
        ctx.ellipse(it.x + 7, it.y - it.r - 3, 6, 3, -0.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const { x, flash } = g.current;
    ctx.fillStyle = flash > 0 ? v('--danger') : v('--accent');
    ctx.beginPath();
    ctx.roundRect(x - BASKET_W / 2, BASKET_Y, BASKET_W, BASKET_H, [2, 2, 10, 10]);
    ctx.fill();
    ctx.fillStyle = flash > 0 ? v('--danger') : v('--accent-2');
    ctx.fillRect(x - BASKET_W / 2 - 3, BASKET_Y - 3, BASKET_W + 6, 4);
  };

  const reset = () => {
    g.current = { ...g.current, x: W / 2, items: [], score: 0, lives: LIVES, spawnIn: 0.4, elapsed: 0, flash: 0 };
    setScore(0);
    setLives(LIVES);
  };

  const start = () => {
    if (stateRef.current !== 'paused') reset();
    setState('running');
    wrapRef.current?.focus({ preventScroll: true });
  };

  const endGame = () => {
    setState('over');
    const s = g.current.score;
    if (s > readBest()) {
      localStorage.setItem(BEST_KEY, String(s));
      setBest(s);
    }
  };

  // requestAnimationFrame loop, time-based so speed is the same on 60/120 Hz.
  useEffect(() => {
    if (state !== 'running') { draw(); return; }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = g.current;
      s.elapsed += dt;

      const dir = (s.right ? 1 : 0) - (s.left ? 1 : 0);
      s.x = Math.max(BASKET_W / 2, Math.min(W - BASKET_W / 2, s.x + dir * 260 * dt));
      s.flash = Math.max(0, s.flash - dt);

      s.spawnIn -= dt;
      if (s.spawnIn <= 0) {
        const hard = Math.min(1, s.elapsed / 60); // harder over the first minute
        s.items.push({
          x: 18 + Math.random() * (W - 36),
          y: -16,
          vy: 120 + hard * 110 + Math.random() * 40,
          bad: Math.random() < 0.22 + hard * 0.12,
          r: 13,
        });
        s.spawnIn = 0.85 - hard * 0.4 + Math.random() * 0.25;
      }

      let over = false;
      const loseLife = () => {
        s.lives -= 1;
        s.flash = 0.3;
        setLives(s.lives);
        if (s.lives <= 0) over = true;
      };
      const kept: Item[] = [];
      for (const it of s.items) {
        it.y += it.vy * dt;
        const caught =
          it.y + it.r >= BASKET_Y && it.y - it.r <= BASKET_Y + BASKET_H &&
          Math.abs(it.x - s.x) <= BASKET_W / 2 + it.r * 0.5;
        if (caught) {
          if (it.bad) loseLife();
          else { s.score += 1; setScore(s.score); }
          continue;
        }
        if (it.y - it.r > H) {
          if (!it.bad) loseLife(); // a missed apple costs a life
          continue;
        }
        kept.push(it);
      }
      s.items = kept;
      draw();
      if (over) { endGame(); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Keyboard: only while the board has focus or a game is on, so arrows still
  // scroll the page otherwise.
  useEffect(() => {
    const keyDir = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a' || k === 'ф') return 'left';
      if (k === 'arrowright' || k === 'd' || k === 'в') return 'right';
      return null;
    };
    const relevant = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return false;
      return !!wrapRef.current?.contains(document.activeElement) || stateRef.current === 'running';
    };
    const down = (e: KeyboardEvent) => {
      if (!relevant(e)) return;
      const d = keyDir(e);
      if (d) {
        e.preventDefault();
        if (stateRef.current !== 'running') start();
        g.current[d] = true;
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (stateRef.current === 'running') setState('paused');
        else start();
      }
    };
    const up = (e: KeyboardEvent) => {
      const d = keyDir(e);
      if (d) g.current[d] = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Redraw on resize and theme switch (class change on <html>); pause when the tab is hidden.
  useEffect(() => {
    draw();
    const ro = new ResizeObserver(() => draw());
    if (canvasRef.current) ro.observe(canvasRef.current);
    const mo = new MutationObserver(() => draw());
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    const onVis = () => { if (document.hidden && stateRef.current === 'running') setState('paused'); };
    document.addEventListener('visibilitychange', onVis);
    return () => { ro.disconnect(); mo.disconnect(); document.removeEventListener('visibilitychange', onVis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Touch / mouse drag: the basket follows the finger.
  const moveTo = (clientX: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = ((clientX - rect.left) / rect.width) * W;
    g.current.x = Math.max(BASKET_W / 2, Math.min(W - BASKET_W / 2, x));
  };
  const dragging = useRef(false);
  const onPointerDown = (e: React.PointerEvent) => {
    if (stateRef.current !== 'running') return;
    dragging.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    moveTo(e.clientX);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (dragging.current) moveTo(e.clientX);
  };
  const onPointerUp = () => { dragging.current = false; };

  const overlay =
    state === 'idle' ? { title: 'Лови яблоки, пока ИИ думает', hint: 'Нажмите, чтобы начать' }
    : state === 'paused' ? { title: 'Пауза', hint: 'Нажмите, чтобы продолжить' }
    : state === 'over' ? { title: `Поймано: ${score}`, hint: 'Нажмите, чтобы сыграть ещё' }
    : null;

  return (
    <div className="card p-4 mb-6">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-3">
        <div>
          <p className="text-sm font-semibold text-atlas-ink">Пока ждёте — сыграйте</p>
          <p className="text-xs text-atlas-ink-2 hidden sm:block">Ловите яблоки, обходите тёмные шары. ← → или A D, пробел — пауза</p>
          <p className="text-xs text-atlas-ink-2 sm:hidden">Ведите пальцем по полю: ловим яблоки, обходим тёмные шары</p>
        </div>
        <div className="flex items-center gap-3 text-sm tabular-nums shrink-0">
          <span className="flex items-center gap-0.5 text-atlas-danger" aria-label={`Жизней: ${lives}`}>
            {Array.from({ length: LIVES }, (_, i) => (
              <Heart key={i} size={15} fill={i < lives ? 'currentColor' : 'none'} />
            ))}
          </span>
          <span className="text-atlas-ink-2">Счёт <b className="text-atlas-ink">{score}</b></span>
          <span className="text-atlas-ink-2">Рекорд <b className="text-atlas-ink">{Math.max(best, score)}</b></span>
          {state === 'running' || state === 'paused' ? (
            <button
              type="button"
              onClick={() => setState(state === 'running' ? 'paused' : 'running')}
              className="btn-ghost !p-1.5"
              aria-label={state === 'running' ? 'Пауза' : 'Продолжить'}
            >
              {state === 'running' ? <Pause size={16} /> : <Play size={16} />}
            </button>
          ) : null}
        </div>
      </div>

      <div
        ref={wrapRef}
        tabIndex={0}
        role="application"
        aria-label="Мини-игра: лови яблоки"
        className="relative mx-auto w-full max-w-[320px] rounded-lg overflow-hidden border border-atlas-border outline-none focus-visible:ring-2 focus-visible:ring-atlas-accent-line"
        style={{ touchAction: 'none', aspectRatio: `${W} / ${H}` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClick={() => { if (state !== 'running') start(); }}
      >
        <canvas ref={canvasRef} className="block w-full h-full" />
        {overlay && (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 cursor-pointer text-center px-4"
            style={{ background: 'color-mix(in srgb, var(--surface) 92%, transparent)' }}
          >
            <p className="text-base font-semibold text-atlas-ink">{overlay.title}</p>
            <span className="inline-flex items-center gap-1.5 text-sm text-atlas-ink-2">
              {state === 'over' ? <RotateCcw size={14} /> : <Play size={14} />} {overlay.hint}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
