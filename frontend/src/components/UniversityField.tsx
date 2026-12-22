import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import api from '../api/client';
import { sameUni, withPinned } from '../lib/universities';

interface Props {
  id?: string;
  value: string;
  onChange: (university: string) => void;
  placeholder?: string;
}

/** University field: a tap opens the list, «Добавить свой» at its bottom takes a new name. */
export default function UniversityField({ id, value, onChange, placeholder = 'Университет' }: Props) {
  const [known, setKnown] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/tests/universities')
      .then(({ data }) => { if (!cancelled) setKnown(data.universities || []); })
      .catch(() => {/* the pinned ones and «Добавить свой» still work */});
    return () => { cancelled = true; };
  }, []);

  const all = withPinned(known);
  const current = value.trim();
  // A name that was just added is not in the database yet, so show it on top.
  const options = current && !all.some((u) => sameUni(u, current)) ? [current, ...all] : all;

  const close = () => {
    setOpen(false);
    setAdding(false);
    setDraft('');
  };

  const pick = (u: string) => {
    onChange(u);
    close();
    triggerRef.current?.focus({ preventScroll: true });
  };

  // Reuse the known spelling, so «iitu» does not become a second IITU.
  const spelling = (name: string) => options.find((u) => sameUni(u, name)) || name.trim();

  // Leaving the field keeps a typed name: it is easy to press «Сохранить» without «Готово».
  const leave = () => {
    if (adding && draft.trim()) onChange(spelling(draft));
    close();
  };
  const leaveRef = useRef(leave);
  leaveRef.current = leave;

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) leaveRef.current();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      triggerRef.current?.focus();
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !adding) {
      e.preventDefault();
      const items = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[data-uni-item]') || []);
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = e.key === 'ArrowDown' ? at + 1 : at < 0 ? items.length - 1 : at - 1;
      items[Math.max(0, Math.min(next, items.length - 1))]?.focus();
    }
  };

  return (
    <div
      ref={rootRef}
      className="uni-field"
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (open && e.relatedTarget && !rootRef.current?.contains(e.relatedTarget as Node)) leave();
      }}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className="input uni-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Университет: ${current || 'не указан'}`}
        onClick={() => (open ? leave() : setOpen(true))}
      >
        <span className={`truncate ${current ? '' : 'text-atlas-ink-3'}`}>{current || placeholder}</span>
        <ChevronDown size={16} className={`uni-chevron ${open ? 'is-open' : ''}`} />
      </button>

      {open && (
        <div className="uni-pop">
          <div ref={listRef} className="uni-list" role="listbox" aria-label="Университет">
            {['', ...options].map((u) => {
              const on = u ? sameUni(u, current) : !current;
              return (
                <button
                  key={u || 'none'}
                  type="button"
                  role="option"
                  aria-selected={on}
                  data-uni-item
                  className={`uni-option ${on ? 'is-on' : ''}`}
                  onClick={() => pick(u)}
                >
                  <span className="min-w-0 break-words">{u || 'Не указан'}</span>
                  {on && <Check size={16} className="shrink-0" />}
                </button>
              );
            })}
          </div>
          <div className="uni-foot">
            {adding ? (
              <div className="flex gap-2">
                <input
                  className="input uni-input"
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    e.preventDefault(); // the field may sit inside a form
                    if (draft.trim()) pick(spelling(draft));
                  }}
                  placeholder="Название университета"
                  aria-label="Название университета"
                  enterKeyHint="done"
                  maxLength={120}
                />
                <button type="button" className="btn-primary shrink-0" disabled={!draft.trim()} onClick={() => pick(spelling(draft))}>
                  Готово
                </button>
              </div>
            ) : (
              <button type="button" data-uni-item className="uni-add" onClick={() => setAdding(true)}>
                <Plus size={16} /> Добавить свой
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
