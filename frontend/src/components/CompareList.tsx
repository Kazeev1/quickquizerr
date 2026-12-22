import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, GitCompare, Loader2, Trash2 } from 'lucide-react';
import api from '../api/client';
import { compareChanged, comparePercent, type CompareJob } from '../lib/compareJobs';
import { timeAgo } from '../lib/testProgress';

const POLL_MS = 3000;

/** «Мои сравнения»: the last comparisons, running ones update themselves. */
export default function CompareList() {
  const [items, setItems] = useState<CompareJob[]>([]);
  const [error, setError] = useState('');
  const running = items.some((j) => j.status === 'running');

  const load = () => api.get<{ items: CompareJob[] }>('/compare').then(({ data }) => setItems(data.items));

  useEffect(() => {
    load().catch(() => setError('Не удалось загрузить сохранённые сравнения'));
  }, []);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load().catch(() => {});
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [running]);

  const remove = async (job: CompareJob) => {
    const question = job.status === 'running' ? 'Остановить и удалить это сравнение?' : 'Удалить это сравнение?';
    if (!confirm(question)) return;
    setError('');
    try {
      await api.delete(`/compare/${job.id}`);
      setItems((prev) => prev.filter((j) => j.id !== job.id));
      compareChanged();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Не удалось удалить сравнение');
    }
  };

  if (items.length === 0 && !error) return null;

  return (
    <section className="mt-8">
      <h2 className="text-xl text-atlas-ink mb-3">Мои сравнения</h2>
      {error && <div className="alert-error mb-3">{error}</div>}
      <ul className="space-y-2">
        {items.map((job) => (
          <li key={job.id} className="card flex items-center w-full min-w-0 hover:border-atlas-border-strong transition-colors">
            <Link to={`/compare/${job.id}`} className="flex items-center gap-3 flex-1 min-w-0 pl-4 py-3 rounded-xl">
              {job.status === 'running' ? (
                <Loader2 size={18} className="shrink-0 text-atlas-accent animate-spin motion-reduce:animate-none" />
              ) : job.status === 'error' ? (
                <AlertCircle size={18} className="shrink-0 text-atlas-danger" />
              ) : (
                <GitCompare size={18} className="shrink-0 text-atlas-accent" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-atlas-ink truncate">{job.sources.map((s) => s.name).join(' · ')}</span>
                <span className="block text-xs text-atlas-ink-2 mt-0.5 truncate">
                  {job.status === 'running'
                    ? `Идёт: ${comparePercent(job)}%`
                    : job.status === 'error'
                      ? 'Не удалось сравнить'
                      : `${job.summary?.unique_count} уникальных из ${job.summary?.total_count}`}
                  {' · '}{timeAgo(job.created_at)}
                </span>
              </span>
              {job.status === 'done' && !job.seen && <span className="chip-success shrink-0">Готово</span>}
            </Link>
            <button
              type="button"
              onClick={() => remove(job)}
              className="shrink-0 w-11 h-11 mx-1 inline-flex items-center justify-center rounded-lg text-atlas-ink-3 hover:text-atlas-danger"
              aria-label="Удалить сравнение"
            >
              <Trash2 size={16} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
