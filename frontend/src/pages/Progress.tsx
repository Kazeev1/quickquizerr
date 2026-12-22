import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity, AlertCircle, ArrowDownRight, ArrowRight, ArrowUpRight, CalendarDays, Clock, Flame,
  ListChecks, Target, Trophy, TrendingUp, Zap, GraduationCap, BookOpen, RotateCcw,
  Filter, Search, Check, X, ChevronDown, ArrowUpDown,
} from 'lucide-react';
import api from '../api/client';
import LoadingSpinner from '../components/LoadingSpinner';

type Mode = 'normal' | 'sprint' | 'exam' | 'mistakes';

interface Attempt {
  id: number;
  test_id: number | null;
  test_title: string;
  test_available: boolean;
  score: number;
  total: number;
  time_spent: number;
  mode: Mode;
  created_at: string | null;
}

interface HardQuestion {
  question_id: number;
  test_id: number;
  test_title: string;
  text: string;
  total_answers: number;
  wrong_streak: number;
}

interface Row extends Attempt {
  pct: number;
  date: Date;
}

type Range = '7' | '30' | '90' | 'all';
const RANGES: { key: Range; label: string; short: string }[] = [
  { key: '7', label: '7 дней', short: '7д' },
  { key: '30', label: '30 дней', short: '30д' },
  { key: '90', label: '90 дней', short: '90д' },
  { key: 'all', label: 'Всё время', short: 'Всё' },
];

const MODES: { key: Mode; label: string; Icon: typeof BookOpen; hint: string }[] = [
  { key: 'normal', label: 'Полный тест', Icon: BookOpen, hint: 'все вопросы с разбором' },
  { key: 'sprint', label: 'Быстрый тест', Icon: Zap, hint: 'короткие подходы' },
  { key: 'exam', label: 'Экзамен', Icon: GraduationCap, hint: 'без подсказок' },
  { key: 'mistakes', label: 'Работа над ошибками', Icon: RotateCcw, hint: 'повтор неверных' },
];

const DAY = 86400000;

type TestSort = 'avg' | 'attempts' | 'recent';
const TEST_SORTS: { key: TestSort; label: string }[] = [
  { key: 'recent', label: 'Недавние' },
  { key: 'attempts', label: 'Попытки' },
  { key: 'avg', label: 'Средний' },
];

/** Stable key for a test in the attempt list (deleted tests have no id). */
const testKey = (r: { test_id: number | null; test_title: string }) =>
  r.test_id != null ? String(r.test_id) : `x${r.test_title}`;

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

function grade(pct: number) {
  if (pct >= 90) return { label: 'Отлично', color: 'var(--success)', soft: 'var(--success-soft)' };
  if (pct >= 75) return { label: 'Хорошо', color: 'var(--success)', soft: 'var(--success-soft)' };
  if (pct >= 60) return { label: 'Удовл.', color: 'var(--accent)', soft: 'var(--accent-soft)' };
  return { label: 'Повторить', color: 'var(--danger)', soft: 'var(--danger-soft)' };
}

const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : 0);

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function dayKey(d: Date) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

const fmtDay = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
const fmtDateTime = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const shortMonth = (d: Date) => fmtDay.format(d).replace('.', '');

function fmtDuration(s: number) {
  if (s < 60) return `${s} сек`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60);
  return `${h} ч ${m % 60} мин`;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/* ───────────────────────── Page ───────────────────────── */

