import { useEffect, useRef, useState } from 'react';
import { ChevronUp, ChevronDown, ChevronLeft, ChevronRight, Play, Pause, RotateCcw } from 'lucide-react';

// A small snake game shown while a long request (file comparison) is running.
// Plain canvas, no libraries. Keyboard (arrows / WASD, space = pause) on
// desktop, swipes on the board or the d-pad on touch screens. The parent
// simply unmounts it when the wait is over.

const N = 15; // board is N×N cells
const BEST_KEY = 'waitGameBest';

type Dir = 'up' | 'down' | 'left' | 'right';
type Cell = { x: number; y: number };
type State = 'idle' | 'running' | 'paused' | 'over';

const DELTA: Record<Dir, Cell> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};
const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };

const KEYS: Record<string, Dir> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  w: 'up', s: 'down', a: 'left', d: 'right',
  ц: 'up', ы: 'down', ф: 'left', в: 'right',
};

function readBest() {
  const v = Number(localStorage.getItem(BEST_KEY));
  return Number.isFinite(v) ? v : 0;
}

function freeCell(snake: Cell[]): Cell {
  while (true) {
    const c = { x: Math.floor(Math.random() * N), y: Math.floor(Math.random() * N) };
    if (!snake.some((s) => s.x === c.x && s.y === c.y)) return c;
  }
}

function initialSnake(): Cell[] {
  const m = Math.floor(N / 2);
  return [{ x: m, y: m }, { x: m - 1, y: m }, { x: m - 2, y: m }];
}

