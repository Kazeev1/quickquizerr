import { Fragment, ReactNode, useEffect, useState } from 'react';

/*
 * Рендер ответов ИИ (объяснение, «Задайте вопрос по теме», переводы):
 * лёгкий markdown (абзацы, списки, **жирный**, *курсив*, `код`) и формулы
 * LaTeX: \( … \), \[ … \], $$ … $$. HTML из текста никогда не вставляется:
 * всё строится React-элементами, кроме разметки KaTeX (trust: false).
 * KaTeX грузится лениво; пока его нет, формула показывается читаемым текстом.
 */

type Katex = typeof import('katex').default;
let katexInstance: Katex | null = null;
let katexPromise: Promise<Katex> | null = null;

function loadKatex(): Promise<Katex> {
  if (!katexPromise) {
    katexPromise = Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([m]) => {
      katexInstance = m.default;
      return m.default;
    });
  }
  return katexPromise;
}

export function useKatex(needed: boolean): Katex | null {
  const [k, setK] = useState<Katex | null>(katexInstance);
  useEffect(() => {
    if (!needed || k) return;
    let alive = true;
    loadKatex().then((m) => alive && setK(() => m)).catch(() => {});
    return () => { alive = false; };
  }, [needed, k]);
  return k;
}

const SUP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻', '+': '⁺', n: 'ⁿ' };
const SYMBOLS: Record<string, string> = {
  approx: '≈', cdot: '·', times: '×', div: '÷', pm: '±', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
  infty: '∞', to: '→', rightarrow: '→', Rightarrow: '⇒', leftarrow: '←', sum: 'Σ', prod: 'Π', sqrt: '√', percent: '%',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', lambda: 'λ', mu: 'μ', pi: 'π', sigma: 'σ', theta: 'θ',
  quad: ' ', qquad: '  ', ldots: '…', dots: '…', cdots: '⋯',
};

/** Запасной вариант без KaTeX: превращает LaTeX в читаемый текст. */
export function latexToPlain(src: string): string {
  let s = src;
  for (let i = 0; i < 5; i++) {
    const next = s.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)');
    if (next === s) break;
    s = next;
  }
  s = s
    .replace(/\((\w[\w.,]*)\)\//g, '$1/')
    .replace(/\/\((\w[\w.,]*)\)/g, '/$1')
    .replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)')
    .replace(/\\(?:text|mathrm|mathbf|operatorname|textbf)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\{,\}/g, ',')
    .replace(/\\[,;:!]|~/g, '\u202F')
    .replace(/\\%/g, '%')
    .replace(/\\left|\\right|\\displaystyle /g, '')
    .replace(/\\([a-zA-Z]+)/g, (m, name: string) => SYMBOLS[name] ?? name)
    .replace(/\^\{([^{}]*)\}|\^(\S)/g, (m, g1: string | undefined, g2: string | undefined) => {
      const v = g1 ?? g2 ?? '';
      return [...v].every((c) => SUP[c]) ? [...v].map((c) => SUP[c]).join('') : `^${v}`;
    })
    .replace(/_\{([^{}]*)\}/g, '_$1')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ');
  return s.trim();
}

