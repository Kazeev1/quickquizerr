import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { authUrl, nextPath } from '../lib/returnTo';
import Logo from './Logo';

const focus = 'rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-atlas-accent-line';
const linkCls = `inline-flex items-center min-h-[40px] md:min-h-[32px] text-[13px] text-atlas-ink-2 hover:text-atlas-ink transition-colors ${focus}`;

export default function Footer() {
  const { user } = useAuth();
  const { pathname, search } = useLocation();
  const backTo = pathname === '/login' || pathname === '/register' ? nextPath(search) : pathname + search;

  const sections = [
    { to: '/', label: 'Каталог' },
    { to: '/practice', label: 'Практика' },
    { to: '/create', label: 'Создать тест' },
    ...(user
      ? [
          { to: '/favorites', label: 'Избранное' },
          { to: '/progress', label: 'Прогресс' },
          { to: '/compare', label: 'Сравнить' },
        ]
      : [{ to: authUrl(backTo), label: 'Войти' }]),
  ];

  return (
    <footer className="mt-20 border-t border-atlas-border pt-12 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
      <div className="container-atlas grid grid-cols-2 gap-x-6 gap-y-9 md:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div className="col-span-2 md:col-span-1">
          <Link to="/" className={`inline-flex ${focus}`}><Logo size={30} /></Link>
        </div>
        <nav aria-label="Разделы сайта" className="flex flex-col items-start">
          <div className="eyebrow mb-2">Разделы</div>
          {sections.map((s) => <Link key={s.label} to={s.to} className={linkCls}>{s.label}</Link>)}
        </nav>
        <div className="flex flex-col items-start">
          <div className="eyebrow mb-2">Связь</div>
          <a href="https://t.me/Daneelll" target="_blank" rel="noreferrer" className={linkCls}>Telegram</a>
          <a href="mailto:Kazeev2006@gmail.com" className={linkCls}>Email</a>
        </div>
        <div className="col-span-2 md:col-span-1">
          <div className="eyebrow mb-2">Автор</div>
          <div className="font-display text-[20px] leading-8 text-atlas-ink">Kazeev Danil</div>
          <div className="mt-1 text-[13px] leading-6 text-atlas-ink-2">
            <div>IITU</div>
            <div>IT2-2411SE</div>
          </div>
        </div>
      </div>
    </footer>
  );
}
