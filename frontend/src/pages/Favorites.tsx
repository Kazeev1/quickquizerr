import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Star, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import api from '../api/client';
import type { Test } from '../types';
import TestCard from '../components/TestCard';
import LoadingSpinner from '../components/LoadingSpinner';
import LoadError from '../components/LoadError';
import { useDebounced } from '../hooks/useDebounced';
import { useFavoriteToggle } from '../hooks/useFavoriteToggle';

const LIMIT = 24;

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export default function Favorites() {
  const [tests, setTests] = useState<Test[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const search = useDebounced(query).trim();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setPage(1);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params: Record<string, string> = { favorites: '1', sort: 'name', page: String(page), limit: String(LIMIT) };
    if (search) params.search = search;
    api
      .get('/tests', { params })
      .then(({ data }) => {
        if (cancelled) return;
        setTests(data.tests);
        setTotal(data.total);
        setError('');
      })
      .catch((err) => {
        if (!cancelled) setError((err.response?.status === 429 && err.response.data?.error) || 'Проверьте интернет и попробуйте ещё раз.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, search, attempt]);

  // An unstarred card stays on the page (dimmed) until the next load, so a misclick is easy to undo.
  const setFavorite = useCallback((id: number, isFavorite: boolean) => {
    setTests((ts) => ts.map((t) => (t.id === id ? { ...t, is_favorite: isFavorite } : t)));
  }, []);
  const toggleFavorite = useFavoriteToggle(setFavorite);

  const totalPages = Math.ceil(total / LIMIT);
  const shown = total - tests.filter((t) => !t.is_favorite).length;

  return (
    <div className="screen-in container-atlas pt-9 pb-14">
      <div className="eyebrow flex items-center gap-2 mb-4">
        <span className="w-1.5 h-1.5 rounded-full bg-atlas-accent" />
        Ваша подборка
      </div>
      <div className="flex items-end justify-between gap-4 flex-wrap mb-6">
        <div>
          <h1 className="text-[28px] sm:text-[40px] leading-[1.08] text-atlas-ink m-0 mb-2">Избранное</h1>
          <p className="text-[14px] leading-[1.6] text-atlas-ink-2 m-0">
            {shown} {plural(shown, 'тест', 'теста', 'тестов')} · отмечайте тесты звёздочкой в каталоге
          </p>
        </div>
        <span className="chip-accent">
          <Star size={11} fill="currentColor" /> Избранное
        </span>
      </div>

      {(total > 0 || query || search) && (
        <div className="relative max-w-[480px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-atlas-muted" />
          <input
            className="input pl-9"
            placeholder="Поиск в избранном"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}

      {loading ? (
        <LoadingSpinner label="Загрузка избранного..." />
      ) : error ? (
        <LoadError title="Не удалось загрузить избранное" text={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : tests.length === 0 ? (
        <div className="mt-[18px] rounded-xl border border-dashed border-atlas-border-strong px-6 py-14 text-center">
          <div className="w-10 h-10 mx-auto mb-3.5 rounded-lg inline-flex items-center justify-center bg-atlas-accent-soft border border-atlas-accent-line text-atlas-accent">
            <Star size={18} />
          </div>
          <div className="text-[17px] font-medium text-atlas-ink">
            {search ? 'Ничего не найдено' : 'В избранном пока пусто'}
          </div>
          <p className="text-[13px] text-atlas-ink-2 mt-1.5 max-w-[380px] mx-auto">
            {search
              ? 'Попробуйте изменить запрос.'
              : 'Нажмите на звёздочку на карточке теста в каталоге, и он появится здесь.'}
          </p>
          {!search && (
            <div className="mt-4 flex justify-center">
              <Link to="/" className="btn-primary btn-sm">Перейти в каталог</Link>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="grid gap-3.5 mt-[18px] grid-cols-[repeat(auto-fill,minmax(300px,1fr))]">
            {tests.map((t) => (
              <div key={t.id} className={`h-full transition-opacity ${t.is_favorite ? '' : 'opacity-50'}`}>
                <TestCard test={t} onToggleFavorite={toggleFavorite} />
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex justify-center items-center gap-2 mt-8">
              <button className="btn-secondary btn-sm" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
                <ChevronLeft size={14} /> Назад
              </button>
              <span className="metric px-4 text-xs text-atlas-ink-3">
                {page} / {totalPages}
              </span>
              <button
                className="btn-secondary btn-sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Вперёд <ChevronRight size={14} />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
