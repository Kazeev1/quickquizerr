import { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Search, Plus, Star, Megaphone, ChevronLeft, ChevronDown, ChevronRight as ChevronRightIcon, Upload, RotateCcw, FolderPlus, EyeOff, X } from 'lucide-react';
import api from '../api/client';
import type { Test, TestFolder } from '../types';
import CatalogGrid from '../components/CatalogGrid';
import FolderSheet from '../components/FolderSheet';
import { suggestFolderName } from '../lib/folderName';
import { testsWord } from '../components/FolderCard';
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

/** Always offered first among the university chips (Danil's pick), then the most popular ones. */
const PINNED_UNIVERSITIES = ['IITU', 'UIB'];
const UNIVERSITY_CHIPS = 5;

function universityChips(popular: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const u of [...PINNED_UNIVERSITIES, ...popular]) {
    const k = u.trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(u.trim());
    if (out.length === UNIVERSITY_CHIPS) break;
  }
  return out;
}

const sameUni = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function UploadTile({ loggedIn }: { loggedIn: boolean }) {
  const navigate = useNavigate();
  const go = () => navigate(loggedIn ? '/create' : '/login');
  return (
    <div
      className="upload-tile"
      role="button"
      tabIndex={0}
      onClick={go}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); go(); }}
      aria-label="Создать тест из файла"
    >
      <span className="upload-tile-icon"><Upload size={22} /></span>
      <span className="upload-tile-text">
        <span className="upload-tile-title">Создать тест из файла</span>
        <span className="upload-tile-sub">PDF, DOC, DOCX или TXT. ИИ сам найдёт вопросы и ответы</span>
      </span>
      <span className="btn-primary upload-tile-btn">
        <Plus size={16} /> <span className="upload-tile-btn-label">{loggedIn ? 'Загрузить файл' : 'Войти и загрузить'}</span>
      </span>
    </div>
  );
}

