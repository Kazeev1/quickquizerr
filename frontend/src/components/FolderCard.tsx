import { Folder, Globe } from 'lucide-react';
import type { TestFolder } from '../types';

export function testsWord(n: number) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'тест';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'теста';
  return 'тестов';
}

interface Props {
  folder: TestFolder;
  onOpen: (folder: TestFolder) => void;
}

/** Catalog card of a personal folder: name, count and a 2×2 grid of the first tests. */
export default function FolderCard({ folder, onOpen }: Props) {
  const tiles = (folder.preview ?? []).slice(0, 4);
  const empty = Math.max(0, 4 - tiles.length);
  return (
    <button
      type="button"
      onClick={() => onOpen(folder)}
      className="row-link folder-card relative w-full h-full overflow-hidden p-[18px] flex flex-col min-h-[200px] text-left group"
      aria-label={`${folder.is_public ? 'Публичная папка' : 'Папка'} «${folder.name}», ${folder.test_count} ${testsWord(folder.test_count)}`}
    >
      <div className={`flex items-start justify-between gap-3 mb-3 ${folder.can_rename ? 'pr-9' : ''}`}>
        <div className="min-w-0">
          <h3 className="font-display font-normal text-[19.5px] leading-[1.22] tracking-[-0.012em] text-atlas-ink truncate group-hover:text-atlas-accent-2 transition-colors">
            {folder.name}
          </h3>
          <div className="mt-0.5 text-xs text-atlas-ink-3">
            <span className="metric text-atlas-ink-2">{folder.test_count}</span> {testsWord(folder.test_count)}
            {!folder.is_own && folder.owner_name && <span> · {folder.owner_name}</span>}
          </div>
        </div>
        {folder.is_public ? (
          <span className="inline-flex items-center gap-1 font-mono text-[10.5px] uppercase tracking-[0.08em] text-atlas-success shrink-0 mt-1">
            <Globe size={11} /> Публичная
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 font-mono text-[10.5px] uppercase tracking-[0.08em] text-atlas-accent shrink-0 mt-1">
            <Folder size={11} /> Папка
          </span>
        )}
      </div>

      <div className="mt-auto grid grid-cols-2 gap-2">
        {tiles.map((t) => (
          <div key={t.id} className="folder-tile">
            <span className="line-clamp-2">{t.title}</span>
          </div>
        ))}
        {Array.from({ length: empty }, (_, i) => (
          <div key={`e${i}`} className="folder-tile is-empty" aria-hidden />
        ))}
      </div>
    </button>
  );
}
