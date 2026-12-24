/**
 * Formatting of a file as text the AI can read. Right answers are often marked only by bold type,
 * colour or highlighting, and plain text loses that. The readers (docxText, pdfText, docText)
 * return spans { text, style }; here they become text with marks like
 *   ⟦bold, bg yellow⟧Меркурий⟦/⟧
 * Formatting most of the document has is normal and is not marked, only what differs from it.
 *
 * style: { bold, italic, underline, strike: boolean, color, bg: colour name or null },
 * or null for service text that never gets a mark
 */

const MARK = /⟦[^⟦⟧\n]*⟧/g;
const FLAGS = { bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strikethrough' };
const letters = (s) => s.replace(/[^\p{L}\p{N}]/gu, '').length;

const stripMarks = (text) => String(text ?? '').replace(MARK, '').replace(/[⟦⟧]/g, '');

/** The first max characters, marks are not counted and not cut in half. */
function cutMarked(text, max) {
  if (stripMarks(text).length <= max) return { text, truncated: false };
  let out = '';
  let length = 0;
  for (const [token] of text.matchAll(/⟦[^⟦⟧\n]*⟧|[^⟦]+|⟦/g)) {
    if (/^⟦.*⟧$/.test(token)) { out += token; continue; }
    out += token.slice(0, max - length);
    length += token.length;
    if (length >= max) break;
  }
  return { text: out, truncated: true };
}

/** Name of a colour, null for the usual black text or white background. */
function colorName(r, g, b, isBackground = false) {
  const max = Math.max(r, g, b);
  const diff = max - Math.min(r, g, b);
  if (isBackground && diff < 12 && max > 225) return null;
  if (!isBackground && max < 90 && diff < 45) return null;
  if (diff < 25) return max < 60 ? 'black' : max > 235 ? 'white' : 'gray';
  let hue = max === r ? ((g - b) / diff) % 6 : max === g ? (b - r) / diff + 2 : (r - g) / diff + 4;
  hue = (hue * 60 + 360) % 360;
  if (hue < 15 || hue >= 345) return 'red';
  if (hue < 45) return 'orange';
  if (hue < 70) return 'yellow';
  if (hue < 165) return 'green';
  if (hue < 200) return 'cyan';
  if (hue < 255) return 'blue';
  return hue < 290 ? 'purple' : 'pink';
}

function hexColor(hex, isBackground) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  return m ? colorName(parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16), isBackground) : null;
}

/** What most of the text looks like. */
function usualStyle(spans) {
  let total = 0;
  const flags = { bold: 0, italic: 0, underline: 0, strike: 0 };
  const colors = { color: new Map(), bg: new Map() };
  for (const { text, style } of spans) {
    if (!style) continue;
    const n = letters(text);
    total += n;
    for (const f in flags) if (style[f]) flags[f] += n;
    for (const c in colors) colors[c].set(style[c] || null, (colors[c].get(style[c] || null) || 0) + n);
  }
  const usual = {};
  for (const f in flags) usual[f] = flags[f] > total * 0.7;
  for (const c in colors) usual[c] = [...colors[c]].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return usual;
}

function describe(style, usual) {
  const parts = [];
  for (const f in FLAGS) if (!!style[f] !== usual[f]) parts.push(style[f] ? FLAGS[f] : `not ${FLAGS[f]}`);
  if ((style.color || null) !== usual.color) parts.push(style.color || 'black');
  if ((style.bg || null) !== usual.bg) parts.push(style.bg ? `bg ${style.bg}` : 'no bg');
  return parts.join(', ');
}

/** Spans → text with marks. A mark never goes over a line end or around spaces only. */
function renderMarks(spans) {
  const clean = spans.map((s) => ({ ...s, text: s.text.replace(/[⟦⟧]/g, '') })).filter((s) => s.text);
  const usual = usualStyle(clean);
  const lines = [[]];
  for (const { text, style } of clean) {
    const mark = style ? describe(style, usual) : '';
    text.split('\n').forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ text: part, mark });
    });
  }
  return lines.map((line) => {
    // Spaces take the formatting around them, so «two words» in bold stay one piece
    line.forEach((p, i) => {
      if (!p.text.trim()) {
        const next = line.slice(i + 1).find((x) => x.text.trim());
        p.mark = i > 0 && next && line[i - 1].mark === next.mark ? next.mark : '';
      }
    });
    const merged = [];
    for (const p of line) {
      const last = merged[merged.length - 1];
      if (last && last.mark === p.mark) last.text += p.text;
      else merged.push({ ...p });
    }
    return merged.map(({ text, mark }) => {
      if (!mark || !text.trim()) return text;
      const [, before, body, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
      return `${before}⟦${mark}⟧${body}⟦/⟧${after}`;
    }).join('');
  }).join('\n');
}

