const JSZip = require('jszip');
const { DOMParser } = require('@xmldom/xmldom');
const { hexColor } = require('./textMarks');
const { ommlText, scriptText } = require('./mathText');

/**
 * Text of a .docx with its formatting (see textMarks.js): direct, from styles and from shaded cells.
 * Formulas become LaTeX (mathText.js), pictures become placeholders for the AI (pictures.js).
 */

const children = (node, name) => {
  const out = [];
  for (let c = node?.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && (!name || c.nodeName === name)) out.push(c);
  return out;
};
const child = (node, name) => children(node, name)[0] || null;
const val = (node, attr = 'w:val') => node?.getAttribute(attr) || '';
const isOn = (node) => !['0', 'false', 'off', 'none'].includes(val(node));

/** Word's highlight names: yellow, darkGreen, lightGray… */
function highlightName(name) {
  const base = name.replace(/^(dark|light)/, '').toLowerCase();
  return !base || base === 'none' || base === 'white' ? null : base === 'magenta' ? 'pink' : base;
}

const shading = (props) => {
  const shd = child(props, 'w:shd');
  return shd ? hexColor(val(shd, 'w:fill'), true) : undefined;
};

/** Only what the properties set themselves; the rest is inherited. */
function runStyle(rPr) {
  const style = {};
  for (const p of children(rPr)) {
    if (p.nodeName === 'w:b') style.bold = isOn(p);
    else if (p.nodeName === 'w:i') style.italic = isOn(p);
    else if (p.nodeName === 'w:u') style.underline = isOn(p);
    else if (p.nodeName === 'w:strike' || p.nodeName === 'w:dstrike') style.strike = isOn(p);
    else if (p.nodeName === 'w:color') style.color = hexColor(val(p), false);
    else if (p.nodeName === 'w:shd') style.bg = style.bg || hexColor(val(p, 'w:fill'), true);
    else if (p.nodeName === 'w:vertAlign') style.script = { superscript: 'sup', subscript: 'sub' }[val(p)] || null;
    else if (p.nodeName === 'w:highlight') style.bg = highlightName(val(p));
  }
  return style;
}

function readStyles(xml) {
  const byId = new Map();
  if (!xml) return { base: {}, resolve: () => ({}) };
  const root = xml.documentElement;
  let defaultParagraph = null;
  for (const s of children(root, 'w:style')) {
    byId.set(val(s, 'w:styleId'), s);
    if (val(s, 'w:type') === 'paragraph' && val(s, 'w:default') === '1') defaultParagraph = val(s, 'w:styleId');
  }
  const cache = new Map();
  const resolve = (id, depth = 0) => {
    const s = byId.get(id);
    if (!s || depth > 20) return {};
    if (!cache.has(id)) {
      const parent = resolve(val(child(s, 'w:basedOn')), depth + 1);
      const bg = shading(child(s, 'w:pPr'));
      cache.set(id, { ...parent, ...(bg !== undefined ? { bg } : {}), ...runStyle(child(s, 'w:rPr')) });
    }
    return cache.get(id);
  };
  const defaults = child(child(child(root, 'w:docDefaults'), 'w:rPrDefault'), 'w:rPr');
  return { base: runStyle(defaults), defaultParagraph, resolve };
}

// Check marks and boxes typed with symbol fonts (Wingdings, Wingdings 2) have no text of their own
const SYMBOLS = {
  FC: '✓', FE: '☑', FD: '☒', FB: '✗', A8: '☐', '6F': '☐', 50: '✓', 52: '☑', 53: '☒', 54: '☒', '4F': '✗', A3: '☐',
};
function symbolText(node) {
  const font = val(node, 'w:font');
  const code = val(node, 'w:char').slice(-2).toUpperCase();
  return /wingdings/i.test(font) ? SYMBOLS[code] || '•' : String.fromCharCode(parseInt(val(node, 'w:char'), 16) || 0x2022);
}

