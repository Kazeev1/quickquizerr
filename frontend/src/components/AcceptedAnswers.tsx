import { Plus, X } from 'lucide-react';

const MAX_ACCEPTED = 20;

/** Accepted answers of a «Письменный» question: the right answer and other variants to count as right. */
export default function AcceptedAnswers({ value, onChange, disabled }: {
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const list = value.length ? value : [''];
  const set = (i: number, v: string) => onChange(list.map((x, j) => (j === i ? v : x)));

  return (
    <div className="space-y-2">
      {list.map((answer, i) => (
        <div key={i} className="flex items-center gap-1">
          <input
            className="input text-sm"
            value={answer}
            maxLength={300}
            disabled={disabled}
            aria-label={i === 0 ? 'Правильный ответ' : `Тоже верно, вариант ${i}`}
            placeholder={i === 0 ? 'Правильный ответ' : 'Тоже верно'}
            onChange={(e) => set(i, e.target.value)}
          />
          {list.length > 1 && (
            <button
              type="button"
              onClick={() => onChange(list.filter((_, j) => j !== i))}
              disabled={disabled}
              aria-label="Убрать ответ"
              className="w-10 h-10 inline-flex items-center justify-center shrink-0 text-atlas-ink-3 hover:text-atlas-danger"
            >
              <X size={14} />
            </button>
          )}
        </div>
      ))}
      {list.length < MAX_ACCEPTED && (
        <button
          type="button"
          onClick={() => onChange([...list, ''])}
          disabled={disabled}
          className="inline-flex items-center gap-1 min-h-[36px] text-[13px] text-atlas-accent hover:underline"
        >
          <Plus size={14} /> Ещё допустимый ответ
        </button>
      )}
    </div>
  );
}
