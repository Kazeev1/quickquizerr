import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, Star, Check, Lock, Loader2, BookOpen } from 'lucide-react';
import Modal from './Modal';
import api from '../api/client';
import type { Test } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Tests already picked: shown as checked. */
  selected: Test[];
  max: number;
  onChange: (tests: Test[]) => void;
}

/** Modal to pick existing tests from the catalog (search + «Все / Избранные»). */
export default function TestPicker({ open, onClose, selected, max, onChange }: Props) {
  const [query, setQuery] = useState('');
  const [onlyFav, setOnlyFav] = useState(false);
  const [tests, setTests] = useState<Test[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    const timer = setTimeout(() => {
      const params: Record<string, string | number> = { limit: 40, sort: 'newest' };
      if (query.trim()) params.search = query.trim();
      if (onlyFav) params.favorites = 1;
      api
        .get('/tests', { params })
        .then(({ data }) => {
          if (!cancelled) setTests(data.tests || []);
        })
        .catch(() => {
          if (!cancelled) setError('Не удалось загрузить тесты');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, query ? 250 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, onlyFav]);

  const selectedIds = new Set(selected.map((t) => t.id));
  const full = selected.length >= max;

  const toggle = (t: Test) => {
    if (selectedIds.has(t.id)) onChange(selected.filter((s) => s.id !== t.id));
    else if (!full) onChange([...selected, t]);
  };

  if (!open) return null;

  // Portal: the page's .screen-in animation leaves a transform that would trap a fixed overlay.
  return createPortal(
    <Modal open={open} onClose={onClose} title="Тест из каталога">
      <div className="space-y-3">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-atlas-ink-3 pointer-events-none" />
          <input
            className="input pl-9"
            placeholder="Название или университет"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="seg" role="tablist" aria-label="Показать тесты">
            <button
              role="tab"
              aria-selected={!onlyFav}
              className={`seg-btn ${!onlyFav ? 'is-active' : ''}`}
              onClick={() => setOnlyFav(false)}
            >
              Все
            </button>
            <button
              role="tab"
              aria-selected={onlyFav}
              className={`seg-btn ${onlyFav ? 'is-active' : ''}`}
              onClick={() => setOnlyFav(true)}
            >
              <Star size={12} fill={onlyFav ? 'currentColor' : 'none'} /> Избранные
            </button>
          </div>
          <span className="text-xs text-atlas-ink-2">
            Выбрано {selected.length} из {max}
          </span>
        </div>

        <div className="max-h-[52vh] overflow-y-auto -mx-1 px-1 space-y-1.5" aria-busy={loading}>
          {loading && tests.length === 0 ? (
            <div className="flex justify-center py-10 text-atlas-ink-3">
              <Loader2 size={22} className="animate-spin" />
            </div>
          ) : error ? (
            <p className="text-sm text-atlas-danger text-center py-8">{error}</p>
          ) : tests.length === 0 ? (
            <p className="text-sm text-atlas-ink-2 text-center py-8">
              {onlyFav ? 'В избранном пока пусто' : 'Ничего не найдено'}
            </p>
          ) : (
            tests.map((t) => {
              const on = selectedIds.has(t.id);
              const disabled = !on && (full || t.question_count === 0);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => toggle(t)}
                  disabled={disabled}
                  aria-pressed={on}
                  className={`picker-row ${on ? 'is-on' : ''}`}
                >
                  <span className={`picker-check ${on ? 'is-on' : ''}`} aria-hidden>
                    {on && <Check size={12} strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block text-sm text-atlas-ink truncate">{t.title}</span>
                    <span className="flex items-center gap-1.5 text-xs text-atlas-ink-2 mt-0.5 min-w-0">
                      {t.access_type === 'private' && <Lock size={10} className="shrink-0" />}
                      <span className="truncate">
                        {[t.university, t.author_name].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-atlas-ink-2 tabular-nums">
                    {t.question_count} вопр.
                  </span>
                </button>
              );
            })
          )}
        </div>

        <button onClick={onClose} className="btn-primary w-full">
          <BookOpen size={15} /> Готово
        </button>
      </div>
    </Modal>,
    document.body
  );
}
