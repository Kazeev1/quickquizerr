import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import type { CompareStatus } from '../lib/compareJobs';

/** Mark next to «Сравнить»: a comparison is running, or has finished and wasn't opened yet. */
export default function CompareMark({ status, withText = false }: { status: CompareStatus | null; withText?: boolean }) {
  if (!status) return null;
  const view = status.running
    ? { Icon: Loader2, text: 'идёт', label: 'Сравнение идёт', cls: 'text-atlas-accent', spin: true }
    : status.ready
      ? { Icon: CheckCircle2, text: 'готово', label: 'Сравнение готово', cls: 'text-atlas-success', spin: false }
      : status.failed
        ? { Icon: AlertCircle, text: 'ошибка', label: 'Сравнение не удалось', cls: 'text-atlas-danger', spin: false }
        : null;
  if (!view) return null;
  const { Icon, text, label, cls, spin } = view;
  return (
    <span className={`inline-flex items-center gap-1 text-xs ${cls}`} role="img" aria-label={label} title={label}>
      <Icon size={13} className={spin ? 'animate-spin motion-reduce:animate-none' : ''} />
      {withText && text}
    </span>
  );
}
