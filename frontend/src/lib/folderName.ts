const MAX = 60;

/** Title without file extension and with separators turned into spaces. */
function clean(title: string): string {
  return title
    .replace(/\.(pdf|docx?|txt)$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const words = (s: string) => s.split(' ').filter(Boolean);
const norm = (w: string) => w.toLowerCase().replace(/[.,;:!?()«»"'—–-]+$/g, '').replace(/^[.,;:!?()«»"'—–-]+/g, '');
// Words that say nothing alone (variant numbers, bare digits).
const isFiller = (w: string) => /^(№|#|вариант|var|v|часть|part)?\d*$/i.test(norm(w));

function trimEdge(s: string): string {
  return s.replace(/^[\s.,;:\-—–_(«"']+|[\s.,;:\-—–_)»"'№#]+$/g, '').trim();
}

function shorten(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…';
}

/**
 * A folder name proposed from the titles of the first two tests: their shared
 * beginning («Базы данных 1» + «Базы данных 2» → «Базы данных»), else a shared
 * run of words, else «Первый + Второй» cut to fit.
 */
export function suggestFolderName(titleA: string, titleB: string): string {
  const a = clean(titleA);
  const b = clean(titleB);
  if (!a && !b) return 'Новая папка';
  if (!a || !b || a.toLowerCase() === b.toLowerCase()) return shorten(a || b, MAX);

  const wa = words(a);
  const wb = words(b);

  // Longest run of equal words, preferring one at the start of both titles.
  let best: string[] = [];
  for (let i = 0; i < wa.length; i++) {
    for (let j = 0; j < wb.length; j++) {
      let k = 0;
      while (i + k < wa.length && j + k < wb.length && norm(wa[i + k]) === norm(wb[j + k])) k++;
      if (k === 0) continue;
      let run = wa.slice(i, i + k);
      while (run.length && isFiller(run[run.length - 1])) run = run.slice(0, -1);
      while (run.length && isFiller(run[0])) run = run.slice(1);
      const score = run.join(' ').length + (i === 0 && j === 0 ? 2 : 0);
      const bestScore = best.join(' ').length + 0;
      if (run.length && score > bestScore) best = run;
    }
  }
  const common = trimEdge(best.join(' '));
  if (common.length >= 4 && (best.length >= 2 || common.length >= 6)) return shorten(common, MAX);

  const half = Math.floor((MAX - 3) / 2);
  const pa = shorten(trimEdge(a), half);
  const pb = shorten(trimEdge(b), half);
  return `${pa} + ${pb}`;
}
