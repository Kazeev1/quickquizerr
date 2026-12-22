import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, BookOpen, Check, FileText, GitCompare, Loader2, WifiOff } from 'lucide-react';
import api from '../api/client';
import CompareResultView from '../components/CompareResultView';
import LoadingSpinner from '../components/LoadingSpinner';
import {
  compareChanged, comparePercent,
  type CompareJob as Job, type CompareResult, type CompareSource,
} from '../lib/compareJobs';
import { timeAgo } from '../lib/testProgress';

const POLL_MS = 2000;

/** One comparison: progress while the server works on it, then the saved report. */
export default function CompareJob() {
  const { id } = useParams();
  const [job, setJob] = useState<(Job & { result: CompareResult | null }) | null>(null);
  const [error, setError] = useState('');
  const [connectionLost, setConnectionLost] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    setJob(null);
    setError('');
    const load = async () => {
      try {
        const { data } = await api.get(`/compare/${id}`);
        if (cancelled) return;
        setConnectionLost(false);
        setJob(data.job);
        if (data.job.status !== 'running') {
          compareChanged(); // opened now, so the header mark goes away
          return;
        }
      } catch (err: any) {
        if (cancelled) return;
        if (err.response?.status === 404) {
          setError(err.response.data?.error || 'Сравнение не найдено');
          return;
        }
        setConnectionLost(true);
      }
      timer = setTimeout(load, POLL_MS);
    };
    load();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [id]);

  const problems = job?.status === 'done' ? job.sources.filter((s) => s.status === 'error' || s.truncated) : [];

  return (
    <div className="screen-in w-full max-w-3xl mx-auto px-4 py-8">
      <Link to="/compare" className="inline-flex items-center gap-1.5 min-h-[40px] text-sm text-atlas-ink-2 hover:text-atlas-ink mb-2">
        <ArrowLeft size={15} /> Все сравнения
      </Link>
      <div className="flex items-center gap-3 mb-6">
        <GitCompare size={28} className="text-atlas-accent shrink-0" />
        <div className="min-w-0">
          <h1 className="text-[28px] sm:text-[34px] leading-tight text-atlas-ink">
            {job?.status === 'running' ? 'Сравниваю' : 'Сравнение'}
          </h1>
          {job && <p className="text-xs text-atlas-ink-2">{timeAgo(job.created_at)}</p>}
        </div>
      </div>

      {connectionLost && (
        <div className="alert-warning flex items-center gap-2 text-sm text-atlas-ink mb-4" role="status">
          <WifiOff size={16} className="shrink-0" /> Нет связи с сервером. Пробую ещё раз…
        </div>
      )}
      {error && <div className="alert-error flex items-center gap-2"><AlertCircle size={16} className="shrink-0" /> {error}</div>}
      {!job && !error && !connectionLost && <LoadingSpinner />}

      {job?.status === 'running' && <Running job={job} />}

      {job?.status === 'error' && (
        <div className="space-y-4">
          <div className="alert-error flex items-center gap-2"><AlertCircle size={16} className="shrink-0" /> {job.error}</div>
          <SourceList sources={job.sources} />
          <Link to="/compare" className="btn-primary w-full">Начать новое сравнение</Link>
        </div>
      )}

      {job?.status === 'done' && job.result && (
        <>
          {problems.length > 0 && (
            <div className="alert-warning flex items-center gap-2 text-sm text-atlas-ink mb-4">
              <AlertCircle size={16} className="shrink-0" />
              <ul className="min-w-0 break-words">
                {problems.map((s, i) => (
                  <li key={i}>
                    «{s.name}»: {s.error ? `${s.error}, в отчёт не вошёл` : 'файл очень большой, учтена только первая часть'}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <CompareResultView key={job.id} jobId={job.id} result={job.result} createdTestId={job.created_test_id} />
        </>
      )}
    </div>
  );
}

function Running({ job }: { job: Job }) {
  const percent = comparePercent(job);
  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-baseline justify-between mb-1.5">
          <span className="text-sm text-atlas-ink-2">Можно уйти со страницы, результат сохранится</span>
          <span className="metric text-sm text-atlas-ink">{percent}%</span>
        </div>
        <div
          className="h-2.5 rounded-full bg-atlas-surface-3 overflow-hidden"
          role="progressbar" aria-label="Ход сравнения" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
        >
          <div
            className="h-full rounded-full bg-atlas-accent transition-[width] duration-700 ease-out motion-reduce:transition-none"
            style={{ width: `${Math.max(3, percent)}%` }}
          />
        </div>
      </div>
      <SourceList sources={job.sources} />
    </div>
  );
}

function statusText(s: CompareSource): string {
  switch (s.status) {
    case 'queued': return 'В очереди';
    case 'extracting': return 'Ищу вопросы…';
    case 'answers':
      return s.answers_total
        ? `Вопросов: ${s.questions}. Ищу ответы: ${s.answers_done || 0} из ${s.answers_total}`
        : `Вопросов: ${s.questions}`;
    case 'done': return `Вопросов: ${s.questions}`;
    case 'error': return s.error || 'Не удалось обработать';
  }
}

function SourceList({ sources }: { sources: CompareSource[] }) {
  return (
    <ul className="space-y-2">
      {sources.map((s, i) => {
        const busy = s.status === 'extracting' || s.status === 'answers';
        const Icon = busy ? Loader2 : s.status === 'done' ? Check : s.status === 'error' ? AlertCircle : s.kind === 'test' ? BookOpen : FileText;
        const tone = s.status === 'done' ? 'text-atlas-success' : s.status === 'error' ? 'text-atlas-danger' : busy ? 'text-atlas-accent' : 'text-atlas-ink-3';
        return (
          <li key={i} className={`card flex items-center gap-3 px-4 py-3 ${busy ? 'border-atlas-accent-line' : ''}`}>
            <Icon size={18} className={`shrink-0 ${tone} ${busy ? 'animate-spin motion-reduce:animate-none' : ''}`} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-atlas-ink truncate">{s.name}</span>
              <span className={`block text-xs mt-0.5 ${s.status === 'error' ? 'text-atlas-danger' : 'text-atlas-ink-2'}`}>{statusText(s)}</span>
            </span>
            {s.kind === 'test' && <span className="chip-accent shrink-0">Тест</span>}
          </li>
        );
      })}
    </ul>
  );
}
