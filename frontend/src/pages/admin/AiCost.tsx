import { useState } from 'react';
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Bot, Coins, Cpu, FileSearch, GitCompare, Hash,
  Info, Languages, MessageCircleQuestion, PencilLine, Receipt, Sparkles, Users, type LucideIcon,
} from 'lucide-react';
import { fmtNum, plural, shortDate, useWidth } from './shared';
import { Empty, PanelHead, Tip, dayDate, fmtDay, fmtLongDay, PAD } from './Overview';

export interface AiCostData {
  estimate: boolean;
  usd: number; usd_prev: number;
  requests: number; requests_prev: number;
  avg_usd: number; avg_usd_prev: number;
  prompt_tokens: number; cached_tokens: number; completion_tokens: number;
  unpriced_requests: number;
  series: { day: string; usd: number; requests: number }[];
  by_model: {
    model: string; role: 'luna' | 'sol' | null; requests: number;
    prompt_tokens: number; cached_tokens: number; completion_tokens: number;
    usd: number | null; price: { input: number; cached: number; output: number } | null;
  }[];
  by_kind: { kind: string; requests: number; usd: number; prompt_tokens: number; completion_tokens: number }[];
  top_users: { id: number | null; username: string | null; requests: number; usd: number }[];
  tracked_since: string | null;
}

const KIND_META: Record<string, { label: string; icon: LucideIcon }> = {
  extract: { label: 'Извлечение вопросов из файлов', icon: FileSearch },
  compare: { label: 'Сравнение файлов', icon: GitCompare },
  explain: { label: 'Объяснения', icon: Sparkles },
  ask: { label: 'Вопросы по теме (чат)', icon: MessageCircleQuestion },
  translate: { label: 'Переводы', icon: Languages },
  check: { label: 'Проверка письменных ответов', icon: PencilLine },
  other: { label: 'Другое', icon: Bot },
};

const ROLE_LABEL = { luna: 'Luna · разбор, объяснения, чат, переводы', sol: 'Sol · поиск ответов' };

/** $12.40, $0.036, $0.00014: more digits for small sums, so a cheap request is not shown as $0.00 */
export function fmtUsd(v: number | null | undefined) {
  if (v == null) return '—';
  if (v === 0) return '$0';
  const a = Math.abs(v);
  const digits = a >= 100 ? 0 : a >= 1 ? 2 : a >= 0.01 ? 3 : null;
  const s = digits != null
    ? a.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : a.toLocaleString('ru-RU', { minimumSignificantDigits: 2, maximumSignificantDigits: 2 });
  return `${v < 0 ? '−' : ''}$${s}`;
}

const usdPrice = (v: number) => `$${v < 0.1 && v > 0 ? v.toFixed(3) : v.toFixed(2)}`;

