import { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Building2 } from 'lucide-react';
import api from '../../api/client';
import LoadError from '../../components/LoadError';
import LoadingSpinner from '../../components/LoadingSpinner';
import { DayBars, Empty, PanelHead, RANGES, dayDate, fmtLongDay, type Days } from './Overview';
import { Segmented, TZ, fmtNum, plural } from './shared';

interface Numbers { attempts: number; users: number; avg_pct: number | null }
interface Stats extends Numbers { tests: number; by_day: (Numbers & { day: string })[] }
interface University extends Stats { key: string; name: string | null }
interface StatsData { days: string[]; all: Stats; universities: University[] }

type Metric = 'attempts' | 'users' | 'avg_pct' | 'tests';
const METRICS: { key: Metric; label: string }[] = [
  { key: 'attempts', label: 'Прохождения' },
  { key: 'users', label: 'Люди' },
  { key: 'avg_pct', label: 'Балл' },
  { key: 'tests', label: 'Тесты' },
];
const TOP = 7;

const attemptsText = (n: number) => `${fmtNum(n)} ${plural(n, 'прохождение', 'прохождения', 'прохождений')}`;
const usersText = (n: number) => `${fmtNum(n)} ${plural(n, 'человек', 'человека', 'человек')}`;
const testsText = (n: number) => `${fmtNum(n)} ${plural(n, 'тест', 'теста', 'тестов')}`;
const uniName = (u: University) => u.name ?? 'Вуз не указан';

/** The other numbers of the row, so nothing is hidden behind the switch. */
function details(u: University, metric: Metric) {
  return [
    metric !== 'attempts' && attemptsText(u.attempts),
    metric !== 'users' && usersText(u.users),
    metric !== 'avg_pct' && u.avg_pct != null && `ср. ${u.avg_pct}%`,
    metric !== 'tests' && testsText(u.tests),
  ].filter(Boolean).join(' · ');
}

/** Charts of the «Вузы» tab: universities side by side, and attempts by day for all of them or the one picked. */
export default function UniversityStats() {
  const [days, setDays] = useState<Days>(() => (localStorage.getItem('adminDays') as Days) || '30');
  const [data, setData] = useState<StatsData | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [metric, setMetric] = useState<Metric>('attempts');
  const [picked, setPicked] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const chartRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    api.get('/admin/universities/stats', { params: { days, tz: TZ } })
      .then(({ data }) => { if (alive) setData(data); })
      .catch(() => { if (alive) setFailed(true); });
    localStorage.setItem('adminDays', days);
    return () => { alive = false; };
  }, [days, attempt]);

  const sorted = useMemo(
    () => [...(data?.universities || [])].sort((a, b) => (b[metric] ?? -1) - (a[metric] ?? -1) || b.attempts - a.attempts || b.tests - a.tests),
    [data, metric]
  );
  const current = data?.universities.find((u) => u.key === picked) || null;
  const shown: Stats | undefined = current || data?.all;
  const series = useMemo(() => {
    const byDay = new Map(shown?.by_day.map((p) => [p.day, p]));
    return (data?.days || []).map((day) => byDay.get(day) || { day, attempts: 0, users: 0, avg_pct: null });
  }, [data, shown]);

  if (failed) return <LoadError title="Не удалось загрузить статистику" text="Проверьте интернет и попробуйте ещё раз." onRetry={() => setAttempt((n) => n + 1)} />;
  if (!data || !shown) return <LoadingSpinner />;

  const max = metric === 'avg_pct' ? 100 : Math.max(1, ...sorted.map((u) => u[metric] ?? 0));
  const rows = showAll ? sorted : sorted.slice(0, TOP);

  const pick = (key: string) => {
    setPicked(key === picked ? null : key);
    // On a phone the chart is below the list
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    chartRef.current?.scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' });
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Segmented value={days} options={RANGES} onChange={setDays} label="Период" />
      </div>
      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <section className="result-panel up-fade-in min-w-0">
          <PanelHead icon={Building2} title="Сравнение вузов" hint="Нажмите на вуз, чтобы увидеть его по дням" />
          <div className="mb-3 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
            <Segmented value={metric} options={METRICS} onChange={setMetric} label="Показатель" />
          </div>
          {rows.length === 0 ? <Empty text="Тестов пока нет" /> : (
            <ul className="m-0 p-0 list-none">
              {rows.map((u) => {
                const v = u[metric];
                const dim = current && current.key !== u.key;
                return (
                  <li key={u.key}>
                    <button
                      onClick={() => pick(u.key)} aria-pressed={current?.key === u.key}
                      className={`w-full text-left py-2.5 px-2 rounded-lg hover:bg-atlas-surface-2 ${current?.key === u.key ? 'bg-atlas-surface-2' : ''}`}
                    >
                      <span className="flex items-baseline justify-between gap-3 text-[13px]">
                        <span className={`font-medium truncate ${u.name ? 'text-atlas-ink' : 'text-atlas-ink-2'}`} title={uniName(u)}>{uniName(u)}</span>
                        <span className="metric font-semibold text-atlas-ink shrink-0">
                          {v == null ? '—' : metric === 'avg_pct' ? `${v}%` : fmtNum(v)}
                        </span>
                      </span>
                      <span className="progress-meter my-1.5" style={{ height: 10 }} aria-hidden>
                        {!!v && (
                          <span
                            key={metric}
                            style={{ width: `${Math.max(1.5, (v / max) * 100)}%`, background: 'var(--accent)', opacity: dim ? 0.45 : 1 }}
                          />
                        )}
                      </span>
                      <span className="block text-[12px] text-atlas-ink-2">{details(u, metric)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {sorted.length > TOP && (
            <button className="btn-ghost btn-sm mt-2" onClick={() => setShowAll((s) => !s)}>
              {showAll ? 'Свернуть' : `Показать ещё ${sorted.length - TOP}`}
            </button>
          )}
        </section>

        <section ref={chartRef} className="result-panel up-fade-in min-w-0 lg:sticky lg:top-20 scroll-mt-20 scroll-mb-4">
          <div className="flex items-start justify-between gap-3">
            <PanelHead icon={BarChart3} title="Прохождения по дням" hint={current ? uniName(current) : 'Все вузы'} />
            {current && <button className="btn-secondary btn-sm shrink-0" onClick={() => setPicked(null)}>Все вузы</button>}
          </div>
          <DayBars
            key={`${days}-${picked}`}
            series={series} value={(p) => p.attempts} label="Прохождения"
            tip={(p) => (
              <>
                <div className="text-[12px] text-atlas-ink-2 mb-1.5 first-letter:uppercase">{fmtLongDay.format(dayDate(p.day))}</div>
                <div className="metric text-[14px] font-semibold text-atlas-ink">{attemptsText(p.attempts)}</div>
                {p.attempts > 0 && (
                  <div className="text-[12px] text-atlas-ink-2">{usersText(p.users)}{p.avg_pct != null && ` · ср. ${p.avg_pct}%`}</div>
                )}
              </>
            )}
          />
          <div className="mt-2 text-[12px] text-atlas-ink-2">
            Всего: {attemptsText(shown.attempts)} · {usersText(shown.users)}{shown.avg_pct != null && ` · ср. ${shown.avg_pct}%`}
          </div>
        </section>
      </div>
    </div>
  );
}
