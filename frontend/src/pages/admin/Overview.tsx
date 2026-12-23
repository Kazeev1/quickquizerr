import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, BookOpen, CalendarDays, CheckCircle2,
  Clock, Coins, Flame, GraduationCap, Hourglass, Languages, MessageCircleQuestion, ShieldAlert,
  Sparkles, Target, Trophy, Upload, UserPlus, Users, UserX, Zap, AlertTriangle,
} from 'lucide-react';
import api from '../../api/client';
import LoadingSpinner from '../../components/LoadingSpinner';
import AiCost, { fmtUsd, type AiCostData } from './AiCost';
import {
  MODE_LABELS, Segmented, TZ, fmtDuration, fmtNum, plural, relTime, shortDate, useWidth,
} from './shared';

interface DayPoint {
  day: string; active: number; new_users: number; attempts: number; avg_pct: number | null; starts: number; ai: number;
}

interface OverviewData {
  range: { days: number; from: string; to: string };
  active: { dau: number; dau_prev: number; wau: number; wau_prev: number; mau: number; mau_prev: number; period: number };
  users: { total: number; verified: number; blocked: number; new_period: number; new_prev: number };
  tests: { total: number; blocked: number; new_period: number; new_prev: number; questions: number };
  attempts: {
    total: number; period: number; prev: number; avg_pct: number | null; avg_pct_prev: number | null;
    time_period: number; starts: number; starts_prev: number; finishes: number; in_progress: number;
  };
  ai: {
    explain: number; ask: number; translate: number; errors: number; total_prev: number; anon: number;
    uploads_ok: number; uploads_error: number; upload_tokens: number;
  };
  /** null: no right to see the money */
  ai_cost: AiCostData | null;
  security: { failed_logins: number; anon_actions: number; logins: number };
  pending: number;
  series: DayPoint[];
  heat: { day: string; active: number; attempts: number }[];
  popular_tests: {
    test_id: number; title: string; university: string; is_blocked: number;
    attempts: number; users: number; avg_pct: number | null; starts: number; last_at: string;
  }[];
  modes: { mode: string; attempts: number; avg_pct: number | null }[];
  top_users: { id: number; username: string; attempts: number; avg_pct: number | null; tests: number; last_at: string; last_seen_at: string | null }[];
  recent_users: { id: number; username: string; email_verified: number; created_at: string }[];
}

export type Days = '7' | '30' | '90' | '365';
export const RANGES: { key: Days; label: string }[] = [
  { key: '7', label: '7 дней' },
  { key: '30', label: '30 дней' },
  { key: '90', label: '90 дней' },
  { key: '365', label: 'Год' },
];

type Metric = 'active' | 'new_users' | 'attempts' | 'ai';
const METRICS: { key: Metric; label: string; unit: [string, string, string] }[] = [
  { key: 'active', label: 'Активные', unit: ['пользователь', 'пользователя', 'пользователей'] },
  { key: 'new_users', label: 'Регистрации', unit: ['регистрация', 'регистрации', 'регистраций'] },
  { key: 'attempts', label: 'Прохождения', unit: ['прохождение', 'прохождения', 'прохождений'] },
  { key: 'ai', label: 'Запросы к ИИ', unit: ['запрос', 'запроса', 'запросов'] },
];

const MODE_ICONS: Record<string, typeof BookOpen> = { normal: BookOpen, sprint: Zap, exam: GraduationCap };