const fmtTokens = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} млн`
    : n >= 1e4 ? `${Math.round(n / 1e3).toLocaleString('ru-RU')} тыс.`
      : fmtNum(n);

function pctChange(cur: number, prev: number) {
  if (!prev) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

export default function AiCost({ cost, periodWord, onOpenLogs }: {
  cost: AiCostData; periodWord: string; onOpenLogs?: (params: Record<string, string>) => void;
}) {
  const c = cost;
  const totalKindUsd = c.by_kind.reduce((s, k) => s + k.usd, 0) || 1;
  const maxUser = c.top_users[0]?.usd || 1;

  return (
    <section className="result-panel up-fade-in" aria-labelledby="ai-cost-title">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-1">
        <div className="flex items-start gap-2.5 min-w-0">
          <Coins size={15} className="text-atlas-accent mt-[3px] shrink-0" />
          <div className="min-w-0">
            <div id="ai-cost-title" className="text-[14px] font-medium text-atlas-ink flex items-center gap-2 flex-wrap">
              Расход на ИИ
              <span className="chip-accent" title="Токены × цены OpenAI за 1 млн токенов. Реальный счёт может отличаться (налоги, скидки, округление).">оценка</span>
            </div>
            <div className="text-[12px] text-atlas-ink-2 leading-[1.45]">
              {periodWord} · по ценам OpenAI за токены, в долларах
            </div>
          </div>
        </div>
      </div>

      {/* Totals */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 mt-3 mb-4">
        <CostStat
          icon={Receipt} label="Итого" value={fmtUsd(c.usd)} wide
          sub={`пред. период ${fmtUsd(c.usd_prev)}`} change={pctChange(c.usd, c.usd_prev)} strong
        />
        <CostStat
          icon={Coins} label="Ср. цена запроса" value={fmtUsd(c.avg_usd)}
          sub={`пред. ${fmtUsd(c.avg_usd_prev)}`} change={pctChange(c.avg_usd, c.avg_usd_prev)}
        />
        <CostStat
          icon={Hash} label="Обращений к API" value={fmtNum(c.requests)}
          sub={`пред. ${fmtNum(c.requests_prev)}`} change={pctChange(c.requests, c.requests_prev)}
        />
        <CostStat
          icon={Cpu} label="Токены вход / выход"
          value={`${fmtTokens(c.prompt_tokens)} / ${fmtTokens(c.completion_tokens)}`}
          sub={c.cached_tokens ? `из входа в кэше ${fmtTokens(c.cached_tokens)}` : 'вход дешевле выхода'}
          small wide
        />
      </div>

      {/* Per day */}
      <div className="mb-5">
        <div className="flex items-center gap-2 text-[12.5px] font-medium text-atlas-ink-2 mb-2">
          <BarChart3 size={13} className="text-atlas-accent" /> По дням
        </div>
        <CostBars series={c.series} />
      </div>

      <div className="grid lg:grid-cols-3 gap-5">
        {/* By kind */}
        <div className="min-w-0">
          <PanelHead icon={Sparkles} title="По типам запросов" hint="Сколько стоит каждый вид работы ИИ" />
          {c.by_kind.length === 0 ? <Empty text="Запросов к ИИ не было" /> : (
            <div className="space-y-3">
              {c.by_kind.map((k) => {
                const meta = KIND_META[k.kind] || KIND_META.other;
                const share = Math.round((k.usd / totalKindUsd) * 100);
                return (
                  <div key={k.kind}>
                    <div className="flex items-center justify-between gap-3 mb-1.5 text-[13px]">
                      <span className="flex items-center gap-2 min-w-0">
                        <meta.icon size={14} className="text-atlas-ink-2 shrink-0" />
                        <span className="font-medium text-atlas-ink truncate" title={meta.label}>{meta.label}</span>
                      </span>
                      <span className="metric text-atlas-ink shrink-0">{fmtUsd(k.usd)}</span>
                    </div>
                    <span className="progress-meter" aria-hidden>
                      <span style={{ width: `${Math.max(share, 2)}%`, background: 'var(--accent)' }} />
                    </span>
                    <div className="mt-1 text-[11.5px] text-atlas-ink-2 metric">
                      {share}% · {fmtNum(k.requests)} {plural(k.requests, 'обращение', 'обращения', 'обращений')} · ≈{fmtUsd(k.requests ? k.usd / k.requests : 0)} за одно
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* By model */}
        <div className="min-w-0">
          <PanelHead icon={Cpu} title="По моделям" hint="Цены за 1 млн токенов: вход · кэш · выход" />
          {c.by_model.length === 0 ? <Empty text="Нет данных" /> : (
            <ul className="space-y-2">
              {c.by_model.map((m) => (
                <li key={m.model} className="rounded-lg bg-atlas-surface-2 border border-atlas-border px-3 py-2.5 min-w-0">
                  <div className="flex items-center justify-between gap-3">
                    <span className="metric text-[13px] font-medium text-atlas-ink truncate" title={m.model}>{m.model}</span>
                    <span className="metric text-[14px] font-semibold text-atlas-ink shrink-0">{fmtUsd(m.usd)}</span>
                  </div>
                  {m.role && <div className="text-[11.5px] text-atlas-ink-2 mt-0.5 truncate">{ROLE_LABEL[m.role]}</div>}
                  <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11.5px] text-atlas-ink-2 metric">
                    <span>Обращений: <b className="text-atlas-ink font-medium">{fmtNum(m.requests)}</b></span>
                    <span>Вход: <b className="text-atlas-ink font-medium">{fmtTokens(m.prompt_tokens)}</b></span>
                    <span>Выход: <b className="text-atlas-ink font-medium">{fmtTokens(m.completion_tokens)}</b></span>
                    <span>Кэш: <b className="text-atlas-ink font-medium">{fmtTokens(m.cached_tokens)}</b></span>
                  </div>
                  <div className="mt-1.5 text-[11.5px] metric">
                    {m.price
                      ? <span className="text-atlas-ink-2">{usdPrice(m.price.input)} · {usdPrice(m.price.cached)} · {usdPrice(m.price.output)}</span>
                      : <span className="text-atlas-danger">Нет цены: задайте её в OPENAI_PRICES</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Top users */}
        <div className="min-w-0">
          <PanelHead icon={Users} title="Больше всех потратили" hint="Сумма по всем запросам человека" />
          {c.top_users.length === 0 ? <Empty text="Пока никого" /> : (
            <ul className="space-y-0.5">
              {c.top_users.map((u, i) => (
                <li key={u.id ?? 'anon'}>
                  <button
                    disabled={!onOpenLogs}
                    onClick={() => onOpenLogs?.(u.id ? { user_id: String(u.id), group: 'ai' } : { anon: '1', group: 'ai' })}
                    className="w-full flex items-center gap-3 py-2 px-1.5 -mx-1.5 rounded-lg enabled:hover:bg-atlas-surface-2 text-left"
                    title={onOpenLogs && 'Запросы к ИИ в журнале'}
                  >
                    <span className="num-badge">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-[13px] font-medium truncate ${u.id ? 'text-atlas-ink' : 'text-atlas-ink-2 italic'}`}>
                        {u.username || 'Без входа (анонимы)'}
                      </span>
                      <span className="progress-meter mt-1" style={{ height: 4 }} aria-hidden>
                        <span style={{ width: `${Math.max(4, (u.usd / maxUser) * 100)}%`, background: 'var(--accent)' }} />
                      </span>
                    </span>
                    <span className="text-right shrink-0 metric">
                      <span className="block text-[13px] text-atlas-ink">{fmtUsd(u.usd)}</span>
                      <span className="block text-[11.5px] text-atlas-ink-2">{fmtNum(u.requests)} обр.</span>
                    </span>
                    <ArrowRight size={12} className="text-atlas-ink-2 shrink-0 hidden sm:block" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-atlas-border flex items-start gap-2 text-[12px] text-atlas-ink-2 leading-[1.5]">
        <Info size={13} className="shrink-0 mt-[2px]" />
        <span>
          Оценка по токенам, которые вернул OpenAI, и ценам за 1 млн токенов (меняются в переменных окружения OPENAI_PRICE_LUNA и OPENAI_PRICE_SOL).
          Загрузки файлов посчитаны за всю историю
          {c.tracked_since
            ? <>, объяснения, чат, переводы и сравнения — с {shortDate(c.tracked_since).replace(/\.$/, '')}.</>
            : <>, объяснения, чат, переводы и сравнения — с момента этого обновления.</>}
          {c.unpriced_requests > 0 && <> {fmtNum(c.unpriced_requests)} {plural(c.unpriced_requests, 'обращение', 'обращения', 'обращений')} к модели без цены не вошли в сумму.</>}
        </span>
      </div>
    </section>
  );
}

