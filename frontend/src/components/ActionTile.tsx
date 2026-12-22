import type { DragEvent, ReactNode } from 'react';
import { Plus } from 'lucide-react';

/** Large tile with one action: «Создать тест из файла» on the home page, the two sources on «Сравнить». */
export default function ActionTile({ icon, title, sub, button, quiet = false, dragging = false, disabled = false, onClick, onDrop }: {
  icon: ReactNode;
  title: string;
  sub: string;
  button: string;
  /** The page has a more important button now: this one steps back. */
  quiet?: boolean;
  dragging?: boolean;
  disabled?: boolean;
  onClick: () => void;
  onDrop?: (e: DragEvent) => void;
}) {
  return (
    <div
      className={`upload-tile ${dragging ? 'is-dragging' : ''}`}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      onClick={() => { if (!disabled) onClick(); }}
      onKeyDown={(e) => { if (!disabled && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onClick(); } }}
      onDragOver={onDrop && ((e) => e.preventDefault())}
      onDrop={onDrop}
    >
      <span className="upload-tile-icon">{icon}</span>
      <span className="upload-tile-text">
        <span className="upload-tile-title">{title}</span>
        <span className="upload-tile-sub">{sub}</span>
      </span>
      <span className={`${quiet ? 'btn-secondary' : 'btn-primary'} upload-tile-btn`}>
        <Plus size={16} /> <span className="upload-tile-btn-label">{button}</span>
      </span>
    </div>
  );
}
