import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users, BookOpen, BarChart3, Shield, Ban, Trash2, RefreshCw,
  CheckCircle, XCircle, AlertTriangle, Clock, UserX, ShieldAlert,
  Megaphone, Plus, Edit2, Eye, EyeOff,
} from 'lucide-react';
import api from '../api/client';
import LoadingSpinner from '../components/LoadingSpinner';

type Tab = 'stats' | 'users' | 'tests' | 'ai-logs' | 'user-logs' | 'patch-notes';

export default function Admin() {
  const [tab, setTab] = useState<Tab>('stats');

  return (
    <div className="screen-in container-atlas pt-9 pb-14">
      <div className="flex justify-between items-end mb-6 flex-wrap gap-3.5">
        <div>
          <div className="eyebrow mb-2 flex items-center gap-1.5"><Shield size={12} /> Админ-панель</div>
          <h1 className="text-[28px] sm:text-[40px] leading-[1.08] text-atlas-ink m-0">Управление</h1>
        </div>
      </div>

      <div className="flex gap-0.5 mb-6 flex-wrap border-b border-atlas-border">
        {([
          ['stats', 'Статистика', BarChart3],
          ['users', 'Пользователи', Users],
          ['tests', 'Тесты', BookOpen],
          ['ai-logs', 'Логи ИИ', AlertTriangle],
          ['user-logs', 'Действия', Clock],
          ['patch-notes', 'Патч-ноты', Megaphone],
        ] as const).map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex items-center gap-2 px-3 py-2.5 -mb-px text-[13px] font-medium border-b transition-colors ${
              tab === key
                ? 'border-atlas-accent text-atlas-ink'
                : 'border-transparent text-atlas-ink-3 hover:text-atlas-ink'
            }`}
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>

      {tab === 'stats' && <StatsTab />}
      {tab === 'users' && <UsersTab />}
      {tab === 'tests' && <TestsTab />}
      {tab === 'ai-logs' && <AILogsTab />}
      {tab === 'user-logs' && <UserLogsTab />}
      {tab === 'patch-notes' && <PatchNotesTab />}
    </div>
  );
}

const ACTION_STYLES: Record<string, string> = {
  login:              'bg-atlas-info-soft text-atlas-info',
  register:           'bg-atlas-success-soft text-atlas-success',
  create_test:        'bg-atlas-accent-soft text-atlas-accent',
  upload_test:        'bg-atlas-info-soft text-atlas-info',
  admin_block_user:   'bg-atlas-danger-soft text-atlas-danger',
  admin_delete_user:  'bg-atlas-danger-soft text-atlas-danger',
  login_failed:       'bg-rose-100 text-rose-700',
  login_blocked:      'bg-rose-200 text-rose-800',
  anon_take_test:     'bg-atlas-accent-soft text-atlas-accent',
  anon_export:        'bg-atlas-accent-soft text-atlas-accent',
  'explain.request':  'bg-atlas-info-soft text-atlas-info',
  anon_explain_ai:    'bg-atlas-accent-soft text-atlas-accent',
  'test.start':       'bg-sky-100 text-sky-700',
  'test.finish':      'bg-teal-100 text-teal-700',
  'question.ask':     'bg-fuchsia-100 text-fuchsia-700',
  anon_question_ask:  'bg-atlas-accent-soft text-atlas-accent',
  'translate.request':'bg-cyan-100 text-cyan-700',
  anon_translate:     'bg-atlas-accent-soft text-atlas-accent',
};

const ACTION_LABELS: Record<string, string> = {
  login:              'Вход',
  register:           'Регистрация',
  create_test:        'Создал тест',
  upload_test:        'Загрузил файл',
  admin_block_user:   'Заблок. пользователя',
  admin_delete_user:  'Удалил пользователя',
  login_failed:       'Неудачный вход',
  login_blocked:      'Вход заблокирован',
  anon_take_test:     'Прошёл тест (аноним)',
  anon_export:        'Скачал базу (аноним)',
  'explain.request':  'Объяснение ИИ',
  anon_explain_ai:    'Объяснение ИИ (аноним)',
  'test.start':       'Начало теста',
  'test.finish':      'Завершение теста',
  'question.ask':     'Задал вопрос ИИ',
  anon_question_ask:  'Вопрос ИИ (аноним)',
  'translate.request':'Перевод',
  anon_translate:     'Перевод (аноним)',
};

const ALL_ACTIONS = Object.keys(ACTION_LABELS);

function ActionBadge({ action }: { action: string }) {
  const style = ACTION_STYLES[action] || 'bg-atlas-surface-2 text-atlas-ink-2';
  const label = ACTION_LABELS[action] || action;
  return <span className={`badge ${style}`}>{label}</span>;
}

function StatsTab() {
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/admin/stats').then(({ data }) => setStats(data)).finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingSpinner />;
  if (!stats) return null;

  return (
    <div>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-4">
        {[
          { label: 'Пользователей', value: stats.users, color: 'text-atlas-info', bg: 'bg-atlas-info-soft', Icon: Users },
          { label: 'Тестов', value: stats.tests, color: 'text-atlas-accent', bg: 'bg-atlas-accent-soft', Icon: BookOpen },
          { label: 'Прохождений', value: stats.results, color: 'text-atlas-success', bg: 'bg-atlas-success-soft', Icon: CheckCircle },
        ].map(({ label, value, color, bg, Icon }) => (
          <div key={label} className="card p-5">
            <div className="flex items-center gap-1.5 text-atlas-ink-3">
              <Icon size={13} className={color} />
              <span className="font-mono text-[10.5px] uppercase tracking-[0.08em]">{label}</span>
            </div>
            <div className={`metric text-[30px] mt-2 leading-none ${color}`}>{value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        {[
          { label: 'Ошибок ИИ', value: stats.aiErrors, color: 'text-atlas-danger', bg: 'bg-atlas-danger-soft', Icon: XCircle },
          { label: 'Действий анонимов', value: stats.anonActions ?? 0, color: 'text-atlas-accent', bg: 'bg-atlas-accent-soft', Icon: UserX },
          { label: 'Неудачных входов', value: stats.loginFailed ?? 0, color: 'text-atlas-danger', bg: '', Icon: ShieldAlert },
        ].map(({ label, value, color, bg, Icon }) => (
          <div key={label} className="card p-5">
            <div className="flex items-center gap-1.5 text-atlas-ink-3">
              <Icon size={13} className={color} />
              <span className="font-mono text-[10.5px] uppercase tracking-[0.08em]">{label}</span>
            </div>
            <div className={`metric text-[30px] mt-2 leading-none ${color}`}>{value}</div>
          </div>
        ))}
      </div>

      {stats.pending > 0 && (
        <div className="bg-atlas-accent-soft border border-atlas-accent-line rounded-xl p-4 mb-6">
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} className="text-atlas-accent" />
            <span className="text-atlas-accent font-medium">
              {stats.pending} вопросов ожидают проверки пользователями
            </span>
          </div>
        </div>
      )}

      <div className="card p-5">
        <h2 className="font-semibold mb-4">Последние действия</h2>
        <div className="space-y-2">
          {stats.recentActivity.map((log: any) => (
            <div key={log.id} className="flex items-center justify-between text-sm py-1.5 border-b border-atlas-border last:border-0">
              <div className="flex items-center gap-3">
                <ActionBadge action={log.action} />
                {log.user_id == null
                  ? <span className="text-atlas-accent font-medium flex items-center gap-1"><UserX size={13} /> Аноним</span>
                  : <span className="text-atlas-ink-2">{log.username || `#${log.user_id}`}</span>
                }
                {log.ip && <span className="text-atlas-ink-3 text-xs font-mono hidden sm:inline">{log.ip}</span>}
              </div>
              <span className="text-atlas-ink-3 text-xs shrink-0">{new Date(log.created_at).toLocaleString('ru-RU')}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function UsersTab() {
  const [users, setUsers] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const fetchUsers = async () => {
    setLoading(true);
    const { data } = await api.get('/admin/users', { params: { search } });
    setUsers(data.users);
    setTotal(data.total);
    setLoading(false);
  };

  useEffect(() => { fetchUsers(); }, [search]);

  const toggleBlock = async (id: number) => {
    await api.put(`/admin/users/${id}/block`);
    fetchUsers();
  };

  const deleteUser = async (id: number, email: string) => {
    if (!confirm(`Удалить пользователя ${email}?`)) return;
    await api.delete(`/admin/users/${id}`);
    fetchUsers();
  };

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <h2 className="font-semibold">Пользователи ({total})</h2>
        <input className="input sm:max-w-xs" placeholder="Поиск..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {loading ? <LoadingSpinner /> : (
        <div className="card overflow-hidden overflow-x-auto">
          <table className="w-full text-sm min-w-[540px]">
            <thead className="bg-atlas-bg-elev border-b">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-atlas-ink-2">Пользователь</th>
                <th className="text-left px-4 py-3 font-medium text-atlas-ink-2">Email</th>
                <th className="text-left px-4 py-3 font-medium text-atlas-ink-2">Дата</th>
                <th className="text-left px-4 py-3 font-medium text-atlas-ink-2">Статус</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-atlas-border last:border-0 hover:bg-atlas-bg-elev">
                  <td className="px-4 py-3 font-medium">{u.username}</td>
                  <td className="px-4 py-3 text-atlas-ink-3">{u.email}</td>
                  <td className="px-4 py-3 text-atlas-ink-3">{new Date(u.created_at).toLocaleDateString('ru-RU')}</td>
                  <td className="px-4 py-3">
                    <span className={`badge ${u.is_blocked ? 'bg-atlas-danger-soft text-atlas-danger' : 'bg-atlas-success-soft text-atlas-success'}`}>
                      {u.is_blocked ? 'Заблокирован' : 'Активен'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2 justify-end">
                      <button onClick={() => toggleBlock(u.id)} className="btn-secondary btn-sm text-xs">
                        <Ban size={12} />
                        {u.is_blocked ? 'Разблокировать' : 'Заблокировать'}
                      </button>
                      <button onClick={() => deleteUser(u.id, u.email)} className="btn-danger btn-sm text-xs">
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TestsTab() {
  const [tests, setTests] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const fetchTests = async () => {
    setLoading(true);
    const { data } = await api.get('/admin/tests', { params: { search } });
    setTests(data.tests);
    setTotal(data.total);
    setLoading(false);
  };

  useEffect(() => { fetchTests(); }, [search]);

  const toggleBlock = async (id: number) => {
    await api.put(`/admin/tests/${id}/block`);
    fetchTests();
  };

  const deleteTest = async (id: number, title: string) => {
    if (!confirm(`Удалить тест "${title}"?`)) return;
    await api.delete(`/admin/tests/${id}`);
    fetchTests();
  };

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <h2 className="font-semibold">Тесты ({total})</h2>
        <input className="input sm:max-w-xs" placeholder="Поиск..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {loading ? <LoadingSpinner /> : (
        <div className="card overflow-hidden overflow-x-auto">
          <table className="w-full text-sm min-w-[500px]">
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
                  <td className="px-4 py-3 text-atlas-ink-3">{t.author_name}</td>
                  <td className="px-4 py-3 text-atlas-ink-3">{t.question_count}</td>
                  <td className="px-4 py-3">
                    <span className={`badge ${t.is_blocked ? 'bg-atlas-danger-soft text-atlas-danger' : 'bg-atlas-success-soft text-atlas-success'}`}>
                      {t.is_blocked ? 'Заблокирован' : 'Активен'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2 justify-end">
                      <button onClick={() => toggleBlock(t.id)} className="btn-secondary btn-sm text-xs">
                        <Ban size={12} />
                        {t.is_blocked ? 'Разблокировать' : 'Заблокировать'}
                      </button>
                      <button onClick={() => deleteTest(t.id, t.title)} className="btn-danger btn-sm text-xs">
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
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

function UserLogsTab() {
  const [logs, setLogs] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filterUserId, setFilterUserId] = useState('');
  const [filterAction, setFilterAction] = useState('');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');

  const fetchLogs = async () => {
    setLoading(true);
    const params: Record<string, string> = { limit: '100' };
    if (filterUserId) params.user_id = filterUserId;
    if (filterAction) params.action = filterAction;
    if (filterDateFrom) params.date_from = filterDateFrom;
    if (filterDateTo) params.date_to = filterDateTo;
    const { data } = await api.get('/admin/user-logs', { params });
    setLogs(data.logs);
    setTotal(data.total);
    setLoading(false);
  };

  useEffect(() => { fetchLogs(); }, [filterUserId, filterAction, filterDateFrom, filterDateTo]);

  return (
    <div>
      <div className="card p-4 mb-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <input
          className="input text-sm"
          placeholder="ID пользователя"
          value={filterUserId}
          onChange={(e) => setFilterUserId(e.target.value)}
        />
        <select
          className="input text-sm"
          value={filterAction}
          onChange={(e) => setFilterAction(e.target.value)}
        >
          <option value="">Все действия</option>
          {ALL_ACTIONS.map((a) => (
            <option key={a} value={a}>{ACTION_LABELS[a] || a}</option>
          ))}
        </select>
        <input
          type="date"
          className="input text-sm"
          value={filterDateFrom}
          onChange={(e) => setFilterDateFrom(e.target.value)}
          title="Дата с"
        />
        <input
          type="date"
          className="input text-sm"
          value={filterDateTo}
          onChange={(e) => setFilterDateTo(e.target.value)}
          title="Дата по"
        />
      </div>

      <div className="flex items-center justify-between mb-4">
        <h2 className="font-semibold">Журнал действий ({total})</h2>
        <button onClick={fetchLogs} className="btn-secondary btn-sm">
          <RefreshCw size={13} />
          Обновить
        </button>
      </div>

      {loading ? <LoadingSpinner /> : (
        <div className="card overflow-hidden overflow-x-auto">
          <table className="w-full text-sm min-w-[480px]">
            <thead className="bg-atlas-bg-elev border-b">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-atlas-ink-2">Пользователь</th>
                <th className="text-left px-4 py-3 font-medium text-atlas-ink-2">Действие</th>
                <th className="text-left px-4 py-3 font-medium text-atlas-ink-2">IP</th>
                <th className="text-left px-4 py-3 font-medium text-atlas-ink-2">Дата</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr
                  key={log.id}
                  className={`border-b border-atlas-border last:border-0 hover:bg-atlas-bg-elev ${
                    log.user_id == null ? 'bg-atlas-accent-soft' : ''
                  }`}
                >
                  <td className="px-4 py-2">
                    {log.user_id == null
                      ? <span className="flex items-center gap-1 text-atlas-accent font-medium"><UserX size={13} /> Аноним</span>
                      : <span className="">{log.username || `#${log.user_id}`}</span>
                    }
                  </td>
                  <td className="px-4 py-2">
                    <ActionBadge action={log.action} />
                  </td>
                  <td className="px-4 py-2 text-atlas-ink-3 font-mono text-xs">{log.ip || '—'}</td>
                  <td className="px-4 py-2 text-atlas-ink-3 text-xs">{new Date(log.created_at).toLocaleString('ru-RU')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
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
