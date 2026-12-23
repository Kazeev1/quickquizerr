import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import {
  Users, BookOpen, BarChart3, Shield, Ban, Trash2, CheckCircle, XCircle, AlertTriangle, ScrollText,
  Megaphone, Plus, Edit2, Eye, EyeOff, ArrowRight, Building2, ShieldCheck, UserCog,
} from 'lucide-react';
import api from '../api/client';
import LoadingSpinner from '../components/LoadingSpinner';
import LoadError from '../components/LoadError';
import Toast from '../components/Toast';
import { useAuth } from '../contexts/AuthContext';
import { can, type Permission } from '../lib/permissions';
import PermissionsDialog from './admin/PermissionsDialog';
import EditUserDialog from './admin/EditUserDialog';
import Overview from './admin/Overview';
import Universities from './admin/Universities';
import EventLog, { type LogFilters } from './admin/EventLog';
import ModLog from './admin/ModLog';
import { Segmented, relTime, shortDate } from './admin/shared';

type Tab = 'overview' | 'events' | 'mod-log' | 'users' | 'tests' | 'universities' | 'ai-logs' | 'patch-notes';
const TABS: [Tab, string, typeof Users][] = [
  ['overview', 'Обзор', BarChart3],
  ['events', 'Журнал', ScrollText],
  ['mod-log', 'Действия модераторов', UserCog],
  ['users', 'Пользователи', Users],
  ['tests', 'Тесты', BookOpen],
  ['universities', 'Вузы', Building2],
  ['ai-logs', 'Логи ИИ', AlertTriangle],
  ['patch-notes', 'Патч-ноты', Megaphone],
];
// Any of these rights opens the tab. The server checks them too (backend/src/routes/admin.js).
// An empty list: only the admin, and no right can open it.
const TAB_RIGHTS: Record<Tab, Permission[]> = {
  overview: ['overview'],
  events: ['events'],
  'mod-log': [],
  users: ['users.view'],
  tests: ['tests.block', 'tests.edit', 'tests.delete', 'tests.private'],
  universities: ['universities'],
  'ai-logs': ['ai'],
  'patch-notes': ['patch_notes'],
};
const errorText = (err: any, fallback: string): string => err.response?.data?.error || fallback;
const LOG_KEYS = ['group', 'kind', 'action', 'user_id', 'user', 'anon', 'test_id', 'test', 'foreign', 'from', 'to', 'page'];

