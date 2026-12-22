const R = 19;
const LENGTH = 2 * Math.PI * R;

/** How much of the attempt is answered: the ring on the «Продолжить» cards. */
export default function ProgressRing({ pct }: { pct: number }) {
  return (
    <div className="relative w-[48px] h-[48px] shrink-0" aria-hidden>
      <svg viewBox="0 0 46 46" className="continue-ring w-full h-full">
        <circle className="track" cx="23" cy="23" r={R} />
        <circle className="arc" cx="23" cy="23" r={R} strokeDasharray={LENGTH} strokeDashoffset={LENGTH * (1 - pct / 100)} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center metric text-[11.5px] font-medium text-atlas-ink">
        {pct}%
      </span>
    </div>
  );
}
