/** Always offered first wherever universities are listed (Danil's pick), then the most popular ones. */
export const PINNED_UNIVERSITIES = ['IITU', 'UIB'];

export const sameUni = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Pinned universities followed by `names`, without repeats that differ only in case or spaces. */
export function withPinned(names: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const name of [...PINNED_UNIVERSITIES, ...names]) {
    const u = name.trim();
    const k = u.toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(u);
  }
  return out;
}
