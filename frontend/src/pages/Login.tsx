import { useState, FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import AuthLayout from '../components/AuthLayout';
import { authUrl, nextPath } from '../lib/returnTo';

export default function Login() {
  const { login, loading } = useAuth();
  const navigate = useNavigate();
  const next = nextPath(useLocation().search);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await login(email, password);
      navigate(next, { replace: true });
    } catch (err: any) {
      setError(err.response?.data?.error || 'Ошибка входа');
    }
  };

  return (
    <AuthLayout>
      <div className="eyebrow mb-3.5">Вход</div>
      <h1 className="text-[28px] sm:text-[40px] leading-[1.08] text-atlas-ink m-0 mb-2.5">С возвращением.</h1>
      <p className="text-[13.5px] text-atlas-ink-3 mb-8 leading-[1.55]">Войдите в Atlas, чтобы продолжить подготовку.</p>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        {error && <div className="alert-error">{error}</div>}
        <div>
          <label className="block text-xs font-medium mb-1.5">Email</label>
          <input
            type="email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus
            placeholder="you@university.ru"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1.5">Пароль</label>
          <div className="relative">
            <input
              type={showPw ? 'text' : 'password'}
              className="input pr-10"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="••••••••"
            />
            <button
              type="button"
              onClick={() => setShowPw(!showPw)}
              className="btn-ghost absolute right-1 top-1 p-[7px] text-atlas-ink-3"
              aria-label={showPw ? 'Скрыть пароль' : 'Показать пароль'}
            >
              {showPw ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>
        <button type="submit" className="btn-primary btn-lg w-full justify-center mt-1.5" disabled={loading}>
          {loading ? 'Вход...' : <>Войти <ArrowRight size={14} /></>}
        </button>
      </form>

      <p className="mt-6 text-[13px] text-atlas-ink-3 text-center">
        Нет аккаунта? <Link to={authUrl(next, 'register')} className="link">Создать</Link>
      </p>
    </AuthLayout>
  );
}
