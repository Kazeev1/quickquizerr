/**
 * Formulas as text: Word's own formulas (OMML), superscripts and subscripts.
 * A formula becomes LaTeX in \( … \), the form RichText and MathText render on the client.
 */

const children = (node, name) => {
  const out = [];
  for (let c = node?.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && (!name || c.nodeName === name)) out.push(c);
  return out;
};
const child = (node, name) => children(node, name)[0] || null;

const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '–': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ' };
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '−': '₋', '–': '₋', '=': '₌', '(': '₍', ')': '₎', a: 'ₐ', e: 'ₑ', o: 'ₒ', x: 'ₓ', i: 'ᵢ', n: 'ₙ', m: 'ₘ', k: 'ₖ' };

/** x + raised 2 → x²; otherwise 10 to the third power would be read as «103». kind: 'sup' or 'sub'. */
function scriptText(text, kind) {
  const table = kind === 'sup' ? SUP : SUB;
  const body = text.trim();
  if (!body || body.length > 12) return text;
  if ([...body].every((c) => table[c])) return text.replace(body, [...body].map((c) => table[c]).join(''));
  if (/^\p{L}{2,}$/u.test(body) || !/[\p{L}\p{N}]/u.test(body)) return text; // «1st», footnote signs
  return text.replace(body, () => `\\(${kind === 'sup' ? '^' : '_'}{${mathChars(body)}}\\)`);
}

