import { useState } from 'react';
import api from '../../api/client';
import Modal from '../../components/Modal';
import { PERMISSION_GROUPS, togglePermission, type Permission } from '../../lib/permissions';

interface Person { id: number; username: string; email: string; permissions: Permission[] }

/** The admin ticks what this person may do. No ticks: an ordinary user. */
export default function PermissionsDialog({ person, onClose, onSaved }: {
  person: Person; onClose: () => void; onSaved: () => void;
}) {
  const [picked, setPicked] = useState<Permission[]>(person.permissions);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await api.put(`/admin/users/${person.id}/permissions`, { permissions: picked });
      onSaved();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Не удалось сохранить права. Попробуйте ещё раз.');
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Права: ${person.username}`}>
      <div className="flex items-center justify-between gap-3 -mt-1 mb-4">
        <span className="text-[13px] text-atlas-ink-2 min-w-0 truncate">{person.email}</span>
        <button type="button" className="btn-ghost btn-sm shrink-0" disabled={picked.length === 0} onClick={() => setPicked([])}>
          Снять все
        </button>
      </div>

      {PERMISSION_GROUPS.map((g) => (
        <fieldset key={g.title} className="border-0 p-0 m-0 mb-5 min-w-0">
          <legend className="eyebrow mb-1.5 p-0">{g.title}</legend>
          <div className="divide-y divide-atlas-border rounded-xl border border-atlas-border">
            {g.items.map((p) => (
              <label key={p.key} className="flex items-center justify-between gap-4 px-3.5 py-2 min-h-[46px] cursor-pointer">
                <span className="min-w-0">
                  <span className="block text-[14px] text-atlas-ink">{p.label}</span>
                  {p.note && <span className="block text-[12.5px] leading-snug text-atlas-ink-2">{p.note}</span>}
                </span>
                <input
                  type="checkbox" role="switch" className="switch"
                  checked={picked.includes(p.key)}
                  onChange={() => setPicked((list) => togglePermission(list, p.key))}
                />
              </label>
            ))}
          </div>
        </fieldset>
      ))}

      {error && <div role="alert" className="alert-error mb-3">{error}</div>}
      <div className="sticky bottom-0 -mx-5 -mb-5 px-5 py-3.5 flex gap-3 bg-atlas-surface border-t border-atlas-border">
        <button type="button" onClick={onClose} className="btn-secondary flex-1 justify-center">Отмена</button>
        <button type="button" onClick={save} disabled={saving} className="btn-primary flex-1 justify-center">
          {saving ? 'Сохранение...' : 'Сохранить'}
        </button>
      </div>
    </Modal>
  );
}
