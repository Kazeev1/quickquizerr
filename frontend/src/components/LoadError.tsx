import { CloudOff, RotateCcw } from 'lucide-react';

/** A list that could not be loaded: says so (never «пусто») and lets the person try again. */
export default function LoadError({ title, text, onRetry }: { title: string; text: string; onRetry: () => void }) {
  return (
    <div role="alert" className="mt-[18px] rounded-xl border border-atlas-border-strong px-6 py-14 text-center">
      <div className="w-10 h-10 mx-auto mb-3.5 rounded-lg inline-flex items-center justify-center bg-atlas-danger-soft text-atlas-danger">
        <CloudOff size={18} />
      </div>
      <div className="text-[17px] font-medium text-atlas-ink">{title}</div>
      <p className="text-[13px] text-atlas-ink-2 mt-1.5">{text}</p>
      <button type="button" className="btn-primary mt-4" onClick={onRetry}>
        <RotateCcw size={14} /> Повторить
      </button>
    </div>
  );
}
