/** Progress bar of work that goes on on the server. `name` is for screen readers. */
export default function WorkProgress({ label, name, percent }: { label: string; name: string; percent: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 mb-1.5">
        <span className="text-sm text-atlas-ink-2">{label}</span>
        <span className="metric text-sm text-atlas-ink">{percent}%</span>
      </div>
      <div
        className="h-2.5 rounded-full bg-atlas-surface-3 overflow-hidden"
        role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
      >
        <div
          className="h-full rounded-full bg-atlas-accent transition-[width] duration-700 ease-out motion-reduce:transition-none"
          style={{ width: `${Math.max(3, percent)}%` }}
        />
      </div>
    </div>
  );
}
