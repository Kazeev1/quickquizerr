import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Check, X, Download, FileCode2, Eraser, Lightbulb, Eye, EyeOff, CircleCheck,
  AlertCircle, AlertTriangle, ListChecks, Database, KeyRound, ChevronDown,
} from 'lucide-react';
import api from '../api/client';
import type { PracticeCheckResult, PracticeNav, PracticeSchema, PracticeTask as Task } from '../types';
import LoadingSpinner from '../components/LoadingSpinner';
import { usePageTitle } from '../hooks/usePageTitle';
import Modal from '../components/Modal';

const AUTOSAVE_MS = 1200;

type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';
type Confirm = null | { title: string; body: string; cta: string; action: () => void };

export default function PracticeTask() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [task, setTask] = useState<Task | null>(null);
  usePageTitle(task?.title);
  const [nav, setNav] = useState<PracticeNav | null>(null);
  const [schema, setSchema] = useState<PracticeSchema | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const [result, setResult] = useState<PracticeCheckResult | null>(null);
  const [stale, setStale] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);

  const editorRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLPreElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);
  const pending = useRef<{ taskId: number; code: string } | null>(null);

  const flush = useCallback(async () => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    setSaveState('saving');
    try {
      await api.put(`/practice/tasks/${p.taskId}/draft`, { code: p.code });
      setSaveState((s) => (s === 'saving' ? 'saved' : s));
    } catch {
      setSaveState('error');
    }
  }, []);

  // Load the task; save any unsaved draft of the previous one first.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    flush().finally(() => {
      api
        .get(`/practice/tasks/${id}`)
        .then(({ data }) => {
          if (cancelled) return;
          setTask(data.task);
          setNav(data.nav);
          setSchema(data.schema || null);
          setCode(data.task.progress.draft);
          setResult(data.task.progress.last_check);
          setStale(false);
          setSaveState(data.task.progress.updated_at ? 'saved' : 'idle');
        })
        .catch((err) => !cancelled && setError(err.response?.data?.error || 'Задание не найдено'))
        .finally(() => !cancelled && setLoading(false));
    });
    return () => { cancelled = true; };
  }, [id, flush]);

  // Save on leaving the page or closing the tab.
  useEffect(() => {
    const onHide = () => { flush(); };
    window.addEventListener('pagehide', onHide);
    return () => { window.removeEventListener('pagehide', onHide); flush(); };
  }, [flush]);

  const updateCode = (value: string) => {
    if (!task) return;
    setCode(value);
    if (result) setStale(true);
    setSaveState('dirty');
    pending.current = { taskId: task.id, code: value };
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, AUTOSAVE_MS);
  };

  const runCheck = async () => {
    if (!task || checking) return;
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    pending.current = null;
    setChecking(true);
    setError('');
    try {
      const { data } = await api.post(`/practice/tasks/${task.id}/check`, { code });
      setResult(data.result);
      setStale(false);
      setSaveState('saved');
      requestAnimationFrame(() => feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
    } catch (err: any) {
      setError(err.response?.data?.error || 'Не удалось проверить код');
    } finally {
      setChecking(false);
    }
  };

  const post = async (path: string, body?: object) => {
    if (!task) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/practice/tasks/${task.id}/${path}`, body);
      if (data.task) setTask(data.task);
      if (data.progress) setTask((t) => (t ? { ...t, progress: data.progress } : t));
      return data;
    } catch (err: any) {
      setError(err.response?.data?.error || 'Не удалось сохранить');
    } finally {
      setBusy(false);
    }
  };

  const toggleComplete = async () => {
    if (!task || !nav) return;
    const next = !task.progress.completed;
    if (await post('complete', { completed: next })) setNav({ ...nav, done: nav.done + (next ? 1 : -1) });
  };

  const toggleSolution = () => {
    if (!task) return;
    if (task.progress.solution_visible) { post('solution', { visible: false }); return; }
    setConfirm({
      title: 'Открыть пример решения?',
      body: 'Рекомендуется сначала написать свой код. Пример — один из возможных корректных вариантов.',
      cta: 'Показать решение',
      action: () => post('solution', { visible: true }),
    });
  };

  const insertStarter = () => {
    if (!task) return;
    const apply = () => { updateCode(task.starter); editorRef.current?.focus(); };
    if (!code.trim()) return apply();
    setConfirm({ title: 'Вставить шаблон?', body: 'Текущий код этого задания будет заменён шаблоном.', cta: 'Заменить', action: apply });
  };

  const clearCode = () => {
    if (!code.trim()) return;
    setConfirm({
      title: 'Очистить код?',
      body: 'Черновик этого задания будет удалён.',
      cta: 'Очистить',
      action: () => { updateCode(''); editorRef.current?.focus(); },
    });
  };

  const download = () => {
    if (!task) return;
    const blob = new Blob([(code || task.starter) + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `plsql_task_${task.order_num}.sql`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const ed = e.currentTarget;
    const insert = (text: string) => {
      const { selectionStart: a, selectionEnd: b } = ed;
      const value = ed.value.slice(0, a) + text + ed.value.slice(b);
      updateCode(value);
      requestAnimationFrame(() => { ed.selectionStart = ed.selectionEnd = a + text.length; });
    };
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      insert('    ');
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      runCheck();
    } else if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      const before = ed.value.slice(0, ed.selectionStart);
      const indent = before.match(/(?:^|\n)([ \t]*)[^\n]*$/)?.[1] ?? '';
      insert('\n' + indent);
    }
  };

  if (loading) return <LoadingSpinner label="Загрузка задания..." />;
  if (!task || !nav) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <AlertCircle size={40} className="mx-auto text-atlas-danger mb-4" />
        <p className="text-atlas-danger">{error || 'Задание не найдено'}</p>
        <Link to="/practice" className="btn-secondary mt-4">К заданиям</Link>
      </div>
    );
  }

  const p = task.progress;
  const lines = Math.max(1, code.split('\n').length);
  const saveLabel: Record<SaveState, string> = {
    idle: 'Новый черновик',
    dirty: 'Есть изменения…',
    saving: 'Сохраняем…',
    saved: 'Черновик сохранён',
    error: 'Не удалось сохранить',
  };

  return (
    <div className="screen-in container-atlas pt-9 pb-14">
      <Link to="/practice" className="btn-ghost btn-sm pl-0 mb-[18px]">
        <ArrowLeft size={14} /> К заданиям
      </Link>

      <div className="eyebrow mb-3">PL/SQL · Схема HR · {nav.index} из {nav.total}</div>
      <div className="flex items-start justify-between gap-4 flex-wrap mb-7">
        <div className="min-w-0">
          <h1 className="text-[28px] sm:text-[40px] leading-[1.08] text-atlas-ink m-0 mb-2 max-w-[720px]">{task.title}</h1>
          <div className="font-mono text-[12px] text-atlas-ink-3">{task.topic}</div>
        </div>
        <div className="flex items-center gap-2">
          {p.completed && <span className="chip-success"><Check size={10} strokeWidth={3} /> Выполнено</span>}
          <span className="chip">{task.difficulty}</span>
        </div>
      </div>

      <div className="grid gap-7 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 flex flex-col gap-4">
          {/* Statement */}
          <section className="card p-5 sm:p-6">
            <div className="eyebrow mb-2.5">Задача</div>
            <p className="text-[14.5px] leading-[1.6] text-atlas-ink m-0">{task.statement_ru}</p>
            <p className="text-[13px] leading-[1.6] text-atlas-ink-3 mt-2.5 mb-0 italic">{task.statement_en}</p>
            <div className="eyebrow mt-5 mb-2.5">Требования</div>
            <ol className="flex flex-col gap-2 m-0 p-0 list-none">
              {task.requirements.map((r, i) => (
                <li key={i} className="flex gap-3 text-[13.5px] leading-[1.5] text-atlas-ink-2">
                  <span className="num-badge">{i + 1}</span>
                  <span className="pt-0.5">{r}</span>
                </li>
              ))}
            </ol>
          </section>

          {schema && <SchemaReference key={task.id} schema={schema} used={task.tables} />}

          {/* Editor */}
          <section className="card overflow-hidden">
            <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-2.5 border-b border-atlas-border bg-atlas-bg-elev">
              <div className="flex items-center gap-2 text-[13px] font-medium text-atlas-ink">
                <FileCode2 size={14} className="text-atlas-accent" /> Редактор PL/SQL
              </div>
              <div className="flex items-center gap-3 text-[11.5px] text-atlas-ink-3">
                <span className="hidden sm:inline"><span className="kbd">Tab</span> отступ · <span className="kbd">Ctrl</span>+<span className="kbd">Enter</span> проверить</span>
                <span className={`font-mono ${saveState === 'error' ? 'text-atlas-danger' : saveState === 'saved' ? 'text-atlas-success' : ''}`}>
                  {saveLabel[saveState]}
                </span>
              </div>
            </div>
            <div className="code-editor flex bg-atlas-surface-2 font-mono text-[13px] leading-[1.6]">
              <pre
                ref={gutterRef}
                aria-hidden="true"
                className="m-0 py-3 pl-3 pr-2.5 text-right text-atlas-muted select-none overflow-hidden border-r border-atlas-border min-w-[44px]"
                style={{ height: 420 }}
              >
                {Array.from({ length: lines }, (_, i) => i + 1).join('\n')}
              </pre>
              <textarea
                ref={editorRef}
                value={code}
                onChange={(e) => updateCode(e.target.value)}
                onKeyDown={onKeyDown}
                onScroll={(e) => { if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop; }}
                onBlur={() => flush()}
                aria-label="Редактор кода PL/SQL"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                autoComplete="off"
                wrap="off"
                placeholder="Напишите PL/SQL здесь — черновик сохраняется автоматически. Можно начать с шаблона."
                className="flex-1 min-w-0 resize-none bg-transparent text-atlas-ink placeholder:text-atlas-muted py-3 px-3.5 outline-none whitespace-pre overflow-auto"
                style={{ height: 420, tabSize: 4 }}
              />
            </div>
            <div className="flex flex-wrap gap-2 px-4 py-3 border-t border-atlas-border">
              <button className="btn-primary" onClick={runCheck} disabled={checking}>
                <ListChecks size={14} /> {checking ? 'Проверяем…' : 'Проверить структуру'}
              </button>
              <button className="btn-secondary" onClick={insertStarter}><FileCode2 size={14} /> Вставить шаблон</button>
              <button className="btn-secondary" onClick={download}><Download size={14} /> Скачать .sql</button>
              <button className="btn-ghost" onClick={clearCode} disabled={!code.trim()}><Eraser size={14} /> Очистить</button>
            </div>
          </section>

          <div className="rounded-xl border border-atlas-border bg-atlas-bg-elev px-4 py-3 text-xs text-atlas-ink-3 leading-relaxed">
            Проверка ищет нужные конструкции и типичные ошибки. Это <b className="text-atlas-ink-2">не компилятор Oracle</b>:
            результат не гарантирует, что программа запустится и правильно обработает данные.
          </div>

          {error && <div className="alert-error">{error}</div>}

          {/* Feedback */}
          <div ref={feedbackRef}>
            {result && (stale ? (
              <p className="text-[13px] text-atlas-ink-3 m-0">Код изменён после проверки. Запустите проверку заново.</p>
            ) : (
              <Feedback result={result} />
            ))}
          </div>

          {task.hints.length > 0 && (
            <section className="flex flex-col gap-2">
              <div className="eyebrow">Подсказки</div>
              {task.hints.map((h, i) => (
                <div key={i} className="rounded-xl border border-atlas-accent-line bg-atlas-accent-soft px-4 py-3 text-[13.5px] leading-[1.55] text-atlas-ink-2">
                  <b className="text-atlas-ink">Подсказка {i + 1}.</b> {h}
                </div>
              ))}
            </section>
          )}

          {task.solution && (
            <section className="card overflow-hidden">
              <div className="px-4 py-2.5 border-b border-atlas-border bg-atlas-bg-elev text-xs text-atlas-ink-3">
                Пример решения · возможны другие корректные способы
              </div>
              <pre className="m-0 p-4 overflow-auto font-mono text-[12.5px] leading-[1.6] text-atlas-ink bg-atlas-surface-2">
                <code>{task.solution}</code>
              </pre>
            </section>
          )}
        </div>

        {/* Sidebar */}
        <aside className="flex flex-col gap-3.5 lg:sticky lg:top-[84px] self-start w-full">
          <div className="card p-5">
            <div className="eyebrow mb-2">Помощь и самопроверка</div>
            <p className="text-xs text-atlas-ink-3 leading-relaxed mt-0 mb-4">
              Сначала попробуйте сами, затем откройте подсказку или посмотрите пример решения.
            </p>
            <div className="flex flex-col gap-2">
              <button
                className="btn-secondary w-full justify-center"
                onClick={() => post('hint')}
                disabled={busy || task.hints.length >= task.hints_total}
              >
                <Lightbulb size={14} />
                {task.hints.length >= task.hints_total
                  ? `Подсказки открыты (${task.hints_total})`
                  : `Подсказка ${task.hints.length + 1} / ${task.hints_total}`}
              </button>
              <button className="btn-secondary w-full justify-center" onClick={toggleSolution} disabled={busy}>
                {p.solution_visible ? <><EyeOff size={14} /> Скрыть решение</> : <><Eye size={14} /> Показать решение</>}
              </button>
              <button
                className={`${p.completed ? 'btn-secondary text-atlas-success' : 'btn-primary'} w-full justify-center`}
                onClick={toggleComplete}
                disabled={busy}
              >
                <CircleCheck size={14} /> {p.completed ? 'Отмечено выполненным' : 'Отметить выполненным'}
              </button>
            </div>
            <p className="text-[11.5px] text-atlas-muted leading-relaxed mt-3 mb-0">
              Отметку «выполнено» вы ставите сами — она не означает компиляцию в Oracle.
            </p>
          </div>

          <div className="card p-5">
            <div className="eyebrow mb-3">Переходы</div>
            <div className="flex justify-between text-[13px] text-atlas-ink-3 mb-1.5">
              <span>Задание</span><span className="metric text-atlas-ink">{nav.index} / {nav.total}</span>
            </div>
            <div className="flex justify-between text-[13px] text-atlas-ink-3">
              <span>Выполнено</span><span className="metric text-atlas-ink">{nav.done} / {nav.total}</span>
            </div>
            <div className="h-1.5 rounded-full bg-atlas-surface-2 border border-atlas-border mt-3.5 overflow-hidden">
              <div className="h-full bg-atlas-accent transition-[width] duration-700" style={{ width: `${(nav.done / nav.total) * 100}%` }} />
            </div>
            <div className="grid grid-cols-2 gap-2 mt-4">
              <button className="btn-secondary justify-center" disabled={!nav.prev_id} onClick={() => navigate(`/practice/${nav.prev_id}`)}>
                <ArrowLeft size={14} /> Ранее
              </button>
              <button className="btn-secondary justify-center" disabled={!nav.next_id} onClick={() => navigate(`/practice/${nav.next_id}`)}>
                Далее <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </aside>
      </div>

      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm?.title || ''}>
        <p className="text-[13.5px] text-atlas-ink-2 leading-relaxed mt-0">{confirm?.body}</p>
        <div className="flex justify-end gap-2 mt-5">
          <button className="btn-secondary" onClick={() => setConfirm(null)}>Отмена</button>
          <button className="btn-primary" onClick={() => { confirm?.action(); setConfirm(null); }}>{confirm?.cta}</button>
        </div>
      </Modal>
    </div>
  );
}

const SCHEMA_OPEN_KEY = 'practiceSchemaOpen';

/** Saved open/closed choice; without one the reference starts open on desktop and closed on phones. */
function initialSchemaOpen() {
  const saved = localStorage.getItem(SCHEMA_OPEN_KEY);
  if (saved === '1' || saved === '0') return saved === '1';
  return window.matchMedia?.('(min-width: 640px)').matches ?? true;
}

/** Compact reference of the practice schema: one tab per table, the task's own tables first. Collapsible. */
function SchemaReference({ schema, used }: { schema: PracticeSchema; used: string[] }) {
  const usedSet = new Set(used.map((t) => t.toUpperCase()));
  const tables = [...schema.tables].sort((a, b) => Number(usedSet.has(b.table)) - Number(usedSet.has(a.table)));
  const [active, setActive] = useState(tables[0]?.table);
  const [open, setOpen] = useState(initialSchemaOpen);
  const current = tables.find((t) => t.table === active) || tables[0];
  if (!current) return null;

  const toggle = () => {
    setOpen((o) => {
      localStorage.setItem(SCHEMA_OPEN_KEY, o ? '0' : '1');
      return !o;
    });
  };

  return (
    <section className="card p-5 sm:p-6" aria-label={`Справка по схеме ${schema.name}`}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls="schema-reference-body"
          className="flex items-center gap-2 text-[13.5px] font-medium text-atlas-ink hover:text-atlas-accent transition-colors"
        >
          <Database size={14} className="text-atlas-accent" /> Схема {schema.name} · справка
          <ChevronDown size={15} className={`text-atlas-ink-2 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
        </button>
        <div className="flex items-center gap-3">
          {used.length > 0 && (
            <span className="text-xs text-atlas-ink-2">
              В задании: <span className="font-mono text-atlas-ink">{used.join(', ')}</span>
            </span>
          )}
          <button type="button" onClick={toggle} className="btn-ghost btn-sm" aria-controls="schema-reference-body">
            {open ? 'Свернуть' : 'Показать'}
          </button>
        </div>
      </div>
      {open && (
        <div id="schema-reference-body" className="mt-3.5">
          <div className="flex flex-wrap gap-1.5 mb-3.5" role="tablist">
            {tables.map((t) => {
              const isActive = t.table === current.table;
              const isUsed = usedSet.has(t.table);
              return (
                <button
                  key={t.table}
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActive(t.table)}
                  className={`font-mono text-[11.5px] px-2.5 py-1 rounded-md border transition-colors ${
                    isActive
                      ? 'bg-atlas-accent text-atlas-accent-ink border-atlas-accent'
                      : isUsed
                        ? 'bg-atlas-accent-soft text-atlas-ink border-atlas-accent-line hover:border-atlas-accent'
                        : 'bg-atlas-surface-2 text-atlas-ink-2 border-atlas-border hover:text-atlas-ink'
                  }`}
                >
                  {t.table}
                </button>
              );
            })}
          </div>
          <p className="text-[13px] leading-[1.55] text-atlas-ink-2 mt-0 mb-3">{current.note}</p>
          <div className="rounded-lg border border-atlas-border overflow-hidden">
            <table className="w-full text-[12.5px] border-collapse">
              <thead>
                <tr className="bg-atlas-bg-elev text-left text-atlas-ink-2">
                  <th className="font-medium px-3 py-2">Столбец</th>
                  <th className="font-medium px-3 py-2">Тип</th>
                  <th className="font-medium px-3 py-2 hidden sm:table-cell">Ключ / заметка</th>
                </tr>
              </thead>
              <tbody>
                {current.columns.map((c) => (
                  <tr key={c.name} className="border-t border-atlas-border">
                    <td className="px-3 py-1.5 font-mono text-atlas-ink whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        {c.note.startsWith('PK') && <KeyRound size={11} className="text-atlas-accent" aria-label="первичный ключ" />}
                        {c.name}
                      </span>
                      {c.note && <div className="sm:hidden font-sans text-[11.5px] text-atlas-ink-2">{c.note}</div>}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-atlas-ink-2 whitespace-nowrap">{c.type}</td>
                    <td className="px-3 py-1.5 text-atlas-ink-2 hidden sm:table-cell">{c.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

function Feedback({ result }: { result: PracticeCheckResult }) {
  const pct = result.total ? Math.round((result.passed / result.total) * 100) : 0;
  const all = result.passed === result.total;
  return (
    <section className="card p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className="eyebrow mb-1.5">Статическая проверка</div>
          <div className="text-[19px] text-atlas-ink font-display">
            Найдено <span className="metric">{result.passed}</span> из <span className="metric">{result.total}</span> требований
          </div>
        </div>
        <span className={all ? 'chip-success' : 'chip-accent'}>{pct}%</span>
      </div>
      <div className="h-1.5 rounded-full bg-atlas-surface-2 border border-atlas-border mt-4 overflow-hidden">
        <div
          className="h-full transition-[width] duration-700"
          style={{ width: `${pct}%`, background: all ? 'var(--success)' : 'var(--accent)' }}
        />
      </div>
      <div className="grid gap-1.5 mt-4 sm:grid-cols-2">
        {result.checks.map((c, i) => (
          <div key={i} className="flex items-start gap-2.5 text-[13px] leading-[1.45]">
            <span
              className={`w-[18px] h-[18px] mt-px rounded inline-flex items-center justify-center shrink-0 ${
                c.ok ? 'bg-atlas-success-soft text-atlas-success' : 'bg-atlas-danger-soft text-atlas-danger'
              }`}
            >
              {c.ok ? <Check size={11} strokeWidth={3} /> : <X size={11} strokeWidth={3} />}
            </span>
            <span className={c.ok ? 'text-atlas-ink-2' : 'text-atlas-ink'}>{c.label}</span>
          </div>
        ))}
      </div>
      {result.warnings.length > 0 && (
        <div className="alert-warning mt-4">
          <div className="flex items-center gap-2 font-medium mb-1"><AlertTriangle size={14} /> Возможные синтаксические ошибки</div>
          <ul className="m-0 pl-5 flex flex-col gap-1">
            {result.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </div>
      )}
      <p className="text-xs text-atlas-ink-3 mt-4 mb-0">
        Равнозначные решения могут получить неполный результат. Следующий шаг: запустите код в настоящем Oracle, чтобы
        проверить компиляцию и вывод.
      </p>
    </section>
  );
}