export default function WaitGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(readBest);

  // Mutable game data lives in a ref so the tick loop doesn't re-render.
  const g = useRef({
    snake: initialSnake(),
    dir: 'right' as Dir,
    queue: [] as Dir[],
    food: { x: 11, y: 7 } as Cell,
    score: 0,
  });
  const stateRef = useRef<State>('idle');
  stateRef.current = state;

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const css = getComputedStyle(document.documentElement);
    const v = (name: string) => css.getPropertyValue(name).trim();

    const size = canvas.clientWidth;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(size * dpr)) {
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cell = size / N;

    ctx.fillStyle = v('--surface-2');
    ctx.fillRect(0, 0, size, size);
    // checkerboard, very light
    ctx.fillStyle = v('--surface-3');
    for (let y = 0; y < N; y++)
      for (let x = (y % 2); x < N; x += 2) ctx.fillRect(x * cell, y * cell, cell, cell);

    const round = (c: Cell, inset: number, r: number) => {
      ctx.beginPath();
      ctx.roundRect(c.x * cell + inset, c.y * cell + inset, cell - inset * 2, cell - inset * 2, r);
      ctx.fill();
    };

    const { snake, food } = g.current;
    ctx.fillStyle = v('--danger');
    round(food, cell * 0.18, cell * 0.4);

    snake.forEach((s, i) => {
      ctx.fillStyle = i === 0 ? v('--accent-2') : v('--accent');
      round(s, cell * 0.06, cell * 0.28);
    });

    // eyes on the head
    const h = snake[0];
    const d = DELTA[g.current.dir];
    const cx = h.x * cell + cell / 2, cy = h.y * cell + cell / 2;
    const px = -d.y, py = d.x; // perpendicular
    ctx.fillStyle = v('--accent-ink');
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(cx + d.x * cell * 0.18 + px * side * cell * 0.2, cy + d.y * cell * 0.18 + py * side * cell * 0.2, cell * 0.09, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const reset = () => {
    const snake = initialSnake();
    g.current = { snake, dir: 'right', queue: [], food: freeCell(snake), score: 0 };
    setScore(0);
  };

  const start = () => {
    if (stateRef.current === 'over' || stateRef.current === 'idle') reset();
    setState('running');
    wrapRef.current?.focus({ preventScroll: true });
  };

  const turn = (dir: Dir) => {
    if (stateRef.current === 'idle' || stateRef.current === 'over') start();
    else if (stateRef.current === 'paused') setState('running');
    const q = g.current.queue;
    const last = q.length ? q[q.length - 1] : g.current.dir;
    if (dir !== last && dir !== OPPOSITE[last] && q.length < 3) q.push(dir);
  };

  // Game loop: speeds up a little as the snake grows.
  useEffect(() => {
    if (state !== 'running') return;
    const delay = Math.max(70, 150 - g.current.score * 4);
    const id = window.setTimeout(function step() {
      const s = g.current;
      if (s.queue.length) s.dir = s.queue.shift()!;
      const d = DELTA[s.dir];
      const head = { x: (s.snake[0].x + d.x + N) % N, y: (s.snake[0].y + d.y + N) % N };
      const eats = head.x === s.food.x && head.y === s.food.y;
      const body = eats ? s.snake : s.snake.slice(0, -1);
      if (body.some((c) => c.x === head.x && c.y === head.y)) {
        setState('over');
        if (s.score > readBest()) {
          localStorage.setItem(BEST_KEY, String(s.score));
          setBest(s.score);
        }
        draw();
        return;
      }
      s.snake = [head, ...body];
      if (eats) {
        s.score += 1;
        s.food = freeCell(s.snake);
        setScore(s.score); // re-runs the effect with a new speed
      }
      draw();
      if (!eats) timer = window.setTimeout(step, delay);
    }, delay);
    let timer = id;
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, score]);

  // Keyboard: only while the board has focus or a game is on, so arrows still
  // scroll the page otherwise.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const focused = wrapRef.current?.contains(document.activeElement);
      const playing = stateRef.current === 'running';
      if (!focused && !playing) return;
      const dir = KEYS[e.key] ?? KEYS[e.key.toLowerCase()];
      if (dir) {
        e.preventDefault();
        turn(dir);
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (stateRef.current === 'running') setState('paused');
        else start();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Redraw on resize and on theme switch (class change on <html>).
  useEffect(() => {
    draw();
    const ro = new ResizeObserver(() => draw());
    if (canvasRef.current) ro.observe(canvasRef.current);
    const mo = new MutationObserver(() => draw());
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => { ro.disconnect(); mo.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swipes on the board.
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const s = touch.current;
    if (!s) return;
    const t = e.touches[0];
    const dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
    turn(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
    touch.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = () => { touch.current = null; };

  // Pause when the tab is hidden.
  useEffect(() => {
    const onVis = () => { if (document.hidden && stateRef.current === 'running') setState('paused'); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const overlay =
    state === 'idle' ? { title: 'Змейка, пока ИИ думает', hint: 'Нажмите, чтобы начать' }
    : state === 'paused' ? { title: 'Пауза', hint: 'Нажмите, чтобы продолжить' }
    : state === 'over' ? { title: `Счёт: ${score}`, hint: 'Нажмите, чтобы сыграть ещё' }
    : null;

  const padBtn = 'flex items-center justify-center w-14 h-12 rounded-xl bg-atlas-surface border border-atlas-border text-atlas-ink active:bg-atlas-surface-3 select-none';

  return (
    <div className="card p-4 mb-6">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-3">
        <div>
          <p className="text-sm font-semibold text-atlas-ink">Пока ждёте — сыграйте</p>
          <p className="text-xs text-atlas-ink-2 hidden sm:block">Стрелки или WASD, пробел — пауза</p>
          <p className="text-xs text-atlas-ink-2 sm:hidden">Свайп по полю или кнопки ниже</p>
        </div>
        <div className="flex items-center gap-3 text-sm tabular-nums shrink-0">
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
        aria-label="Мини-игра змейка"
        className="relative mx-auto w-full max-w-[340px] aspect-square rounded-lg overflow-hidden border border-atlas-border outline-none focus-visible:ring-2 focus-visible:ring-atlas-accent-line"
        style={{ touchAction: 'none' }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onClick={() => { if (state !== 'running') start(); }}
      >
        <canvas ref={canvasRef} className="block w-full h-full" />
        {overlay && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 cursor-pointer text-center px-4"
            style={{ background: 'color-mix(in srgb, var(--surface) 92%, transparent)' }}
          >
            <p className="text-base font-semibold text-atlas-ink">{overlay.title}</p>
            <span className="inline-flex items-center gap-1.5 text-sm text-atlas-ink-2">
              {state === 'over' ? <RotateCcw size={14} /> : <Play size={14} />} {overlay.hint}
            </span>
          </div>
        )}
      </div>

      {/* D-pad for phones */}
      <div className="sm:hidden mt-3 grid grid-cols-3 gap-2 w-fit mx-auto">
        <span />
        <button type="button" className={padBtn} onPointerDown={(e) => { e.preventDefault(); turn('up'); }} aria-label="Вверх"><ChevronUp size={22} /></button>
        <span />
        <button type="button" className={padBtn} onPointerDown={(e) => { e.preventDefault(); turn('left'); }} aria-label="Влево"><ChevronLeft size={22} /></button>
        <button type="button" className={padBtn} onPointerDown={(e) => { e.preventDefault(); turn('down'); }} aria-label="Вниз"><ChevronDown size={22} /></button>
        <button type="button" className={padBtn} onPointerDown={(e) => { e.preventDefault(); turn('right'); }} aria-label="Вправо"><ChevronRight size={22} /></button>
      </div>
    </div>
  );
}
