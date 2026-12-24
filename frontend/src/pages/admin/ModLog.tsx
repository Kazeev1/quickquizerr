import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Check, ChevronDown, RefreshCw, RotateCcw, X } from 'lucide-react';
import api from '../../api/client';
import LoadError from '../../components/LoadError';
import LoadingSpinner from '../../components/LoadingSpinner';
import Modal from '../../components/Modal';
import QuestionRow, { QuestionOptions } from '../../components/QuestionRow';
import Toast from '../../components/Toast';
import { permissionName } from '../../lib/permissions';
import type { Question, QuestionType } from '../../types';
import { Pager, type LogFilters } from './EventLog';
import { FIELD_LABELS, MOD_GROUPS, SECTION_LABELS, attemptLabel, modAction } from './modActions';
import { TZ, fmtNum, fullTime, plural, relTime } from './shared';
import MathText from '../../components/MathText';

interface Entry {
  id: number;
  action: string;
  created_at: string;
  ip: string | null;
  user: { id: number; username: string; deleted: boolean };
  test: { id: number; title: string | null; exists: boolean; foreign: boolean } | null;
  details: Record<string, any>;
  has_content: boolean;
  can_restore: boolean;
  restored_at: string | null;
}

interface QuestionContent { id?: number; type: QuestionType; text: string; options: string[]; correct_answers?: number[] }
type FullEntry = Entry & { before: Record<string, any> | null; after: Record<string, any> | null };

interface ModLogResponse {
  entries: Entry[];
  total: number;
  page: number;
  pages: number;
  groups: Record<string, number>;
  people: { id: number; username: string }[];
}

const TYPE_LABELS: Record<QuestionType, string> = { single: 'Один ответ', multiple: 'Несколько ответов', text: 'Письменный' };

