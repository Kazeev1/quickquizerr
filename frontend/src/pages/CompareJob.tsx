import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, BookOpen, Check, FileText, GitCompare, Loader2, WifiOff } from 'lucide-react';
import api from '../api/client';
import CompareResultView from '../components/CompareResultView';
import WorkProgress from '../components/WorkProgress';
import LoadingSpinner from '../components/LoadingSpinner';
import {
  compareChanged, comparePercent,
  type CompareJob as Job, type CompareSource, type OpenedCompareJob,
} from '../lib/compareJobs';
import { timeAgo } from '../lib/testProgress';

const POLL_MS = 2000;

/** One comparison: progress while the server works on it, then the saved report. */
export default function CompareJob() {
  const { id } = useParams();
  const [job, setJob] = useState<OpenedCompareJob | null>(null);
  /** Grows to ask the server again, e.g. when a test starts being created. */
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  const [connectionLost, setConnectionLost] = useState(false);

  useEffect(() => {
    setJob(null);
    setError('');
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const { data } = await api.get(`/compare/${id}`);
        if (cancelled) return;
        setConnectionLost(false);
        setJob(data.job);
        if (data.job.status !== 'running') {
          compareChanged(); // opened now, so the header mark goes away
          if (data.job.creating?.status !== 'running') return;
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
  }, [id, reload]);

  const problems = job?.status === 'done' ? job.sources.filter((s) => s.status === 'error' || s.truncated || s.pictures_missed) : [];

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
                    «{s.name}»: {s.error ? `${s.error}, в отчёт не вошёл` : [
                      s.truncated && 'файл очень большой, учтена только первая часть',
                      s.pictures_missed && `не удалось прочитать картинок: ${s.pictures_missed}`,
                    ].filter(Boolean).join('; ')}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <CompareResultView key={job.id} job={job} result={job.result} onCreating={() => setReload((n) => n + 1)} />
        </>
      )}
    </div>
  );
}

function Running({ job }: { job: Job }) {
  const percent = comparePercent(job);
  return (
    <div className="space-y-4">
      <WorkProgress label="Можно уйти со страницы, результат сохранится" name="Ход сравнения" percent={percent} />
      <SourceList sources={job.sources} />
    </div>
  );
}

function statusText(s: CompareSource): string {
  switch (s.status) {
    case 'queued': return 'В очереди';
    case 'pictures': return 'Читаю картинки…';
    case 'extracting': return 'Ищу вопросы…';
    case 'done': return `Вопросов: ${s.questions}`;
    case 'error': return s.error || 'Не удалось обработать';
  }
}

function SourceList({ sources }: { sources: CompareSource[] }) {
  return (
    <ul className="space-y-2">
      {sources.map((s, i) => {
        const busy = s.status === 'extracting' || s.status === 'pictures';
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
