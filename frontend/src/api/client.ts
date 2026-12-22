import axios from 'axios';
import { authUrl, currentPath } from '../lib/returnTo';

const api = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
});

export function clearSession() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
}

/** True when the stored JWT is missing its payload or its `exp` has passed. */
export function isTokenExpired(token: string): boolean {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now();
  } catch {
    return true;
  }
}

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (r) => r,
  (err) => {
    const url: string = err.config?.url || '';
    // A wrong password on login/register is also 401: show the error, don't redirect.
    const isAuthForm = url.startsWith('/auth/login') || url.startsWith('/auth/register');
    if (err.response?.status === 401 && !isAuthForm) {
      clearSession();
      if (window.location.pathname !== '/login') {
        window.location.href = authUrl(currentPath());
      }
    }
    return Promise.reject(err);
  }
);

export default api;