/** «rId5» → name of the picture file inside the .docx. */
function readRelations(xml) {
  const targets = new Map();
  for (const r of children(xml?.documentElement)) {
    if (val(r, 'TargetMode') === 'External' || !/\/image$/.test(val(r, 'Type'))) continue;
    targets.set(val(r, 'Id'), val(r, 'Target').startsWith('/') ? val(r, 'Target').slice(1) : `word/${val(r, 'Target')}`);
  }
  return targets;
}

/** Returns spans [{ text, style }]. pictures: PictureList (pictures.js) for the pictures of the file. */
async function readDocx(buffer, pictures = null) {
  const zip = await JSZip.loadAsync(buffer);
  const parse = async (name) => {
    const file = zip.file(name);
    return file ? new DOMParser({ onError() {}, errorHandler: () => {} }).parseFromString(await file.async('string'), 'text/xml') : null;
  };
  const main = await parse('word/document.xml');
  const body = child(main?.documentElement, 'w:body');
  if (!body) throw new Error('word/document.xml not found');
  const styles = readStyles(await parse('word/styles.xml'));
  const spans = [];
  const add = (text, style) => { if (text) spans.push({ text, style }); };
  let images = new Map();
  const picture = (id, style) => {
    const file = zip.file(images.get(id) || '');
    if (file && pictures) add(pictures.add(() => file.async('nodebuffer'), file.name), style);
  };

  const inline = (node, paragraph, style, boxes) => {
    for (const c of children(node)) {
      switch (c.nodeName) {
        case 'w:r': {
          const rPr = child(c, 'w:rPr');
          inline(c, paragraph, { ...paragraph, ...styles.resolve(val(child(rPr, 'w:rStyle'))), ...runStyle(rPr) }, boxes);
          break;
        }
        case 'w:t': add(style.script ? scriptText(c.textContent, style.script) : c.textContent, style); break;
        case 'm:oMath': add(ommlText(c), style); break;
        // A picture; old formulas (Equation Editor, MathType) also keep a picture of themselves
        case 'a:blip': picture(val(c, 'r:embed'), style); break;
        case 'v:imagedata': picture(val(c, 'r:id'), style); break;
        case 'w:tab': add('\t', style); break;
        case 'w:br': case 'w:cr': add('\n', style); break;
        case 'w:noBreakHyphen': add('-', style); break;
        case 'w:sym': add(symbolText(c), style); break;
        case 'w:txbxContent': boxes.push(c); break;
        // Deleted text, properties and the copy of a picture for old Word versions
        case 'w:del': case 'w:moveFrom': case 'mc:Fallback': case 'w:rPr': case 'w:pPr': case 'w:instrText': break;
        default: inline(c, paragraph, style, boxes);
      }
    }
  };

  const blocks = (node, cell) => {
    for (const c of children(node)) {
      if (c.nodeName === 'w:p') {
        const pPr = child(c, 'w:pPr');
        const bg = shading(pPr);
        const paragraph = {
          ...styles.base, ...cell,
          ...styles.resolve(val(child(pPr, 'w:pStyle')) || styles.defaultParagraph),
          ...(bg !== undefined ? { bg } : {}),
        };
        const boxes = [];
        inline(c, paragraph, paragraph, boxes);
        add('\n', {});
        boxes.forEach((b) => blocks(b, cell));
      } else if (c.nodeName === 'w:tc') {
        const bg = shading(child(c, 'w:tcPr'));
        blocks(c, bg !== undefined ? { ...cell, bg } : cell);
      } else if (!['w:del', 'w:moveFrom', 'w:sectPr', 'w:tblPr', 'w:tcPr', 'w:trPr'].includes(c.nodeName)) {
        blocks(c, cell);
      }
    }
  };
  images = readRelations(await parse('word/_rels/document.xml.rels'));
  blocks(body, {});
  // Answers are sometimes listed in footnotes
  for (const name of ['footnotes', 'endnotes']) {
    const notes = await parse(`word/${name}.xml`);
    images = readRelations(await parse(`word/_rels/${name}.xml.rels`));
    for (const note of children(notes?.documentElement)) if (!val(note, 'w:type')) blocks(note, {});
  }
  return spans;
}

module.exports = { readDocx };
