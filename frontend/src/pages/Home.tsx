import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Search, Plus, Star, Megaphone, ChevronLeft, ChevronDown, ChevronRight as ChevronRightIcon, Upload, RotateCcw } from 'lucide-react';
import api from '../api/client';
import type { Test } from '../types';
import TestCard from '../components/TestCard';
import LoadingSpinner from '../components/LoadingSpinner';
import { useAuth } from '../contexts/AuthContext';
import { useFavoriteToggle } from '../hooks/useFavoriteToggle';
import ContinueRail from '../components/ContinueRail';

interface PatchNote {
  id: number;
  title: string;
  body: string;
  published_at: string;
  is_visible: number;
}

function PatchNotesRail() {
  const [note, setNote] = useState<PatchNote | null>(null);
  const [total, setTotal] = useState(0);
  const [idx, setIdx] = useState(0);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    api.get('/patch-notes', { params: { page: idx + 1, limit: 1 } })
      .then(({ data }) => {
        setNote(data.notes[0] ?? null);
        setTotal(data.total);
      })
      .catch(() => { /* ignore */ });
  }, [idx]);

  if (!note) return null;

  const go = (d: number) => { setIdx((i) => (i + d + total) % total); setExpanded(false); };
  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <section className="container-atlas">
      <div className="rounded-xl bg-atlas-surface border border-atlas-border overflow-hidden">
        <div className="px-[18px] py-3.5 flex items-center gap-4 flex-wrap">
          <span className="chip-accent shrink-0"><Megaphone size={11} /> Что нового</span>
          <button
            onClick={() => setExpanded(!expanded)}
            className="flex-1 min-w-[220px] flex items-baseline gap-3 text-left"
          >
            <span className="text-[13px] font-medium text-atlas-ink">{note.title}</span>
            <span className="font-mono text-[11.5px] text-atlas-muted whitespace-nowrap uppercase">
              {new Date(note.published_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}
            </span>
          </button>
          <div className="flex items-center gap-1">
            <button onClick={() => setExpanded(!expanded)} className="btn-ghost btn-sm text-[11px] px-2 py-1 gap-1">
              {expanded ? 'Свернуть' : 'Подробнее'}
              <ChevronDown size={12} className={`transition-transform ${expanded ? 'rotate-180' : ''}`} />
            </button>
            {total > 1 && (
              <>
                <span className="w-px h-3.5 bg-atlas-border mx-1" />
                <span className="font-mono text-[11.5px] text-atlas-muted mr-1.5">{pad(idx + 1)} / {pad(total)}</span>
                <button className="btn-ghost p-1.5" onClick={() => go(-1)} aria-label="Предыдущее"><ChevronLeft size={14} /></button>
                <button className="btn-ghost p-1.5" onClick={() => go(1)} aria-label="Следующее"><ChevronRightIcon size={14} /></button>
              </>
            )}
          </div>
        </div>
        {expanded && (
          <div className="px-[18px] pt-3.5 pb-[18px] border-t border-atlas-border bg-atlas-bg-elev">
            <p className="text-[13.5px] text-atlas-ink-2 leading-[1.65] whitespace-pre-wrap max-w-[760px]">{note.body}</p>
            <div className="mt-2.5 font-mono text-[11px] uppercase tracking-[0.06em] text-atlas-muted">
              {new Date(note.published_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function Hero({ loggedIn }: { loggedIn: boolean }) {
  const navigate = useNavigate();
  return (
    <section className="container-atlas pt-14 pb-9">
      <div className="eyebrow flex items-center gap-2 mb-5">
        <span className="w-1.5 h-1.5 rounded-full bg-atlas-accent" />
        ИИ-платформа для подготовки к экзаменам
      </div>
      <h1 className="h-display text-atlas-ink max-w-[760px] m-0">
        Готовьтесь к экзаменам <em className="text-atlas-ink-2">с Atlas</em>
      </h1>
      <p className="mt-5 max-w-[560px] text-[15px] leading-[1.6] text-atlas-ink-2">
        Загрузите конспект или методичку в PDF, DOC, DOCX или TXT и получите готовый тест с правильными ответами.
        Спорные вопросы ИИ отправит вам на проверку. Тест можно составить и вручную.
      </p>
      <div
        className="mt-8 max-w-[720px] w-full flex flex-col items-center gap-3 text-center px-6 py-10 rounded-xl bg-atlas-surface border border-dashed border-atlas-accent cursor-pointer hover:bg-atlas-bg-elev transition-colors"
        role="button"
        tabIndex={0}
        onClick={() => navigate('/create')}
        onKeyDown={(e) => { if (e.key === 'Enter') navigate('/create'); }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); navigate('/create'); }}
      >
        <Upload size={26} className="text-atlas-accent" />
        <span className="font-display text-[26px] leading-tight text-atlas-ink">Создайте тест из файла</span>
        <span className="text-[13.5px] text-atlas-ink-2">PDF, DOC, DOCX или TXT</span>
        <span className="btn-primary btn-lg mt-2">
          {loggedIn ? <><Plus size={16} /> Создать тест</> : 'Войдите, чтобы создать тест'}
        </span>
      </div>
    </section>
  );
}

export default function Home() {
  const { user } = useAuth();
  const [tests, setTests] = useState<Test[]>([]);
  const [universities, setUniversities] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [university, setUniversity] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const navigate = useNavigate();
  // «Все / Избранные» switch; kept in the URL (?view=fav) so Back and reload keep it.
  const [params, setParams] = useSearchParams();
  const onlyFav = !!user && params.get('view') === 'fav';
  const setOnlyFav = (v: boolean) => {
    if (v && !user) { navigate('/login'); return; }
    const next = new URLSearchParams(params);
    if (v) next.set('view', 'fav'); else next.delete('view');
    setParams(next, { replace: true });
  };
  const limit = 20;

  const fetchTests = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string> = { sort, page: String(page), limit: String(limit) };
      if (search) params.search = search;
      if (university) params.university = university;
      if (onlyFav) params.favorites = '1';
      const { data } = await api.get('/tests', { params });
      setTests(data.tests);
      setTotal(data.total);
      if (data.universities?.length) setUniversities(data.universities);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [search, university, sort, page, onlyFav]);

  useEffect(() => {
    setPage(1);
  }, [search, university, sort, onlyFav]);

  useEffect(() => {
    fetchTests();
  }, [fetchTests]);

  const setFavorite = useCallback((id: number, isFavorite: boolean) => {
    setTests((ts) => ts.map((t) => (t.id === id ? { ...t, is_favorite: isFavorite } : t)));
  }, []);
  const toggleFavorite = useFavoriteToggle(setFavorite);

  const totalPages = Math.ceil(total / limit);

  const resetFilters = () => { setSearch(''); setUniversity(''); setSort('newest'); };
  const filtersActive = !!(search || university || sort !== 'newest');

  return (
    <div className="screen-in">
      <Hero loggedIn={!!user} />
      <PatchNotesRail />
      {user && <ContinueRail userId={user.id} />}

      <section className="container-atlas mt-14">
        <div className="flex justify-between items-end mb-[18px] flex-wrap gap-2.5">
          <div>
            <div className="eyebrow mb-1.5">Каталог</div>
            <h2 className="text-[28px] leading-[1.16] text-atlas-ink m-0">Тесты</h2>
            <div className="mt-1 text-[13px] text-atlas-ink-3">
              {onlyFav ? `${total} в избранном` : `${total} тестов в базе`}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {filtersActive && (
              <button className="btn-ghost btn-sm text-[11.5px]" onClick={resetFilters}>
                <RotateCcw size={12} /> Сбросить
              </button>
            )}
            <div className="seg" role="tablist" aria-label="Показать тесты">
              <button
                role="tab"
                aria-selected={!onlyFav}
                className={`seg-btn ${!onlyFav ? 'is-active' : ''}`}
                onClick={() => setOnlyFav(false)}
              >
                Все
              </button>
              <button
                role="tab"
                aria-selected={onlyFav}
                className={`seg-btn ${onlyFav ? 'is-active' : ''}`}
                onClick={() => setOnlyFav(true)}
              >
                <Star size={12} fill={onlyFav ? 'currentColor' : 'none'} /> Избранные
              </button>
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="flex gap-2 flex-wrap">
          <div className="relative flex-[1_1_280px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-atlas-muted" />
            <input
              className="input pl-9"
              placeholder="Поиск по названию или университету"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className="input w-full sm:w-[220px]"
            value={university}
            onChange={(e) => setUniversity(e.target.value)}
          >
            <option value="">Все университеты</option>
            {universities.map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </select>
          <select
            className="input w-full sm:w-[180px]"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value="newest">Сначала новые</option>
            <option value="oldest">Сначала старые</option>
            <option value="name">По названию</option>
          </select>
        </div>

        {loading ? (
          <LoadingSpinner label="Загрузка тестов..." />
        ) : tests.length === 0 ? (
          <div className="mt-[18px] rounded-xl border border-dashed border-atlas-border-strong px-6 py-14 text-center">
            <div className="w-10 h-10 mx-auto mb-3.5 rounded-lg inline-flex items-center justify-center bg-atlas-surface-2 border border-atlas-border text-atlas-ink-3">
              <Search size={18} />
            </div>
            <div className="text-[17px] font-medium text-atlas-ink">
              {onlyFav && !filtersActive ? 'В избранном пока пусто' : 'Ничего не найдено'}
            </div>
            <p className="text-[13px] text-atlas-ink-3 mt-1.5">
              {filtersActive
                ? 'Попробуйте изменить запрос или сбросить фильтры.'
                : onlyFav
                  ? 'Нажмите на звёздочку на карточке теста, и он появится здесь.'
                  : 'В каталоге пока нет тестов.'}
            </p>
            <div className="mt-4 flex justify-center gap-2">
              {filtersActive && <button className="btn-secondary btn-sm" onClick={resetFilters}>Сбросить фильтры</button>}
              {onlyFav && !filtersActive && (
                <button className="btn-secondary btn-sm" onClick={() => setOnlyFav(false)}>Все тесты</button>
              )}
              {user && !onlyFav && (
                <Link to="/create" className="btn-primary btn-sm">
                  <Plus size={14} /> Создать тест
                </Link>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="grid gap-3.5 mt-[18px] grid-cols-[repeat(auto-fill,minmax(300px,1fr))]">
              {tests.map((t, i) => (
                <div key={t.id} className={`h-full transition-opacity ${onlyFav && !t.is_favorite ? 'opacity-50' : ''}`}>
                  <TestCard
                    test={t}
                    featured={!onlyFav && i === 0 && page === 1 && sort === 'newest' && !search}
                    onToggleFavorite={toggleFavorite}
                  />
                </div>
              ))}
            </div>

            {totalPages > 1 && (
              <div className="flex justify-center items-center gap-2 mt-8">
                <button
                  className="btn-secondary btn-sm"
                  disabled={page === 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  <ChevronLeft size={14} /> Назад
                </button>
                <span className="metric px-4 text-xs text-atlas-ink-3">
                  {page} / {totalPages}
                </span>
                <button
                  className="btn-secondary btn-sm"
                  disabled={page === totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Вперёд <ChevronRightIcon size={14} />
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