function CostStat({ icon: Icon, label, value, sub, change, strong, small, wide }: {
  icon: LucideIcon; label: string; value: string; sub: string; change?: number | null; strong?: boolean; small?: boolean; wide?: boolean;
}) {
  return (
    // wide: the whole row on phones, so long numbers are not cut
    <div className={`rounded-lg border px-3 py-2.5 min-w-0 ${wide ? 'col-span-2 lg:col-span-1' : ''} ${strong ? 'bg-atlas-accent-soft border-atlas-accent-line' : 'bg-atlas-surface-2 border-atlas-border'}`}>
      <div className="flex items-center gap-1.5 text-[11.5px] text-atlas-ink-2 min-w-0">
        <Icon size={12} className="text-atlas-accent shrink-0" />
        <span className="truncate">{label}</span>
      </div>
      <div className={`metric font-semibold text-atlas-ink mt-1 truncate ${small ? 'text-[15px] sm:text-[17px]' : 'text-[20px] sm:text-[22px]'}`}>
        {value}
      </div>
      <div className="mt-1 flex items-center flex-wrap gap-x-2 text-[11.5px] text-atlas-ink-2 min-w-0">
        <span className="min-w-0 break-words">{sub}</span>
        {change != null && (
          // Spending more is not good or bad by itself, so the change stays neutral in colour
          <span className="ml-auto inline-flex items-center font-medium metric shrink-0 text-atlas-ink" title="К предыдущему такому же периоду">
            {change > 0 ? <ArrowUpRight size={12} /> : change < 0 ? <ArrowDownRight size={12} /> : null}
            {change > 0 ? '+' : change < 0 ? '−' : '±'}{Math.abs(change)}%
          </span>
        )}
      </div>
    </div>
  );
}

/* ── $ per day ──────────────────────────────────────────── */

