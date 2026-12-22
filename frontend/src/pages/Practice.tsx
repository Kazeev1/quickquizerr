import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, PenLine, ArrowRight, Code2, AlertCircle, Info } from 'lucide-react';
import api from '../api/client';
import type { PracticeTaskSummary } from '../types';
import LoadingSpinner from '../components/LoadingSpinner';
import { useAuth } from '../contexts/AuthContext';
import { authUrl } from '../lib/returnTo';

const pad = (n: number) => String(n).padStart(2, '0');

export default function Practice() {
  const { user } = useAuth();
  const [tasks, setTasks] = useState<PracticeTaskSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/practice/tasks')
      .then(({ data }) => setTasks(data.tasks))
      .catch((err) => setError(err.response?.data?.error || 'Не удалось загрузить задания'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingSpinner label="Загрузка заданий..." />;
  if (error) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <AlertCircle size={40} className="mx-auto text-atlas-danger mb-4" />
        <p className="text-atlas-danger">{error}</p>
        <Link to="/" className="btn-secondary mt-4">На главную</Link>
      </div>
    );
  }

  const done = tasks.filter((t) => t.progress?.completed).length;
  const drafts = tasks.filter((t) => t.progress?.has_draft).length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const basic = tasks.slice(0, 5);
  const extra = tasks.slice(5);

  return (
    <div className="screen-in container-atlas pt-9 pb-14">
      <div className="eyebrow flex items-center gap-2 mb-4">
        <span className="w-1.5 h-1.5 rounded-full bg-atlas-accent" />
        PL/SQL · Практические задания · Oracle HR
      </div>
      <div className="flex items-end justify-between gap-4 flex-wrap mb-8">
        <div>
          <h1 className="text-[28px] sm:text-[40px] leading-[1.08] text-atlas-ink m-0 mb-3 max-w-[720px]">
            Практика <em className="text-atlas-ink-2">PL/SQL</em>{' '}
            <span className="chip normal-case text-[11px] px-2 py-0.5 align-middle relative -top-1 sm:-top-1.5">pre-alpha</span>
          </h1>
          <p className="max-w-[620px] text-[14px] leading-[1.6] text-atlas-ink-2 m-0">
            {tasks.length} заданий на учебной схеме Oracle HR (EMPLOYEES, DEPARTMENTS, JOBS и др.): процедуры, функции,
            курсоры, пакеты, триггеры и коллекции. Пишите код в редакторе, проверяйте структуру, открывайте подсказки и
            пример решения.
          </p>
        </div>
        <span className="chip-accent"><Code2 size={11} /> Code lab</span>
      </div>

      <div className="grid gap-7 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          <TaskGroup label="Базовые задания" range={`01–${pad(basic.length)}`} tasks={basic} total={tasks.length} />
          {extra.length > 0 && (
            <div className="mt-9">
              <TaskGroup
                label="Задания посложнее"
                range={`${pad(basic.length + 1)}–${pad(tasks.length)}`}
                tasks={extra}
                total={tasks.length}
              />
            </div>
          )}
        </div>

        <aside className="flex flex-col gap-3.5 lg:sticky lg:top-[84px] self-start w-full">
          <div className="card p-5">
            <div className="eyebrow mb-2">Прогресс</div>
            {user ? (
              <>
                <div className="flex items-baseline gap-2">
                  <span className="metric text-[30px] leading-none text-atlas-ink">{done}</span>
                  <span className="metric text-sm text-atlas-ink-3">/ {tasks.length} выполнено</span>
                </div>
                <div className="h-1.5 rounded-full bg-atlas-surface-2 border border-atlas-border mt-4 overflow-hidden">
                  <div className="h-full bg-atlas-accent transition-[width] duration-700" style={{ width: `${pct}%` }} />
                </div>
                <div className="flex justify-between text-xs text-atlas-ink-3 mt-3">
                  <span>Черновиков</span>
                  <span className="metric text-atlas-ink">{drafts} / {tasks.length}</span>
                </div>
                <p className="text-xs text-atlas-ink-3 mt-3.5 leading-relaxed">
                  Код и отметки сохраняются в вашем аккаунте и доступны с любого устройства.
                </p>
              </>
            ) : (
              <>
                <p className="text-[13px] text-atlas-ink-2 leading-relaxed m-0">
                  Войдите, чтобы решать задания: черновики, проверки и отметки сохраняются в аккаунте.
                </p>
                <div className="flex gap-2 mt-4">
                  <Link to={authUrl('/practice')} className="btn-primary btn-sm">Войти</Link>
                  <Link to={authUrl('/practice', 'register')} className="btn-secondary btn-sm">Создать аккаунт</Link>
                </div>
              </>
            )}
          </div>
          <div className="card p-5">
            <div className="flex items-center gap-2 text-atlas-ink mb-2">
              <Info size={14} className="text-atlas-info" />
              <span className="text-[13.5px] font-medium">Как устроена проверка</span>
            </div>
            <p className="text-xs text-atlas-ink-3 leading-relaxed m-0">
              Проверка ищет в коде нужные конструкции и типичные ошибки, но <b className="text-atlas-ink-2">не компилирует
              и не исполняет</b> PL/SQL. Для окончательной проверки скачайте .sql и запустите его в Oracle SQL Developer
              или SQLcl.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

function TaskGroup({ label, range, tasks, total }: { label: string; range: string; tasks: PracticeTaskSummary[]; total: number }) {
  return (
    <>
      <div className="flex items-center justify-between mb-3 border-b border-atlas-border pb-2">
        <span className="eyebrow">{label}</span>
        <span className="metric text-[11px] text-atlas-muted">{range}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {tasks.map((t) => (
          <TaskCard key={t.id} task={t} total={total} />
        ))}
      </div>
    </>
  );
}

function TaskCard({ task, total }: { task: PracticeTaskSummary; total: number }) {
  const p = task.progress;
  const status = p?.completed ? (
    <span className="inline-flex items-center gap-1 text-atlas-success"><Check size={12} strokeWidth={3} /> Выполнено</span>
  ) : p?.has_draft ? (
    <span className="inline-flex items-center gap-1 text-atlas-accent"><PenLine size={12} /> Есть черновик</span>
  ) : (
    <span className="inline-flex items-center gap-1 text-atlas-ink-2 group-hover:text-atlas-accent transition-colors">
      Начать <ArrowRight size={12} />
    </span>
  );

  return (
    <Link
      to={`/practice/${task.id}`}
      className="row-link relative overflow-hidden p-[18px] flex flex-col min-h-[190px] group"
    >
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <span className="metric text-[10.5px] uppercase tracking-[0.1em] text-atlas-muted">
          Task {pad(task.order_num)} / {pad(total)}
        </span>
        <span className="chip">{task.difficulty}</span>
      </div>
      <h3 className="font-display font-normal text-[19.5px] leading-[1.22] tracking-[-0.012em] text-atlas-ink mb-1.5 group-hover:text-atlas-accent-2 transition-colors">
        {task.title}
      </h3>
      <div className="font-mono text-[11px] text-atlas-ink-3 mb-2">{task.topic}</div>
      <p className="text-[12.5px] leading-[1.5] text-atlas-ink-3 line-clamp-2 m-0">{task.statement_ru}</p>
      <div className="mt-auto pt-3 flex items-center justify-between text-xs border-t border-atlas-border">
        {status}
        {p?.total ? (
          <span className="metric text-[11px] text-atlas-muted" title="Последняя проверка структуры">
            {p.passed}/{p.total}
          </span>
        ) : null}
      </div>
    </Link>
  );
}