export function MathSpan({ tex, display, katex, className = '' }: { tex: string; display: boolean; katex: Katex | null; className?: string }) {
  if (katex) {
    try {
      const html = katex.renderToString(tex, { displayMode: display, throwOnError: true, trust: false, strict: 'ignore', output: 'html' });
      return display
        ? <div className="rich-math-block" dangerouslySetInnerHTML={{ __html: html }} />
        : <span className={`rich-math ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
    } catch {
      /* fall through to plain text */
    }
  }
  const plain = latexToPlain(tex);
  return display ? <div className="rich-math-block rich-math-plain">{plain}</div> : <span className="rich-math-plain">{plain}</span>;
}

type Token = { kind: 'text'; value: string } | { kind: 'math'; value: string; display: boolean };

const MATH_RE = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)/g;

export function splitMath(text: string): Token[] {
  const out: Token[] = [];
  let last = 0;
  for (const m of text.matchAll(MATH_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ kind: 'text', value: text.slice(last, idx) });
    if (m[3] !== undefined) out.push({ kind: 'math', value: m[3], display: false });
    else out.push({ kind: 'math', value: (m[1] ?? m[2]).trim(), display: true });
    last = idx + m[0].length;
  }
  if (last < text.length) out.push({ kind: 'text', value: text.slice(last) });
  return out;
}

const INLINE_RE = /\*\*([^*]+?)\*\*|__([^_]+?)__|`([^`]+?)`|(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])/g;
// Формулы заменяются символами из Private Use Area, чтобы **жирный** мог их охватывать.
const PH_BASE = 0xe000;
const PH_RE = /([\ue000-\uf8ff])/;

function renderInline(src: string, key: string, katex: Katex | null): ReactNode[] {
  const maths: Token[] = [];
  const text = splitMath(src)
    .map((t) => {
      if (t.kind === 'text') return t.value;
      maths.push(t);
      return String.fromCharCode(PH_BASE + maths.length - 1);
    })
    .join('');

  let n = 0;
  const plain = (s: string): ReactNode[] =>
    s.split(PH_RE).filter(Boolean).map((part) => {
      const code = part.charCodeAt(0) - PH_BASE;
      const m = part.length === 1 ? maths[code] : undefined;
      return m && m.kind === 'math'
        ? <MathSpan key={`${key}-m${n++}`} tex={m.value} display={false} katex={katex} />
        : part;
    });

  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push(...plain(text.slice(last, idx)));
    const k = `${key}-i${n++}`;
    if (m[1] !== undefined || m[2] !== undefined) out.push(<strong key={k} className="font-semibold text-atlas-ink">{plain(m[1] ?? m[2])}</strong>);
    else if (m[3] !== undefined) out.push(<code key={k} className="rich-code">{plain(m[3])}</code>);
    else out.push(<em key={k}>{plain(m[4])}</em>);
    last = idx + m[0].length;
  }
  if (last < text.length) out.push(...plain(text.slice(last)));
  return out;
}

type Block =
  | { kind: 'p'; lines: string[] }
  | { kind: 'ul' | 'ol'; items: string[]; start: number }
  | { kind: 'h'; text: string }
  | { kind: 'math'; tex: string };

const UL_RE = /^\s*[-*•]\s+(.*)$/;
const OL_RE = /^\s*(\d+)[.)]\s+(.*)$/;
const H_RE = /^\s*#{1,6}\s+(.*)$/;

function parseBlocks(text: string): Block[] {
  // Выносим $$…$$ и \[…\] в отдельные блоки, даже если они в середине строки.
  const normalized = text.replace(/\r\n?/g, '\n').replace(/(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\])/g, '\n\n$1\n\n');
  const blocks: Block[] = [];
  for (const chunk of normalized.split(/\n{2,}/)) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    const dm = trimmed.match(/^(?:\$\$([\s\S]+)\$\$|\\\[([\s\S]+)\\\])$/);
    if (dm) { blocks.push({ kind: 'math', tex: (dm[1] ?? dm[2]).trim() }); continue; }
    for (const line of trimmed.split('\n')) {
      const prev = blocks[blocks.length - 1];
      const ul = line.match(UL_RE);
      const ol = !ul && line.match(OL_RE);
      const h = !ul && !ol && line.match(H_RE);
      if (ul) {
        if (prev?.kind === 'ul') prev.items.push(ul[1]);
        else blocks.push({ kind: 'ul', items: [ul[1]], start: 1 });
      } else if (ol) {
        if (prev?.kind === 'ol') prev.items.push(ol[2]);
        else blocks.push({ kind: 'ol', items: [ol[2]], start: Number(ol[1]) || 1 });
      } else if (h) {
        blocks.push({ kind: 'h', text: h[1] });
      } else if (!line.trim()) {
        continue;
      } else if ((prev?.kind === 'ul' || prev?.kind === 'ol') && /^\s{2,}\S/.test(line)) {
        prev.items[prev.items.length - 1] += ` ${line.trim()}`;
      } else if (prev?.kind === 'p') {
        prev.lines.push(line.trim());
      } else {
        blocks.push({ kind: 'p', lines: [line.trim()] });
      }
    }
    // разделитель абзацев: следующий чанк начнёт новый блок
    blocks.push({ kind: 'p', lines: [] });
  }
  return blocks.filter((b) => b.kind !== 'p' || b.lines.length > 0);
}

export default function RichText({ text, className = '' }: { text: string; className?: string }) {
  const needsMath = /\$\$|\\\(|\\\[/.test(text);
  const katex = useKatex(needsMath);
  const blocks = parseBlocks(text);

  const inline = (s: string, key: string) => renderInline(s, key, katex);

  return (
    <div className={`rich-text ${className}`}>
      {blocks.map((b, bi) => {
        const key = `b${bi}`;
        switch (b.kind) {
          case 'math':
            return <MathSpan key={key} tex={b.tex} display katex={katex} />;
          case 'h':
            return <p key={key} className="font-semibold text-atlas-ink">{inline(b.text, key)}</p>;
          case 'ul':
            return <ul key={key}>{b.items.map((it, ii) => <li key={ii}>{inline(it, `${key}-${ii}`)}</li>)}</ul>;
          case 'ol':
            return <ol key={key} start={b.start}>{b.items.map((it, ii) => <li key={ii}>{inline(it, `${key}-${ii}`)}</li>)}</ol>;
          default:
            return (
              <p key={key}>
                {b.lines.map((l, li) => (
                  <Fragment key={li}>
                    {li > 0 && <br />}
                    {inline(l, `${key}-${li}`)}
                  </Fragment>
                ))}
              </p>
            );
        }
      })}
    </div>
  );
}
