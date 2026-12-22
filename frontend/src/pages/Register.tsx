import { useState, FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import AuthLayout from '../components/AuthLayout';
import { authUrl, nextPath } from '../lib/returnTo';

export default function Register() {
  const { register, loading } = useAuth();
  const navigate = useNavigate();
  const next = nextPath(useLocation().search);
  const [form, setForm] = useState({ email: '', password: '', confirm_password: '', username: '' });
  const [error, setError] = useState('');

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await register(form.email, form.password, form.confirm_password, form.username);
      navigate(next, { replace: true });
    } catch (err: any) {
      setError(err.response?.data?.error || 'Ошибка регистрации');
    }
  };

  return (
    <AuthLayout>
      <div className="eyebrow mb-3.5">Регистрация</div>
      <h1 className="text-[28px] sm:text-[40px] leading-[1.08] text-atlas-ink m-0 mb-2.5">
        Создайте <em className="text-atlas-ink-2">аккаунт.</em>
      </h1>
      <p className="text-[13.5px] text-atlas-ink-3 mb-8 leading-[1.55]">Аккаунт Atlas бесплатный. Email нужно будет подтвердить.</p>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        {error && <div className="alert-error">{error}</div>}
        <div>
          <label className="block text-xs font-medium mb-1.5">Имя пользователя</label>
          <input type="text" className="input" value={form.username} onChange={set('username')} required autoFocus placeholder="Ваше имя" />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1.5">Email</label>
          <input type="email" className="input" value={form.email} onChange={set('email')} required placeholder="you@university.ru" />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1.5">Пароль</label>
          <input type="password" className="input" value={form.password} onChange={set('password')} required minLength={6} placeholder="Минимум 6 символов" />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1.5">Подтверждение пароля</label>
          <input type="password" className="input" value={form.confirm_password} onChange={set('confirm_password')} required placeholder="Повторите пароль" />
        </div>
        <button type="submit" className="btn-primary btn-lg w-full justify-center mt-1.5" disabled={loading}>
          {loading ? 'Регистрация...' : <>Создать аккаунт <ArrowRight size={14} /></>}
        </button>
      </form>

      <p className="mt-6 text-[13px] text-atlas-ink-3 text-center">
        Уже есть аккаунт? <Link to={authUrl(next, 'login')} className="link">Войти</Link>
      </p>
    </AuthLayout>
  );
}
