import { useState } from 'react';
import type { FormEvent } from 'react';
import api from '../../api/client';
import Modal from '../../components/Modal';

interface Person { id: number; username: string; email: string }

/** The admin changes a person's name on the site and the email they sign in with. */
export default function EditUserDialog({ person, onClose, onSaved }: {
  person: Person; onClose: () => void; onSaved: () => void;
}) {
  const [username, setUsername] = useState(person.username);
  const [email, setEmail] = useState(person.email);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const emailChanged = email.trim().toLowerCase() !== person.email;
  const changed = emailChanged || username.trim() !== person.username;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!changed || saving) return;
    setSaving(true);
    setError('');
    try {
      await api.put(`/admin/users/${person.id}`, { username, email });
      onSaved();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Не удалось сохранить. Попробуйте ещё раз.');
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Данные пользователя">
      <form onSubmit={save} noValidate>
        <label className="block mb-4">
          <span className="block text-[13px] text-atlas-ink-2 mb-1.5">Ник</span>
          <input className="input" value={username} maxLength={60} autoComplete="off" onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="block mb-5">
          <span className="block text-[13px] text-atlas-ink-2 mb-1.5">Email</span>
          <input className="input" type="email" value={email} maxLength={254} autoComplete="off" onChange={(e) => setEmail(e.target.value)} />
          {emailChanged && (
            <span className="block text-[12.5px] text-atlas-ink-2 mt-1.5">Входить нужно будет с новым email, пароль останется прежним.</span>
          )}
        </label>
        {error && <div role="alert" className="alert-error mb-4">{error}</div>}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className="btn-secondary flex-1 justify-center">Отмена</button>
          <button type="submit" disabled={saving || !changed} className="btn-primary flex-1 justify-center">
            {saving ? 'Сохранение...' : 'Сохранить'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