function niceMaxUsd(v: number) {
  if (v <= 0) return 0.01;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * p >= v - 1e-12) return k * p;
  return 10 * p;
}

function axisUsd(v: number) {
  if (v === 0) return '$0';
  const s = v >= 1 ? v.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) : v.toLocaleString('ru-RU', { maximumSignificantDigits: 2 });
  return `$${s}`;
}

function CostBars({ series }: { series: AiCostData['series'] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { ...PAD, left: 52 };
  const height = width < 520 ? 170 : 200;
  const iw = Math.max(0, width - pad.left - pad.right);
  const ih = height - pad.top - pad.bottom;
  const n = series.length;
  const max = niceMaxUsd(Math.max(...series.map((p) => p.usd), 0));
  const slot = n ? iw / n : 0;
  const gap = slot > 8 ? 2 : slot > 3 ? 1 : 0;
  const bw = Math.max(1, slot - gap);
  const y = (v: number) => pad.top + ih - (v / max) * ih;
  const ticks = [0, max / 2, max];
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 70))));
  const peak = series.reduce((best, p) => (p.usd > best.usd ? p : best), { day: '', usd: 0, requests: 0 });

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const i = Math.floor((e.clientX - box.left - pad.left) / slot);
    setHover(Math.min(n - 1, Math.max(0, i)));
  };
  const h = hover !== null ? series[hover] : null;

  return (
    <div>
      <div ref={ref} className="relative select-none" style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height} className="block overflow-visible" role="img" aria-label="Расход на ИИ по дням, в долларах">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.left} x2={pad.left + iw} y1={y(t)} y2={y(t)} stroke="var(--border)" />
                <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="progress-axis">{axisUsd(t)}</text>
              </g>
            ))}
            {series.map((p, i) => (i % every === 0 || i === n - 1) && (i === n - 1 || n - 1 - i >= every * 0.6) ? (
              <text key={p.day} x={pad.left + i * slot + slot / 2} y={height - 6} textAnchor="middle" className="progress-axis">
                {fmtDay.format(dayDate(p.day)).replace('.', '')}
              </text>
            ) : null)}
            {series.map((p, i) => {
              if (!p.usd) return null;
              const top = Math.min(y(p.usd), pad.top + ih - 1.5);
              const hgt = pad.top + ih - top;
              const r = Math.min(4, bw / 2, hgt);
              const x0 = pad.left + i * slot + gap / 2;
              return (
                <path
                  key={p.day}
                  className="progress-bar"
                  style={{ animationDelay: `${Math.min(i, 60) * 6}ms` }}
                  d={`M${x0},${pad.top + ih}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + bw - r}Q${x0 + bw},${top} ${x0 + bw},${top + r}V${pad.top + ih}Z`}
                  fill="var(--accent)"
                  fillOpacity={hover === null || hover === i ? 1 : 0.45}
                />
              );
            })}
            {h && hover !== null && !h.usd && (
              <line x1={pad.left + hover * slot + slot / 2} x2={pad.left + hover * slot + slot / 2} y1={pad.top} y2={pad.top + ih} stroke="var(--border-strong)" strokeDasharray="3 3" />
            )}
            <rect
              x={pad.left} y={0} width={iw} height={height} fill="transparent"
              style={{ touchAction: 'pan-y' }}
              onPointerMove={onMove} onPointerDown={onMove}
              onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover(null); }}
            />
          </svg>
        )}
        {h && hover !== null && (
          <Tip x={pad.left + hover * slot + slot / 2} y={y(h.usd)} width={width}>
            <div className="text-[12px] text-atlas-ink-2 mb-1.5 first-letter:uppercase">{fmtLongDay.format(dayDate(h.day))}</div>
            <div className="metric text-[18px] font-semibold text-atlas-ink mb-1">{fmtUsd(h.usd)}</div>
            <div className="text-[12px] text-atlas-ink-2">
              {fmtNum(h.requests)} {plural(h.requests, 'обращение', 'обращения', 'обращений')}
              {h.requests > 0 && <> · ≈{fmtUsd(h.usd / h.requests)} за одно</>}
            </div>
          </Tip>
        )}
      </div>
      <div className="mt-2 text-[12px] text-atlas-ink-2">
        {peak.usd > 0
          ? <>Самый дорогой день: <span className="text-atlas-ink font-medium">{fmtLongDay.format(dayDate(peak.day))}</span>, <span className="metric text-atlas-ink font-medium">{fmtUsd(peak.usd)}</span></>
          : 'В этом периоде расходов не было'}
      </div>
    </div>
  );
}