function Hero({ loggedIn, testCount, search, onSearch, universities, popular, university, onUniversity }: {
  loggedIn: boolean;
  testCount: number | null;
  search: string;
  onSearch: (q: string) => void;
  universities: string[];
  popular: string[];
  university: string;
  onUniversity: (u: string) => void;
}) {
  const chips = universityChips(popular);
  const others = universities.filter((u) => !chips.some((c) => sameUni(c, u)));
  const otherActive = !!university && !chips.some((c) => sameUni(c, university));
  return (
    <section className="container-atlas pt-6 sm:pt-12 hero-grid">
      <div className="hero-intro">
        <div className="eyebrow flex items-center gap-2 mb-3 sm:mb-5">
          <span className="w-1.5 h-1.5 rounded-full bg-atlas-accent" />
          {testCount ? `${testCount} ${testsWord(testCount)} от студентов` : 'ИИ-платформа для подготовки к экзаменам'}
        </div>
        <h1 className="h-display text-atlas-ink m-0">
          Готовые тесты <em className="text-atlas-ink-2">к&nbsp;вашим экзаменам</em>
        </h1>
        <p className="mt-3 sm:mt-5 max-w-[560px] text-[15px] leading-[1.55] text-atlas-ink-2">
          Решайте тесты, которые уже собрали студенты, или сделайте свой из конспекта.
        </p>
      </div>

      <div className="hero-upload"><UploadTile loggedIn={loggedIn} /></div>

      <div className="hero-find">
        <div className="relative">
          <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-atlas-ink-3 pointer-events-none" />
          <input
            type="search"
            className="hero-search"
            placeholder="Найти тест: предмет или тема"
            aria-label="Поиск тестов"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            enterKeyHint="search"
          />
          {search && (
            <button type="button" className="hero-search-clear" onClick={() => onSearch('')} aria-label="Очистить поиск">
              <X size={16} />
            </button>
          )}
        </div>

        <div className="hero-chips" role="radiogroup" aria-label="Университет">
          {['', ...chips].map((u) => {
            const on = u ? sameUni(u, university) : !university;
            return (
              <button
                key={u || 'all'}
                type="button"
                role="radio"
                aria-checked={on}
                className={`hero-chip ${on ? 'is-active' : ''}`}
                onClick={() => onUniversity(u)}
              >
                {u || 'Все вузы'}
              </button>
            );
          })}
          {others.length > 0 && (
            <label className={`hero-chip hero-chip-select ${otherActive ? 'is-active' : ''}`}>
              <span>{otherActive ? university : 'Другой'}</span>
              <ChevronDown size={14} />
              <select
                aria-label="Другой университет"
                value={otherActive ? university : ''}
                onChange={(e) => onUniversity(e.target.value)}
              >
                <option value="">Другой вуз…</option>
                {others.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </label>
          )}
        </div>
      </div>
    </section>
  );
}

export default function Home() {
  const { user } = useAuth();
  const [tests, setTests] = useState<Test[]>([]);
  const [universities, setUniversities] = useState<string[]>([]);
  const [popularUnis, setPopularUnis] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [inFolders, setInFolders] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [university, setUniversity] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const navigate = useNavigate();
  // «Все / Избранные / Скрытые» switch; kept in the URL (?view=fav|hidden) so Back
  // and reload keep it.
  const [params, setParams] = useSearchParams();
  const rawView = params.get('view');
  const view: 'all' | 'fav' | 'hidden' = user && (rawView === 'fav' || rawView === 'hidden') ? rawView : 'all';
  const onlyFav = view === 'fav';
  const onlyHidden = view === 'hidden';
  const setView = (v: 'all' | 'fav' | 'hidden') => {
    if (v !== 'all' && !user) { navigate('/login'); return; }
    const next = new URLSearchParams(params);
    if (v !== 'all') next.set('view', v); else next.delete('view');
    next.delete('folder');
    setParams(next, { replace: true });
  };
  const setOnlyFav = (v: boolean) => setView(v ? 'fav' : 'all');
  const limit = 20;

  // Catalog size for the hero line, fetched once without filters.
  const [testCount, setTestCount] = useState<number | null>(null);
  useEffect(() => {
    api.get('/tests', { params: { limit: '1' } })
      .then(({ data }) => setTestCount(data.total ?? 0))
      .catch(() => { /* the hero falls back to the tagline */ });
  }, []);

  // Folders (your own, then other people's public ones) show in the plain catalog
  // only, and the tests in them are left out of the grid (they still count in the
  // total). With a search, a university filter or «Избранные» the list is flat and
  // includes the tests kept in folders. «Скрытые» lists hidden tests and folders.
  const folderMode = view === 'all' && !search && !university;
  const dnd = folderMode && !!user;
  const [folders, setFolders] = useState<TestFolder[]>([]);
  const [showAllPublic, setShowAllPublic] = useState(false);
  const [bumpFolderId, setBumpFolderId] = useState<number | null>(null);
  const [renameNew, setRenameNew] = useState(false);
  const openFolderId = folderMode || onlyHidden ? Number(params.get('folder')) || null : null;
  const openedHere = useRef(false);
  const openFolder = (id: number, rename = false) => {
    setRenameNew(rename);
    const next = new URLSearchParams(params);
    next.set('folder', String(id));
    openedHere.current = true;
    setParams(next);
  };
  const closeFolder = useCallback(() => {
    setRenameNew(false);
    if (openedHere.current) { openedHere.current = false; navigate(-1); return; }
    setParams((p) => { const n = new URLSearchParams(p); n.delete('folder'); return n; }, { replace: true });
  }, [navigate, setParams]);

  const fetchTests = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const params: Record<string, string> = { sort, page: String(page), limit: String(limit) };
      if (search) params.search = search;
      if (university) params.university = university;
      if (onlyFav) params.favorites = '1';
      if (onlyHidden) params.hidden = '1';
      if (folderMode) params.hide_foldered = '1';
      const [{ data }, fs] = await Promise.all([
        api.get('/tests', { params }),
        folderMode ? api.get('/folders').then((r) => r.data.folders as TestFolder[])
          : onlyHidden ? api.get('/folders/hidden').then((r) => (r.data.folders as TestFolder[]).map((f) => ({ ...f, is_hidden: true })))
            : Promise.resolve([]),
      ]);
      setTests(data.tests);
      setTotal(data.total);
      setInFolders(data.in_folders ?? 0);
      setFolders(fs);
      if (data.universities?.length) setUniversities(data.universities);
      if (data.popular_universities) setPopularUnis(data.popular_universities);
    } catch {
      // ignore
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [search, university, sort, page, onlyFav, onlyHidden, folderMode]);
  const refreshQuiet = useCallback(() => { fetchTests(true); }, [fetchTests]);

  const dropOnTest = async (dragged: Test, target: Test) => {
    // Optimistic: both cards leave the grid right away.
    setTests((ts) => ts.filter((t) => t.id !== dragged.id && t.id !== target.id));
    try {
      const { data } = await api.post('/folders', { name: suggestFolderName(target.title, dragged.title), test_ids: [target.id, dragged.id] });
      await fetchTests(true);
      openFolder(data.folder.id, true);
    } catch {
      fetchTests(true);
    }
  };
  const dropOnFolder = async (dragged: Test, folder: TestFolder) => {
    setTests((ts) => ts.filter((t) => t.id !== dragged.id));
    setFolders((fs) => fs.map((f) => (f.id === folder.id
      ? { ...f, test_count: f.test_count + 1, preview: [...(f.preview ?? []), { id: dragged.id, title: dragged.title }].slice(0, 4) }
      : f)));
    setBumpFolderId(folder.id);
    window.setTimeout(() => setBumpFolderId((id) => (id === folder.id ? null : id)), 500);
    try {
      await api.post(`/folders/${folder.id}/tests`, { test_id: dragged.id });
    } catch {
      // the reload below puts the card back
    } finally {
      fetchTests(true);
    }
  };

  useEffect(() => {
    setPage(1);
  }, [search, university, sort, view]);

  useEffect(() => {
    fetchTests();
  }, [fetchTests]);

  const setFavorite = useCallback((id: number, isFavorite: boolean) => {
    setTests((ts) => ts.map((t) => (t.id === id ? { ...t, is_favorite: isFavorite } : t)));
  }, []);
  const toggleFavorite = useFavoriteToggle(setFavorite);

  // Hide a test from the catalog («Все»), or bring it back from «Скрытые».
  const toggleHidden = useCallback(async (t: Test) => {
    const hide = !t.is_hidden;
    setTests((ts) => ts.filter((x) => x.id !== t.id));
    setTotal((n) => Math.max(0, n - 1));
    try {
      if (hide) await api.post(`/tests/${t.id}/hide`);
      else await api.delete(`/tests/${t.id}/hide`);
    } catch {
      fetchTests(true);
    }
  }, [fetchTests]);

  const totalPages = Math.ceil(total / limit);
  // Other people's public folders: the first few, the rest behind «Показать все».
  const PUBLIC_SHOWN = 6;
  const ownFolders = folders.filter((f) => f.is_own);
  const otherPublic = folderMode ? folders.filter((f) => !f.is_own) : [];
  const shownFolders = page !== 1 ? []
    : onlyHidden ? folders
      : folderMode ? [...ownFolders, ...(showAllPublic ? otherPublic : otherPublic.slice(0, PUBLIC_SHOWN))]
        : [];
  const morePublic = folderMode && page === 1 && !showAllPublic ? otherPublic.length - PUBLIC_SHOWN : 0;

  const resetFilters = () => { setSearch(''); setUniversity(''); setSort('newest'); };
  const filtersActive = !!(search || university || sort !== 'newest');

  return (
    <div className="screen-in">
      <Hero
        loggedIn={!!user}
        testCount={testCount}
        search={search}
        onSearch={setSearch}
        universities={universities}
        popular={popularUnis}
        university={university}
        onUniversity={setUniversity}
      />
      {user && <ContinueRail userId={user.id} />}

      <section id="tests" className="container-atlas mt-8 sm:mt-10 scroll-mt-20">
        <div className="flex items-center gap-x-2 gap-y-2.5 flex-wrap">
          <h2 className="m-0 flex-1 flex items-baseline gap-2.5 text-[22px] leading-tight text-atlas-ink">
            {onlyFav ? 'Избранные' : onlyHidden ? 'Скрытые' : search || university ? 'Найдено' : 'Все тесты'}
            <span className="metric text-[14px] text-atlas-ink-2">
              {onlyHidden && folders.length ? `${total} + ${folders.length} ${folders.length === 1 ? 'папка' : 'папки'}` : total + (folderMode ? inFolders : 0)}
            </span>
          </h2>
          {filtersActive && (
              <button className="btn-ghost btn-sm min-h-[40px]" onClick={resetFilters}>
                <RotateCcw size={13} /> Сбросить
              </button>
            )}
            <select
              className="input catalog-sort"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              aria-label="Сортировка"
            >
              <option value="newest">Сначала новые</option>
              <option value="oldest">Сначала старые</option>
              <option value="name">По названию</option>
            </select>
            {user && <div className="seg catalog-seg basis-full sm:basis-auto" role="tablist" aria-label="Показать тесты">
              <button
                role="tab"
                aria-selected={view === 'all'}
                className={`seg-btn ${view === 'all' ? 'is-active' : ''}`}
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
                <Star size={13} fill={onlyFav ? 'currentColor' : 'none'} /> Избранные
              </button>
              <button
                role="tab"
                aria-selected={onlyHidden}
                className={`seg-btn ${onlyHidden ? 'is-active' : ''}`}
                onClick={() => setView('hidden')}
              >
                <EyeOff size={13} /> Скрытые
              </button>
            </div>}
        </div>

        {loading ? (
          <LoadingSpinner label="Загрузка тестов..." />
        ) : tests.length === 0 && shownFolders.length === 0 ? (
          <div className="mt-[18px] rounded-xl border border-dashed border-atlas-border-strong px-6 py-14 text-center">
            <div className="w-10 h-10 mx-auto mb-3.5 rounded-lg inline-flex items-center justify-center bg-atlas-surface-2 border border-atlas-border text-atlas-ink-3">
              <Search size={18} />
            </div>
            <div className="text-[17px] font-medium text-atlas-ink">
              {onlyFav && !filtersActive ? 'В избранном пока пусто'
                : onlyHidden && !filtersActive ? 'Скрытых пока нет'
                  : 'Ничего не найдено'}
            </div>
            <p className="text-[13px] text-atlas-ink-3 mt-1.5">
              {filtersActive
                ? 'Попробуйте изменить запрос или сбросить фильтры.'
                : onlyFav
                  ? 'Нажмите на звёздочку на карточке теста, и он появится здесь.'
                  : onlyHidden
                    ? 'Нажмите на значок глаза на карточке теста, и он пропадёт из каталога. Вернуть его можно здесь.'
                    : 'В каталоге пока нет тестов.'}
            </p>
            <div className="mt-4 flex justify-center gap-2">
              {filtersActive && <button className="btn-secondary btn-sm" onClick={resetFilters}>Сбросить фильтры</button>}
              {(onlyFav || onlyHidden) && !filtersActive && (
                <button className="btn-secondary btn-sm" onClick={() => setOnlyFav(false)}>Все тесты</button>
              )}
              {user && view === 'all' && (
                <Link to="/create" className="btn-primary btn-sm">
                  <Plus size={14} /> Создать тест
                </Link>
              )}
            </div>
          </div>
        ) : (
          <>
            {dnd && ownFolders.length === 0 && tests.length >= 2 && (
              <p className="mt-3.5 mb-0 flex items-center gap-2 text-[12.5px] text-atlas-ink-3">
                <FolderPlus size={14} className="shrink-0 text-atlas-accent" />
                <span>
                  <span className="hidden sm:inline">Перетащите тест на другой, чтобы собрать их в папку.</span>
                  <span className="sm:hidden">Удерживайте карточку и перетащите на другую, чтобы собрать их в папку.</span>
                </span>
              </p>
            )}
            <CatalogGrid
              folders={shownFolders}
              tests={tests}
              dnd={dnd}
              featuredId={view === 'all' && page === 1 && sort === 'newest' && !search ? tests[0]?.id : undefined}
              dimmed={(t) => onlyFav && !t.is_favorite}
              bumpFolderId={bumpFolderId}
              onToggleFavorite={toggleFavorite}
              onToggleHidden={user && !onlyFav ? toggleHidden : undefined}
              onOpenFolder={(f) => openFolder(f.id)}
              onRenameFolder={(f) => openFolder(f.id, true)}
              onDropOnTest={dropOnTest}
              onDropOnFolder={dropOnFolder}
            />
            {morePublic > 0 && (
              <div className="mt-3.5 flex justify-center">
                <button className="btn-secondary btn-sm" onClick={() => setShowAllPublic(true)}>
                  Показать ещё публичные папки: {morePublic}
                </button>
              </div>
            )}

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

      <div className="mt-12" />
      <PatchNotesRail />

      {openFolderId && (
        <FolderSheet
          key={openFolderId}
          folderId={openFolderId}
          startRenaming={renameNew}
          onClose={closeFolder}
          onChanged={refreshQuiet}
        />
      )}
    </div>
  );
}
