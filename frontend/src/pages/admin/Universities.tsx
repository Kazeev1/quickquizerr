import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import api from '../../api/client';
import LoadingSpinner from '../../components/LoadingSpinner';
import { fmtNum, plural } from './shared';

interface Stats { tests: number; attempts: number; users: number; avg_pct: number | null }
interface University extends Stats { id: number; name: string }
interface Data { universities: University[]; others: (Stats & { name: string })[]; none: Stats | null }

/** Default universities (what everyone sees in the university field and the catalog filter) and numbers from their tests. */
export default function Universities() {
  const [data, setData] = useState<Data | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = () =>
    api
      .get('/admin/universities')
      .then(({ data }) => setData(data))
      .catch(() => { setData((d) => d ?? { universities: [], others: [], none: null }); setError('Не удалось загрузить список'); });

  useEffect(() => { load(); }, []);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/admin/universities', { name });
      setName('');
      await load();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Не удалось добавить университет');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (u: University) => {
    if (!confirm(`Убрать «${u.name}» из списка? В тестах, где он указан, он останется.`)) return;
    setError('');
    try {
      await api.delete(`/admin/universities/${u.id}`);
    } catch {
      setError('Не удалось удалить университет');
    }
    await load();
  };

  if (!data) return <LoadingSpinner />;

  const { universities, others, none } = data;

  return (
    <div className="max-w-3xl">
      <p className="text-sm text-atlas-ink-2 mb-4">
        Эти университеты видят все при выборе. На главной показываются только те, у которых есть тесты. Если пользователь впишет свой, он останется только в его тесте.
      </p>
      <form onSubmit={add} className="flex gap-2 mb-4 max-w-xl">
        <input
          className="input flex-1 min-w-0"
          placeholder="Название университета"
          aria-label="Название университета"
          value={name}
          onChange={(e) => { setName(e.target.value); setError(''); }}
          maxLength={120}
          enterKeyHint="done"
        />
        <button type="submit" className="btn-primary shrink-0" disabled={busy || !name.trim()}>
          <Plus size={16} /> Добавить
        </button>
      </form>
      {error && <p role="alert" className="text-sm text-atlas-danger mb-4">{error}</p>}
      {universities.length === 0 && (
        <div className="card p-8 mb-4 text-center text-atlas-ink-2">Список пуст. Добавьте первый университет.</div>
      )}
      {(universities.length > 0 || others.length > 0 || none) && (
        <div className="card overflow-hidden">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-[12px] text-atlas-ink-2">
                <th scope="col" className="font-medium text-left pl-4 pr-2 py-2.5 w-full">Вуз</th>
                <th scope="col" className={`${NUM} font-medium`}>Тесты</th>
                <th scope="col" className={`${NUM} font-medium`}>Прохождения</th>
                <th scope="col" className={`${NUM} font-medium`}>Люди</th>
                <th scope="col" className="font-medium text-right px-2 whitespace-nowrap">Ср. балл</th>
                <th><span className="sr-only">Действия</span></th>
              </tr>
            </thead>
            {universities.length > 0 && (
              <tbody>
                {universities.map((u) => <Row key={u.id} name={u.name} stats={u} onRemove={() => remove(u)} />)}
              </tbody>
            )}
            {(others.length > 0 || none) && (
              <tbody>
                <tr className="border-t border-atlas-border bg-atlas-surface-2">
                  <th scope="rowgroup" colSpan={6} className="px-4 py-2 text-left text-[12px] font-medium text-atlas-ink-2">Не из списка</th>
                </tr>
                {others.map((u) => <Row key={u.name} name={u.name} stats={u} />)}
                {none && <Row name="Вуз не указан" stats={none} />}
              </tbody>
            )}
          </table>
        </div>
      )}
    </div>
  );
}

const NUM = 'hidden sm:table-cell text-right px-3';

/** On a phone the counts go under the name instead of their own columns. */
function Row({ name, stats, onRemove }: { name: string; stats: Stats; onRemove?: () => void }) {
  const { tests, attempts, users, avg_pct } = stats;
  return (
    <tr className="border-t border-atlas-border">
      <th scope="row" className="pl-4 pr-2 py-2.5 text-left font-medium text-atlas-ink [overflow-wrap:anywhere]">
        {name}
        <span className="sm:hidden block mt-0.5 text-[12px] font-normal text-atlas-ink-2">
          {fmtNum(tests)} {plural(tests, 'тест', 'теста', 'тестов')}
          {attempts > 0 && <> · {fmtNum(attempts)} {plural(attempts, 'прохождение', 'прохождения', 'прохождений')}</>}
          {users > 0 && <> · {fmtNum(users)} {plural(users, 'человек', 'человека', 'человек')}</>}
        </span>
      </th>
      <td className={`${NUM} metric text-atlas-ink`}>{fmtNum(tests)}</td>
      <td className={`${NUM} metric text-atlas-ink`}>{fmtNum(attempts)}</td>
      <td className={`${NUM} metric text-atlas-ink`}>{fmtNum(users)}</td>
      <td className="px-2 text-right metric text-atlas-ink">{avg_pct != null ? `${avg_pct}%` : '—'}</td>
      <td className="pr-2 py-1 text-right">
        {onRemove && (
          <button onClick={onRemove} className="btn-ghost p-3 text-atlas-danger" aria-label={`Удалить ${name}`}>
            <Trash2 size={16} />
          </button>
        )}
      </td>
    </tr>
  );
}
