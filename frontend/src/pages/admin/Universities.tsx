import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import api from '../../api/client';
import LoadingSpinner from '../../components/LoadingSpinner';
import UniversityStats from './UniversityStats';

interface University { id: number; name: string }

export default function Universities() {
  const [version, setVersion] = useState(0);
  return (
    <>
      <UniversityList onChange={() => setVersion((v) => v + 1)} />
      <UniversityStats version={version} />
    </>
  );
}

/** Default universities: what everyone sees in the university field and the catalog filter. */
function UniversityList({ onChange }: { onChange: () => void }) {
  const [items, setItems] = useState<University[] | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = () =>
    api
      .get('/admin/universities')
      .then(({ data }) => setItems(data.universities))
      .catch(() => { setItems((u) => u ?? []); setError('Не удалось загрузить список'); });

  useEffect(() => { load(); }, []);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/admin/universities', { name });
      setName('');
      onChange();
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
      onChange();
    } catch {
      setError('Не удалось удалить университет');
    }
    await load();
  };

  if (!items) return <LoadingSpinner />;

  return (
    <div className="max-w-xl">
      <p className="text-sm text-atlas-ink-2 mb-4">
        Эти университеты видят все при выборе. На главной показываются только те, у которых есть тесты. Если пользователь впишет свой, он останется только в его тесте.
      </p>
      <form onSubmit={add} className="flex gap-2 mb-4">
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
      {items.length === 0 ? (
        <div className="card p-8 text-center text-atlas-ink-2">Список пуст. Добавьте первый университет.</div>
      ) : (
        <ul className="card m-0 p-0 list-none divide-y divide-atlas-border">
          {items.map((u) => (
            <li key={u.id} className="flex items-center justify-between gap-3 pl-4 pr-2 py-2">
              <span className="min-w-0 break-words text-atlas-ink">{u.name}</span>
              <button onClick={() => remove(u)} className="btn-ghost p-2.5 shrink-0 text-atlas-danger" aria-label={`Удалить ${u.name}`}>
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