export default function Overview({ onOpenLogs }: {
  /** Missing when the person may not open the journal. */
  onOpenLogs?: (params: Record<string, string>) => void;
}) {
  const [days, setDays] = useState<Days>(() => (localStorage.getItem('adminDays') as Days) || '30');
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState('');
  const [metric, setMetric] = useState<Metric>('active');

  useEffect(() => {
    let alive = true;
    setError('');
    api.get('/admin/overview', { params: { days, tz: TZ } })
      .then(({ data }) => { if (alive) setData(data); })
      .catch((e) => { if (alive) setError(e.response?.data?.error || 'Не удалось загрузить статистику'); });
    localStorage.setItem('adminDays', days);
    return () => { alive = false; };
  }, [days]);

  if (error) return <div className="alert-error">{error}</div>;
  if (!data) return <LoadingSpinner />;

  const d = data;
  const n = d.range.days;
  const periodWord = n === 365 ? 'за год' : `за ${n} ${plural(n, 'день', 'дня', 'дней')}`;
  const aiTotal = d.ai.explain + d.ai.ask + d.ai.translate;
  const completion = d.attempts.starts ? Math.min(100, Math.round((d.attempts.finishes / d.attempts.starts) * 100)) : null;
  const stickiness = d.active.mau ? Math.round((d.active.dau / d.active.mau) * 100) : 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="text-[13px] text-atlas-ink-2">
          Период: <span className="text-atlas-ink font-medium">{shortDate(d.range.from)} — {shortDate(d.range.to)}</span>
          <span className="hidden sm:inline"> · сравнение с предыдущими {n === 365 ? '365 днями' : `${n} ${plural(n, 'днём', 'днями', 'днями')}`}</span>
        </div>
        <Segmented value={days} options={RANGES} onChange={setDays} label="Период" />
      </div>

      {/* KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi icon={Activity} label="DAU · сегодня" value={d.active.dau} unit="вчера" prevLabel={String(d.active.dau_prev)} delta={d.active.dau - d.active.dau_prev} delay={0} />
        <Kpi icon={CalendarDays} label="WAU · 7 дней" value={d.active.wau} unit="пред. неделя" prevLabel={String(d.active.wau_prev)} delta={d.active.wau - d.active.wau_prev} delay={40} />
        <Kpi icon={Users} label="MAU · 30 дней" value={d.active.mau} unit={`DAU/MAU ${stickiness}%`} delta={d.active.mau - d.active.mau_prev} delay={80} />
        <Kpi icon={UserPlus} label="Пользователи" value={d.users.total} unit={`+${d.users.new_period} ${periodWord}`} delta={d.users.new_period - d.users.new_prev} deltaHint="новых к пред. периоду" delay={120} />
        <Kpi icon={CheckCircle2} label="Прохождения" value={d.attempts.period} unit={`${fmtNum(d.attempts.total)} всего`} delta={d.attempts.period - d.attempts.prev} delay={160} />
        <Kpi
          icon={Target} label="Средний результат"
          value={d.attempts.avg_pct != null ? `${d.attempts.avg_pct}%` : '—'}
          unit={periodWord}
          delta={d.attempts.avg_pct != null && d.attempts.avg_pct_prev != null ? d.attempts.avg_pct - d.attempts.avg_pct_prev : null}
          deltaUnit=" п.п." delay={200}
        />
        <Kpi icon={BookOpen} label="Тесты" value={d.tests.total} unit={`${fmtNum(d.tests.questions)} вопр. · +${d.tests.new_period}`} delta={d.tests.new_period - d.tests.new_prev} deltaHint="новых к пред. периоду" delay={240} />
        <Kpi icon={Sparkles} label="Запросы к ИИ" value={aiTotal} unit={periodWord} delta={aiTotal - d.ai.total_prev} delay={280} />
      </div>

      {/* Daily chart */}
      <section className="result-panel up-fade-in">
        <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
          <PanelHead icon={BarChart3} title="По дням" hint={`${METRICS.find((m) => m.key === metric)!.label} ${periodWord}, по вашему часовому поясу`} />
          <Segmented value={metric} options={METRICS} onChange={setMetric} label="Показатель" />
        </div>
        <DailyBars series={d.series} metric={metric} />
      </section>

      {/* Activity grid */}
      <section className="result-panel up-fade-in">
        <PanelHead icon={Flame} title="Активность за год" hint="Сколько разных пользователей заходили каждый день" />
        <HeatGrid heat={d.heat} />
      </section>

      <div className="grid lg:grid-cols-[1.55fr_1fr] gap-4 items-start">
        {/* Popular tests */}
        <section className="result-panel up-fade-in min-w-0">
          <PanelHead icon={Trophy} title="Популярные тесты" hint={`По числу прохождений ${periodWord}`} />
          {d.popular_tests.length === 0 ? (
            <Empty text="Пока никто не проходил тесты в этом периоде" />
          ) : (
            <div className="overflow-x-auto -mx-1">
              <table className="w-full text-[13px] sm:min-w-[520px]">
                <thead>
                  <tr className="text-left text-[11.5px] text-atlas-ink-2">
                    <th className="font-medium px-1 pb-2 w-6">#</th>
                    <th className="font-medium px-1 pb-2">Тест</th>
                    <th className="font-medium px-1 pb-2 text-right">Прох.</th>
                    <th className="font-medium px-1 pb-2 text-right hidden sm:table-cell">Людей</th>
                    <th className="font-medium px-1 pb-2 text-right">Ср. балл</th>
                    <th className="font-medium px-1 pb-2 text-right hidden sm:table-cell" title="Завершённые попытки от начатых">Доходят</th>
                    <th className="px-1 pb-2" />
                  </tr>
                </thead>
                <tbody>
                  {d.popular_tests.map((t, i) => {
                    const max = d.popular_tests[0].attempts || 1;
                    const finish = t.starts ? Math.min(100, Math.round((t.attempts / t.starts) * 100)) : null;
                    return (
                      <tr key={t.test_id} className="border-t border-atlas-border">
                        <td className="px-1 py-2.5 metric text-atlas-ink-2">{i + 1}</td>
                        <td className="px-1 py-2.5 min-w-0 max-w-[160px] sm:max-w-[260px]">
                          <Link to={`/tests/${t.test_id}`} className="font-medium text-atlas-ink hover:text-atlas-accent block truncate" title={t.title}>
                            {t.title}
                          </Link>
                          <span className="progress-meter mt-1.5" style={{ height: 4 }} aria-hidden>
                            <span style={{ width: `${Math.max(4, (t.attempts / max) * 100)}%`, background: 'var(--accent)' }} />
                          </span>
                        </td>
                        <td className="px-1 py-2.5 text-right metric text-atlas-ink">{t.attempts}</td>
                        <td className="px-1 py-2.5 text-right metric text-atlas-ink-2 hidden sm:table-cell">{t.users}</td>
                        <td className="px-1 py-2.5 text-right metric text-atlas-ink">{t.avg_pct != null ? `${t.avg_pct}%` : '—'}</td>
                        <td className="px-1 py-2.5 text-right metric text-atlas-ink-2 hidden sm:table-cell">{finish != null ? `${finish}%` : '—'}</td>
                        <td className="px-1 py-2.5 text-right">
                          {onOpenLogs && (
                            <button
                              className="progress-only-btn" title="Журнал по этому тесту"
                              onClick={() => onOpenLogs({ test_id: String(t.test_id), group: 'tests' })}
                            >
                              <ArrowRight size={13} />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="space-y-4 min-w-0">
          {/* Modes */}
          <section className="result-panel up-fade-in">
            <PanelHead
              icon={GraduationCap} title="Режимы"
              hint={completion != null
                ? `Начато ${d.attempts.starts}, завершено ${d.attempts.finishes} (${completion}%) · сейчас в процессе ${d.attempts.in_progress}`
                : `Сейчас в процессе ${d.attempts.in_progress}`}
            />
            {d.modes.length === 0 ? <Empty text="Нет прохождений" /> : (
              <div className="space-y-3">
                {d.modes.map((m) => {
                  const Icon = MODE_ICONS[m.mode] || BookOpen;
                  const share = Math.round((m.attempts / Math.max(1, d.attempts.period)) * 100);
                  return (
                    <div key={m.mode}>
                      <div className="flex items-center justify-between gap-3 mb-1.5 text-[13px]">
                        <span className="flex items-center gap-2 min-w-0">
                          <Icon size={14} className="text-atlas-ink-2 shrink-0" />
                          <span className="font-medium text-atlas-ink truncate">{MODE_LABELS[m.mode] || m.mode}</span>
                        </span>
                        <span className="metric text-atlas-ink shrink-0">
                          {m.attempts} <span className="text-atlas-ink-2">· {share}% · ср. {m.avg_pct ?? '—'}%</span>
                        </span>
                      </div>
                      <span className="progress-meter" aria-hidden>
                        <span style={{ width: `${Math.max(share, 2)}%`, background: 'var(--accent)' }} />
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* AI */}
          <section className="result-panel up-fade-in">
            <PanelHead icon={Sparkles} title="Использование ИИ" hint={`${periodWord} · из них анонимно ${d.ai.anon}`} />
            <div className="grid grid-cols-3 gap-2 mb-3">
              <MiniStat icon={Sparkles} label="Объяснения" value={d.ai.explain} />
              <MiniStat icon={MessageCircleQuestion} label="Вопросы" value={d.ai.ask} />
              <MiniStat icon={Languages} label="Переводы" value={d.ai.translate} />
            </div>
            <div className="space-y-1.5 text-[13px]">
              <Line icon={Upload} label="Файлов разобрано" value={`${d.ai.uploads_ok}`} />
              <Line icon={Hourglass} label="Токенов на загрузки" value={fmtNum(d.ai.upload_tokens)} />
              {d.ai_cost && (
                <Line
                  icon={Coins} label="Расход, оценка" value={fmtUsd(d.ai_cost.usd)}
                  onClick={() => document.getElementById('ai-cost-title')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                />
              )}
              <Line
                icon={AlertTriangle} label="Ошибки ИИ и загрузок"
                value={`${d.ai.errors + d.ai.uploads_error}`}
                danger={d.ai.errors + d.ai.uploads_error > 0}
                onClick={onOpenLogs && (() => onOpenLogs({ group: 'ai', action: 'ai.error' }))}
              />
            </div>
          </section>
        </div>
      </div>

      {d.ai_cost && <AiCost cost={d.ai_cost} periodWord={periodWord} onOpenLogs={onOpenLogs} />}

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
        <section className="result-panel up-fade-in min-w-0">
          <PanelHead icon={Users} title="Самые активные" hint={`По прохождениям ${periodWord}`} />
          {d.top_users.length === 0 ? <Empty text="Пока никого" /> : (
            <ul className="space-y-0.5">
              {d.top_users.map((u, i) => (
                <li key={u.id}>
                  <button
                    onClick={() => onOpenLogs?.({ user_id: String(u.id) })} disabled={!onOpenLogs}
                    className="w-full flex items-center gap-3 py-2 px-1.5 -mx-1.5 rounded-lg enabled:hover:bg-atlas-surface-2 text-left"
                    title={onOpenLogs && 'Открыть журнал пользователя'}
                  >
                    <span className="num-badge">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-atlas-ink truncate">{u.username}</span>
                      <span className="block text-[12px] text-atlas-ink-2 truncate">
                        {u.tests} {plural(u.tests, 'тест', 'теста', 'тестов')} · был {relTime(u.last_seen_at || u.last_at)}
                      </span>
                    </span>
                    <span className="text-right shrink-0 metric">
                      <span className="block text-[13px] text-atlas-ink">{u.attempts}</span>
                      <span className="block text-[11.5px] text-atlas-ink-2">ср. {u.avg_pct ?? '—'}%</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="result-panel up-fade-in min-w-0">
          <PanelHead icon={UserPlus} title="Новые пользователи" hint={`${d.users.verified} из ${d.users.total} подтвердили email`} />
          {d.recent_users.length === 0 ? <Empty text="Пока никого" /> : (
            <ul className="space-y-0.5">
              {d.recent_users.map((u) => (
                <li key={u.id}>
                  <button
                    onClick={() => onOpenLogs?.({ user_id: String(u.id) })} disabled={!onOpenLogs}
                    className="w-full flex items-center gap-3 py-2 px-1.5 -mx-1.5 rounded-lg enabled:hover:bg-atlas-surface-2 text-left"
                  >
                    <span className="w-7 h-7 rounded-full bg-atlas-accent-soft text-atlas-accent inline-flex items-center justify-center text-[12px] font-semibold shrink-0">
                      {(u.username || '?').slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-atlas-ink truncate">{u.username}</span>
                      <span className="block text-[12px] text-atlas-ink-2">{relTime(u.created_at)}</span>
                    </span>
                    {u.email_verified
                      ? <span className="chip-success">email ✓</span>
                      : <span className="chip">не подтв.</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="result-panel up-fade-in min-w-0 md:col-span-2 lg:col-span-1">
          <PanelHead icon={ShieldAlert} title="Состояние" hint={periodWord} />
          <div className="space-y-1.5 text-[13px]">
            <Line icon={Users} label="Входов в аккаунт" value={fmtNum(d.security.logins)} onClick={onOpenLogs && (() => onOpenLogs({ action: 'login' }))} />
            <Line icon={ShieldAlert} label="Неудачных входов" value={fmtNum(d.security.failed_logins)} danger={d.security.failed_logins > 0} onClick={onOpenLogs && (() => onOpenLogs({ action: 'login_failed' }))} />
            <Line icon={UserX} label="Действий анонимов" value={fmtNum(d.security.anon_actions)} onClick={onOpenLogs && (() => onOpenLogs({ anon: '1' }))} />
            <Line icon={Clock} label="Время в тестах" value={fmtDuration(d.attempts.time_period)} />
            <Line icon={BookOpen} label="Заблокировано тестов" value={String(d.tests.blocked)} />
            <Line icon={UserX} label="Заблокировано людей" value={String(d.users.blocked)} />
            <Line icon={AlertTriangle} label="Вопросов ждут проверки" value={String(d.pending)} danger={d.pending > 0} />
          </div>
        </section>
      </div>
    </div>
  );
}

/* ── Pieces ─────────────────────────────────────────────── */

function Kpi({ icon: Icon, label, value, unit, delta, deltaUnit = '', deltaHint, prevLabel, delay }: {
  icon: typeof Activity; label: string; value: number | string; unit: string;
  delta?: number | null; deltaUnit?: string; deltaHint?: string; prevLabel?: string; delay: number;
}) {
  return (
    <div className="result-panel up-fade-in min-w-0" style={{ animationDelay: `${delay}ms` }}>
      <div className="flex items-center gap-2 mb-3 text-[12.5px] font-medium text-atlas-ink-2 min-w-0">
        <span className="w-7 h-7 rounded-lg hidden sm:inline-flex items-center justify-center bg-atlas-accent-soft text-atlas-accent shrink-0">
          <Icon size={14} />
        </span>
        <Icon size={13} className="sm:hidden text-atlas-accent shrink-0" />
        <span className="truncate">{label}</span>
      </div>
      <div className="metric text-[26px] sm:text-[30px] leading-none font-semibold text-atlas-ink tracking-[-0.02em]">
        {typeof value === 'number' ? fmtNum(value) : value}
      </div>
      <div className="mt-2 flex items-center gap-2 text-[12px] text-atlas-ink-2 min-w-0">
        <span className="truncate" title={unit}>{unit}{prevLabel != null ? ` ${prevLabel}` : ''}</span>
        {delta != null && (
          <span
            className="ml-auto inline-flex items-center gap-0.5 font-medium metric shrink-0"
            style={{ color: delta > 0 ? 'var(--success)' : delta < 0 ? 'var(--danger)' : 'var(--ink-2)' }}
            title={deltaHint || 'Изменение к предыдущему такому же периоду'}
          >
            {delta > 0 ? <ArrowUpRight size={13} /> : delta < 0 ? <ArrowDownRight size={13} /> : null}
            {delta > 0 ? '+' : delta < 0 ? '−' : '±'}{Math.abs(delta)}{deltaUnit}
          </span>
        )}
      </div>
    </div>
  );
}

export function PanelHead({ icon: Icon, title, hint }: { icon: typeof Activity; title: string; hint: string }) {
  return (
    <div className="flex items-start gap-2.5 mb-3 min-w-0">
      <Icon size={15} className="text-atlas-accent mt-[3px] shrink-0" />
      <div className="min-w-0">
        <div className="text-[14px] font-medium text-atlas-ink">{title}</div>
        <div className="text-[12px] text-atlas-ink-2 leading-[1.45]">{hint}</div>
      </div>
    </div>
  );
}

function MiniStat({ icon: Icon, label, value }: { icon: typeof Activity; label: string; value: number }) {
  return (
    <div className="rounded-lg bg-atlas-surface-2 border border-atlas-border px-2.5 py-2 min-w-0">
      <div className="flex items-center gap-1.5 text-[11.5px] text-atlas-ink-2 min-w-0">
        <Icon size={12} className="text-atlas-accent shrink-0" />
        <span className="truncate">{label}</span>
      </div>
      <div className="metric text-[18px] font-semibold text-atlas-ink mt-1">{fmtNum(value)}</div>
    </div>
  );
}

function Line({ icon: Icon, label, value, danger, onClick }: {
  icon: typeof Activity; label: string; value: string; danger?: boolean; onClick?: () => void;
}) {
  const body = (
    <>
      <Icon size={13} className={danger ? 'text-atlas-danger shrink-0' : 'text-atlas-ink-2 shrink-0'} />
      <span className="text-atlas-ink-2 flex-1 text-left truncate">{label}</span>
      <span className={`metric font-medium ${danger ? 'text-atlas-danger' : 'text-atlas-ink'}`}>{value}</span>
      {onClick && <ArrowRight size={12} className="text-atlas-ink-2 shrink-0" />}
    </>
  );
  const cls = 'w-full flex items-center gap-2 py-1.5 px-1.5 -mx-1.5 rounded-md';
  return onClick ? (
    <button className={`${cls} hover:bg-atlas-surface-2`} onClick={onClick}>{body}</button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function Empty({ text }: { text: string }) {
  return <div className="text-[13px] text-atlas-ink-2 py-6 text-center">{text}</div>;
}

/* ── Daily bars ─────────────────────────────────────────── */

export const PAD = { top: 12, right: 8, bottom: 24, left: 34 };
export const fmtDay = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
export const fmtLongDay = new Intl.DateTimeFormat('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' });

export function dayDate(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function niceMax(v: number) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * p >= v) return k * p;
  return 10 * p;
}

function DailyBars({ series, metric }: { series: DayPoint[]; metric: Metric }) {
  const meta = METRICS.find((m) => m.key === metric)!;
  const total = series.reduce((sum, p) => sum + p[metric], 0);

  return (
    <div>
      <DayBars
        series={series} value={(p) => p[metric]} label={meta.label}
        tip={(h) => (
          <>
            <div className="text-[12px] text-atlas-ink-2 mb-1.5 first-letter:uppercase">{fmtLongDay.format(dayDate(h.day))}</div>
            <div className="metric text-[18px] font-semibold text-atlas-ink mb-1.5">
              {h[metric]} <span className="text-[12px] font-normal text-atlas-ink-2">{plural(h[metric], ...meta.unit)}</span>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[12px] text-atlas-ink-2">
              {metric !== 'active' && <span>Активных: <b className="text-atlas-ink font-medium">{h.active}</b></span>}
              {metric !== 'new_users' && <span>Новых: <b className="text-atlas-ink font-medium">{h.new_users}</b></span>}
              {metric !== 'attempts' && <span>Прохожд.: <b className="text-atlas-ink font-medium">{h.attempts}</b></span>}
              {metric !== 'ai' && <span>ИИ: <b className="text-atlas-ink font-medium">{h.ai}</b></span>}
              <span>Начато: <b className="text-atlas-ink font-medium">{h.starts}</b></span>
              {h.avg_pct != null && <span>Ср. балл: <b className="text-atlas-ink font-medium">{h.avg_pct}%</b></span>}
            </div>
          </>
        )}
      />
      <div className="mt-2 text-[12px] text-atlas-ink-2">
        {metric === 'active'
          ? 'Наведите на столбец, чтобы увидеть все показатели дня'
          : <>Всего: <span className="metric text-atlas-ink font-medium">{fmtNum(total)}</span> {plural(total, ...meta.unit)}</>}
      </div>
    </div>
  );
}

/** One bar per day, with a tooltip for the day under the pointer. `parts` splits a bar into coloured pieces, bottom first. */
export function DayBars<P extends { day: string }>({ series, value, label, tip, parts }: {
  series: P[]; value: (p: P) => number; label: string; tip: (p: P) => React.ReactNode;
  parts?: (p: P) => { key: string; value: number; color: string }[];
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const height = width < 520 ? 200 : 240;
  const iw = Math.max(0, width - PAD.left - PAD.right);
  const ih = height - PAD.top - PAD.bottom;
  const n = series.length;
  const values = series.map(value);
  const max = niceMax(Math.max(...values, 0));
  const slot = n ? iw / n : 0;
  const gap = slot > 8 ? 2 : slot > 3 ? 1 : 0;
  const bw = Math.max(1, slot - gap);
  const y = (v: number) => PAD.top + ih - (v / max) * ih;
  const ticks = [0, max / 2, max];

  // X labels: about one per 70px
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 70))));

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const i = Math.floor((e.clientX - box.left - PAD.left) / slot);
    setHover(Math.min(n - 1, Math.max(0, i)));
  };

  const h = hover !== null ? series[hover] : null;

  return (
    <div ref={ref} className="relative select-none" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} className="block overflow-visible" role="img" aria-label={`${label} по дням`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={PAD.left + iw} y1={y(t)} y2={y(t)} stroke="var(--border)" />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="progress-axis">
                {Number.isInteger(t) ? t : t.toFixed(1)}
              </text>
            </g>
          ))}
          {series.map((p, i) => (i % every === 0 || i === n - 1) && (i === n - 1 || n - 1 - i >= every * 0.6) ? (
            <text key={p.day} x={PAD.left + i * slot + slot / 2} y={height - 6} textAnchor="middle" className="progress-axis">
              {fmtDay.format(dayDate(p.day)).replace('.', '')}
            </text>
          ) : null)}
          {series.map((p, i) => {
            const v = values[i];
            if (!v) return null;
            const x0 = PAD.left + i * slot + gap / 2;
            const pieces = (parts?.(p) ?? [{ key: 'all', value: v, color: 'var(--accent)' }]).filter((s) => s.value > 0);
            let below = 0;
            return (
              <g
                key={`${label}-${p.day}`}
                className="progress-bar"
                style={{ animationDelay: `${Math.min(i, 60) * 6}ms` }}
                fillOpacity={hover === null || hover === i ? 1 : 0.45}
              >
                {pieces.map((s, k) => {
                  const base = y(below);
                  below += s.value;
                  const last = k === pieces.length - 1;
                  const full = base - y(below);
                  // Pieces are kept apart by a thin gap; only the top one is rounded
                  const top = y(below) + (last ? 0 : full > 6 ? 2 : full > 2 ? 1 : 0);
                  const r = last ? Math.min(4, bw / 2, base - top) : 0;
                  return (
                    <path
                      key={s.key} fill={s.color}
                      d={`M${x0},${base}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + bw - r}Q${x0 + bw},${top} ${x0 + bw},${top + r}V${base}Z`}
                    />
                  );
                })}
              </g>
            );
          })}
          {h && hover !== null && !value(h) && (
            <line x1={PAD.left + hover * slot + slot / 2} x2={PAD.left + hover * slot + slot / 2} y1={PAD.top} y2={PAD.top + ih} stroke="var(--border-strong)" strokeDasharray="3 3" />
          )}
          <rect
            x={PAD.left} y={0} width={iw} height={height} fill="transparent"
            style={{ touchAction: 'pan-y' }}
            onPointerMove={onMove} onPointerDown={onMove}
            onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover(null); }}
          />
        </svg>
      )}
      {h && hover !== null && (
        <Tip x={PAD.left + hover * slot + slot / 2} y={y(value(h))} width={width}>{tip(h)}</Tip>
      )}
    </div>
  );
}

export function Tip({ x, y, width, children }: { x: number; y: number; width: number; children: React.ReactNode }) {
  const tipW = 250;
  const left = Math.min(Math.max(0, x - tipW / 2), Math.max(0, width - tipW));
  const below = y < 110;
  return (
    <div
      className="progress-tip"
      style={{ left, top: below ? y + 14 : undefined, bottom: below ? undefined : `calc(100% - ${y - 14}px)`, width: tipW }}
    >
      {children}
    </div>
  );
}

/* ── Year activity grid ─────────────────────────────────── */

const WEEKDAYS = ['Пн', '', 'Ср', '', 'Пт', '', ''];
const fmtMonth = new Intl.DateTimeFormat('ru-RU', { month: 'short' });

function HeatGrid({ heat }: { heat: OverviewData['heat'] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ col: number; row: number } | null>(null);
  const [scrollX, setScrollX] = useState(0);
  const LABEL = 26, GAP = 3, MONTH_H = 18;

  const byDay = useMemo(() => new Map(heat.map((h) => [h.day, h])), [heat]);
  const last = heat.length ? dayDate(heat[heat.length - 1].day) : new Date();
  const lastMonday = new Date(last.getFullYear(), last.getMonth(), last.getDate() - ((last.getDay() + 6) % 7));
  const WEEKS = 53;
  const avail = Math.max(0, width - LABEL);
  const cell = Math.min(16, Math.max(10, Math.floor((avail + GAP) / WEEKS) - GAP));
  const step = cell + GAP;

  const cols = useMemo(() => Array.from({ length: WEEKS }, (_, c) => Array.from({ length: 7 }, (_, r) => {
    const date = new Date(lastMonday.getFullYear(), lastMonday.getMonth(), lastMonday.getDate() - (WEEKS - 1 - c) * 7 + r);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const e = byDay.get(key);
    return { date, key, active: e?.active ?? 0, attempts: e?.attempts ?? 0, future: date > last, missing: !e };
  })), [byDay, lastMonday.getTime(), last.getTime()]);

  const max = Math.max(1, ...heat.map((h) => h.active));
  const level = (v: number) => (v === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((v / max) * 4))));
  const activeDays = heat.filter((h) => h.active > 0).length;
  const peak = heat.reduce((b, h) => (h.active > b.active ? h : b), { day: '', active: 0, attempts: 0 });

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
  }, [cell, width]);

  const h = hover ? cols[hover.col]?.[hover.row] : null;
  const gridW = WEEKS * step - GAP;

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
            <div ref={scrollRef} className="activity-scroll" onScroll={(e) => { setScrollX(e.currentTarget.scrollLeft); setHover(null); }}>
              <div style={{ width: gridW }} role="img" aria-label={`Активных дней за год: ${activeDays}`}>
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
                        data-level={level(d.active)}
                        data-out={d.missing ? 1 : undefined}
                        data-today={c === WEEKS - 1 && d.key === heat[heat.length - 1]?.day ? 1 : undefined}
                        data-active={hover && hover.col === c && hover.row === r ? 1 : undefined}
                        style={{ animationDelay: `${Math.min(WEEKS - 1 - c, 40) * 12}ms` }}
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
              {activeDays} {plural(activeDays, 'день', 'дня', 'дней')} с активностью
              {peak.active > 0 && <> · пик {peak.active} {plural(peak.active, 'человек', 'человека', 'человек')}, {fmtDay.format(dayDate(peak.day))}</>}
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
        <Tip x={LABEL + 2 + hover.col * step + cell / 2 - scrollX} y={MONTH_H + 2 + hover.row * step + (hover.row < 3 ? cell : 0)} width={width}>
          <div className="text-[12px] text-atlas-ink-2 mb-1 first-letter:uppercase">{fmtLongDay.format(h.date)}</div>
          <div className="flex items-baseline gap-3 metric">
            <span className="text-[16px] font-semibold text-atlas-ink">
              {h.active} <span className="text-[12px] font-normal text-atlas-ink-2">{plural(h.active, 'активный', 'активных', 'активных')}</span>
            </span>
            <span className="text-[12px] text-atlas-ink-2">{h.attempts} {plural(h.attempts, 'прохождение', 'прохождения', 'прохождений')}</span>
          </div>
        </Tip>
      )}
    </div>
  );
}
