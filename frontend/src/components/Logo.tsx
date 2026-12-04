export default function Logo({ size = 20, withWordmark = true }: { size?: number; withWordmark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0 text-atlas-accent" aria-hidden="true">
        <rect x="2.5" y="2.5" width="19" height="19" rx="3" stroke="currentColor" strokeWidth="1.4" />
        <path d="M7 9h10M7 13h10M7 17h6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <circle cx="17.5" cy="6.5" r="1.6" fill="currentColor" />
      </svg>
      {withWordmark && (
        <span className="font-display font-medium text-atlas-ink leading-none tracking-[-0.012em]" style={{ fontSize: size * 0.95 }}>
          Atlas
        </span>
      )}
    </span>
  );
}
