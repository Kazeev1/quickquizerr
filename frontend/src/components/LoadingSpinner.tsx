export default function LoadingSpinner({ size = 'md', label }: { size?: 'sm' | 'md' | 'lg'; label?: string }) {
  const s = size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-10 w-10' : 'h-7 w-7';
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-10">
      <div className={`${s} animate-spin rounded-full border-[1.5px] border-atlas-border border-t-atlas-accent`} />
      {label && <p className="text-sm text-atlas-ink-3">{label}</p>}
    </div>
  );
}
