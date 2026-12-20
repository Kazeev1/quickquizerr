import { createContext, useContext, useState, useCallback, useEffect, ReactNode } from 'react';
import type { User } from '../types';
import api, { clearSession, isTokenExpired } from '../api/client';

interface AuthContextValue {
  user: User | null;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, confirm: string, username: string) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  setFeedHidden: (hidden: boolean) => Promise<void>;
  loading: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function loadUser(): User | null {
  const token = localStorage.getItem('token');
  if (!token || isTokenExpired(token)) {
    // A stored user without a valid token looks logged in but every request fails.
    clearSession();
    return null;
  }
  try {
    const s = localStorage.getItem('user');
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(loadUser);
  const [loading, setLoading] = useState(false);

  const login = useCallback(async (email: string, password: string) => {
    setLoading(true);
    try {
      const { data } = await api.post('/auth/login', { email, password });
      localStorage.setItem('token', data.token);
      localStorage.setItem('user', JSON.stringify(data.user));
      setUser(data.user);
    } finally {
      setLoading(false);
    }
  }, []);

  const register = useCallback(
    async (email: string, password: string, confirm_password: string, username: string) => {
      setLoading(true);
      try {
        const { data } = await api.post('/auth/register', { email, password, confirm_password, username });
        localStorage.setItem('token', data.token);
        localStorage.setItem('user', JSON.stringify(data.user));
        setUser(data.user);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const logout = useCallback(() => {
    clearSession();
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const { data } = await api.get('/auth/me');
      localStorage.setItem('user', JSON.stringify(data.user));
      setUser(data.user);
    } catch { /* 401 is handled by the api interceptor */ }
  }, []);

  // «Не показывать меня в ленте»: optimistic, rolled back if the server says no
  const setFeedHidden = useCallback(async (hidden: boolean) => {
    const apply = (value: boolean) =>
      setUser((u) => {
        if (!u) return u;
        const next = { ...u, hide_from_feed: value };
        localStorage.setItem('user', JSON.stringify(next));
        return next;
      });
    apply(hidden);
    try {
      await api.put('/auth/feed-visibility', { hidden });
      window.dispatchEvent(new Event('atlas:feed-refresh'));
    } catch {
      apply(!hidden);
    }
  }, []);

  // Check the stored session with the server once on load, so a token the server
  // no longer accepts (e.g. JWT_SECRET changed) logs the user out right away.
  useEffect(() => {
    if (localStorage.getItem('token')) refreshUser();
  }, [refreshUser]);

  return (
    <AuthContext.Provider value={{ user, login, register, logout, refreshUser, setFeedHidden, loading }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
