import { useState } from 'react';
import { BookOpen, FileText, CheckCircle2, Copy, Layers, ChevronDown, Repeat } from 'lucide-react';
import { plural } from './ExamCountPicker';
import '../compare.css';
import MathText from './MathText';

export interface SourceStat {
  name: string;
  count: number;
  kind?: 'file' | 'test';
  id?: number;
  /** Questions after removing the source's own repeats. */
  distinct?: number;
  /** Questions found in no other source. */
  only_here?: number;
  /** Questions also found in another source. */
  shared?: number;
  /** Repeats inside the source itself. */
  internal_dupes?: number;
  overlaps?: { index: number; count: number }[];
  /** Every question of this source is in these sources. */
  contained_in?: number[];
  /** Same question set as these sources. */
  identical_to?: number[];
}

export interface DuplicateGroup {
  text: string;
  total: number;
  sources: { index: number; count: number }[];
}

export const sourceLetter = (i: number) => String.fromCharCode(65 + i);

/** Coloured letter for source i; with `name`, a chip with the source's name. */
export function SourceBadge({
  index,
  name,
  times,
  title,
}: {
  index: number;
  name?: string;
  times?: number;
  title?: string;
}) {
  return (
    <span className={`cmp-src ${name ? 'cmp-src-named' : ''}`} data-c={index % 6} title={title ?? name}>
      <b>{sourceLetter(index)}</b>
      {name && <span className="cmp-src-name">{name}</span>}
      {times != null && times > 1 && <span className="cmp-src-times">×{times}</span>}
    </span>
  );
}

const q = (n: number) => plural(n, 'вопрос', 'вопроса', 'вопросов');

interface Finding {
  tone: 'full' | 'part' | 'self' | 'ok';
  key: string;
  text: React.ReactNode;
}

function findings(files: SourceStat[]): Finding[] {
  const out: Finding[] = [];
  const name = (i: number) => (
    <>
      <SourceBadge index={i} /> <b className="text-atlas-ink">«{files[i].name}»</b>
    </>
  );
  files.forEach((f, i) => {
    for (const j of f.identical_to || []) {
      if (j < i) continue;
      out.push({
        tone: 'full',
        key: `id${i}-${j}`,
        text: (
          <>
            {name(i)} и {name(j)} — полные дубликаты: одни и те же {f.distinct} {q(f.distinct || 0)}.
          </>
        ),
      });
    }
    for (const j of f.contained_in || []) {
      if ((f.identical_to || []).includes(j)) continue;
      out.push({
        tone: 'full',
        key: `in${i}-${j}`,
        text: (
          <>
            {name(i)} целиком входит в {name(j)}: все {f.distinct} {q(f.distinct || 0)} есть там. Отдельно его можно не
            проходить.
          </>
        ),
      });
    }
  });
  files.forEach((f, i) => {
    if (f.contained_in?.length) return;
    const top = f.overlaps?.[0];
    if (top && f.distinct && top.count / f.distinct >= 0.5) {
      out.push({
        tone: 'part',
        key: `pt${i}`,
        text: (
          <>
            {name(i)}: {Math.round((top.count / f.distinct) * 100)}% вопросов есть в {name(top.index)}, своих —{' '}
            {f.only_here}.
          </>
        ),
      });
    }
  });
  files.forEach((f, i) => {
    if (f.internal_dupes) {
      out.push({
        tone: 'self',
        key: `sf${i}`,
        text: (
          <>
            В {name(i)} {f.internal_dupes} {q(f.internal_dupes)} {f.internal_dupes === 1 ? 'повторяется' : 'повторяются'}{' '}
            внутри самого источника.
          </>
        ),
      });
    }
  });
  if (!out.length) {
    const anyShared = files.some((f) => f.shared);
    out.push({
      tone: 'ok',
      key: 'ok',
      text: anyShared
        ? 'Полных дубликатов нет: в каждом источнике есть свои вопросы. Пересечения — ниже по источникам.'
        : 'Источники не пересекаются: ни один вопрос не повторяется.',
    });
  }
  return out;
}

const TONE_ICON = {
  full: Copy,
  part: Layers,
  self: Repeat,
  ok: CheckCircle2,
} as const;

