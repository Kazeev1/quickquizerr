import { CheckCircle, XCircle } from 'lucide-react';
import MathText from './MathText';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A checked «Письменный» question: what was typed and, unless it is the same text, the right answer. */
export default function TypedReview({ typed, accepted, correct = false, unchecked = false }: {
  typed?: string;
  accepted: string[];
  correct?: boolean;
  /** The AI could not compare the meaning. */
  unchecked?: boolean;
}) {
  const text = typed?.trim();
  const [main, ...others] = accepted;
  return (
    <dl className="m-0 space-y-2">
      <Row
        label="Ваш ответ"
        text={text || 'Без ответа'}
        cls={correct ? 'border-atlas-success bg-atlas-success-soft text-atlas-success' : 'border-atlas-danger bg-atlas-danger-soft text-atlas-danger'}
        icon={correct ? <CheckCircle size={16} className="shrink-0" /> : <XCircle size={16} className="shrink-0" />}
      />
      {main && !(correct && text && same(text, main)) && (
        <Row
          label="Правильный ответ"
          text={main}
          note={others.length > 0 ? `Тоже верно: ${others.join(', ')}` : undefined}
          cls="border-atlas-success text-atlas-success"
          icon={<CheckCircle size={16} className="shrink-0" />}
        />
      )}
      {unchecked && !correct && text && (
        <div className="text-[13px] text-atlas-ink-2">ИИ не ответил, поэтому сравнили только текст, без смысла.</div>
      )}
    </dl>
  );
}

function Row({ label, text, note, cls, icon }: { label: string; text: string; note?: string; cls: string; icon: React.ReactNode }) {
  return (
    <div className={`flex items-center gap-3 rounded-lg border px-4 py-2.5 text-sm ${cls}`}>
      {icon}
      <div className="min-w-0 flex-1">
        <dt className="text-[12px] text-atlas-ink-2">{label}</dt>
        <dd className="m-0 break-words"><MathText text={text} /></dd>
        {note && <dd className="m-0 mt-0.5 text-[12.5px] text-atlas-ink-2 break-words"><MathText text={note} /></dd>}
      </div>
    </div>
  );
}
