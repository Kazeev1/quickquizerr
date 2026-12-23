import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Plus, Sun, Moon, Menu, X, ChevronDown, Code2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { authUrl, nextPath } from '../lib/returnTo';
import { isStaff } from '../lib/permissions';
import Logo from './Logo';
import ExperimentalSwitch from './ExperimentalSwitch';
import CompareMark from './CompareMark';
import { useCompareStatus } from '../lib/compareJobs';

const navCls = ({ isActive }: { isActive: boolean }) =>
  `relative whitespace-nowrap px-2.5 py-1.5 text-[12.5px] font-medium rounded-md transition-colors ${
    isActive
      ? 'text-atlas-ink after:absolute after:left-2.5 after:right-2.5 after:-bottom-[13px] after:h-px after:bg-atlas-accent'
      : 'text-atlas-ink-3 hover:text-atlas-ink'
  }`;

const mobileLink =
  'flex items-center gap-2 w-full px-3 py-2.5 rounded-lg text-sm font-medium text-atlas-ink-2 hover:bg-atlas-surface-2 hover:text-atlas-ink transition-colors';

export default function Header() {
  const { user, logout, setFeedHidden } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  // «Войти» and «Создать аккаунт» bring the person back to the page they were opened from.
  const { pathname, search } = useLocation();
  const backTo = pathname === '/login' || pathname === '/register' ? nextPath(search) : pathname + search;

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen]);
  const compare = useCompareStatus(user?.id);

  const handleLogout = () => {
    logout();
    navigate('/');
    setMobileOpen(false);
  };

  const close = () => setMobileOpen(false);

  const themeBtn = (
    <button
      onClick={toggle}
      className="btn-ghost p-[7px]"
      title={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
      aria-label="Тема"
    >
      {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
    </button>
  );

  return (
    <header
      className="safe-top sticky top-0 z-40 border-b border-atlas-border backdrop-blur-md"
      style={{ background: 'color-mix(in srgb, var(--bg) 88%, transparent)' }}
    >
      <div className="container-atlas h-[60px] flex items-center justify-between">
        <Link to="/" onClick={close} className="inline-flex items-center gap-3">
          <Logo size={20} />
          <span className="chip normal-case text-[10px] px-1.5 py-px">beta</span>
        </Link>

        {/* Desktop nav */}
        <nav className="hidden lg:flex items-center gap-1">
          <NavLink to="/" end className={navCls}>Каталог</NavLink>
          {user && <NavLink to="/favorites" className={navCls}>Избранное</NavLink>}
          {user && <NavLink to="/progress" className={navCls}>Прогресс</NavLink>}
          {user && (
            <NavLink to="/compare" className={navCls} title="Сравнить файлы или тесты">
              <span className="inline-flex items-center gap-1.5">Сравнить <CompareMark status={compare} /></span>
            </NavLink>
          )}
          {isStaff(user) && <NavLink to="/admin" className={navCls}>{user?.role === 'admin' ? 'Админ' : 'Модерация'}</NavLink>}

          <span className="w-px h-5 bg-atlas-border mx-2.5" />

          <NavLink
            to="/practice"
            title="Практика PL/SQL"
            aria-label="Практика"
            className={({ isActive }) => `btn-ghost p-[7px] mr-1 ${isActive ? 'text-atlas-accent' : ''}`}
          >
            <Code2 size={15} />
          </NavLink>

          {user ? (
            <>
              <Link to="/create" className="btn-primary btn-sm">
                <Plus size={14} /> Создать тест
              </Link>
              <UserMenu username={user.username} email={user.email} onLogout={handleLogout} />
            </>
          ) : (
            <>
              <Link to="/create" className="btn-ghost btn-sm">Создать тест</Link>
              <Link to={authUrl(backTo)} className="btn-ghost btn-sm">Войти</Link>
              <Link to={authUrl(backTo, 'register')} className="btn-primary btn-sm">Создать аккаунт</Link>
            </>
          )}
          {themeBtn}
        </nav>

        {/* Mobile */}
        <div className="flex items-center gap-1 lg:hidden">
          {themeBtn}
          <button onClick={() => setMobileOpen(!mobileOpen)} className="btn-ghost p-[7px] relative" aria-label="Меню">
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            {!mobileOpen && (
              <span className="absolute -top-0.5 -right-0.5"><CompareMark status={compare} /></span>
            )}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="lg:hidden border-t border-atlas-border bg-atlas-surface px-[18px] py-3.5 flex flex-col gap-1.5">
          {user && (
            <div className="flex items-center gap-2 px-3 py-2 text-sm text-atlas-ink-2">
              <Initials name={user.username} />
              <span className="font-medium">{user.username}</span>
            </div>
          )}
          <Link to="/" onClick={close} className={mobileLink}>Каталог тестов</Link>
          {user && <Link to="/favorites" onClick={close} className={mobileLink}>Избранные тесты</Link>}
          {user && <Link to="/progress" onClick={close} className={mobileLink}>Мой прогресс</Link>}
          <Link to="/practice" onClick={close} className={mobileLink}>Практические задания</Link>
          {user && (
            <Link to="/compare" onClick={close} className={mobileLink}>
              Сравнить файлы или тесты <CompareMark status={compare} withText />
            </Link>
          )}
          {isStaff(user) && <Link to="/admin" onClick={close} className={mobileLink}>{user?.role === 'admin' ? 'Админ-панель' : 'Модерация'}</Link>}
          <div className="divider my-1.5" />
          <Link to="/create" onClick={close} className="btn-primary justify-center w-full">
            <Plus size={14} /> Создать тест
          </Link>
          {user ? (
            <>
              <div className="divider mt-3 mb-1" />
              <div className="px-3 pt-1 text-[12.5px] font-medium text-atlas-ink-2">Настройки</div>
              <FeedSwitch checked={!user.hide_from_feed} onChange={(v) => setFeedHidden(!v)} />
              <ExperimentalSwitch labelled />
              <button onClick={handleLogout} className="btn-secondary justify-center w-full mt-1.5">
                <LogOut size={14} /> Выйти
              </button>
            </>
          ) : (
            <>
              <Link to={authUrl(backTo, 'register')} onClick={close} className="btn-secondary justify-center w-full">Создать аккаунт</Link>
              <Link to={authUrl(backTo)} onClick={close} className="btn-secondary justify-center w-full">Войти</Link>
            </>
          )}
        </div>
      )}
    </header>
  );
}

