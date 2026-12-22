import { createPortal } from 'react-dom';
import { AlertCircle, X } from 'lucide-react';

interface Props {
  text: string;
  tone?: 'info' | 'error';
  action?: { label: string; onClick: () => void; disabled?: boolean };
  onClose?: () => void;
}

/** Short message at the bottom of the screen with one action («Отменить», «Повторить»). */
export default function Toast({ text, tone = 'info', action, onClose }: Props) {
  return createPortal(
    <div className="toast-wrap">
      <div className={`toast ${tone === 'error' ? 'is-error' : ''}`} role={tone === 'error' ? 'alert' : 'status'}>
        {tone === 'error' && <AlertCircle size={18} className="shrink-0 text-atlas-danger" />}
        <span className="flex-1 min-w-0">{text}</span>
        {action && (
          <button type="button" className="toast-action" onClick={action.onClick} disabled={action.disabled}>
            {action.label}
          </button>
        )}
        {onClose && (
          <button type="button" className="toast-close" onClick={onClose} aria-label="Закрыть">
            <X size={16} />
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