export default function Progress() {
  const [params, setParams] = useSearchParams();
  const [attempts, setAttempts] = useState<Row[] | null>(null);
  const [hard, setHard] = useState<HardQuestion[]>([]);
  const [error, setError] = useState('');
  const [historyLimit, setHistoryLimit] = useState(10);

  useEffect(() => {
    api
      .get('/progress')
      .then(({ data }) => {
        const rows: Row[] = (data.attempts as Attempt[])
          .filter((a) => a.created_at && a.total > 0)
          .map((a) => ({ ...a, pct: Math.round((a.score / a.total) * 100), date: new Date(a.created_at as string) }))
          .sort((a, b) => a.date.getTime() - b.date.getTime());
        setAttempts(rows);
        setHard(data.hard_questions || []);
      })
      .catch((err) => setError(err.response?.data?.error || 'Не удалось загрузить прогресс'));
  }, []);

  const rawRange = params.get('range') as Range | null;
  const range: Range = useMemo(() => {
    if (rawRange && RANGES.some((r) => r.key === rawRange)) return rawRange;
    // Default to 30 days, or to everything when the last month is empty.
    if (attempts && attempts.length && !attempts.some((a) => Date.now() - a.date.getTime() < 30 * DAY)) return 'all';
    return '30';
  }, [rawRange, attempts]);
  const selected = useMemo(() => (params.get('tests') || '').split(',').filter(Boolean), [params]);
  const setSelected = (keys: string[]) => {
    const p = new URLSearchParams(params);
    if (keys.length) p.set('tests', keys.join(','));
    else p.delete('tests');
    setParams(p, { replace: true });
    setHistoryLimit(10);
  };
  const rawSort = params.get('sort') as TestSort | null;
  const testSort: TestSort = rawSort && TEST_SORTS.some((x) => x.key === rawSort) ? rawSort : 'recent';
  const setTestSort = (v: TestSort) => {
    const p = new URLSearchParams(params);
    p.set('sort', v);
    setParams(p, { replace: true });
  };

  // Every test that has attempts, for the picker (newest activity first).
  const allTests = useMemo(() => {
    const m = new Map<string, { key: string; title: string; count: number; last: number }>();
    for (const a of attempts || []) {
      const k = testKey(a);
      const e = m.get(k) ?? { key: k, title: a.test_title, count: 0, last: 0 };
      e.count++;
      e.last = Math.max(e.last, a.date.getTime());
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.last - a.last);
  }, [attempts]);

  // Attempts limited to the picked tests; every block of the page is built from these.
  const scoped = useMemo(() => {
    if (!attempts) return null;
    if (!selected.length) return attempts;
    const set = new Set(selected);
    return attempts.filter((a) => set.has(testKey(a)));
  }, [attempts, selected]);

  const setRange = (r: Range) => {
    const p = new URLSearchParams(params);
    p.set('range', r);
    setParams(p, { replace: true });
    setHistoryLimit(10);
  };

  const view = useMemo(() => {
    const attempts = scoped;
    if (!attempts) return null;
    const now = Date.now();
    const days = range === 'all' ? null : Number(range);
    const from = days ? startOfDay(new Date(now - (days - 1) * DAY)).getTime() : -Infinity;
    const rows = attempts.filter((a) => a.date.getTime() >= from);
    const prev = days ? attempts.filter((a) => a.date.getTime() >= from - days * DAY && a.date.getTime() < from) : [];

    const pcts = rows.map((r) => r.pct);
    const best = rows.reduce<Row | null>((b, r) => (!b || r.pct > b.pct ? r : b), null);

    // Current streak of active days, over all attempts (not just the range).
    const active = new Set(attempts.map((a) => dayKey(a.date)));
    let streak = 0;
    let cursor = startOfDay(new Date());
    if (!active.has(dayKey(cursor))) cursor = new Date(cursor.getTime() - DAY);
    while (active.has(dayKey(cursor))) {
      streak++;
      cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 1);
    }

    const byMode = MODES.map((m) => {
      const list = rows.filter((r) => r.mode === m.key);
      return {
        ...m,
        count: list.length,
        avg: avg(list.map((r) => r.pct)),
        best: list.reduce((b, r) => Math.max(b, r.pct), 0),
      };
    });

    const testMap = new Map<string, { key: string; id: number | null; title: string; available: boolean; rows: Row[] }>();
    for (const r of rows) {
      const k = String(r.test_id ?? `x${r.test_title}`);
      if (!testMap.has(k)) testMap.set(k, { key: testKey(r), id: r.test_id, title: r.test_title, available: r.test_available, rows: [] });
      testMap.get(k)!.rows.push(r);
    }
    const tests = [...testMap.values()].map((t) => {
      const last = t.rows[t.rows.length - 1];
      const first = t.rows[0];
      return {
        ...t,
        attempts: t.rows.length,
        avg: avg(t.rows.map((r) => r.pct)),
        best: t.rows.reduce((b, r) => Math.max(b, r.pct), 0),
        last: last.pct,
        trend: t.rows.length > 1 ? last.pct - first.pct : 0,
        lastAt: last.date.getTime(),
      };
    });
    const weak = tests.filter((t) => t.avg < 75).sort((a, b) => a.avg - b.avg || b.attempts - a.attempts).slice(0, 5);
    const strong = tests.filter((t) => t.avg >= 75).sort((a, b) => b.avg - a.avg).slice(0, 3);

    return {
      rows,
      days,
      count: rows.length,
      prevCount: prev.length,
      avg: avg(pcts),
      prevAvg: prev.length ? avg(prev.map((r) => r.pct)) : null,
      best,
      time: rows.reduce((s, r) => s + r.time_spent, 0),
      questions: rows.reduce((s, r) => s + r.total, 0),
      streak,
      byMode,
      weak,
      strong,
      testsCount: tests.length,
      tests,
    };
  }, [scoped, range]);

  const sortedTests = useMemo(() => {
    if (!view) return [];
    const list = [...view.tests];
    if (testSort === 'avg') list.sort((a, b) => b.avg - a.avg || b.attempts - a.attempts);
    else if (testSort === 'attempts') list.sort((a, b) => b.attempts - a.attempts || b.lastAt - a.lastAt);
    else list.sort((a, b) => b.lastAt - a.lastAt);
    return list;
  }, [view, testSort]);
  const [testsLimit, setTestsLimit] = useState(6);

  if (error) {
    return (
      <div className="container-atlas py-14">
        <div className="alert-error flex items-center gap-2"><AlertCircle size={16} />{error}</div>
      </div>
    );
  }
  if (!attempts || !view || !scoped) {
    return <div className="flex-1 flex items-center justify-center py-24"><LoadingSpinner /></div>;
  }

  if (attempts.length === 0) return <EmptyState />;

  const rangeLabel = RANGES.find((r) => r.key === range)!.label.toLowerCase();
  const history = [...view.rows].reverse();
  const selectedIds = new Set(selected.filter((k) => !k.startsWith('x')).map(Number));
  const hardShown = selected.length ? hard.filter((q) => selectedIds.has(q.test_id)) : hard;
  const titleOf = (k: string) => allTests.find((t) => t.key === k)?.title ?? 'Тест';

  return (
    <div className="screen-in container-atlas pt-9 pb-14">
      <div className="eyebrow flex items-center gap-2 mb-4">
        <span className="w-1.5 h-1.5 rounded-full bg-atlas-accent" />
        Ваша статистика
      </div>
      <div className="flex items-end justify-between gap-4 flex-wrap mb-7">
        <div>
          <h1 className="text-[28px] sm:text-[40px] leading-[1.08] text-atlas-ink m-0 mb-2">Прогресс</h1>
          <p className="text-[14px] leading-[1.6] text-atlas-ink-2 m-0">
            {scoped.length} {plural(scoped.length, 'попытка', 'попытки', 'попыток')} за всё время
            {selected.length ? ` по ${selected.length > 1 ? 'выбранным тестам' : 'выбранному тесту'}` : ''} · результаты, динамика и слабые места
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
        <TestFilter tests={allTests} selected={selected} onChange={setSelected} />
        <div className="seg" role="tablist" aria-label="Период">
          {RANGES.map((r) => (
            <button
              key={r.key}
              role="tab"
              aria-selected={range === r.key}
              onClick={() => setRange(r.key)}
              className={`seg-btn ${range === r.key ? 'is-active' : ''}`}
            >
              <span className="hidden sm:inline">{r.label}</span>
              <span className="sm:hidden">{r.short}</span>
            </button>
          ))}
        </div>
        </div>
      </div>

      {selected.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap -mt-3 mb-5">
          <span className="text-[12.5px] text-atlas-ink-2">Только по тестам:</span>
          {selected.map((k) => (
            <button key={k} onClick={() => setSelected(selected.filter((x) => x !== k))} className="progress-filter-chip" title="Убрать из фильтра">
              <span className="truncate max-w-[220px]">{titleOf(k)}</span>
              <X size={12} className="shrink-0" />
            </button>
          ))}
          <button onClick={() => setSelected([])} className="text-[12.5px] text-atlas-accent hover:underline">Сбросить</button>
        </div>
      )}

      {/* Stat tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-2.5">
        <StatTile
          icon={Activity} label="Попыток" delay={0}
          value={String(view.count)}
          unit={`${view.questions} ${plural(view.questions, 'вопрос', 'вопроса', 'вопросов')}`}
          delta={view.days ? deltaText(view.count - view.prevCount, '') : null}
        />
        <StatTile
          icon={Target} label="В среднем" delay={50}
          value={view.count ? `${view.avg}%` : '—'}
          unit={view.count ? grade(view.avg).label.toLowerCase() : 'нет попыток'}
          delta={view.prevAvg !== null && view.count ? deltaText(view.avg - view.prevAvg, ' п.п.') : null}
        />
        <StatTile
          icon={Trophy} label="Лучший результат" delay={100}
          value={view.best ? `${view.best.pct}%` : '—'}
          unit={view.best ? view.best.test_title : 'нет попыток'}
          to={view.best && view.best.test_id ? `/tests/${view.best.test_id}/results/${view.best.id}` : undefined}
        />
        <StatTile
          icon={Flame} label="Серия дней" delay={150}
          value={String(view.streak)}
          unit={view.streak ? `${plural(view.streak, 'день', 'дня', 'дней')} подряд · ${fmtDuration(view.time)} в тестах` : `${fmtDuration(view.time)} в тестах`}
        />
      </div>

      {view.count === 0 ? (
        <div className="result-panel text-center py-12 mb-2.5">
          <p className="text-[14px] text-atlas-ink-2 m-0 mb-4">
            За {rangeLabel} попыток{selected.length ? ` по ${selected.length > 1 ? 'выбранным тестам' : 'этому тесту'}` : ''} не было.
          </p>
          <button onClick={() => setRange('all')} className="btn-secondary btn-sm">Показать всё время</button>
        </div>
      ) : (
        <>
          {/* Score over time */}
          <section className="result-panel mb-2.5 up-fade-in" style={{ animationDelay: '120ms' }}>
            <PanelHead
              icon={TrendingUp}
              title="Результаты по попыткам"
              hint="Каждая точка — попытка, линия — среднее за последние 5, пунктир — 75% («хорошо»). Нажмите на точку, чтобы открыть результат."
            />
            <ScoreChart rows={view.rows} />
          </section>

          <div className="grid gap-2.5 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] mb-2.5">
            <section className="result-panel up-fade-in" style={{ animationDelay: '180ms' }}>
              <PanelHead icon={CalendarDays} title="Активность" hint="Попыток в день — чем ярче квадрат, тем больше" />
              <ActivityGrid all={scoped} days={view.days} />
            </section>
            <section className="result-panel up-fade-in" style={{ animationDelay: '220ms' }}>
              <PanelHead icon={ListChecks} title="По режимам" hint="Средний и лучший результат" />
              <div className="flex flex-col gap-3.5 mt-1">
                {view.byMode.map(({ key, ...m }) => <ModeRow key={key} {...m} />)}
              </div>
            </section>
          </div>

          <div className="grid gap-2.5 grid-cols-[minmax(0,1fr)] lg:grid-cols-2 mb-7">
            <section className="result-panel up-fade-in" style={{ animationDelay: '260ms' }}>
              <PanelHead icon={AlertCircle} title="Слабые тесты" hint="Средний результат ниже 75% — их стоит повторить" />
              {view.weak.length === 0 ? (
                <p className="text-[13px] text-atlas-ink-2 m-0 py-3">
                  {view.testsCount ? 'Все тесты за этот период пройдены на 75% и выше. Так держать!' : 'Пока нет данных.'}
                </p>
              ) : (
                <ul className="flex flex-col m-0 p-0 list-none">
                  {view.weak.map((t) => <TestRow key={`${t.id}-${t.title}`} t={t} />)}
                </ul>
              )}
              {view.strong.length > 0 && (
                <>
                  <div className="eyebrow mt-5 mb-1.5">Сильные стороны</div>
                  <ul className="flex flex-col m-0 p-0 list-none">
                    {view.strong.map((t) => <TestRow key={`${t.id}-${t.title}`} t={t} />)}
                  </ul>
                </>
              )}
            </section>
            <section className="result-panel up-fade-in" style={{ animationDelay: '300ms' }}>
              <PanelHead icon={Target} title="Трудные вопросы" hint="В последний раз ответили неверно, больше всего ошибок подряд" />
              {hardShown.length === 0 ? (
                <p className="text-[13px] text-atlas-ink-2 m-0 py-3">Трудных вопросов нет: на всё, что встречалось, последний ответ был верным.</p>
              ) : (
                <ul className="flex flex-col m-0 p-0 list-none">
                  {hardShown.map((q) => (
                    <li key={q.question_id} className="py-2.5 border-t border-atlas-border first:border-t-0">
                      <Link to={`/tests/${q.test_id}`} className="group block">
                        <span className="block text-[13px] leading-[1.45] text-atlas-ink line-clamp-2 group-hover:text-atlas-accent transition-colors">
                          {q.text}
                        </span>
                        <span className="flex items-center gap-2 mt-1 text-[12px] text-atlas-ink-2 min-w-0">
                          <span className="truncate">{q.test_title}</span>
                          <span className="shrink-0 chip-danger normal-case tracking-normal">
                            {q.wrong_streak} {plural(q.wrong_streak, 'ошибка', 'ошибки', 'ошибок')} подряд
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* All tests, sortable */}
          {view.tests.length > 1 && (
            <section className="mb-7 up-fade-in" style={{ animationDelay: '320ms' }}>
              <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
                <h2 className="text-[20px] sm:text-[24px] text-atlas-ink m-0">Тесты</h2>
                <div className="flex items-center gap-2">
                  <ArrowUpDown size={13} className="text-atlas-ink-2" aria-hidden />
                  <div className="seg" role="tablist" aria-label="Сортировка тестов">
                    {TEST_SORTS.map((o) => (
                      <button
                        key={o.key} role="tab" aria-selected={testSort === o.key}
                        onClick={() => setTestSort(o.key)}
                        className={`seg-btn ${testSort === o.key ? 'is-active' : ''}`}
                      >{o.label}</button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="result-panel py-1.5">
                <ul className="flex flex-col m-0 p-0 list-none">
                  {sortedTests.slice(0, testsLimit).map((t) => (
                    <TestRow
                      key={t.key} t={t}
                      onOnly={() => setSelected([t.key])}
                    />
                  ))}
                </ul>
              </div>
              {sortedTests.length > testsLimit && (
                <div className="flex justify-center mt-4">
                  <button onClick={() => setTestsLimit((l) => l + 20)} className="btn-secondary btn-sm">
                    Показать ещё {Math.min(20, sortedTests.length - testsLimit)}
                  </button>
                </div>
              )}
            </section>
          )}

          {/* History */}
          <section className="up-fade-in" style={{ animationDelay: '340ms' }}>
            <div className="flex items-center justify-between gap-3 mb-3">
              <h2 className="text-[20px] sm:text-[24px] text-atlas-ink m-0">История попыток</h2>
              <span className="text-[12.5px] text-atlas-ink-2">{history.length} за {rangeLabel}</span>
            </div>
            <div className="card overflow-hidden">
              {history.slice(0, historyLimit).map((r) => <HistoryRow key={r.id} r={r} />)}
            </div>
            {history.length > historyLimit && (
              <div className="flex justify-center mt-4">
                <button onClick={() => setHistoryLimit((l) => l + 20)} className="btn-secondary btn-sm">
                  Показать ещё {Math.min(20, history.length - historyLimit)}
                </button>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/* ───────────────────────── Pieces ───────────────────────── */

function deltaText(d: number, unit: string) {
  return { value: d, text: `${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d)}${unit}` };
}

function StatTile({
  icon: Icon, label, value, unit, delta, to, delay,
}: {
  icon: typeof Activity; label: string; value: string; unit: string;
  delta?: { value: number; text: string } | null; to?: string; delay: number;
}) {
  const body = (
    <>
      <div className="flex items-center gap-2 mb-3 text-[12.5px] font-medium text-atlas-ink-2 min-w-0">
        <span className="w-7 h-7 rounded-lg hidden sm:inline-flex items-center justify-center bg-atlas-accent-soft text-atlas-accent shrink-0">
          <Icon size={14} />
        </span>
        <Icon size={13} className="sm:hidden text-atlas-accent shrink-0" />
        <span className="truncate">{label}</span>
      </div>
      <div className="metric text-[26px] sm:text-[30px] leading-none font-semibold text-atlas-ink tracking-[-0.02em]">{value}</div>
      <div className="mt-2 flex items-center gap-2 text-[12px] text-atlas-ink-2 min-w-0">
        <span className="truncate" title={unit}>{unit}</span>
        {delta && (
          <span
            className="ml-auto inline-flex items-center gap-0.5 font-medium metric shrink-0"
            style={{ color: delta.value > 0 ? 'var(--success)' : delta.value < 0 ? 'var(--danger)' : 'var(--ink-2)' }}
            title="Изменение к предыдущему такому же периоду"
          >
            {delta.value > 0 ? <ArrowUpRight size={13} /> : delta.value < 0 ? <ArrowDownRight size={13} /> : null}
            {delta.text}
          </span>
        )}
      </div>
    </>
  );
  const cls = 'result-panel block up-fade-in min-w-0';
  const style = { animationDelay: `${delay}ms` };
  return to ? (
    <Link to={to} className={`${cls} transition-colors hover:border-atlas-border-strong`} style={style}>{body}</Link>
  ) : (
    <div className={cls} style={style}>{body}</div>
  );
}

function PanelHead({ icon: Icon, title, hint }: { icon: typeof Activity; title: string; hint: string }) {
  return (
    <div className="flex items-start gap-2.5 mb-3">
      <Icon size={15} className="text-atlas-accent mt-[3px] shrink-0" />
      <div className="min-w-0">
        <div className="text-[14px] font-medium text-atlas-ink">{title}</div>
        <div className="text-[12px] text-atlas-ink-2 leading-[1.45]">{hint}</div>
      </div>
    </div>
  );
}

function Meter({ pct, color }: { pct: number; color: string }) {
  return (
    <span className="progress-meter" aria-hidden>
      <span style={{ width: `${Math.max(pct, 2)}%`, background: color }} />
    </span>
  );
}

function ModeRow({ label, Icon, hint, count, avg: a, best }: {
  label: string; Icon: typeof BookOpen; hint: string; count: number; avg: number; best: number;
}) {
  return (
    <div className={count ? '' : 'opacity-60'}>
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <span className="flex items-center gap-2 min-w-0">
          <Icon size={14} className="text-atlas-ink-2 shrink-0" />
          <span className="text-[13px] font-medium text-atlas-ink">{label}</span>
          <span className="text-[12px] text-atlas-ink-2 truncate">
            {count ? `${count} ${plural(count, 'попытка', 'попытки', 'попыток')}` : hint}
          </span>
        </span>
        <span className="metric text-[13px] text-atlas-ink shrink-0">
          {count ? <>{a}%<span className="text-atlas-ink-2"> · лучш. {best}%</span></> : '—'}
        </span>
      </div>
      <span className="progress-meter progress-meter-best" aria-hidden>
        {count > 0 && <i style={{ width: `${best}%` }} />}
        {count > 0 && <span style={{ width: `${Math.max(a, 2)}%`, background: 'var(--accent)' }} />}
      </span>
    </div>
  );
}

function TestRow({ t, onOnly }: {
  t: { id: number | null; title: string; available: boolean; attempts: number; avg: number; last: number; trend: number; lastAt?: number };
  onOnly?: () => void;
}) {
  const g = grade(t.avg);
  const inner = (
    <>
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <span className="text-[13px] text-atlas-ink truncate group-hover:text-atlas-accent transition-colors">{t.title}</span>
        <span className="metric text-[13px] font-medium shrink-0" style={{ color: 'var(--ink)' }}>{t.avg}%</span>
      </div>
      <Meter pct={t.avg} color={g.color} />
      <div className="flex items-center justify-between gap-3 mt-1.5 text-[11.5px] text-atlas-ink-2">
        <span>
          {t.attempts} {plural(t.attempts, 'попытка', 'попытки', 'попыток')} · последняя {t.last}%
          {onOnly && t.lastAt ? ` · ${fmtDay.format(new Date(t.lastAt))}` : ''}
        </span>
        {t.attempts > 1 && t.trend !== 0 && (
          <span className="inline-flex items-center gap-0.5 metric" style={{ color: t.trend > 0 ? 'var(--success)' : 'var(--danger)' }}>
            {t.trend > 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
            {t.trend > 0 ? '+' : '−'}{Math.abs(t.trend)} п.п.
          </span>
        )}
      </div>
    </>
  );
  return (
    <li className="py-2.5 border-t border-atlas-border first:border-t-0 flex items-center gap-3">
      <div className="min-w-0 flex-1">
        {t.available && t.id ? <Link to={`/tests/${t.id}`} className="group block">{inner}</Link> : <div>{inner}</div>}
      </div>
      {onOnly && (
        <button onClick={onOnly} className="progress-only-btn" title="Показать статистику только по этому тесту" aria-label={`Статистика только по тесту «${t.title}»`}>
          <Filter size={14} />
        </button>
      )}
    </li>
  );
}

function HistoryRow({ r }: { r: Row }) {
  const g = grade(r.pct);
  const mode = MODES.find((m) => m.key === r.mode)!;
  const content = (
    <>
      <span className="progress-score metric" style={{ color: g.color, background: g.soft }}>{r.pct}%</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] text-atlas-ink truncate">{r.test_title}</span>
        <span className="flex items-center gap-1.5 mt-0.5 text-[12px] text-atlas-ink-2 flex-wrap">
          <span>{mode.label}</span>
          <span aria-hidden>·</span>
          <span className="metric">{r.score}/{r.total}</span>
          <span aria-hidden>·</span>
          <span className="inline-flex items-center gap-1"><Clock size={11} />{fmtDuration(r.time_spent)}</span>
        </span>
      </span>
      <span className="hidden sm:block text-[12px] text-atlas-ink-2 shrink-0 metric">{fmtDateTime.format(r.date)}</span>
      {r.test_id && <ArrowRight size={14} className="text-atlas-ink-3 shrink-0 group-hover:text-atlas-accent transition-colors" />}
    </>
  );
  const cls = 'group flex items-center gap-3 px-4 py-3 border-t border-atlas-border first:border-t-0';
  return r.test_id ? (
    <Link to={`/tests/${r.test_id}/results/${r.id}`} className={`${cls} hover:bg-atlas-bg-elev transition-colors`}>
      {content}
      <span className="sr-only">{fmtDateTime.format(r.date)}</span>
    </Link>
  ) : (
    <div className={cls}>{content}</div>
  );
}

function EmptyState() {
  return (
    <div className="screen-in container-atlas pt-9 pb-14">
      <div className="eyebrow flex items-center gap-2 mb-4">
        <span className="w-1.5 h-1.5 rounded-full bg-atlas-accent" />
        Ваша статистика
      </div>
      <h1 className="text-[28px] sm:text-[40px] leading-[1.08] text-atlas-ink m-0 mb-6">Прогресс</h1>
      <div className="result-panel text-center py-14 px-6">
        <span className="w-12 h-12 rounded-xl inline-flex items-center justify-center bg-atlas-accent-soft text-atlas-accent mb-4">
          <TrendingUp size={22} />
        </span>
        <h2 className="text-[20px] text-atlas-ink m-0 mb-2">Здесь появятся ваши графики</h2>
        <p className="text-[14px] leading-[1.6] text-atlas-ink-2 m-0 mb-6 max-w-[420px] mx-auto">
          Пройдите любой тест до конца: каждая попытка сохранится, и вы увидите динамику результатов, активность и слабые места.
        </p>
        <Link to="/" className="btn-primary">Выбрать тест <ArrowRight size={14} /></Link>
      </div>
    </div>
  );
}

/* ───────────────────────── Charts ───────────────────────── */

const PAD = { top: 14, right: 12, bottom: 26, left: 34 };

function ScoreChart({ rows }: { rows: Row[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const navigate = useNavigate();
  const [hover, setHover] = useState<number | null>(null);
  const height = width < 520 ? 210 : 260;
  const iw = Math.max(0, width - PAD.left - PAD.right);
  const ih = height - PAD.top - PAD.bottom;
  const n = rows.length;

  const x = (i: number) => PAD.left + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (p: number) => PAD.top + ih - (p / 100) * ih;

  const rolling = rows.map((_, i) => avg(rows.slice(Math.max(0, i - 4), i + 1).map((r) => r.pct)));
  const line = rolling.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const area = n > 1 ? `${line}L${x(n - 1).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z` : '';

  // Date ticks: at most ~one per 90px, never two with the same label.
  const ticks: number[] = [];
  if (n) {
    const maxTicks = Math.max(2, Math.floor(iw / 90));
    const step = Math.max(1, Math.ceil(n / maxTicks));
    let lastLabel = '';
    for (let i = 0; i < n; i += step) {
      const l = shortMonth(rows[i].date);
      if (l !== lastLabel) ticks.push(i);
      lastLabel = l;
    }
  }

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - box.left;
    const i = n === 1 ? 0 : Math.round(((px - PAD.left) / iw) * (n - 1));
    setHover(Math.min(n - 1, Math.max(0, i)));
  };

  const h = hover !== null ? rows[hover] : null;
  const showDots = iw / Math.max(1, n) >= 4;

  return (
    <div ref={ref} className="relative select-none" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} className="block overflow-visible" role="img" aria-label="График результатов по попыткам">
          <defs>
            <linearGradient id="progress-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.16" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 25, 50, 75, 100].map((p) => (
            <g key={p}>
              <line
                x1={PAD.left} x2={PAD.left + iw} y1={y(p)} y2={y(p)}
                stroke="var(--border)" strokeDasharray={p === 75 ? '4 4' : undefined}
                strokeOpacity={p === 0 ? 1 : 0.8}
              />
              <text x={PAD.left - 8} y={y(p)} dy="0.32em" textAnchor="end" className="progress-axis">{p}%</text>
            </g>
          ))}
          {ticks.map((i) => (
            <text key={i} x={x(i)} y={height - 6} textAnchor={n === 1 ? 'middle' : i === 0 ? 'start' : 'middle'} className="progress-axis">
              {shortMonth(rows[i].date)}
            </text>
          ))}

          {area && <path d={area} fill="url(#progress-area)" />}
          {showDots && rows.map((r, i) => (
            <circle
              key={r.id} cx={x(i)} cy={y(r.pct)} r={hover === i ? 5 : 3.5}
              fill="var(--surface)" stroke="var(--accent)" strokeWidth={1.5} strokeOpacity={hover === i ? 1 : 0.55}
            />
          ))}
          {n > 1 && <path d={line} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" pathLength={1} className="progress-line" />}

          {h && hover !== null && (
            <g pointerEvents="none">
              <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + ih} stroke="var(--border-strong)" />
              <circle cx={x(hover)} cy={y(h.pct)} r={5.5} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} />
            </g>
          )}

          <rect
            x={PAD.left - 8} y={0} width={iw + 16} height={height} fill="transparent"
            style={{ cursor: h?.test_id ? 'pointer' : 'default', touchAction: 'pan-y' }}
            onPointerMove={onMove} onPointerDown={onMove}
            onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover(null); }}
            onClick={() => { if (h?.test_id) navigate(`/tests/${h.test_id}/results/${h.id}`); }}
          />
        </svg>
      )}
      {h && hover !== null && (
        <ChartTip x={x(hover)} y={y(Math.max(h.pct, rolling[hover]))} width={width}>
          <div className="text-[12px] text-atlas-ink-2 mb-1">{fmtDateTime.format(h.date)} · {MODES.find((m) => m.key === h.mode)!.label}</div>
          <div className="text-[13px] text-atlas-ink font-medium truncate max-w-[220px]">{h.test_title}</div>
          <div className="flex items-baseline gap-3 mt-1.5 metric">
            <span className="text-[18px] font-semibold text-atlas-ink">{h.pct}%</span>
            <span className="text-[12px] text-atlas-ink-2">{h.score}/{h.total} · ср. {rolling[hover]}%</span>
          </div>
        </ChartTip>
      )}
    </div>
  );
}

function ChartTip({ x, y, width, children }: { x: number; y: number; width: number; children: React.ReactNode }) {
  const tipW = 240;
  const left = Math.min(Math.max(0, x - tipW / 2), Math.max(0, width - tipW));
  const below = y < 90;
  return (
    <div
      className="progress-tip"
      style={{ left, top: below ? y + 14 : undefined, bottom: below ? undefined : `calc(100% - ${y - 14}px)`, width: tipW }}
    >
      {children}
    </div>
  );
}

const fmtLongDay = new Intl.DateTimeFormat('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' });
const fmtMonth = new Intl.DateTimeFormat('ru-RU', { month: 'short' });
const WEEKDAYS = ['Пн', '', 'Ср', '', 'Пт', '', ''];

function mondayOf(d: Date) {
  const s = startOfDay(d);
  return new Date(s.getFullYear(), s.getMonth(), s.getDate() - ((s.getDay() + 6) % 7));
}

/**
 * GitHub-style contribution grid: one column per week (Mon→Sun), colour by attempts per day.
 * The selected period is drawn at full strength; when it is shorter than what fits,
 * earlier weeks fill the width but are dimmed. Scrolls horizontally when it doesn't fit,
 * starting at today.
 */
function ActivityGrid({ all, days }: { all: Row[]; days: number | null }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ col: number; row: number } | null>(null);
  const [scrollX, setScrollX] = useState(0);
  const LABEL = 26;
  const GAP = 3;
  const MONTH_H = 18;

  const today = startOfDay(new Date());
  const todayKey = dayKey(today);
  const rangeStart = days
    ? new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1))
    : startOfDay(all[0]?.date ?? today);

  const byDay = useMemo(() => {
    const m = new Map<string, { count: number; sum: number }>();
    for (const r of all) {
      const k = dayKey(r.date);
      const e = m.get(k) ?? { count: 0, sum: 0 };
      e.count++;
      e.sum += r.pct;
      m.set(k, e);
    }
    return m;
  }, [all]);

  const rangeWeeks = Math.round((mondayOf(today).getTime() - mondayOf(rangeStart).getTime()) / (7 * DAY)) + 1;
  const avail = Math.max(0, width - LABEL);
  const cell = Math.min(16, Math.max(11, Math.floor((avail + GAP) / rangeWeeks) - GAP));
  const step = cell + GAP;
  const weeks = Math.max(rangeWeeks, Math.floor((avail + GAP) / step));
  const first = new Date(mondayOf(today).getTime());
  first.setDate(first.getDate() - (weeks - 1) * 7);

  const cols = useMemo(() => Array.from({ length: weeks }, (_, c) => Array.from({ length: 7 }, (_, r) => {
    const date = new Date(first.getFullYear(), first.getMonth(), first.getDate() + c * 7 + r);
    const e = byDay.get(dayKey(date));
    return {
      date,
      count: e?.count ?? 0,
      avg: e ? Math.round(e.sum / e.count) : 0,
      future: date > today,
      out: date < rangeStart,
    };
  })), [weeks, byDay, first.getTime(), rangeStart.getTime(), todayKey]);

  const inRange = cols.flat().filter((d) => !d.out && !d.future);
  const max = Math.max(1, ...inRange.map((d) => d.count));
  const activeDays = inRange.filter((d) => d.count > 0).length;
  const level = (n: number) => (n === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((n / max) * 4))));

  // Month labels where a month starts; drop ones that would collide.
  const months: { col: number; text: string }[] = [];
  cols.forEach((col, c) => {
    const d = c === 0 ? col[0].date : col.find((x) => x.date.getDate() === 1)?.date;
    if (!d) return;
    const text = fmtMonth.format(d).replace('.', '');
    if (months.length && c - months[months.length - 1].col < 3) {
      if (months.length === 1 && months[0].col === 0) months[0] = { col: c, text };
      return;
    }
    months.push({ col: c, text });
  });

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [weeks, cell, width]);

  const h = hover ? cols[hover.col]?.[hover.row] : null;
  const gridW = weeks * step - GAP;

  return (
    <div ref={ref} className="relative select-none">
      {width > 0 && (
        <>
          <div className="flex">
            <div className="shrink-0" style={{ width: LABEL, paddingTop: MONTH_H + 2 }} aria-hidden>
              {WEEKDAYS.map((w, r) => (
                <div key={r} className="activity-label" style={{ height: cell, marginBottom: GAP, lineHeight: `${cell}px` }}>{w}</div>
              ))}
            </div>
            <div
              ref={scrollRef}
              className="activity-scroll"
              onScroll={(e) => { setScrollX(e.currentTarget.scrollLeft); setHover(null); }}
            >
              <div style={{ width: gridW }} role="img" aria-label={`Активность: ${activeDays} ${plural(activeDays, 'активный день', 'активных дня', 'активных дней')}`}>
                <div className="relative" style={{ height: MONTH_H }} aria-hidden>
                  {months.map((m) => (
                    <span key={m.col} className="activity-label absolute top-0" style={{ left: m.col * step }}>{m.text}</span>
                  ))}
                </div>
                <div
                  className="grid"
                  style={{ gridTemplateRows: `repeat(7, ${cell}px)`, gridAutoFlow: 'column', gridAutoColumns: `${cell}px`, gap: GAP }}
                  onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover(null); }}
                >
                  {cols.map((col, c) => col.map((d, r) => (
                    d.future ? <span key={`${c}-${r}`} /> : (
                      <span
                        key={`${c}-${r}`}
                        className="activity-cell"
                        data-level={level(d.count)}
                        data-out={d.out ? 1 : undefined}
                        data-today={dayKey(d.date) === todayKey ? 1 : undefined}
                        data-active={hover && hover.col === c && hover.row === r ? 1 : undefined}
                        style={{ animationDelay: `${Math.min(weeks - 1 - c, 40) * 12}ms` }}
                        onPointerEnter={() => setHover({ col: c, row: r })}
                        onPointerDown={() => setHover({ col: c, row: r })}
                      />
                    )
                  )))}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 mt-3 flex-wrap">
            <span className="text-[12px] text-atlas-ink-2">
              {activeDays} {plural(activeDays, 'активный день', 'активных дня', 'активных дней')}
              {days ? ` из ${days}` : ''}
            </span>
            <span className="flex items-center gap-[3px] text-[11.5px] text-atlas-ink-2" aria-hidden>
              <span className="mr-1">Меньше</span>
              {[0, 1, 2, 3, 4].map((l) => <span key={l} className="activity-cell activity-cell-static" data-level={l} style={{ width: 11, height: 11 }} />)}
              <span className="ml-1">Больше</span>
            </span>
          </div>
        </>
      )}
      {h && hover && (
        <ChartTip x={LABEL + 2 + hover.col * step + cell / 2 - scrollX} y={MONTH_H + 2 + hover.row * step + (hover.row < 3 ? cell : 0)} width={width}>
          <div className="text-[12px] text-atlas-ink-2 mb-1 first-letter:uppercase">{fmtLongDay.format(h.date)}</div>
          <div className="flex items-baseline gap-3 metric">
            <span className="text-[16px] font-semibold text-atlas-ink">
              {h.count} <span className="text-[12px] font-normal text-atlas-ink-2">{plural(h.count, 'попытка', 'попытки', 'попыток')}</span>
            </span>
            {h.count > 0 && <span className="text-[12px] text-atlas-ink-2">ср. {h.avg}%</span>}
          </div>
          {h.out && <div className="text-[11.5px] text-atlas-ink-2 mt-1">вне выбранного периода</div>}
        </ChartTip>
      )}
    </div>
  );
}