function Initials({ name }: { name: string }) {
  const initials = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return (
    <span className="w-[22px] h-[22px] rounded inline-flex items-center justify-center font-mono text-[10.5px] font-semibold bg-atlas-accent-soft text-atlas-accent border border-atlas-accent-line">
      {initials}
    </span>
  );
}

function UserMenu({ username, email, onLogout }: { username: string; email?: string; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const { user, setFeedHidden } = useAuth();
  const showInFeed = !user?.hide_from_feed;
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, []);

  return (
    <div ref={ref} className="relative ml-1">
      <button onClick={() => setOpen(!open)} className="btn-secondary btn-sm pl-1 pr-2 py-1 gap-2">
        <Initials name={username} />
        <span className="text-[12.5px] text-atlas-ink-2 max-w-[140px] truncate">{username}</span>
        <ChevronDown size={12} className="opacity-60" />
      </button>
      {open && (
        <div className="absolute right-0 top-[calc(100%+6px)] min-w-[240px] z-50 rounded-xl bg-atlas-surface border border-atlas-border p-1.5 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.5)]">
          <div className="px-2.5 pt-2.5 pb-3 border-b border-atlas-border">
            <div className="text-[13px] font-medium text-atlas-ink">{username}</div>
            {email && <div className="text-[11.5px] font-mono text-atlas-ink-3 mt-0.5 truncate">{email}</div>}
          </div>
          <div className="p-1">
            <FeedSwitch checked={showInFeed} onChange={(v) => setFeedHidden(!v)} />
            <ExperimentalSwitch />
            <div className="divider my-1" />
            <button
              onClick={() => { setOpen(false); onLogout(); }}
              className="btn-ghost btn-sm w-full justify-start text-atlas-danger hover:text-atlas-danger"
            >
              <LogOut size={14} /> Выйти
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** «Показывать меня в ленте» — whether my finished tests appear in the «Только что» ticker */
export function FeedSwitch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-md text-left hover:bg-atlas-surface-2 transition-colors"
    >
      <span className="min-w-0">
        <span className="block text-[12.5px] text-atlas-ink">Показывать меня в ленте</span>
        <span className="block text-[11px] text-atlas-ink-3 leading-snug mt-0.5">Ник и пройденные тесты в строке «Только что»</span>
      </span>
      <span
        className={`relative shrink-0 w-8 h-[18px] rounded-full border transition-colors ${
          checked ? 'bg-atlas-accent border-atlas-accent' : 'bg-atlas-surface-3 border-atlas-border-strong'
        }`}
      >
        <span
          className={`absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full transition-all ${
            checked ? 'left-[16px] bg-atlas-accent-ink' : 'left-[2px] bg-atlas-ink-3'
          }`}
        />
      </span>
    </button>
  );
}