export default function Admin() {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const tabs = TABS.filter(([k]) => isAdmin || TAB_RIGHTS[k].some((p) => can(user, p)));
  const tab = (tabs.some(([k]) => k === params.get('tab')) ? params.get('tab') : tabs[0]?.[0]) as Tab | undefined;

  const logFilters: LogFilters = {};
  for (const k of LOG_KEYS) {
    const v = params.get(k);
    if (v) logFilters[k] = v;
  }

  const setTab = (t: Tab) => setParams(t === tabs[0][0] ? {} : { tab: t });
  const openLogs = can(user, 'events')
    ? (f: LogFilters) => {
        setParams({ tab: 'events', ...f });
        window.scrollTo({ top: 0 });
      }
    : undefined;

  if (!tab) return <Navigate to="/" replace />;

  return (
    <div className="screen-in container-atlas pt-9 pb-14">
      <div className="flex justify-between items-end mb-6 flex-wrap gap-3.5">
        <div>
          <div className="eyebrow mb-2 flex items-center gap-1.5"><Shield size={12} /> {isAdmin ? 'Админ-панель' : 'Модерация'}</div>
          <h1 className="text-[28px] sm:text-[40px] leading-[1.08] text-atlas-ink m-0">
            {tabs.find(([k]) => k === tab)![1]}
          </h1>
        </div>
      </div>

      <div className="flex gap-0.5 mb-6 border-b border-atlas-border overflow-x-auto -mx-[18px] px-[18px] sm:mx-0 sm:px-0" style={{ scrollbarWidth: 'none' }}>
        {tabs.map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex items-center gap-2 px-3 py-2.5 -mb-px text-[13px] font-medium border-b whitespace-nowrap transition-colors ${
              tab === key
                ? 'border-atlas-accent text-atlas-ink'
                : 'border-transparent text-atlas-ink-2 hover:text-atlas-ink'
            }`}
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && <Overview onOpenLogs={openLogs} />}
      {tab === 'events' && <EventLog filters={logFilters} onChange={(f) => setParams({ tab: 'events', ...f })} />}
      {tab === 'mod-log' && <ModLog filters={logFilters} onChange={(f) => setParams({ tab: 'mod-log', ...f })} />}
      {tab === 'users' && <UsersTab onOpenLogs={openLogs} />}
      {tab === 'tests' && <TestsTab onOpenLogs={openLogs} />}
      {tab === 'universities' && <Universities />}
      {tab === 'ai-logs' && <AILogsTab />}
      {tab === 'patch-notes' && <PatchNotesTab />}
    </div>
  );
}

interface AdminUser {
  id: number; email: string; username: string; permissions: Permission[]; is_blocked: number; email_verified: number;
  created_at: string; last_seen_at: string | null; last_event_at: string | null;
  attempts: number; avg_pct: number | null; tests_created: number;
}

function UsersTab({ onOpenLogs }: { onOpenLogs?: (f: LogFilters) => void }) {
  const { user: me } = useAuth();
  const isAdmin = me?.role === 'admin';
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [renaming, setRenaming] = useState<AdminUser | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<'all' | 'moderator'>('all');
  const [error, setError] = useState('');
  const LIMIT = 30;

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/admin/users', {
        params: { search, page, limit: LIMIT, role: role === 'moderator' ? role : undefined },
      });
      setUsers(data.users);
      setTotal(data.total);
    } catch (err: any) {
      setError(errorText(err, 'Не удалось загрузить пользователей'));
    } finally {
      setLoading(false);
    }
  };

  const change = async (request: () => Promise<unknown>) => {
    setError('');
    try {
      await request();
      await fetchUsers();
    } catch (err: any) {
      setError(errorText(err, 'Не получилось. Попробуйте ещё раз.'));
    }
  };

  useEffect(() => { setPage(1); }, [search, role]);
  useEffect(() => { fetchUsers(); }, [search, role, page]);

  const toggleBlock = (id: number) => change(() => api.put(`/admin/users/${id}/block`));

  const deleteUser = (id: number, email: string) => {
    if (confirm(`Удалить пользователя ${email}?\n\nЕго тесты останутся на сайте без автора. Результаты, папки и остальные его данные удалятся без восстановления.`)) change(() => api.delete(`/admin/users/${id}`));
  };

  // Only the admin blocks or deletes a moderator
  const mayTouch = (u: AdminUser) => isAdmin || u.permissions.length === 0;

  const pages = Math.max(1, Math.ceil(total / LIMIT));
  const lastSeen = (u: AdminUser) => {
    const a = u.last_seen_at, b = u.last_event_at;
    return !a ? b : !b ? a : a > b ? a : b;
  };

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <h2 className="font-semibold">Пользователи ({total})</h2>
        <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
          <Segmented
            label="Роль" value={role} onChange={setRole}
            options={[{ key: 'all', label: 'Все' }, { key: 'moderator', label: 'Модераторы' }]}
          />
          <input className="input sm:w-72" placeholder="Поиск по имени или email" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>
      {loading && users.length === 0 ? <LoadingSpinner /> : users.length === 0 ? (
        <div className="card p-8 text-center text-atlas-ink-2">
          {role === 'moderator' && !search ? 'Модераторов пока нет.' : 'Никого не найдено.'}
        </div>
      ) : (
        <div className={`card overflow-hidden overflow-x-auto ${loading ? 'opacity-60' : ''}`}>
          <table className="w-full text-sm min-w-[860px]">
            <thead className="bg-atlas-bg-elev border-b">
              <tr className="text-left text-atlas-ink-2">
                <th className="px-4 py-3 font-medium">Пользователь</th>
                <th className="px-4 py-3 font-medium">Регистрация</th>
                <th className="px-4 py-3 font-medium">Был в сети</th>
                <th className="px-4 py-3 font-medium text-right">Прохожд.</th>
                <th className="px-4 py-3 font-medium text-right">Ср. балл</th>
                <th className="px-4 py-3 font-medium text-right">Создал тестов</th>
                <th className="px-4 py-3 font-medium">Статус</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-atlas-border last:border-0 hover:bg-atlas-bg-elev">
                  <td className="px-4 py-3 min-w-0">
                    <div className="font-medium text-atlas-ink flex items-center gap-1.5">
                      {u.username}
                      {u.permissions.length > 0 && <span className="chip-accent">модератор</span>}
                    </div>
                    <div className="text-xs text-atlas-ink-2 flex items-center gap-1.5">
                      {u.email}
                      {!u.email_verified && <span className="chip">не подтв.</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-atlas-ink-2 whitespace-nowrap">{shortDate(u.created_at)}</td>
                  <td className="px-4 py-3 text-atlas-ink-2 whitespace-nowrap">{lastSeen(u) ? relTime(lastSeen(u)) : '—'}</td>
                  <td className="px-4 py-3 text-right metric text-atlas-ink">{u.attempts}</td>
                  <td className="px-4 py-3 text-right metric text-atlas-ink-2">{u.avg_pct != null ? `${u.avg_pct}%` : '—'}</td>
                  <td className="px-4 py-3 text-right metric text-atlas-ink-2">{u.tests_created}</td>
                  <td className="px-4 py-3">
                    <span className={`badge ${u.is_blocked ? 'bg-atlas-danger-soft text-atlas-danger' : 'bg-atlas-success-soft text-atlas-success'}`}>
                      {u.is_blocked ? 'Заблокирован' : 'Активен'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2 justify-end">
                      {onOpenLogs && (
                        <button onClick={() => onOpenLogs({ user_id: String(u.id) })} className="btn-secondary btn-sm text-xs" title="Журнал действий">
                          Журнал <ArrowRight size={12} />
                        </button>
                      )}
                      {isAdmin && (
                        <button onClick={() => setEditing(u)} className="btn-secondary btn-sm text-xs whitespace-nowrap" title="Что можно этому человеку">
                          <ShieldCheck size={12} /> Права
                          {u.permissions.length > 0 && <span className="metric text-atlas-accent">{u.permissions.length}</span>}
                        </button>
                      )}
                      {isAdmin && (
                        <button onClick={() => setRenaming(u)} className="btn-secondary btn-sm text-xs" title="Изменить ник и email" aria-label="Изменить ник и email">
                          <Edit2 size={12} />
                        </button>
                      )}
                      {can(me, 'users.block') && mayTouch(u) && (
                        <button onClick={() => toggleBlock(u.id)} className="btn-secondary btn-sm text-xs" title={u.is_blocked ? 'Разблокировать' : 'Заблокировать'}>
                          <Ban size={12} />
                        </button>
                      )}
                      {can(me, 'users.delete') && mayTouch(u) && (
                        <button onClick={() => deleteUser(u.id, u.email)} className="btn-danger btn-sm text-xs" title="Удалить">
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-center gap-2 mt-4">
          <button className="log-page" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
          <span className="text-[12.5px] text-atlas-ink-2 metric">{page} / {pages}</span>
          <button className="log-page" disabled={page >= pages} onClick={() => setPage(page + 1)}>›</button>
        </div>
      )}
      {renaming && (
        <EditUserDialog
          person={renaming} onClose={() => setRenaming(null)}
          onSaved={() => { setRenaming(null); fetchUsers(); }}
        />
      )}
      {editing && (
        <PermissionsDialog
          person={editing} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); fetchUsers(); }}
        />
      )}
      {error && <Toast tone="error" text={error} onClose={() => setError('')} />}
    </div>
  );
}

function TestsTab({ onOpenLogs }: { onOpenLogs?: (f: LogFilters) => void }) {
  const { user } = useAuth();
  const [tests, setTests] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');

  const fetchTests = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const { data } = await api.get('/admin/tests', { params: { search } });
      setTests(data.tests);
      setTotal(data.total);
    } catch (err: any) {
      setLoadError(errorText(err, 'Проверьте интернет и попробуйте ещё раз.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchTests(); }, [search]);

  const toggleBlock = async (id: number) => {
    setError('');
    try {
      await api.put(`/admin/tests/${id}/block`);
      await fetchTests();
    } catch (err: any) {
      setError(errorText(err, 'Не удалось изменить статус теста. Попробуйте ещё раз.'));
    }
  };

  const deleteTest = async (id: number, title: string) => {
    if (!confirm(`Удалить тест "${title}"?`)) return;
    setError('');
    try {
      await api.delete(`/admin/tests/${id}`);
      await fetchTests();
    } catch (err: any) {
      setError(errorText(err, 'Не удалось удалить тест. Попробуйте ещё раз.'));
    }
  };

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <h2 className="font-semibold">Тесты ({total})</h2>
        <input className="input sm:max-w-xs" placeholder="Поиск..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {loading ? <LoadingSpinner /> : loadError ? (
        <LoadError title="Не удалось загрузить тесты" text={loadError} onRetry={fetchTests} />
      ) : (
        <div className="card overflow-hidden overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]">
            <thead className="bg-atlas-bg-elev border-b">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-atlas-ink-2">Название</th>
                <th className="text-left px-4 py-3 font-medium text-atlas-ink-2">Автор</th>
                <th className="text-left px-4 py-3 font-medium text-atlas-ink-2">Вопросов</th>
                <th className="text-left px-4 py-3 font-medium text-atlas-ink-2">Статус</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {tests.map((t) => (
                <tr key={t.id} className="border-b border-atlas-border last:border-0 hover:bg-atlas-bg-elev">
                  <td className="px-4 py-3">
                    <Link to={`/tests/${t.id}`} className="font-medium text-atlas-accent hover:underline">{t.title}</Link>
                    {t.university && <p className="text-xs text-atlas-ink-3">{t.university}</p>}
                  </td>
                  <td className="px-4 py-3 text-atlas-ink-3">{t.author_name || 'Удалён'}</td>
                  <td className="px-4 py-3 text-atlas-ink-3">{t.question_count}</td>
                  <td className="px-4 py-3">
                    <span className={`badge ${t.is_blocked ? 'bg-atlas-danger-soft text-atlas-danger' : 'bg-atlas-success-soft text-atlas-success'}`}>
                      {t.is_blocked ? 'Заблокирован' : 'Активен'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2 justify-end">
                      {onOpenLogs && (
                        <button onClick={() => onOpenLogs({ test_id: String(t.id) })} className="btn-secondary btn-sm text-xs" title="Журнал по тесту">
                          Журнал <ArrowRight size={12} />
                        </button>
                      )}
                      {can(user, 'tests.block') && (
                        <button onClick={() => toggleBlock(t.id)} className="btn-secondary btn-sm text-xs">
                          <Ban size={12} />
                          {t.is_blocked ? 'Разблокировать' : 'Заблокировать'}
                        </button>
                      )}
                      {can(user, 'tests.delete') && (
                        <button onClick={() => deleteTest(t.id, t.title)} className="btn-danger btn-sm text-xs">
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {error && <Toast tone="error" text={error} onClose={() => setError('')} />}
    </div>
  );
}

function AILogsTab() {
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/admin/ai-logs').then(({ data }) => setLogs(data.logs)).finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingSpinner />;

  const totalTokens = logs.reduce((sum, log) => {
    try {
      const d = JSON.parse(log.details || '{}');
      return sum + (d.tokens?.total_tokens || 0);
    } catch { return sum; }
  }, 0);

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-semibold">Логи ИИ ({logs.length})</h2>
        {totalTokens > 0 && (
          <div className="card px-4 py-2 text-sm flex items-center gap-2">
            <span className="text-atlas-ink-3">Всего токенов использовано:</span>
            <span className="font-bold text-atlas-accent">{totalTokens.toLocaleString('ru-RU')}</span>
          </div>
        )}
      </div>
      <div className="space-y-2">
        {logs.map((log) => {
          let details: any = {};
          try { details = JSON.parse(log.details || '{}'); } catch { /* ignore */ }
          const tokens = details.tokens;

          return (
            <div key={log.id} className="card p-4 flex items-start gap-3">
              {log.status === 'success'
                ? <CheckCircle size={16} className="text-atlas-success mt-0.5 shrink-0" />
                : <XCircle size={16} className="text-atlas-danger mt-0.5 shrink-0" />
              }
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-sm">{log.test_title || `Тест #${log.test_id}`}</span>
                  <span className="text-xs text-atlas-ink-3 shrink-0">{new Date(log.created_at).toLocaleString('ru-RU')}</span>
                </div>
                <p className="text-xs text-atlas-ink-3 mt-0.5">{log.username} · {log.status}</p>

                {tokens && (
                  <div className="flex gap-3 mt-1.5 flex-wrap">
                    <span className="text-xs bg-atlas-info-soft text-atlas-info px-2 py-0.5 rounded">
                      Входящие: {tokens.prompt_tokens.toLocaleString('ru-RU')}
                    </span>
                    <span className="text-xs bg-atlas-info-soft text-atlas-info px-2 py-0.5 rounded">
                      Исходящие: {tokens.completion_tokens.toLocaleString('ru-RU')}
                    </span>
                    <span className="text-xs bg-atlas-accent-soft text-atlas-accent px-2 py-0.5 rounded font-medium">
                      Итого: {tokens.total_tokens.toLocaleString('ru-RU')} токенов
                    </span>
                  </div>
                )}

                {details.total && (
                  <p className="text-xs text-atlas-ink-3 mt-1">
                    Извлечено вопросов: {details.total} · подтверждено: {details.confirmed} · на проверку: {details.pending}
                  </p>
                )}

                {log.error_message && <p className="text-xs text-atlas-danger mt-1">{log.error_message}</p>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface PatchNote {
  id: number;
  title: string;
  body: string;
  published_at: string;
  is_visible: number;
}

function PatchNotesTab() {
  const [notes, setNotes] = useState<PatchNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<PatchNote | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ title: '', body: '', is_visible: true });

  const fetchNotes = async () => {
    setLoading(true);
    const { data } = await api.get('/admin/patch-notes');
    setNotes(data.notes);
    setLoading(false);
  };

  useEffect(() => { fetchNotes(); }, []);

  const openCreate = () => {
    setForm({ title: '', body: '', is_visible: true });
    setEditing(null);
    setCreating(true);
  };

  const openEdit = (note: PatchNote) => {
    setForm({ title: note.title, body: note.body, is_visible: !!note.is_visible });
    setEditing(note);
    setCreating(false);
  };

  const handleSave = async () => {
    if (!form.title.trim() || !form.body.trim()) return;
    if (editing) {
      await api.put(`/admin/patch-notes/${editing.id}`, form);
    } else {
      await api.post('/admin/patch-notes', form);
    }
    setEditing(null);
    setCreating(false);
    fetchNotes();
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Удалить запись?')) return;
    await api.delete(`/admin/patch-notes/${id}`);
    fetchNotes();
  };

  const toggleVisible = async (note: PatchNote) => {
    await api.put(`/admin/patch-notes/${note.id}`, { is_visible: !note.is_visible });
    fetchNotes();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-semibold">Патч-ноты ({notes.length})</h2>
        <button onClick={openCreate} className="btn-primary btn-sm">
          <Plus size={14} />
          Добавить
        </button>
      </div>

      {(creating || editing) && (
        <div className="card p-5 mb-4">
          <h3 className="font-medium mb-3">{editing ? 'Редактировать запись' : 'Новая запись'}</h3>
          <div className="space-y-3">
            <input
              className="input w-full"
              placeholder="Заголовок"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            />
            <textarea
              className="input w-full min-h-[120px] resize-y"
              placeholder="Текст изменений..."
              value={form.body}
              onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
            />
            <label className="flex items-center gap-2 text-sm text-atlas-ink-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_visible}
                onChange={(e) => setForm((f) => ({ ...f, is_visible: e.target.checked }))}
                className="w-4 h-4"
              />
              Показывать на главной странице
            </label>
            <div className="flex gap-2">
              <button onClick={handleSave} className="btn-primary btn-sm">Сохранить</button>
              <button onClick={() => { setEditing(null); setCreating(false); }} className="btn-secondary btn-sm">Отмена</button>
            </div>
          </div>
        </div>
      )}

      {loading ? <LoadingSpinner /> : (
        <div className="space-y-3">
          {notes.length === 0 && (
            <div className="text-center py-12 text-atlas-ink-3">Патч-ноты не найдены</div>
          )}
          {notes.map((note) => (
            <div key={note.id} className={`card p-4 ${!note.is_visible ? 'opacity-60' : ''}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <h3 className="font-medium text-atlas-ink">{note.title}</h3>
                    {!note.is_visible && (
                      <span className="text-xs bg-atlas-surface-2 text-atlas-ink-3 px-2 py-0.5 rounded">скрыто</span>
                    )}
                  </div>
                  <p className="text-sm text-atlas-ink-3 mb-1.5">
                    {new Date(note.published_at).toLocaleString('ru-RU')}
                  </p>
                  <p className="text-sm text-atlas-ink-2 whitespace-pre-wrap leading-relaxed line-clamp-3">{note.body}</p>
                </div>
                <div className="flex gap-1 shrink-0">
                  <button
                    onClick={() => toggleVisible(note)}
                    className="btn-secondary btn-sm text-xs"
                    title={note.is_visible ? 'Скрыть' : 'Показать'}
                  >
                    {note.is_visible ? <Eye size={13} /> : <EyeOff size={13} />}
                  </button>
                  <button onClick={() => openEdit(note)} className="btn-secondary btn-sm text-xs">
                    <Edit2 size={13} />
                  </button>
                  <button onClick={() => handleDelete(note.id)} className="btn-danger btn-sm text-xs">
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
