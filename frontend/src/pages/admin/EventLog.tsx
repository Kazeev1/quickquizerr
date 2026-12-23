import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronDown, ChevronLeft, ChevronRight, RefreshCw, Search, UserX, X, CheckCircle2, Hourglass,
  CircleSlash, User, BookOpen, CalendarDays,
} from 'lucide-react';
import api from '../../api/client';
import { useAuth } from '../../contexts/AuthContext';
import { permissionName } from '../../lib/permissions';
import LoadingSpinner from '../../components/LoadingSpinner';
import {
  AI_KINDS, GROUPS, MODE_LABELS, TZ, actionMeta, fmtDuration, fmtNum, fullTime, plural, relTime,
} from './shared';

interface EventItem {
  id: number;
  action: string;
  created_at: string;
  ip: string | null;
  user: { id: number; username: string | null; email: string | null; role: string | null; deleted: boolean } | null;
  test: { id: number; title: string | null; exists: boolean; blocked: boolean } | null;
  details: Record<string, any>;
  attempt?:
    | { status: 'finished'; result_id: number; score: number; total: number; pct: number; time_spent: number; finished_at: string }
    | { status: 'in_progress'; answered: number; total: number; updated_at: string }
    | { status: 'dropped' }
    | null;
}

interface EventsResponse {
  events: EventItem[];
  total: number;
  page: number;
  pages: number;
  limit: number;
  groups: Record<string, number>;
  ai_kinds: Record<string, number>;
  actions: string[];
  filter_user: { id: number; username: string | null; email?: string } | null;
  filter_test: { id: number; title: string | null } | null;
}

export type LogFilters = Record<string, string>;

