import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { LogOut, Plus, Sun, Moon, Menu, X, ChevronDown } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import Logo from './Logo';

const navCls = ({ isActive }: { isActive: boolean }) =>
  `relative whitespace-nowrap px-2.5 py-1.5 text-[12.5px] font-medium rounded-md transition-colors ${
    isActive
      ? 'text-atlas-ink after:absolute after:left-2.5 after:right-2.5 after:-bottom-[13px] after:h-px after:bg-atlas-accent'
      : 'text-atlas-ink-3 hover:text-atlas-ink'
  }`;

const mobileLink =
  'flex items-center gap-2 w-full px-3 py-2.5 rounded-lg text-sm font-medium text-atlas-ink-2 hover:bg-atlas-surface-2 hover:text-atlas-ink transition-colors';

export default function Header() {
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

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
          <NavLink to="/practice" className={navCls}>
            <span className="inline-flex items-center gap-1.5">
              Практика <span className="chip normal-case text-[10px] px-1.5 py-px">pre-alpha</span>
            </span>
          </NavLink>
          {user && <NavLink to="/compare" className={navCls} title="Сравнить файлы или тесты">Сравнить</NavLink>}
          {user?.role === 'admin' && <NavLink to="/admin" className={navCls}>Админ</NavLink>}

          <span className="w-px h-5 bg-atlas-border mx-2.5" />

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
              <Link to="/login" className="btn-ghost btn-sm">Войти</Link>
              <Link to="/register" className="btn-primary btn-sm">Создать аккаунт</Link>
            </>
          )}
          {themeBtn}
        </nav>

        {/* Mobile */}
        <div className="flex items-center gap-1 lg:hidden">
          {themeBtn}
          <button onClick={() => setMobileOpen(!mobileOpen)} className="btn-ghost p-[7px]" aria-label="Меню">
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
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
          <Link to="/practice" onClick={close} className={mobileLink}>
            <span className="inline-flex items-center gap-2">
              Практические задания <span className="chip normal-case text-[10px] px-1.5 py-px">pre-alpha</span>
            </span>
          </Link>
          {user && <Link to="/compare" onClick={close} className={mobileLink}>Сравнить файлы или тесты</Link>}
          {user?.role === 'admin' && <Link to="/admin" onClick={close} className={mobileLink}>Админ-панель</Link>}
          <div className="divider my-1.5" />
          <Link to="/create" onClick={close} className="btn-primary justify-center w-full">
            <Plus size={14} /> Создать тест
          </Link>
          {user ? (
            <button onClick={handleLogout} className="btn-secondary justify-center w-full">
              <LogOut size={14} /> Выйти
            </button>
          ) : (
            <>
              <Link to="/register" onClick={close} className="btn-secondary justify-center w-full">Создать аккаунт</Link>
              <Link to="/login" onClick={close} className="btn-secondary justify-center w-full">Войти</Link>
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
