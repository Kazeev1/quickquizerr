import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Loader2, X, FileText, AlertTriangle, WifiOff, ArrowRight, ClipboardCheck } from 'lucide-react';
import type { AnswerMarker, DocMode, UploadJob, UploadJobFile } from '../types';

/* ── Shared helpers ─────────────────────────────────────── */

const MARKER_LABELS: Record<AnswerMarker, string> = {
  plus: 'знаком «+»',
  asterisk: 'звёздочкой «*»',
  check: 'галочкой «✓»',
  bold: 'жирным шрифтом',
  underline: 'подчёркиванием',
  highlight: 'выделением цветом',
  letter: 'буквой после вопроса',
  key: 'ключом ответов',
  written: 'текстом после вопроса',
  other: 'особым образом',
};

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
const qWord = (n: number) => plural(n, 'вопрос', 'вопроса', 'вопросов');

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Counts smoothly from the previous value to the new one. */
function AnimatedNumber({ value, duration = 700 }: { value: number; duration?: number }) {
  const [shown, setShown] = useState(value);
  const fromRef = useRef(value);
  const [bump, setBump] = useState(0);

  useEffect(() => {
    const from = fromRef.current;
    if (from === value) return;
    fromRef.current = value;
    setBump((b) => b + 1);
    if (prefersReducedMotion()) { setShown(value); return; }
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(from + (value - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  return <span key={bump} className={bump ? 'up-bump' : ''}>{shown}</span>;
}

/* ── Stage model ────────────────────────────────────────── */

export type ClientPhase = 'uploading' | 'reading' | 'job';

const STAGES = [
  { key: 'upload', label: 'Загрузка файлов' },
  { key: 'read', label: 'Чтение файлов' },
  { key: 'extract', label: 'Поиск вопросов' },
  { key: 'dedupe', label: 'Удаление дублей' },
  { key: 'answers', label: 'Поиск ответов' },
  { key: 'save', label: 'Сохранение' },
] as const;

function stageIndex(phase: ClientPhase, job: UploadJob | null) {
  if (phase === 'uploading') return 0;
  if (phase === 'reading' || !job) return 1;
  return { extract: 2, dedupe: 3, preview: 4, answers: 4, save: 5, done: 6 }[job.stage];
}

/** Statuses of a file whose questions are not found yet. */
const WAITING: UploadJobFile['status'][] = ['queued', 'pictures', 'extracting'];

function overallPercent(phase: ClientPhase, uploadPct: number, job: UploadJob | null) {
  if (phase === 'uploading') return Math.round(uploadPct * 8);
  if (phase === 'reading' || !job) return 10;
  if (job.stage === 'extract') {
    const total = job.files.length || 1;
    const processed = job.files.filter((f) => !WAITING.includes(f.status)).length;
    const inFlight = job.files.reduce((sum, f) => {
      if (f.status === 'pictures') return sum + (f.pictures ? (0.5 * f.pictures.done) / f.pictures.total : 0);
      return sum + (f.status === 'extracting' ? (f.pictures ? 0.6 : 0.35) : 0);
    }, 0);
    return Math.round(12 + 48 * ((processed + inFlight) / total));
  }
  if (job.stage === 'dedupe' || job.stage === 'preview') return 63;
  if (job.stage === 'answers') {
    const { answers_done, answers_total } = job.counters;
    return Math.round(66 + 28 * (answers_total ? answers_done / answers_total : 1));
  }
  if (job.stage === 'save') return 96;
  return 100;
}

/* ── Pieces ─────────────────────────────────────────────── */

function ScannerHero({ fileCount }: { fileCount: number }) {
  const cards = Math.max(1, Math.min(3, fileCount));
  return (
    <div className="relative w-36 h-36 mx-auto mb-5" aria-hidden>
      <div className="absolute inset-0 rounded-full bg-atlas-accent-soft blur-2xl opacity-80" />
      {/* orbiting sparks */}
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="up-orbit absolute top-1/2 left-1/2 -ml-1 -mt-1 w-2 h-2 rounded-full bg-atlas-accent"
          style={{ ['--orbit' as string]: `${58 + i * 6}px`, animationDelay: `${-i * 2}s`, opacity: 0.5 + i * 0.2 } as React.CSSProperties}
        />
      ))}
      {/* fanned document cards */}
      {Array.from({ length: cards }).map((_, i) => {
        const rot = (i - (cards - 1) / 2) * 9;
        return (
          <div
            key={i}
            className="up-float absolute left-1/2 top-1/2 w-[70px] h-[90px] -ml-[35px] -mt-[45px] rounded-lg bg-atlas-surface border border-atlas-border-strong shadow-lg overflow-hidden"
            style={{ ['--r' as string]: `${rot}deg`, animationDelay: `${i * 0.25}s`, zIndex: i } as React.CSSProperties}
          >
            <div className="p-2.5 space-y-1.5">
              <div className="h-1.5 w-3/4 rounded bg-atlas-surface-3" />
              <div className="h-1.5 w-full rounded bg-atlas-surface-3" />
              <div className="h-1.5 w-5/6 rounded bg-atlas-surface-3" />
              <div className="h-1.5 w-2/3 rounded bg-atlas-accent-soft" />
              <div className="h-1.5 w-full rounded bg-atlas-surface-3" />
              <div className="h-1.5 w-1/2 rounded bg-atlas-surface-3" />
            </div>
            {i === cards - 1 && <div className="up-scanline" />}
          </div>
        );
      })}
    </div>
  );
}

function ProgressBar({ percent }: { percent: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between mb-1.5">
        <span className="eyebrow">Прогресс</span>
        <span className="metric text-sm text-atlas-ink"><AnimatedNumber value={percent} duration={500} />%</span>
      </div>
      <div className="relative h-2.5 rounded-full bg-atlas-surface-3 overflow-hidden">
        <div
          className="absolute inset-y-0 left-0 rounded-full overflow-hidden transition-[width] duration-700 ease-out"
          style={{ width: `${Math.max(3, percent)}%`, background: 'linear-gradient(90deg, var(--accent-2), var(--accent))' }}
        >
          {percent < 100 && <div className="up-sheen" />}
        </div>
      </div>
    </div>
  );
}

function Timeline({ current, details }: { current: number; details: Record<number, string | undefined> }) {
  return (
    <ol className="relative">
      {STAGES.map((s, i) => {
        const done = i < current;
        const active = i === current;
        const last = i === STAGES.length - 1;
        return (
          <li key={s.key} className="relative flex gap-3 pb-4 last:pb-0">
            {!last && (
              <span className="absolute left-[13px] top-7 bottom-0 w-0.5 bg-atlas-border overflow-hidden rounded">
                <span
                  className="absolute inset-0 bg-atlas-success origin-top transition-transform duration-500 ease-out"
                  style={{ transform: `scaleY(${done ? 1 : 0})` }}
                />
              </span>
            )}
            <span
              className={`relative z-[1] w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors duration-300 ${
                done ? 'bg-atlas-success text-white' : active ? 'bg-atlas-accent text-atlas-accent-ink up-ring' : 'bg-atlas-surface-2 border border-atlas-border'
              }`}
            >
              {done ? (
                <Check size={15} strokeWidth={3} className="up-pop" key={`d${i}`} />
              ) : active ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <span className="w-1.5 h-1.5 rounded-full bg-atlas-border-strong" />
              )}
            </span>
            <div className="min-w-0 pt-1">
              <p className={`text-sm font-medium transition-colors duration-300 ${done ? 'text-atlas-ink-2' : active ? 'text-atlas-ink' : 'text-atlas-muted'}`}>
                {s.label}
              </p>
              {active && details[i] && (
                <p key={details[i]} className="up-fade-in text-xs text-atlas-ink-3 mt-0.5 metric">{details[i]}</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function CounterTile({ label, value, tone = 'ink' }: { label: string; value: number; tone?: 'ink' | 'success' | 'info' | 'accent' }) {
  const color = { ink: 'text-atlas-ink', success: 'text-atlas-success', info: 'text-atlas-info', accent: 'text-atlas-accent' }[tone];
  return (
    <div className="rounded-lg bg-atlas-surface-2 border border-atlas-border px-3 py-2.5">
      <div className={`metric text-xl leading-none ${color}`}><AnimatedNumber value={value} /></div>
      <div className="text-[11px] text-atlas-ink-3 mt-1.5 leading-tight">{label}</div>
    </div>
  );
}

/** One file row: during processing shows live status; when done, where the answers came from. */
export interface DisplayFile {
  name: string;
  size: number;
  doc_mode: DocMode;
  status: 'waiting' | 'uploading' | 'reading' | UploadJobFile['status'];
  error?: string | null;
  questions?: number;
  duplicates?: number;
  pictures?: UploadJobFile['pictures'];
  warnings?: string[];
  format?: UploadJobFile['format'];
  answers?: UploadJobFile['answers'];
}

function formatLine(f: DisplayFile) {
  if (f.doc_mode === 'without_answers') return 'режим «Только вопросы»';
  if (!f.format || !f.format.marker) return 'ответов в файле нет';
  const base = `ответы отмечены ${MARKER_LABELS[f.format.marker]}`;
  return f.format.other > 0 ? `${base}, ещё ${f.format.other} — по-другому` : base;
}

function FileStatus({ f }: { f: DisplayFile }) {
  switch (f.status) {
    case 'waiting': return <span className="text-atlas-muted">ждёт</span>;
    case 'uploading': return <span className="text-atlas-ink-3">загружается…</span>;
    case 'reading': return <span className="text-atlas-ink-3">читаю текст…</span>;
    case 'queued': return <span className="text-atlas-muted">в очереди</span>;
    case 'pictures':
      return (
        <span className="text-atlas-accent">
          читаю картинки и формулы{f.pictures && <>: <span className="metric">{f.pictures.done}</span> из <span className="metric">{f.pictures.total}</span></>}
        </span>
      );
    case 'extracting': return <span className="text-atlas-accent">ищу вопросы<span className="up-dots"><span>.</span><span>.</span><span>.</span></span></span>;
    case 'extracted':
      return <span className="text-atlas-ink-2"><b className="metric font-medium">{f.questions}</b> {qWord(f.questions || 0)}</span>;
    case 'done':
      return (
        <span className="text-atlas-ink-2">
          <b className="metric font-medium">{f.questions}</b> {qWord(f.questions || 0)} · {formatLine(f)}
        </span>
      );
    case 'error': return <span className="text-atlas-danger">{f.error}</span>;
  }
}

function FileIcon({ f }: { f: DisplayFile }) {
  if (f.status === 'error')
    return <span className="w-8 h-8 rounded-lg bg-atlas-danger-soft text-atlas-danger flex items-center justify-center shrink-0 up-pop"><X size={16} /></span>;
  if (f.status === 'done' || f.status === 'extracted')
    return <span className="w-8 h-8 rounded-lg bg-atlas-success-soft text-atlas-success flex items-center justify-center shrink-0 up-pop" key="ok"><Check size={16} strokeWidth={2.5} /></span>;
  const busy = f.status === 'extracting' || f.status === 'pictures' || f.status === 'reading' || f.status === 'uploading';
  return (
    <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${busy ? 'bg-atlas-accent-soft text-atlas-accent' : 'bg-atlas-surface-2 text-atlas-muted'}`}>
      {busy ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />}
    </span>
  );
}

function FileRow({ f, index }: { f: DisplayFile; index: number }) {
  const busy = f.status === 'extracting' || f.status === 'pictures' || f.status === 'reading' || f.status === 'uploading';
  return (
    <li
      className={`up-row-in relative flex items-center gap-3 px-3 py-2.5 rounded-lg border overflow-hidden transition-colors duration-300 ${
        f.status === 'error' ? 'border-atlas-danger-soft bg-atlas-danger-soft up-shake' : busy ? 'border-atlas-accent-line bg-atlas-accent-soft' : 'border-atlas-border bg-atlas-surface'
      }`}
      style={{ animationDelay: `${index * 70}ms` }}
    >
      <FileIcon f={f} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-atlas-ink truncate">{f.name}</p>
        <p key={f.status} className="up-fade-in text-xs mt-0.5"><FileStatus f={f} /></p>
      </div>
      {busy && (
        <span className="absolute left-0 right-0 bottom-0 h-0.5 overflow-hidden bg-atlas-accent-line">
          <span className="up-sheen" style={{ background: 'linear-gradient(90deg, transparent, var(--accent), transparent)' }} />
        </span>
      )}
    </li>
  );
}

/* ── Processing screen ─────────────────────────────────── */

export function UploadProcessing({
  title, phase, uploadPct, job, files, connectionLost, append = false,
}: {
  title: string;
  /** Adding files to an existing test instead of creating one */
  append?: boolean;
  phase: ClientPhase;
  uploadPct: number;
  job: UploadJob | null;
  files: DisplayFile[];
  connectionLost: boolean;
}) {
  const current = stageIndex(phase, job);
  const percent = overallPercent(phase, uploadPct, job);
  const doneFiles = job ? job.files.filter((f) => !WAITING.includes(f.status)).length : 0;
  const details: Record<number, string | undefined> = {
    0: `${Math.round(uploadPct * 100)}%`,
    1: `${files.length} ${plural(files.length, 'файл', 'файла', 'файлов')}`,
    2: job ? `${doneFiles} из ${job.files.length} ${plural(job.files.length, 'файла', 'файлов', 'файлов')}` : undefined,
    3: append ? 'сравниваю с вопросами теста' : 'сравниваю вопросы между файлами',
    4: job && job.counters.answers_total > 0 ? `${job.counters.answers_done} из ${job.counters.answers_total}` : undefined,
  };
  const message =
    phase === 'uploading' ? 'Отправляю файлы на сервер…'
    : phase === 'reading' ? 'Достаю текст из файлов…'
    : job?.message || '';
  const c = job?.counters;

  return (
    <div className="up-motion w-full max-w-2xl mx-auto px-4 py-8">
      <div className="text-center mb-6 screen-in">
        <ScannerHero fileCount={files.length} />
        <p className="eyebrow mb-1">{append ? 'Дополняем тест' : 'Создаём тест'}</p>
        <h1 className="text-[26px] sm:text-[32px] leading-tight text-atlas-ink">«{title}»</h1>
        <p key={message} className="up-fade-in text-sm text-atlas-ink-3 mt-2 min-h-[20px]">{message}</p>
      </div>

      {connectionLost && (
        <div className="up-fade-in flex items-center gap-2 justify-center text-sm text-atlas-accent mb-4">
          <WifiOff size={15} />
          Связь потеряна, пробую снова<span className="up-dots"><span>.</span><span>.</span><span>.</span></span>
        </div>
      )}

      <div className="card p-5 mb-4"><ProgressBar percent={percent} /></div>

      <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-4">
        <div className="card p-5"><Timeline current={current} details={details} /></div>

        <div className="space-y-4 min-w-0">
          <div className="card p-4">
            <p className="eyebrow mb-3">Файлы</p>
            <ul className="space-y-2">
              {files.map((f, i) => <FileRow key={f.name + i} f={f} index={i} />)}
            </ul>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <CounterTile label="вопросов найдено" value={c?.found ?? 0} />
            {append ? (
              <CounterTile label="уже есть в тесте" value={c?.existing ?? 0} tone="accent" />
            ) : (
              <CounterTile label="дублей убрано" value={c?.duplicates ?? 0} tone="accent" />
            )}
            <CounterTile label="ответов из файлов" value={(c?.from_file ?? 0) + (c?.from_other_file ?? 0)} tone="success" />
            <CounterTile label="ответов от ИИ" value={c?.ai ?? 0} tone="info" />
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Done screen ───────────────────────────────────────── */

const CONFETTI_COLORS = ['var(--accent)', 'var(--success)', 'var(--info)', 'var(--accent-2)', 'var(--danger)'];

function Confetti() {
  const [pieces] = useState(() =>
    Array.from({ length: 34 }, (_, i) => {
      const angle = (Math.PI * 2 * i) / 34 + Math.random() * 0.3;
      const dist = 90 + Math.random() * 110;
      return {
        dx: `${Math.cos(angle) * dist}px`,
        dy: `${Math.sin(angle) * dist + 40}px`,
        rot: `${Math.random() * 720 - 360}deg`,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        delay: `${Math.random() * 0.15}s`,
      };
    })
  );
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          className="up-confetti"
          style={{ background: p.color, animationDelay: p.delay, ['--dx' as string]: p.dx, ['--dy' as string]: p.dy, ['--rot' as string]: p.rot } as React.CSSProperties}
        />
      ))}
    </div>
  );
}

function SourceChips({ f }: { f: DisplayFile }) {
  const a = f.answers;
  if (!a) return null;
  const chips: ReactNode[] = [];
  if (a.file) chips.push(<span key="f" className="chip-success normal-case tracking-normal font-sans text-[11.5px]">{a.file} из файла</span>);
  if (a.other_file) chips.push(<span key="o" className="chip-accent normal-case tracking-normal font-sans text-[11.5px]">{a.other_file} из другого файла</span>);
  if (a.ai) chips.push(<span key="a" className="chip-info normal-case tracking-normal font-sans text-[11.5px]">{a.ai} нашёл ИИ</span>);
  if (a.pending) chips.push(<span key="p" className="chip-danger normal-case tracking-normal font-sans text-[11.5px]">{a.pending} на проверку</span>);
  if (a.existing) chips.push(<span key="e" className="chip normal-case tracking-normal font-sans text-[11.5px]">{a.existing} уже в тесте</span>);
  return <div className="flex flex-wrap gap-1.5 mt-1.5">{chips}</div>;
}

export function UploadDone({ job, onOpen, onReview, append = false }: { job: UploadJob; onOpen: () => void; onReview: () => void; append?: boolean }) {
  const r = job.result!;
  const c = job.counters;
  const existing = r.existing ?? c.existing ?? 0;
  return (
    <div className="up-motion w-full max-w-2xl mx-auto px-4 py-8">
      <div className="relative text-center mb-6">
        <Confetti />
        <svg className="up-check mx-auto mb-4 text-atlas-success" width="76" height="76" viewBox="0 0 60 60" fill="none" aria-hidden>
          <circle cx="30" cy="30" r="25" stroke="currentColor" strokeWidth="3" />
          <path d="M19 31 l7 7 l15 -16" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <p className="eyebrow mb-1 up-fade-in">Готово</p>
        <h1 className="text-[28px] sm:text-[36px] leading-tight text-atlas-ink up-fade-in" style={{ animationDelay: '.15s' }}>
          {append ? 'Добавлено' : 'Тест создан'}: <AnimatedNumber value={r.total} duration={900} /> {qWord(r.total)}
        </h1>
        <p className="text-sm text-atlas-ink-3 mt-1 up-fade-in" style={{ animationDelay: '.25s' }}>«{job.title}»</p>
      </div>

      <div className="card p-4 mb-4 up-row-in" style={{ animationDelay: '.3s' }}>
        <p className="eyebrow mb-3">Откуда ответы</p>
        <ul className="space-y-2.5">
          {job.files.map((f, i) => (
            <li key={f.name + i} className="up-row-in flex gap-3" style={{ animationDelay: `${0.4 + i * 0.08}s` }}>
              <FileIcon f={f} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-atlas-ink truncate">{f.name}</p>
                {f.status === 'error' ? (
                  <p className="text-xs text-atlas-danger mt-0.5">пропущен: {f.error}</p>
                ) : (
                  <>
                    <p className="text-xs text-atlas-ink-3 mt-0.5">
                      <span className="metric">{f.questions}</span> {qWord(f.questions)}
                      {f.duplicates > 0 && <> · <span className="metric">{f.duplicates}</span> {plural(f.duplicates, 'дубль', 'дубля', 'дублей')}</>}
                      {!!f.pictures?.read && <> · прочитано картинок: <span className="metric">{f.pictures.read}</span></>}
                      {' · '}{formatLine(f)}
                    </p>
                    {f.warnings?.map((w) => <p key={w} className="text-xs text-atlas-accent mt-0.5">{w}</p>)}
                    <SourceChips f={f} />
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-5 up-row-in" style={{ animationDelay: '.55s' }}>
        <CounterTile label="всего найдено" value={c.found} />
        {append ? (
          <CounterTile label="уже были в тесте" value={existing} tone="accent" />
        ) : (
          <CounterTile label="дублей убрано" value={c.duplicates} tone="accent" />
        )}
        <CounterTile label={append ? 'добавлено в тест' : 'в тесте'} value={r.confirmed} tone="success" />
        <CounterTile label="на проверку" value={r.pending} tone="info" />
      </div>

      <div className="flex flex-col sm:flex-row gap-3 up-row-in" style={{ animationDelay: '.65s' }}>
        <button onClick={onOpen} className="btn-primary btn-lg flex-1 justify-center">
          Перейти к тесту <ArrowRight size={16} />
        </button>
        {r.pending > 0 && (
          <button onClick={onReview} className="btn-secondary btn-lg flex-1 justify-center">
            <ClipboardCheck size={16} /> Проверить {r.pending} {qWord(r.pending)}
          </button>
        )}
      </div>
    </div>
  );
}

/* ── Failure screen ────────────────────────────────────── */

export function UploadFailed({
  error, files, onBack, heading = 'Не удалось создать тест',
}: { error: string; files: DisplayFile[]; onBack: () => void; heading?: string }) {
  const failed = files.filter((f) => f.status === 'error' && f.error);
  return (
    <div className="up-motion w-full max-w-xl mx-auto px-4 py-10">
      <div className="card p-6 up-shake">
        <div className="flex items-start gap-3 mb-4">
          <span className="w-10 h-10 rounded-full bg-atlas-danger-soft text-atlas-danger flex items-center justify-center shrink-0 up-pop">
            <AlertTriangle size={20} />
          </span>
          <div>
            <h2 className="text-2xl text-atlas-ink">{heading}</h2>
            <p className="text-sm text-atlas-ink-3 mt-1">{error}</p>
          </div>
        </div>
        {failed.length > 0 && (
          <ul className="space-y-2 mb-5">
            {failed.map((f, i) => <FileRow key={f.name + i} f={f} index={i} />)}
          </ul>
        )}
        <button onClick={onBack} className="btn-primary w-full justify-center">Назад к файлам</button>
      </div>
    </div>
  );
}