const NARY = { '∑': '\\sum', '∏': '\\prod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint', '⋃': '\\bigcup', '⋂': '\\bigcap', '⋁': '\\bigvee', '⋀': '\\bigwedge' };
const ACCENTS = { '\u0302': '\\hat', '\u0303': '\\tilde', '\u0304': '\\bar', '\u0305': '\\overline', '\u20d7': '\\vec', '\u2192': '\\vec', '\u0307': '\\dot', '\u0308': '\\ddot', '\u030c': '\\check', '\u0306': '\\breve' };
const FUNCTIONS = ['arcsin', 'arccos', 'arctan', 'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'sinh', 'cosh', 'tanh', 'coth', 'log', 'ln', 'lg', 'lim', 'max', 'min', 'sup', 'inf', 'det', 'exp', 'dim', 'ker', 'gcd', 'arg', 'deg'];
const CHARS = { '\\': '\\backslash ', '%': '\\%', '#': '\\#', '&': '\\&', _: '\\_', '{': '\\{', '}': '\\}', $: '\\$', '~': '\\sim ', '^': '\\wedge ', '\u2212': '-', '\u2061': '', '\u2062': '', '\u2063': '', '\u200b': '', '\u00a0': '\\ ', '√': '\\surd ' };

/** Text of a formula as LaTeX: letters out of plain Latin and Greek need \text{}. */
function mathChars(text) {
  return text
    .normalize('NFC')
    // Cambria Math writes italic letters as separate characters: 𝑥 is x
    .replace(/[\u{1D400}-\u{1D7FF}\u210E]/gu, (c) => c.normalize('NFKC'))
    .split(/(\s*[\p{Script=Cyrillic}]+(?:[\s-]+[\p{Script=Cyrillic}]+)*\s*)/u)
    .map((part, i) => (i % 2 ? `\\text{${part}}` : part.replace(/[\\%#&_{}$~^\u2212\u2061-\u2063\u200b\u00a0√]/g, (c) => CHARS[c])))
    .join('');
}

const prop = (node, props, name, fallback) => {
  const p = child(child(node, props), name);
  if (!p) return fallback;
  return p.getAttribute('m:val') ?? '';
};
const isSet = (node, props, name) => {
  const p = child(child(node, props), name);
  return !!p && !['0', 'off', 'false'].includes(p.getAttribute('m:val'));
};
const delimiter = (c, side) => (!c ? `\\${side}.` : `\\${side}${{ '{': '\\{', '}': '\\}', '‖': '\\|', '⟨': '\\langle ', '⟩': '\\rangle ', '⌊': '\\lfloor ', '⌋': '\\rfloor ', '⌈': '\\lceil ', '⌉': '\\rceil ' }[c] || c}`);

function tex(node) {
  return children(node).map(element).join('');
}
const part = (node, name) => tex(child(node, name));
const script = (sign, value) => (value.trim() ? `${sign}{${value}}` : '');

/** What an index belongs to; one character needs no braces. */
const base = (n) => { const e = part(n, 'm:e'); return [...e].length === 1 ? e : `{${e}}`; };

function element(n) {
  switch (n.nodeName) {
    case 'm:r': {
      const text = children(n).filter((c) => c.nodeName === 'm:t' || c.nodeName === 'w:t').map((c) => c.textContent).join('');
      const word = text.trim();
      if (FUNCTIONS.includes(word)) return word === 'lg' ? '\\lg ' : `\\${word} `;
      return isSet(n, 'm:rPr', 'm:nor') && /\p{L}{2,}/u.test(text)
        ? `\\text{${text.replace(/[\\{}$%#&_^~]/g, ' ')}}`
        : mathChars(text);
    }
    case 'm:f': {
      const type = prop(n, 'm:fPr', 'm:type', 'bar');
      const [num, den] = [part(n, 'm:num'), part(n, 'm:den')];
      if (type === 'lin' || type === 'skw') return `{${num}}/{${den}}`;
      return type === 'noBar' ? `{${num} \\atop ${den}}` : `\\frac{${num}}{${den}}`;
    }
    case 'm:sSup': return `${base(n)}^{${part(n, 'm:sup')}}`;
    case 'm:sSub': return `${base(n)}_{${part(n, 'm:sub')}}`;
    case 'm:sSubSup': return `${base(n)}_{${part(n, 'm:sub')}}^{${part(n, 'm:sup')}}`;
    case 'm:sPre': return `{}_{${part(n, 'm:sub')}}^{${part(n, 'm:sup')}}{${part(n, 'm:e')}}`;
    case 'm:rad': {
      const degree = part(n, 'm:deg');
      return `\\sqrt${degree.trim() && !isSet(n, 'm:radPr', 'm:degHide') ? `[${degree}]` : ''}{${part(n, 'm:e')}}`;
    }
    case 'm:nary': {
      const sign = prop(n, 'm:naryPr', 'm:chr', '∫');
      return `${NARY[sign] || sign}${script('_', part(n, 'm:sub'))}${script('^', part(n, 'm:sup'))}{${part(n, 'm:e')}}`;
    }
    case 'm:d': {
      const separator = prop(n, 'm:dPr', 'm:sepChr', '|');
      const inside = children(n, 'm:e').map(tex).join(separator === '|' ? '\\middle|' : separator);
      return `${delimiter(prop(n, 'm:dPr', 'm:begChr', '('), 'left')}${inside}${delimiter(prop(n, 'm:dPr', 'm:endChr', ')'), 'right')}`;
    }
    case 'm:func': return `${part(n, 'm:fName')}{${part(n, 'm:e')}}`;
    case 'm:limLow': return under('_', part(n, 'm:e'), part(n, 'm:lim'));
    case 'm:limUpp': return under('^', part(n, 'm:e'), part(n, 'm:lim'));
    case 'm:m': return `\\begin{matrix}${children(n, 'm:mr').map((r) => children(r, 'm:e').map(tex).join(' & ')).join(' \\\\ ')}\\end{matrix}`;
    case 'm:eqArr': return `\\begin{aligned}${children(n, 'm:e').map((e) => tex(e).replace(/\\&/g, '&')).join(' \\\\ ')}\\end{aligned}`;
    case 'm:acc': return `${ACCENTS[prop(n, 'm:accPr', 'm:chr', '\u0302')] || '\\hat'}{${part(n, 'm:e')}}`;
    case 'm:bar': return `${prop(n, 'm:barPr', 'm:pos', 'bot') === 'top' ? '\\overline' : '\\underline'}{${part(n, 'm:e')}}`;
    case 'm:groupChr': return `${prop(n, 'm:groupChrPr', 'm:pos', 'bot') === 'top' ? '\\overbrace' : '\\underbrace'}{${part(n, 'm:e')}}`;
    case 'm:borderBox': return `\\boxed{${part(n, 'm:e')}}`;
    case 'w:del': case 'w:moveFrom': return '';
    default: return /Pr$/.test(n.nodeName) ? '' : tex(n);
  }
}
const under = (sign, main, limit) =>
  (/^\\(lim|max|min|sup|inf|det|gcd) $/.test(main) ? `${main.trim()}${sign}{${limit}}` : `\\${sign === '_' ? 'under' : 'over'}set{${limit}}{${main}}`);

/** m:oMath → \( LaTeX \), or '' when it is empty. */
function ommlText(node) {
  const latex = tex(node).replace(/\s+/g, ' ').trim();
  return latex ? `\\(${latex}\\)` : '';
}

module.exports = { ommlText, scriptText };