/** «Все тесты ▾» button with a searchable checklist of tests that have attempts. */
function TestFilter({ tests, selected, onChange }: {
  tests: { key: string; title: string; count: number }[];
  selected: string[];
  onChange: (keys: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (tests.length < 2 && !selected.length) return null;
  const norm = q.trim().toLowerCase();
  const list = norm ? tests.filter((t) => t.title.toLowerCase().includes(norm)) : tests;
  const set = new Set(selected);
  const toggle = (k: string) => onChange(set.has(k) ? selected.filter((x) => x !== k) : [...selected, k]);
  const label = !selected.length
    ? 'Все тесты'
    : selected.length === 1
      ? tests.find((t) => t.key === selected[0])?.title ?? '1 тест'
      : `${selected.length} ${plural(selected.length, 'тест', 'теста', 'тестов')}`;

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className={`progress-filter-btn ${selected.length ? 'is-active' : ''}`}
        aria-expanded={open} aria-haspopup="listbox"
      >
        <Filter size={13} className="shrink-0" />
        <span className="truncate max-w-[160px]">{label}</span>
        <ChevronDown size={13} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="progress-filter-pop">
          <div className="relative mb-2">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-atlas-ink-2 pointer-events-none" />
            <input
              autoFocus value={q} onChange={(e) => setQ(e.target.value)}
              placeholder="Найти тест" className="input !pl-9 !py-2 text-[13.5px]"
            />
          </div>
          <ul className="m-0 p-0 list-none max-h-[300px] overflow-y-auto" role="listbox" aria-multiselectable>
            {list.length === 0 && <li className="text-[13px] text-atlas-ink-2 px-2 py-3">Ничего не нашлось</li>}
            {list.map((t) => (
              <li key={t.key}>
                <button role="option" aria-selected={set.has(t.key)} onClick={() => toggle(t.key)} className="progress-filter-opt">
                  <span className={`progress-filter-check ${set.has(t.key) ? 'is-on' : ''}`}>{set.has(t.key) && <Check size={11} strokeWidth={3} />}</span>
                  <span className="flex-1 min-w-0 truncate text-left">{t.title}</span>
                  <span className="metric text-[11.5px] text-atlas-ink-2 shrink-0">{t.count}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-atlas-border">
            <button onClick={() => onChange([])} disabled={!selected.length} className="btn-ghost btn-sm disabled:opacity-50">Сбросить</button>
            <button onClick={() => setOpen(false)} className="btn-primary btn-sm">Готово</button>
          </div>
        </div>
      )}
    </div>
  );
}