/** Verdict, per-source cards, overlap matrix and the list of repeated questions. */
export default function CompareReport({
  files,
  duplicates,
  onPickSource,
}: {
  files: SourceStat[];
  duplicates: DuplicateGroup[];
  /** Show the unique questions of source i (only_here = only those found nowhere else). */
  onPickSource: (index: number, onlyHere: boolean) => void;
}) {
  const [dupOpen, setDupOpen] = useState(false);
  const [dupFilter, setDupFilter] = useState<number | null>(null);
  const detailed = files.every((f) => f.distinct != null);
  if (!detailed) return null;

  const list = findings(files);
  const shownDups = dupFilter == null ? duplicates : duplicates.filter((d) => d.sources.some((s) => s.index === dupFilter));

  return (
    <>
      {/* Verdict */}
      <div className="card p-4">
        <h3 className="font-semibold text-sm text-atlas-ink-2 mb-3">Вывод</h3>
        <ul className="space-y-2.5">
          {list.map((f) => {
            const Icon = TONE_ICON[f.tone];
            return (
              <li key={f.key} className={`cmp-finding cmp-finding-${f.tone}`}>
                <Icon size={16} className="shrink-0 mt-0.5" />
                <span className="text-sm text-atlas-ink-2 leading-relaxed">{f.text}</span>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Per-source cards */}
      <div className="card p-4">
        <div className="flex items-baseline justify-between gap-2 mb-3 flex-wrap">
          <h3 className="font-semibold text-sm text-atlas-ink-2">Источники</h3>
          <div className="cmp-legend">
            <span><i className="cmp-seg-own" /> Только здесь</span>
            <span><i className="cmp-seg-shared" /> Есть в других</span>
            <span><i className="cmp-seg-self" /> Повторы внутри</span>
          </div>
        </div>
        <div className="space-y-3">
          {files.map((f, i) => {
            const own = f.only_here || 0;
            const shared = f.shared || 0;
            const self = f.internal_dupes || 0;
            const total = Math.max(f.count, 1);
            const full = (f.contained_in?.length || 0) > 0;
            return (
              <div key={i} className={`cmp-card ${full ? 'is-full' : ''}`}>
                <div className="flex items-start gap-2.5">
                  <SourceBadge index={i} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-2">
                      {f.kind === 'test' ? (
                        <BookOpen size={14} className="text-atlas-accent shrink-0 mt-[3px]" />
                      ) : (
                        <FileText size={14} className="text-atlas-accent shrink-0 mt-[3px]" />
                      )}
                      <span className="text-sm text-atlas-ink font-medium [overflow-wrap:anywhere] min-w-0">{f.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                      <span className={f.kind === 'test' ? 'chip-accent' : 'chip'}>{f.kind === 'test' ? 'Тест' : 'Файл'}</span>
                      <span className="text-xs text-atlas-ink-2 tabular-nums">
                        {f.count} {q(f.count)}
                      </span>
                      {(f.identical_to || []).map((j) => (
                        <span key={`id${j}`} className="cmp-flag">
                          Полный дубликат <SourceBadge index={j} />
                        </span>
                      ))}
                      {(f.contained_in || [])
                        .filter((j) => !(f.identical_to || []).includes(j))
                        .map((j) => (
                          <span key={`in${j}`} className="cmp-flag">
                            Целиком входит в <SourceBadge index={j} />
                          </span>
                        ))}
                    </div>
                  </div>
                </div>

                <div className="cmp-bar mt-3" role="img" aria-label={`Только здесь ${own}, есть в других ${shared}, повторы внутри ${self}`}>
                  {own > 0 && <span className="cmp-seg-own" style={{ width: `${(own / total) * 100}%` }} />}
                  {shared > 0 && <span className="cmp-seg-shared" style={{ width: `${(shared / total) * 100}%` }} />}
                  {self > 0 && <span className="cmp-seg-self" style={{ width: `${(self / total) * 100}%` }} />}
                </div>

                <div className="grid grid-cols-3 gap-2 mt-2.5">
                  <button type="button" className="cmp-stat cmp-stat-own" onClick={() => onPickSource(i, true)} disabled={!own}>
                    <b>{own}</b>
                    <span>только здесь</span>
                  </button>
                  <div className="cmp-stat cmp-stat-shared">
                    <b>{shared}</b>
                    <span>есть в других</span>
                  </div>
                  <div className="cmp-stat cmp-stat-self">
                    <b>{self}</b>
                    <span>повторы внутри</span>
                  </div>
                </div>

                {f.overlaps && f.overlaps.length > 0 && (
                  <ul className="mt-2.5 space-y-1">
                    {f.overlaps.map((o) => (
                      <li key={o.index} className="flex items-center gap-2 text-xs text-atlas-ink-2">
                        <span className="shrink-0">Совпадает с</span>
                        <SourceBadge index={o.index} name={files[o.index].name} />
                        <span className="ml-auto shrink-0 tabular-nums">
                          <b className="text-atlas-ink">{o.count}</b> · {Math.round((o.count / Math.max(f.distinct || 1, 1)) * 100)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Overlap matrix: useful once there are 3+ sources */}
      {files.length >= 3 && (
        <div className="card p-4">
          <h3 className="font-semibold text-sm text-atlas-ink-2 mb-1">Матрица пересечений</h3>
          <p className="text-xs text-atlas-ink-2 mb-3">
            Сколько вопросов источника из строки есть в источнике из столбца. 100% — строка целиком входит в столбец.
          </p>
          <div className="overflow-x-auto">
            <table className="cmp-matrix">
              <thead>
                <tr>
                  <th />
                  {files.map((f, j) => (
                    <th key={j} scope="col">
                      <SourceBadge index={j} title={f.name} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {files.map((f, i) => (
                  <tr key={i}>
                    <th scope="row">
                      <SourceBadge index={i} title={f.name} />
                    </th>
                    {files.map((_, j) => {
                      if (i === j) return <td key={j} className="is-self">—</td>;
                      const n = f.overlaps?.find((o) => o.index === j)?.count || 0;
                      const pct = f.distinct ? n / f.distinct : 0;
                      return (
                        <td
                          key={j}
                          className={pct >= 1 ? 'is-full' : ''}
                          style={{ ['--p' as string]: pct.toFixed(2) }}
                          title={`${files[i].name} → ${files[j].name}: ${n} (${Math.round(pct * 100)}%)`}
                        >
                          <b>{n}</b>
                          <span>{Math.round(pct * 100)}%</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Repeated questions */}
      {duplicates.length > 0 && (
        <div className="card p-0 overflow-hidden">
          <button type="button" className="cmp-dup-head" onClick={() => setDupOpen((v) => !v)} aria-expanded={dupOpen}>
            <span className="font-semibold text-sm text-atlas-ink-2">Повторяющиеся вопросы ({duplicates.length})</span>
            <span className="text-xs text-atlas-ink-2 hidden sm:inline">где ещё встречается каждый</span>
            <ChevronDown size={16} className={`ml-auto text-atlas-ink-2 transition-transform ${dupOpen ? 'rotate-180' : ''}`} />
          </button>
          {dupOpen && (
            <div className="px-4 pb-4">
              <div className="cmp-filter mb-3">
                <button type="button" className={`cmp-filter-btn ${dupFilter == null ? 'is-active' : ''}`} onClick={() => setDupFilter(null)}>
                  Все
                </button>
                {files.map((f, i) =>
                  f.shared || f.internal_dupes ? (
                    <button
                      key={i}
                      type="button"
                      className={`cmp-filter-btn ${dupFilter === i ? 'is-active' : ''}`}
                      onClick={() => setDupFilter(i)}
                      title={f.name}
                    >
                      <SourceBadge index={i} name={f.name} />
                    </button>
                  ) : null
                )}
              </div>
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {shownDups.map((d, k) => (
                  <div key={k} className="text-sm border-b border-atlas-border pb-2 last:border-0 last:pb-0">
                    <p className="text-atlas-ink whitespace-pre-line break-words"><MathText text={d.text} /></p>
                    <div className="flex items-center gap-1.5 flex-wrap mt-1">
                      <span className="text-xs text-atlas-ink-2">Встречается в:</span>
                      {d.sources.map((s) => (
                        <SourceBadge key={s.index} index={s.index} name={files[s.index].name} times={s.count} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