/** Filter keys kept in the URL: group, kind, action, user_id, user, anon, test_id, test, from, to, page */
export default function EventLog({ filters, onChange }: { filters: LogFilters; onChange: (f: LogFilters) => void }) {
  const [data, setData] = useState<EventsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [userText, setUserText] = useState(filters.user || '');
  const [testText, setTestText] = useState(filters.test || '');
  const [open, setOpen] = useState<Set<number>>(new Set());
  const topRef = useRef<HTMLDivElement>(null);
  // The server hides the work of the admin and moderators from everyone but the admin
  const isAdmin = useAuth().user?.role === 'admin';

  const set = (patch: LogFilters) => {
    const next: LogFilters = { ...filters, ...patch };
    if (!('page' in patch)) delete next.page;
    for (const k of Object.keys(next)) if (!next[k]) delete next[k];
    onChange(next);
  };

  // Text search applies after a short pause
  useEffect(() => {
    const t = setTimeout(() => {
      if ((filters.user || '') !== userText.trim() || (filters.test || '') !== testText.trim()) {
        set({ user: userText.trim(), test: testText.trim() });
      }
    }, 350);
    return () => clearTimeout(t);
  }, [userText, testText]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    api.get('/admin/events', { params: { ...filters, tz: TZ, limit: 50 } })
      .then(({ data }) => { if (alive) setData(data); })
      .catch((e) => { if (alive) setError(e.response?.data?.error || 'Не удалось загрузить журнал'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [JSON.stringify(filters), reload]);

  const group = filters.action ? '' : filters.group || 'all';
  const hasFilters = Object.keys(filters).some((k) => k !== 'page');

  const goPage = (p: number) => {
    set({ page: p > 1 ? String(p) : '' });
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const toggle = (id: number) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  return (
    <div ref={topRef} className="space-y-3 scroll-mt-20">
      {/* Type chips */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1" style={{ scrollbarWidth: 'none' }}>
        {GROUPS.filter((g) => isAdmin || g.key !== 'admin').map((g) => {
          const count = data?.groups[g.key] ?? null;
          const active = group === g.key;
          return (
            <button
              key={g.key}
              onClick={() => set({ group: g.key === 'all' ? '' : g.key, kind: '', action: '' })}
              className={`log-chip ${active ? 'is-active' : ''}`}
            >
              {g.label}
              {count != null && <span className="metric log-chip-count">{fmtNum(count)}</span>}
            </button>
          );
        })}
      </div>

      {/* Kinds of AI requests */}
      {group === 'ai' && (
        <div
          className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1" style={{ scrollbarWidth: 'none' }}
          role="group" aria-label="Тип обращения к ИИ"
        >
          {AI_KINDS.map((k) => {
            const count = (k.key ? data?.ai_kinds[k.key] : data?.groups.ai) ?? null;
            const active = (filters.kind || '') === k.key;
            return (
              <button
                key={k.key}
                onClick={() => set({ kind: k.key })}
                aria-pressed={active}
                className={`log-chip ${active ? 'is-active' : ''}`}
              >
                {k.label}
                {count != null && <span className="metric log-chip-count">{fmtNum(count)}</span>}
              </button>
            );
          })}
        </div>
      )}

      {/* Filters */}
      <div className="result-panel grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto_auto] gap-2.5 items-center">
        <label className="relative block">
          <User size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-atlas-ink-2 pointer-events-none" />
          <input
            className="input pl-9" placeholder="Пользователь: имя или email"
            value={filters.user_id ? '' : userText}
            disabled={!!filters.user_id || filters.anon === '1'}
            onChange={(e) => setUserText(e.target.value)}
          />
        </label>
        <label className="relative block">
          <BookOpen size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-atlas-ink-2 pointer-events-none" />
          <input
            className="input pl-9" placeholder="Тест: название"
            value={filters.test_id ? '' : testText}
            disabled={!!filters.test_id}
            onChange={(e) => setTestText(e.target.value)}
          />
        </label>
        <div className="flex items-center gap-2 min-w-0 sm:col-span-2 lg:col-span-1">
          <CalendarDays size={14} className="text-atlas-ink-2 shrink-0" />
          <input type="date" className="input py-2 min-w-0 flex-1" value={filters.from || ''} max={filters.to || undefined}
            onChange={(e) => set({ from: e.target.value })} aria-label="Дата с" />
          <span className="text-atlas-ink-2">—</span>
          <input type="date" className="input py-2 min-w-0 flex-1" value={filters.to || ''} min={filters.from || undefined}
            onChange={(e) => set({ to: e.target.value })} aria-label="Дата по" />
        </div>
        <label className="flex items-center gap-2 text-[13px] text-atlas-ink-2 cursor-pointer select-none whitespace-nowrap">
          <input
            type="checkbox" className="w-4 h-4 accent-[var(--accent)]"
            checked={filters.anon === '1'}
            onChange={(e) => { setUserText(''); set({ anon: e.target.checked ? '1' : '', user_id: '', user: '' }); }}
          />
          Только анонимы
        </label>
        <div className="flex gap-2 justify-end">
          {hasFilters && (
            <button
              className="btn-secondary btn-sm"
              onClick={() => { setUserText(''); setTestText(''); onChange({}); }}
            >
              <X size={13} /> Сбросить
            </button>
          )}
          <button onClick={() => setReload((r) => r + 1)} className="btn-secondary btn-sm" title="Обновить">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Active filter chips */}
      {(filters.user_id || filters.test_id || filters.action) && (
        <div className="flex flex-wrap gap-2">
          {filters.user_id && (
            <FilterChip
              icon={User}
              text={data?.filter_user?.username || `Пользователь #${filters.user_id}`}
              onClear={() => set({ user_id: '' })}
            />
          )}
          {filters.test_id && (
            <FilterChip
              icon={BookOpen}
              text={data?.filter_test?.title || `Тест #${filters.test_id}`}
              onClear={() => set({ test_id: '' })}
            />
          )}
          {filters.action && (
            <FilterChip icon={Search} text={actionMeta(filters.action).label} onClear={() => set({ action: '' })} />
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <div className="text-[13px] text-atlas-ink-2">
          {data ? <>Найдено <span className="metric text-atlas-ink font-medium">{fmtNum(data.total)}</span> {plural(data.total, 'событие', 'события', 'событий')}</> : ' '}
        </div>
        {data && data.pages > 1 && <Pager page={data.page} pages={data.pages} onPage={goPage} compact />}
      </div>

      {error && <div className="alert-error">{error}</div>}

      {loading && !data ? <LoadingSpinner /> : data && (
        <div className={`card overflow-hidden transition-opacity ${loading ? 'opacity-60' : ''}`}>
          {data.events.length === 0 ? (
            <div className="text-center py-14 text-[13px] text-atlas-ink-2">Ничего не найдено. Попробуйте изменить фильтры.</div>
          ) : (
            <ul>
              {data.events.map((ev) => (
                <EventRow
                  key={ev.id} ev={ev} open={open.has(ev.id)} onToggle={() => toggle(ev.id)}
                  onUser={(id) => { setUserText(''); set({ user_id: String(id), user: '', anon: '' }); }}
                  onTest={(id) => { setTestText(''); set({ test_id: String(id), test: '' }); }}
                  onAction={(a) => set({ action: a, group: '', kind: '' })}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {data && data.pages > 1 && (
        <div className="flex justify-center pt-1">
          <Pager page={data.page} pages={data.pages} onPage={goPage} />
        </div>
      )}
    </div>
  );
}

function FilterChip({ icon: Icon, text, onClear }: { icon: typeof User; text: string; onClear: () => void }) {
  return (
    <span className="chip-accent normal-case tracking-normal text-[12px] font-medium py-1 pl-2 pr-1 gap-1.5">
      <Icon size={12} />
      <span className="max-w-[220px] truncate">{text}</span>
      <button onClick={onClear} className="rounded p-0.5 hover:bg-atlas-accent hover:text-atlas-accent-ink" aria-label="Убрать фильтр">
        <X size={12} />
      </button>
    </span>
  );
}

export function Pager({ page, pages, onPage, compact }: { page: number; pages: number; onPage: (p: number) => void; compact?: boolean }) {
  const nums: (number | '…')[] = [];
  if (!compact) {
    const add = (p: number) => { if (!nums.includes(p)) nums.push(p); };
    add(1);
    if (page > 3) nums.push('…');
    for (let p = Math.max(2, page - 1); p <= Math.min(pages - 1, page + 1); p++) add(p);
    if (page < pages - 2) nums.push('…');
    if (pages > 1) add(pages);
  }
  return (
    <div className="flex items-center gap-1">
      <button className="log-page" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Назад"><ChevronLeft size={14} /></button>
      {compact ? (
        <span className="text-[12.5px] text-atlas-ink-2 px-1.5 metric">{page} / {pages}</span>
      ) : nums.map((p, i) => p === '…'
        ? <span key={`d${i}`} className="px-1 text-atlas-ink-2">…</span>
        : <button key={p} className={`log-page metric ${p === page ? 'is-active' : ''}`} onClick={() => onPage(p)}>{p}</button>)}
      <button className="log-page" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Вперёд"><ChevronRight size={14} /></button>
    </div>
  );
}

/* ── One event ──────────────────────────────────────────── */

const DETAIL_LABELS: Record<string, string> = {
  mode: 'Режим', questions: 'Вопросов', count: 'Вопросов', shuffle: 'Перемешивание', answered: 'Отвечено',
  score: 'Верно', total: 'Всего', pct: 'Результат', time_spent: 'Время', result_id: 'Результат №',
  title: 'Название', files: 'Файлов', size_kb: 'Размер, КБ', tokens: 'Токенов', added: 'Добавлено',
  skipped: 'Пропущено', unique: 'Уникальных', tests: 'Тестов', error: 'Ошибка', lang: 'Язык',
  question: 'Вопрос', user_question: 'Вопрос пользователя', question_id: 'ID вопроса', folder_id: 'ID папки',
  name: 'Название', task: 'Задача', passed: 'Пройдено проверок', reason: 'Причина', email: 'Email',
  kind: 'Тип', target_id: 'ID пользователя', target_name: 'Пользователь', target_email: 'Email', blocked: 'Заблокирован',
  old_name: 'Прежний ник', old_email: 'Прежний email', granted: 'Выданы права', revoked: 'Сняты права', answer_changed: 'Изменён ответ', test_id: 'ID теста', test_title: 'Тест',
};

const REASONS: Record<string, string> = { user_not_found: 'нет такого email', wrong_password: 'неверный пароль' };

function detailValue(k: string, v: any): string {
  if (typeof v === 'boolean') return v ? 'да' : 'нет';
  if (k === 'mode') return MODE_LABELS[v] || String(v);
  if (k === 'time_spent') return fmtDuration(Number(v) || 0);
  if (k === 'pct') return `${v}%`;
  if (k === 'reason') return REASONS[v] || String(v);
  if ((k === 'granted' || k === 'revoked') && Array.isArray(v)) return v.map(permissionName).join(', ') || 'нет';
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(', ');
  if (v && typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function EventRow({ ev, open, onToggle, onUser, onTest, onAction }: {
  ev: EventItem; open: boolean; onToggle: () => void;
  onUser: (id: number) => void; onTest: (id: number) => void; onAction: (a: string) => void;
}) {
  const meta = actionMeta(ev.action);
  const d = ev.details;
  const tone = meta.tone === 'danger' ? 'log-ic-danger' : meta.tone === 'success' ? 'log-ic-success' : '';
  const testTitle = ev.test?.title || d.title || d.test_title;

  const who = ev.user ? (
    <button className="log-link font-medium" onClick={() => onUser(ev.user!.id)} title={ev.user.email || undefined}>
      {ev.user.username || `#${ev.user.id}`}{ev.user.deleted && ' (удалён)'}
    </button>
  ) : (
    <span className="inline-flex items-center gap-1 font-medium text-atlas-ink-2"><UserX size={13} /> Аноним</span>
  );

  const test = ev.test ? (
    <button className="log-link" onClick={() => onTest(ev.test!.id)} title="Все события по этому тесту">
      «{testTitle || `Тест #${ev.test.id}`}»
    </button>
  ) : testTitle ? <span>«{testTitle}»</span> : null;

  // Short facts after the main line
  const facts: string[] = [];
  if (d.mode) facts.push(MODE_LABELS[d.mode] || d.mode);
  if (ev.action === 'test.start' && (d.count || d.questions)) facts.push(`${d.count || d.questions} вопр.`);
  if (ev.action === 'test.resume' && d.questions) facts.push(`отвечено ${d.answered ?? 0} из ${d.questions}`);
  if (ev.action === 'test.finish') facts.push(`${d.score}/${d.total}${d.total ? ` · ${d.pct ?? Math.round((d.score / d.total) * 100)}%` : ''}`);
  if (ev.action === 'test.finish' && d.time_spent) facts.push(fmtDuration(d.time_spent));
  if (d.files) facts.push(`${d.files} ${plural(d.files, 'файл', 'файла', 'файлов')}`);
  if (ev.action === 'upload_test' || ev.action === 'compare_create_test') facts.push(`${d.total ?? 0} вопр.`);
  if (ev.action === 'append_test') facts.push(`+${d.added ?? 0} вопр.`);
  if (d.lang) facts.push(d.lang);
  if (d.task) facts.push(d.title || d.task);
  if (ev.action === 'practice.check') facts.push(`${d.passed}/${d.total} проверок`);
  if (d.name && (ev.action.startsWith('folder.') || ev.action.endsWith('_university'))) facts.push(d.name);
  if (d.target_name) facts.push(d.target_name);
  if (d.reason) facts.push(REASONS[d.reason] || d.reason);
  if (ev.action === 'ai.error' && d.kind) facts.push(d.kind);

  const quote = d.user_question || (ev.action.includes('explain') ? d.question : null) || (d.error ? d.error : null);

  const extra = Object.entries(d).filter(([k, v]) => k !== 'test_id' && !(k === 'email' && v === ev.user?.email));

  return (
    <li className="border-b border-atlas-border last:border-0">
      <div className="flex items-start gap-3 px-3.5 sm:px-4 py-3">
        <button
          className={`log-ic ${tone}`} title={`Только «${meta.label}»`}
          onClick={() => onAction(ev.action)}
        >
          <meta.Icon size={14} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] leading-[1.45] text-atlas-ink">
            {who} <span className="text-atlas-ink-2">·</span> {meta.label.toLowerCase()} {test}
          </div>
          {(facts.length > 0 || ev.attempt) && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-[12.5px] text-atlas-ink-2">
              {facts.map((f, i) => <span key={i}>{i > 0 && <span className="mr-2">·</span>}{f}</span>)}
              {ev.attempt && <AttemptBadge attempt={ev.attempt} testId={ev.test?.id} />}
            </div>
          )}
          {quote && <div className="mt-1 text-[12.5px] text-atlas-ink-2 italic line-clamp-2">«{quote}»</div>}
          {open && (
            <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[12.5px] rounded-lg bg-atlas-surface-2 border border-atlas-border p-3">
              <dt className="text-atlas-ink-2">Время</dt><dd className="text-atlas-ink">{fullTime(ev.created_at)}</dd>
              <dt className="text-atlas-ink-2">Событие</dt><dd className="text-atlas-ink font-mono text-[12px]">{ev.action} · №{ev.id}</dd>
              {ev.user?.email && <><dt className="text-atlas-ink-2">Email</dt><dd className="text-atlas-ink break-all">{ev.user.email}</dd></>}
              {ev.ip && <><dt className="text-atlas-ink-2">IP</dt><dd className="text-atlas-ink font-mono text-[12px]">{ev.ip}</dd></>}
              {ev.test && (
                <><dt className="text-atlas-ink-2">Тест</dt><dd className="text-atlas-ink">
                  {ev.test.exists ? <Link className="log-link" to={`/tests/${ev.test.id}`}>открыть #{ev.test.id}</Link> : `#${ev.test.id} (удалён)`}
                  {ev.test.blocked && ' · заблокирован'}
                </dd></>
              )}
              {extra.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-atlas-ink-2">{DETAIL_LABELS[k] || k}</dt>
                  <dd className="text-atlas-ink break-words">{detailValue(k, v)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <span className="text-[12px] text-atlas-ink-2 whitespace-nowrap" title={fullTime(ev.created_at)}>{relTime(ev.created_at)}</span>
          <button className="log-more" onClick={onToggle} aria-expanded={open} aria-label="Подробнее">
            <ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>
    </li>
  );
}

function AttemptBadge({ attempt, testId }: { attempt: NonNullable<EventItem['attempt']>; testId?: number }) {
  if (attempt.status === 'finished') {
    const body = (
      <>
        <CheckCircle2 size={12} /> Завершил · {attempt.score}/{attempt.total} · {attempt.pct}%
        {attempt.time_spent > 0 && <> · {fmtDuration(attempt.time_spent)}</>}
      </>
    );
    return testId ? (
      <Link to={`/tests/${testId}/results/${attempt.result_id}`} className="log-status log-status-ok" title={`Завершил ${relTime(attempt.finished_at)}`}>{body}</Link>
    ) : <span className="log-status log-status-ok">{body}</span>;
  }
  if (attempt.status === 'in_progress') {
    return (
      <span className="log-status log-status-wait" title={`Последнее сохранение ${relTime(attempt.updated_at)}`}>
        <Hourglass size={12} /> В процессе · {attempt.answered}/{attempt.total}
      </span>
    );
  }
  return <span className="log-status"><CircleSlash size={12} /> Не завершил</span>;
}
