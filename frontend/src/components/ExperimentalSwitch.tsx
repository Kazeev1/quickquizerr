import { useEffect, useRef, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { useExperimental } from '../contexts/ExperimentalContext';

const LABEL = 'Экспериментальные функции';

/**
 * Flask icon + switch. The words live in a tooltip: on hover / keyboard focus,
 * and for a moment after each tap. `labelled` writes them out instead (the phone menu).
 */
export default function ExperimentalSwitch({ labelled = false }: { labelled?: boolean }) {
  const { enabled, setEnabled } = useExperimental();
  const [flash, setFlash] = useState(false);
  const timer = useRef<number>();

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onClick = () => {
    setEnabled(!enabled);
    setFlash(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setFlash(false), 1600);
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={LABEL}
      onClick={onClick}
      onContextMenu={(e) => e.preventDefault()}
      className={`exp-switch group relative w-full min-h-[40px] flex items-center justify-between gap-3 px-2.5 rounded-md hover:bg-atlas-surface-2 transition-colors ${flash ? 'is-flash' : ''}`}
    >
      {labelled ? (
        <span className="text-[12.5px] text-atlas-ink">{LABEL}</span>
      ) : (
        <>
          <FlaskConical size={16} aria-hidden className={enabled ? 'text-atlas-accent' : 'text-atlas-ink-2'} />
          <span className="exp-tip" role="tooltip" aria-hidden>
            {LABEL}
            <span className="exp-tip-state">{enabled ? 'вкл' : 'выкл'}</span>
          </span>
        </>
      )}
      <span
        aria-hidden
        className={`relative shrink-0 w-8 h-[18px] rounded-full border transition-colors ${
          enabled ? 'bg-atlas-accent border-atlas-accent' : 'bg-atlas-surface-3 border-atlas-border-strong'
        }`}
      >
        <span
          className={`absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full transition-all ${
            enabled ? 'left-[16px] bg-atlas-accent-ink' : 'left-[2px] bg-atlas-ink-3'
          }`}
        />
      </span>
    </button>
  );
}