// ── Reading the marks without the AI ─────────────────────

/** Formatting that can point at an answer by itself. Italic is mostly used for terms and names. */
const canMark = (attr) => !/italic|strikethrough/.test(attr);

/** Text without spaces, lower case, with the formatting of every character. */
function indexText(marked) {
  let text = '';
  const attrs = [];
  const edges = new Set([0]); // places where a word starts or ends
  let current = [];
  for (const [token] of marked.matchAll(/⟦[^⟦⟧\n]*⟧|\s+|[^\s⟦⟧]/gu)) {
    if (token === '⟦/⟧') current = [];
    else if (token.startsWith('⟦')) current = token.slice(1, -1).split(', ').filter(canMark);
    else if (/^\s/.test(token)) {
      edges.add(text.length);
      if (token.includes('\n')) current = [];
    } else {
      const low = token.toLowerCase();
      for (let i = 0; i < low.length; i++) attrs.push(current);
      text += low;
    }
  }
  edges.add(text.length);
  return { text, attrs, edges };
}

const squeeze = (s) => String(s).toLowerCase().replace(/\s+/g, '');

/** Places of all options after the question, or null when they can't be found for sure. */
function locateOptions(index, options, from, limit) {
  const places = [];
  let pos = from;
  for (const option of options) {
    const needle = squeeze(option);
    if (!needle) return null;
    let at = index.text.indexOf(needle, pos);
    if (needle.length < 3) {
      // «2» can also be a part of a number or the number of an option, «2)»: it must stand alone
      const alone = (i) =>
        (index.edges.has(i) || /[).\]:]/.test(index.text[i - 1])) &&
        (index.edges.has(i + needle.length) || /[;,]/.test(index.text[i + needle.length]));
      while (at !== -1 && !alone(at)) at = index.text.indexOf(needle, at + 1);
    }
    if (at === -1 || at + needle.length > limit) return null;
    places.push([at, at + needle.length]);
    pos = at + needle.length;
  }
  return places;
}

/**
 * Finds answers marked only by formatting: some options of a question look different from the rest,
 * and the file does the same in its other questions. A check behind the AI, which can miss a mark.
 * questions: [{ text, options }]. Returns a Map: question → { answers: [index], attr }.
 */
function findMarkedOptions(marked, questions) {
  const found = new Map();
  if (!marked.includes('⟦')) return found;
  const index = indexText(marked);

  let pos = 0;
  const starts = questions.map((q) => {
    const needle = squeeze(q.text);
    let at = needle.length < 5 ? -1 : index.text.indexOf(needle, pos);
    if (at === -1 && needle.length >= 5) at = index.text.indexOf(needle);
    if (at !== -1) pos = at + needle.length;
    return at === -1 ? null : { at, end: at + needle.length };
  });
  const sorted = starts.filter(Boolean).map((s) => s.at).sort((a, b) => a - b);

  let located = 0;
  const candidates = []; // { q, sets: Map(attr -> [option index]) }
  questions.forEach((q, qi) => {
    if (!starts[qi] || q.options.length < 2) return;
    const limit = sorted.find((at) => at > starts[qi].at) ?? index.text.length;
    const places = locateOptions(index, q.options, starts[qi].end, limit);
    if (!places) return;
    located++;
    const byAttr = new Map();
    places.forEach(([a, b], oi) => {
      const counts = new Map();
      for (let i = a; i < b; i++) for (const attr of index.attrs[i]) counts.set(attr, (counts.get(attr) || 0) + 1);
      for (const [attr, n] of counts) {
        if (n >= (b - a) * 0.6) byAttr.set(attr, [...(byAttr.get(attr) || []), oi]);
      }
    });
    for (const [attr, set] of byAttr) if (set.length > q.options.length / 2) byAttr.delete(attr);
    if (byAttr.size) candidates.push({ q, sets: byAttr });
  });

  // One bold option in the whole file is emphasis, the same thing in many questions is a system
  const uses = new Map();
  for (const { sets } of candidates) for (const attr of sets.keys()) uses.set(attr, (uses.get(attr) || 0) + 1);
  const isSystem = (attr) => uses.get(attr) >= 3 || uses.get(attr) * 2 >= located;
  for (const { q, sets } of candidates) {
    const systematic = [...sets].filter(([attr]) => isSystem(attr));
    const same = new Set(systematic.map(([, set]) => set.join()));
    // Bold says one option and colour another: leave it to the answer search
    if (same.size === 1) found.set(q, { answers: systematic[0][1], attr: systematic[0][0] });
  }
  return found;
}

module.exports = { stripMarks, cutMarked, renderMarks, findMarkedOptions, colorName, hexColor };
