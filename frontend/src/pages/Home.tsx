import { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Search, Plus, Star, Megaphone, ChevronLeft, ChevronDown, ChevronRight as ChevronRightIcon, Upload, RotateCcw, FolderPlus, EyeOff, ArrowDown, BookOpen } from 'lucide-react';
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

function Hero({ loggedIn, testCount, onBrowse, onSearch }: {
  loggedIn: boolean;
  testCount: number | null;
  onBrowse: () => void;
  onSearch: (q: string) => void;
}) {
  const [q, setQ] = useState('');
  return (
    <section className="container-atlas pt-10 sm:pt-14 pb-8">
      <div className="eyebrow flex items-center gap-2 mb-5">
        <span className="w-1.5 h-1.5 rounded-full bg-atlas-accent" />
        ИИ-платформа для подготовки к экзаменам
      </div>
      <h1 className="h-display text-atlas-ink max-w-[760px] m-0">
        Готовьтесь к экзаменам <em className="text-atlas-ink-2">с Atlas</em>
      </h1>
      <p className="mt-5 max-w-[580px] text-[15px] leading-[1.6] text-atlas-ink-2">
        Проходите готовые тесты по своим предметам: их уже загрузили другие студенты.
        Не нашли нужный? Создайте свой из конспекта или методички, ИИ соберёт вопросы с ответами.
      </p>

      {testCount !== null && testCount > 0 && (
        <button
          type="button"
          onClick={onBrowse}
          className="mt-6 inline-flex items-center gap-2.5 rounded-full border border-atlas-border bg-atlas-surface px-3.5 py-1.5 text-[13px] text-atlas-ink hover:border-atlas-accent transition-colors"
        >
          <BookOpen size={14} className="text-atlas-accent" />
          <span>В каталоге уже <b className="font-semibold">{testCount}</b> {testsWord(testCount)}</span>
          <ArrowDown size={13} className="text-atlas-ink-3" />
        </button>
      )}

      <form
        className="mt-5 max-w-[620px] flex gap-2"
        role="search"
        onSubmit={(e) => { e.preventDefault(); onSearch(q.trim()); }}
      >
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-atlas-muted" />
          <input
            className="input pl-10 h-12 text-[15px]"
            placeholder="Найти тест по предмету"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            enterKeyHint="search"
          />
        </div>
        <button type="submit" className="btn-secondary h-12 px-4">Найти</button>
      </form>

      <div className="mt-4 flex flex-col sm:flex-row gap-2.5 max-w-[620px]">
        <button type="button" className="btn-primary btn-lg justify-center sm:flex-1" onClick={onBrowse}>
          <ArrowDown size={16} /> Выбрать готовый тест
        </button>
        <Link to={loggedIn ? '/create' : '/login'} className="btn-secondary btn-lg justify-center sm:flex-1">
          <Plus size={16} /> Создать свой тест
        </Link>
      </div>
    </section>
  );
}

/** Compact «create from a file» card under the catalog, for people who did not find their subject. */
function CreateCard({ loggedIn }: { loggedIn: boolean }) {
  const navigate = useNavigate();
  const go = () => navigate(loggedIn ? '/create' : '/login');
  return (
    <section className="container-atlas mt-12">
      <div
        className="flex flex-col sm:flex-row sm:items-center gap-4 px-5 py-5 rounded-xl bg-atlas-surface border border-dashed border-atlas-accent cursor-pointer hover:bg-atlas-bg-elev transition-colors"
        role="button"
        tabIndex={0}
        onClick={go}
        onKeyDown={(e) => { if (e.key === 'Enter') go(); }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); go(); }}
      >
        <div className="flex items-center gap-4 flex-1">
          <span className="w-11 h-11 shrink-0 rounded-lg inline-flex items-center justify-center bg-atlas-bg-elev border border-atlas-border text-atlas-accent">
            <Upload size={20} />
          </span>
          <div>
            <div className="font-display text-[21px] leading-tight text-atlas-ink">Не нашли свой предмет?</div>
            <div className="mt-1 text-[13.5px] text-atlas-ink-2">Создайте тест из файла: PDF, DOC, DOCX или TXT</div>
          </div>
        </div>
        <span className="btn-primary justify-center">
          {loggedIn ? <><Plus size={15} /> Создать тест</> : 'Войдите, чтобы создать тест'}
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

  // The hero's count and buttons lead newcomers to the catalog below.
  const catalogRef = useRef<HTMLElement>(null);
  const [testCount, setTestCount] = useState<number | null>(null);
  useEffect(() => {
    api.get('/tests', { params: { limit: '1' } })
      .then(({ data }) => setTestCount(data.total ?? 0))
      .catch(() => { /* the count just stays hidden */ });
  }, []);
  const scrollToCatalog = () => catalogRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const searchFromHero = (q: string) => {
    if (view !== 'all') setView('all');
    setSearch(q);
    scrollToCatalog();
  };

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
      <Hero loggedIn={!!user} testCount={testCount} onBrowse={scrollToCatalog} onSearch={searchFromHero} />
      {user && <ContinueRail userId={user.id} />}

      <section ref={catalogRef} id="tests" className="container-atlas mt-10 scroll-mt-20">
        <div className="flex justify-between items-end mb-[18px] flex-wrap gap-2.5">
          <div>
            <div className="eyebrow mb-1.5">Каталог</div>
            <h2 className="text-[28px] leading-[1.16] text-atlas-ink m-0">Тесты</h2>
            <div className="mt-1 text-[13px] text-atlas-ink-3">
              {onlyFav ? `${total} в избранном`
                : onlyHidden ? `Скрыто: ${total} ${testsWord(total)}${folders.length ? `, папок: ${folders.length}` : ''}`
                  : `${total + (folderMode ? inFolders : 0)} тестов в базе`}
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
                <Star size={12} fill={onlyFav ? 'currentColor' : 'none'} /> Избранные
              </button>
              <button
                role="tab"
                aria-selected={onlyHidden}
                className={`seg-btn ${onlyHidden ? 'is-active' : ''}`}
                onClick={() => setView('hidden')}
              >
                <EyeOff size={12} /> Скрытые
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

      <CreateCard loggedIn={!!user} />
      <div className="mt-6" />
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