/** What moderators did, for the admin only. Filter keys kept in the URL: group, user_id, foreign, from, to, page */
export default function ModLog({ filters, onChange }: { filters: LogFilters; onChange: (f: LogFilters) => void }) {
  const [data, setData] = useState<ModLogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const topRef = useRef<HTMLDivElement>(null);

  const set = (patch: LogFilters) => {
    const next: LogFilters = { ...filters, ...patch };
    if (!('page' in patch)) delete next.page;
    for (const k of Object.keys(next)) if (!next[k]) delete next[k];
    onChange(next);
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    api.get('/admin/mod-log', { params: { ...filters, tz: TZ } })
      .then(({ data }) => { if (alive) setData(data); })
      .catch((e) => { if (alive) setError(e.response?.data?.error || 'Проверьте интернет и попробуйте ещё раз.'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [JSON.stringify(filters), reload]);

  const goPage = (p: number) => {
    set({ page: p > 1 ? String(p) : '' });
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const replace = (entry: Entry) =>
    setData((d) => d && { ...d, entries: d.entries.map((e) => (e.id === entry.id ? { ...e, ...entry } : e)) });

  const hasFilters = Object.keys(filters).some((k) => k !== 'page');

  if (error && !data) {
    return <LoadError title="Не удалось загрузить действия" text={error} onRetry={() => setReload((r) => r + 1)} />;
  }

  return (
    <div ref={topRef} className="space-y-3 scroll-mt-20">
      <div
        className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1" style={{ scrollbarWidth: 'none' }}
        role="group" aria-label="Вид действия"
      >
        {MOD_GROUPS.map((g) => {
          const active = (filters.group || '') === g.key;
          return (
            <button key={g.key} onClick={() => set({ group: g.key })} aria-pressed={active} className={`log-chip ${active ? 'is-active' : ''}`}>
              {g.label}
              {data && <span className="metric log-chip-count">{fmtNum(data.groups[g.key || 'all'] ?? 0)}</span>}
            </button>
          );
        })}
      </div>

      <div className="result-panel grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto] gap-2.5 items-center">
        <select
          className="input" aria-label="Модератор"
          value={filters.user_id || ''} onChange={(e) => set({ user_id: e.target.value })}
        >
          <option value="">Все модераторы</option>
          {data?.people.map((p) => <option key={p.id} value={p.id}>{p.username}</option>)}
        </select>
        <div className="flex items-center gap-2 min-w-0">
          <CalendarDays size={14} className="text-atlas-ink-2 shrink-0" />
          <input type="date" className="input py-2 min-w-0 flex-1" value={filters.from || ''} max={filters.to || undefined}
            onChange={(e) => set({ from: e.target.value })} aria-label="Дата с" />
          <span className="text-atlas-ink-2">—</span>
          <input type="date" className="input py-2 min-w-0 flex-1" value={filters.to || ''} min={filters.from || undefined}
            onChange={(e) => set({ to: e.target.value })} aria-label="Дата по" />
        </div>
        <label className="flex items-center gap-2 min-h-[40px] text-[13px] text-atlas-ink-2 cursor-pointer select-none whitespace-nowrap">
          <input
            type="checkbox" className="w-4 h-4 accent-[var(--accent)]"
            checked={filters.foreign === '1'} onChange={(e) => set({ foreign: e.target.checked ? '1' : '' })}
          />
          Только чужие тесты
        </label>
        <div className="flex gap-2 justify-end">
          {hasFilters && (
            <button className="btn-secondary btn-sm" onClick={() => onChange({})}><X size={13} /> Сбросить</button>
          )}
          <button onClick={() => setReload((r) => r + 1)} className="btn-secondary btn-sm" title="Обновить" aria-label="Обновить">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="text-[13px] text-atlas-ink-2">
          {data && <>Найдено <span className="metric text-atlas-ink font-medium">{fmtNum(data.total)}</span> {plural(data.total, 'действие', 'действия', 'действий')}</>}
        </div>
        {data && data.pages > 1 && <Pager page={data.page} pages={data.pages} onPage={goPage} compact />}
      </div>

      {error && <div role="alert" className="alert-error">{error}</div>}

      {!data ? <LoadingSpinner /> : (
        <div className={`card overflow-hidden transition-opacity ${loading ? 'opacity-60' : ''}`}>
          {data.entries.length === 0 ? (
            <div className="text-center py-14 px-4 text-[13px] text-atlas-ink-2">
              {hasFilters ? 'Ничего не найдено. Попробуйте изменить фильтры.' : 'Модераторы пока ничего не делали.'}
            </div>
          ) : (
            <ul>
              {data.entries.map((e) => (
                <EntryRow key={e.id} entry={e} onRestored={replace} onUser={(id) => set({ user_id: String(id) })} />
              ))}
            </ul>
          )}
        </div>
      )}

      {data && data.pages > 1 && (
        <div className="flex justify-center pt-1"><Pager page={data.page} pages={data.pages} onPage={goPage} /></div>
      )}
    </div>
  );
}

/** Short facts under the main line. */
function factsOf({ action, details: d }: Entry): string[] {
  const facts: string[] = [];
  if (action === 'view') facts.push(SECTION_LABELS[d.section] || d.section);
  if (action === 'denied') facts.push(attemptLabel(d.method, d.path) ?? '', d.error);
  if (action === 'test.delete') facts.push(`${d.questions} ${plural(d.questions, 'вопрос', 'вопроса', 'вопросов')}`);
  if (action === 'test.append') {
    const n = d.added + d.pending;
    facts.push(`+${n} ${plural(n, 'вопрос', 'вопроса', 'вопросов')}`);
    facts.push(d.from === 'compare' ? 'из сравнения' : d.files.join(', '));
  }
  if (d.target_name) facts.push(d.target_name);
  if (d.target_email) facts.push(d.target_email);
  if (d.fields) facts.push(d.fields.map((f: string) => FIELD_LABELS[f] || f).join(', '));
  if (action.startsWith('patch_note.')) facts.push(`«${d.title}»`);
  if (action.startsWith('university.') || action === 'folder.rename') facts.push(`«${d.name}»`);
  if (d.granted?.length) facts.push(`Выдал: ${d.granted.map(permissionName).join(', ')}`);
  if (d.revoked?.length) facts.push(`Снял: ${d.revoked.map(permissionName).join(', ')}`);
  return facts.filter(Boolean);
}

function EntryRow({ entry, onRestored, onUser }: {
  entry: Entry; onRestored: (e: Entry) => void; onUser: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState<FullEntry | null>(null);
  const [loadError, setLoadError] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState('');
  const [confirmText, setConfirmText] = useState('');

  const { label, Icon, tone } = modAction(entry.action);
  const facts = factsOf(entry);

  const load = async () => {
    setLoadError('');
    try {
      const { data } = await api.get(`/admin/mod-log/${entry.id}`);
      setFull(data.entry);
    } catch (e: any) {
      setLoadError(e.response?.data?.error || 'Не удалось загрузить содержимое');
    }
  };

  const toggle = () => {
    if (!open && entry.has_content && !full) load();
    setOpen(!open);
  };

  const restore = async (force = false) => {
    setRestoring(true);
    setConfirmText('');
    setError('');
    try {
      const { data } = await api.post(`/admin/mod-log/${entry.id}/restore`, { force });
      const { before, after, ...rest } = data.entry;
      onRestored(rest);
    } catch (e: any) {
      const text = e.response?.data?.error || 'Не удалось вернуть. Попробуйте ещё раз.';
      if (e.response?.data?.code === 'CONFIRM') setConfirmText(text);
      else setError(text);
    } finally {
      setRestoring(false);
    }
  };

  return (
    <li className="border-b border-atlas-border last:border-0">
      <div className="flex items-start gap-3 px-3.5 sm:px-4 py-3">
        <span className={`log-ic ${tone === 'danger' ? 'log-ic-danger' : tone === 'success' ? 'log-ic-success' : ''}`} aria-hidden>
          <Icon size={14} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] leading-[1.45] text-atlas-ink break-words">
            <button className="log-link font-medium" onClick={() => onUser(entry.user.id)} title="Все действия этого человека">
              {entry.user.username}{entry.user.deleted && ' (удалён)'}
            </button>
            {' '}<span className="text-atlas-ink-2">·</span> {label.toLowerCase()}
            {entry.test && (
              <>
                {entry.action.startsWith('question.') ? ' в тесте ' : entry.action === 'denied' ? ', тест ' : ' '}
                {entry.test.exists
                  ? <Link className="log-link" to={`/tests/${entry.test.id}`}>«{entry.test.title}»</Link>
                  : <span>«{entry.test.title}»</span>}
                {entry.test.foreign && <span className="chip ml-1.5 align-middle">чужой</span>}
              </>
            )}
          </div>
          {entry.details.question && (
            <div className="mt-1 text-[13px] text-atlas-ink-2 line-clamp-2 break-words">{entry.details.question}</div>
          )}
          {facts.length > 0 && <div className="mt-1 text-[12.5px] text-atlas-ink-2 break-words">{facts.join(' · ')}</div>}
          {entry.restored_at && (
            <div className="mt-1.5">
              <span className="log-status log-status-ok" title={fullTime(entry.restored_at)}><Check size={12} /> Возвращено {relTime(entry.restored_at)}</span>
            </div>
          )}
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <span className="text-[12px] text-atlas-ink-2 whitespace-nowrap" title={fullTime(entry.created_at)}>{relTime(entry.created_at)}</span>
          <button className="log-more" onClick={toggle} aria-expanded={open} aria-label="Подробнее">
            <ChevronDown size={14} className={`transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {open && (
        <div className="px-3.5 sm:px-4 pb-4 sm:pl-[58px] space-y-3">
          {entry.has_content && (full
            ? <Content entry={full} />
            : loadError
              ? <div role="alert" className="alert-error">{loadError} <button className="log-link" onClick={load}>Повторить</button></div>
              : <LoadingSpinner />)}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-[12.5px] text-atlas-ink-2 break-all">
              {fullTime(entry.created_at)}{entry.ip && <> · IP <span className="font-mono text-[12px]">{entry.ip}</span></>}
              {entry.details.path && <> · <span className="font-mono text-[12px]">{entry.details.method} {entry.details.path}</span></>}
            </div>
            {entry.can_restore && (
              <button className="btn-secondary min-h-[40px]" onClick={() => restore()} disabled={restoring}>
                <RotateCcw size={14} /> {restoring ? 'Возвращаю…' : 'Вернуть как было'}
              </button>
            )}
          </div>
        </div>
      )}

      <Modal open={!!confirmText} onClose={() => setConfirmText('')} title="Вернуть всё равно?">
        <p className="text-[14px] text-atlas-ink-2 mt-0 mb-5">{confirmText}</p>
        <div className="flex gap-3">
          <button className="btn-secondary flex-1 justify-center" onClick={() => setConfirmText('')}>Отмена</button>
          <button className="btn-primary flex-1 justify-center" onClick={() => restore(true)}>Вернуть</button>
        </div>
      </Modal>
      {error && <Toast tone="error" text={error} onClose={() => setError('')} />}
    </li>
  );
}

/* ── What was and what became ───────────────────────────── */

function Content({ entry }: { entry: FullEntry }) {
  const { before, after, action } = entry;
  if (action === 'test.delete' && before) return <DeletedTest snapshot={before} />;
  if (action === 'test.append' && after) {
    return (
      <Side title="Добавлены вопросы">
        <ol className="m-0 pl-5 list-decimal space-y-1.5 text-sm text-atlas-ink max-h-[420px] overflow-y-auto">
          {after.added.map((t: string, i: number) => <li key={i} className="break-words">{t}</li>)}
        </ol>
      </Side>
    );
  }
  const View = action.startsWith('question.') ? QuestionView : FieldsView;
  const edited = before && after;
  return (
    <div className={`grid gap-3 ${edited ? 'md:grid-cols-2' : ''}`}>
      {before && <Side title={edited ? 'Было' : 'Удалено'}><View value={before} /></Side>}
      {after && <Side title={edited ? 'Стало' : 'Добавлено'}><View value={after} /></Side>}
    </div>
  );
}

function Side({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border border-atlas-border bg-atlas-surface-2 p-3.5">
      <h3 className="eyebrow m-0 mb-2.5">{title}</h3>
      {children}
    </section>
  );
}

function QuestionView({ value }: { value: Record<string, any> }) {
  const q = value as QuestionContent;
  return (
    <>
      <div className="text-[12.5px] text-atlas-ink-2 mb-1">{TYPE_LABELS[q.type]}</div>
      <p className="mt-0 mb-3 text-sm text-atlas-ink whitespace-pre-line break-words"><MathText text={q.text} /></p>
      <QuestionOptions question={q} />
    </>
  );
}

function fieldValue(key: string, v: any): string {
  if (key === 'access_type') return v === 'private' ? 'По ссылке' : 'Публичный';
  if (key === 'is_visible') return v ? 'Показан' : 'Скрыт';
  if (key === 'is_blocked') return v ? 'Да' : 'Нет';
  if (key === 'created_at' || key === 'published_at') return fullTime(v);
  return v === '' || v == null ? 'Пусто' : String(v);
}

function FieldsView({ value, className = 'space-y-2.5' }: { value: Record<string, any>; className?: string }) {
  return (
    <dl className={`m-0 text-sm ${className}`}>
      {Object.entries(value).map(([k, v]) => (
        <div key={k}>
          <dt className="text-[12.5px] text-atlas-ink-2">{FIELD_LABELS[k] || k}</dt>
          <dd className="m-0 text-atlas-ink whitespace-pre-line break-words">{fieldValue(k, v)}</dd>
        </div>
      ))}
    </dl>
  );
}

function DeletedTest({ snapshot }: { snapshot: Record<string, any> }) {
  const { test, questions, pending } = snapshot;
  const rows = [...questions, ...pending.map((q: QuestionContent) => ({ ...q, waiting: true }))];
  const { title, university, author_name, access_type, created_at, results } = test;
  return (
    <div className="grid gap-3">
      <Side title="Удалённый тест">
        <FieldsView className="grid gap-2.5 sm:grid-cols-3" value={{ title, university, author_name, access_type, created_at, results }} />
      </Side>
      {rows.length > 0 && (
        <div className="rounded-xl border border-atlas-border divide-y divide-atlas-border max-h-[520px] overflow-y-auto">
          {rows.map((q, i) => (
            <QuestionRow
              key={i} number={i + 1} question={{ correct_answers: [], ...q } as Question}
              label={q.waiting ? { text: 'на проверке', cls: 'text-atlas-ink-2' } : null}
            />
          ))}
        </div>
      )}
    </div>
  );
}
