const pdf = require('pdf-parse');
const { OPS, PDFJS } = require('pdf-parse/lib/pdf.js/v1.10.100/build/pdf.js');
const { colorName } = require('./textMarks');
const { scriptText } = require('./mathText');
const { openPages } = require('./pdfPages');
const { pageEnd } = require('./pictures');

/**
 * Text of a PDF with its formatting (see textMarks.js). A PDF has no «bold» or «highlighted»: bold is
 * another font, highlighting is a coloured rectangle under the text, underline is a thin one. So the
 * drawing commands of a page are replayed here: where every piece of text and every box went.
 *
 * Pictures become placeholders for the AI (pictures.js). A page whose letters don't tell everything
 * (a scan, formulas, a drawing made of lines) is shown to the AI as a whole.
 */

const TIME_BUDGET_MS = 20000; // the rest of a very long file is read as plain text
const LIGATURE = /[\uFB00-\uFB06]/g;
// Fonts and signs of formulas: a fraction or a root is not visible in the order of letters
const MATH_FONT = /cmmi|cmsy|cmex|msam|msbm|math|mt ?extra|euclid|(^|\+)(open)?symbol/i;
const MATH_SIGN = /[\u{1D400}-\u{1D7FF}\u221A-\u221C\u222B-\u2230\u220F\u2211\u239B-\u23B3]/u;
const BULLET = /[\s•·●○■□▪▫◦➢✓✔\-–—*\uE000-\uF8FF]/u;
const MANY_STROKES = 8; // curves and slanted lines: a graph or a scheme, not a table

// Only the text matters: don't unpack pictures and don't look for a browser to add fonts to
PDFJS.maxImageSize = 0;
PDFJS.disableFontFace = true;
PDFJS.verbosity = PDFJS.VERBOSITY_LEVELS.errors;

const multiply = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** Weight and slant from the font file itself, for PDFs whose fonts are named «F1», «CIDFont+F2»… */
function fontFileStyle(data) {
  const b = Buffer.from(data);
  const style = {};
  if (b.length < 12) return style;
  for (let i = 0; i < b.readUInt16BE(4) && 28 + i * 16 <= b.length; i++) {
    const tag = b.toString('latin1', 12 + i * 16, 16 + i * 16);
    const at = b.readUInt32BE(20 + i * 16);
    if (tag === 'head' && at + 46 <= b.length) {
      style.bold = style.bold || (b.readUInt16BE(at + 44) & 1) === 1;
      style.italic = (b.readUInt16BE(at + 44) & 2) === 2;
    } else if (tag === 'OS/2' && at + 6 <= b.length) {
      const weight = b.readUInt16BE(at + 4);
      style.bold = style.bold || (weight >= 600 && weight <= 1000);
    }
  }
  return style;
}

function fontStyle(font) {
  const name = String(font?.name || '');
  const style = {
    bold: /bold|black|heavy|demi|[-,]bd\b/i.test(name),
    italic: /italic|oblique|[-,]it\b/i.test(name),
  };
  style.math = MATH_FONT.test(name);
  if (!style.bold && !style.italic && font?.data) {
    try { return { ...style, ...fontFileStyle(font.data) }; } catch { /* the name is enough */ }
  }
  return style;
}

function getFont(page, id) {
  if (page.commonObjs.isResolved(id)) return page.commonObjs.get(id);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 1000);
    page.commonObjs.get(id, (font) => { clearTimeout(timer); resolve(font); });
  });
}

/** Bounding boxes of the pieces of a path, in page coordinates. */
function pathBoxes([ops, args], ctm, onStroke) {
  const boxes = [];
  let box = null;
  const point = (x, y) => {
    const px = ctm[0] * x + ctm[2] * y + ctm[4];
    const py = ctm[1] * x + ctm[3] * y + ctm[5];
    if (!box) boxes.push(box = { x1: px, y1: py, x2: px, y2: py });
    box.x1 = Math.min(box.x1, px); box.x2 = Math.max(box.x2, px);
    box.y1 = Math.min(box.y1, py); box.y2 = Math.max(box.y2, py);
  };
  let i = 0;
  for (const op of ops) {
    if (op === OPS.rectangle) {
      const [x, y, w, h] = args.slice(i, i + 4);
      i += 4;
      box = null;
      point(x, y); point(x + w, y + h); point(x, y + h); point(x + w, y);
      box = null;
    } else if (op !== OPS.closePath) {
      const n = op === OPS.curveTo ? 6 : op === OPS.curveTo2 || op === OPS.curveTo3 ? 4 : 2;
      if (op === OPS.moveTo) box = null;
      if (n > 2) onStroke();
      else if (op === OPS.lineTo && i >= 2 && Math.abs(args[i] - args[i - 2]) > 3 && Math.abs(args[i + 1] - args[i - 1]) > 3) onStroke();
      for (let k = 0; k < n; k += 2) point(args[i + k], args[i + k + 1]);
      i += n;
    }
  }
  return boxes;
}

/** Replays a page: glyphs with their place and style, and drawn boxes. */
async function replay(page) {
  const { fnArray, argsArray } = await page.getOperatorList();
  const glyphs = [];
  const boxes = [];
  const fonts = new Map();
  const start = {
    ctm: [1, 0, 0, 1, 0, 0], font: null, size: 1, fill: [0, 0, 0], stroke: [0, 0, 0], lineWidth: 1,
    charSpacing: 0, wordSpacing: 0, hScale: 1, leading: 0, rise: 0, mode: 0,
  };
  let s = { ...start };
  const stack = [];
  let tm = [1, 0, 0, 1, 0, 0];
  let line = tm;
  let path = [];
  let inAnnotations = false;
  let strokes = 0;
  let math = false;
  const move = (x, y) => { line = multiply(line, [1, 0, 0, 1, x, y]); tm = line; };
  const useFont = async (id, size) => {
    if (!fonts.has(id)) {
      const font = await getFont(page, id);
      fonts.set(id, { matrix: font?.fontMatrix || [0.001, 0, 0, 0.001, 0, 0], ...fontStyle(font) });
    }
    s.font = fonts.get(id);
    s.size = size;
  };
  const paint = (fill, stroke) => {
    for (const b of path) {
      if (fill) boxes.push({ ...b, color: colorName(...s.fill, true), at: glyphs.length });
      else if (stroke && (b.y2 - b.y1 < 1 || b.x2 - b.x1 < 1)) {
        const half = (s.lineWidth * Math.hypot(s.ctm[2], s.ctm[3])) / 2;
        boxes.push({ ...b, y1: b.y1 - half, y2: b.y2 + half, color: null, at: glyphs.length });
      }
    }
    path = [];
  };
  const show = (items) => {
    for (const g of items) {
      const scale = s.size * s.font.matrix[0];
      if (typeof g === 'number') {
        tm = multiply(tm, [1, 0, 0, 1, (-g * s.size * s.hScale) / 1000, 0]);
        continue;
      }
      if (!g) continue;
      const width = (g.width * scale + s.charSpacing + (g.isSpace ? s.wordSpacing : 0)) * s.hScale;
      const m = multiply(s.ctm, tm);
      const length = Math.hypot(m[0], m[1]) || 1;
      if (g.unicode && !inAnnotations) {
        math = math || MATH_SIGN.test(g.unicode) || (s.font.math && !BULLET.test(g.unicode));
        glyphs.push({
          text: g.unicode.replace(LIGATURE, (c) => c.normalize('NFKC')).replace(/[\u0000-\u001f]/g, ' '),
          x: m[4] + m[2] * s.rise, y: m[5] + m[3] * s.rise,
          dx: m[0] / length, dy: m[1] / length,
          width: width * length,
          size: Math.abs(s.size) * Math.hypot(m[2], m[3]),
          bold: s.font.bold || s.mode === 2,
          italic: s.font.italic || Math.abs(m[2] / (m[3] || 1)) > 0.15 && Math.abs(m[1]) < 0.01,
          color: s.fill,
        });
      }
      tm = multiply(tm, [1, 0, 0, 1, width, 0]);
    }
  };

  for (let i = 0; i < fnArray.length; i++) {
    const a = argsArray[i] || [];
    switch (fnArray[i]) {
      case OPS.save: stack.push({ ...s }); break;
      case OPS.restore: s = stack.pop() || s; break;
      case OPS.paintFormXObjectBegin:
        stack.push({ ...s });
        if (Array.isArray(a[0]) && a[0].length === 6) s.ctm = multiply(s.ctm, a[0]);
        break;
      case OPS.paintFormXObjectEnd: s = stack.pop() || s; break;
      case OPS.beginAnnotations: inAnnotations = true; break;
      case OPS.endAnnotations: inAnnotations = false; break;
      case OPS.beginAnnotation:
        stack.push(s);
        s = { ...start, font: s.font, ctm: multiply(a[1], a[2]) };
        break;
      case OPS.endAnnotation: s = stack.pop() || s; break;
      case OPS.transform: s.ctm = multiply(s.ctm, a); break;
      case OPS.setLineWidth: s.lineWidth = a[0]; break;
      case OPS.setFillRGBColor: s.fill = [a[0], a[1], a[2]]; break;
      case OPS.setStrokeRGBColor: s.stroke = [a[0], a[1], a[2]]; break;
      case OPS.constructPath: path.push(...pathBoxes(a, s.ctm, () => { strokes++; })); break;
      case OPS.fill: case OPS.eoFill: case OPS.fillStroke: case OPS.eoFillStroke:
      case OPS.closeFillStroke: case OPS.closeEOFillStroke: paint(true, true); break;
      case OPS.stroke: case OPS.closeStroke: paint(false, true); break;
      case OPS.endPath: path = []; break;
      case OPS.beginText: tm = [1, 0, 0, 1, 0, 0]; line = tm; break;
      case OPS.setCharSpacing: s.charSpacing = a[0]; break;
      case OPS.setWordSpacing: s.wordSpacing = a[0]; break;
      case OPS.setHScale: s.hScale = a[0] / 100; break;
      case OPS.setLeading: s.leading = -a[0]; break;
      case OPS.setTextRise: s.rise = a[0]; break;
      case OPS.setTextRenderingMode: s.mode = a[0]; break;
      case OPS.setFont: await useFont(a[0], a[1]); break;
      case OPS.setGState:
        for (const [key, value] of a[0] || []) {
          if (key === 'Font') await useFont(value[0], value[1]);
          else if (key === 'LW') s.lineWidth = value;
        }
        break;
      case OPS.moveText: move(a[0], a[1]); break;
      case OPS.setLeadingMoveText: s.leading = a[1]; move(a[0], a[1]); break;
      case OPS.setTextMatrix: line = [...a]; tm = line; break;
      case OPS.nextLine: move(0, s.leading); break;
      case OPS.showText: if (s.font) show(a[0]); break;
      default:
    }
  }
  return { glyphs, boxes, math, drawing: strokes >= MANY_STROKES };
}

/** Highlights and underlines added in a PDF viewer. */
async function annotationBoxes(page, end) {
  const boxes = [];
  for (const a of await page.getAnnotations().catch(() => [])) {
    if (!['Highlight', 'Underline', 'Squiggly', 'Square', 'Circle'].includes(a.subtype)) continue;
    const [x1, y1, x2, y2] = a.rect;
    const line = a.subtype === 'Underline' || a.subtype === 'Squiggly';
    boxes.push({ x1, y1, x2, y2, at: end, line, color: line ? null : (a.color && colorName(...a.color, true)) || 'yellow' });
  }
  return boxes;
}

const RTL = /[\u0590-\u08FF]/;
const along = (from, to) => (to.x - from.x) * from.dx + (to.y - from.y) * from.dy;

/** Glyphs → lines. A new line is a shift across the direction of the text. */
function splitLines(glyphs) {
  const lines = [];
  let prev = null;
  for (const g of glyphs) {
    const across = prev && Math.abs((g.y - prev.y) * prev.dx - (g.x - prev.x) * prev.dy);
    const fresh = !prev || across > (Math.max(g.size, prev.size) || 1) * 0.45 || prev.dx * g.dx + prev.dy * g.dy < 0.9;
    if (fresh) lines.push([]);
    lines[lines.length - 1].push(g);
    prev = g;
  }
  return lines.map(orderLine);
}

/** Some programs draw a line font by font, not left to right, and make spaces by moving the pen. */
function orderLine(line) {
  const sorted = line.some((g) => RTL.test(g.text))
    ? line
    : line.map((g) => ({ g, at: along(line[0], g) })).sort((a, b) => a.at - b.at).map(({ g }) => g);
  const out = [];
  let prev = null;
  for (const g of sorted) {
    if (prev) {
      const size = Math.max(g.size, prev.size) || 1;
      // The same letter drawn twice with a tiny shift is a way to make it bold
      if (g.text === prev.text && Math.abs(along(prev, g)) < size * 0.08) { prev.bold = true; continue; }
      const gap = along(prev, g) - prev.width;
      if ((gap > size * 0.18 || gap < -size) && !/\s$/.test(prev.text) && !/^\s/.test(g.text)) {
        out.push({ ...prev, x: prev.x + prev.width * prev.dx, width: 0, text: gap > size * 2 ? '\t' : ' ' });
      }
    }
    out.push(g);
    prev = g;
  }
  return out;
}

/** Raised and lowered small letters of a line: 10 and a small 3 above are 10³, not 103. */
function markScripts(line) {
  const sizes = line.map((g) => g.size).sort((a, b) => a - b);
  const size = sizes[sizes.length >> 1]; // the usual one: brackets of formulas can be huge
  let base = null;
  for (const g of line) {
    if (g.size > size * 0.8) { base = g; continue; }
    if (!base || !g.text.trim() || g.dx < 0.99) continue;
    const up = (g.y - base.y) / base.size;
    if (up > 0.15) g.script = 'sup';
    else if (up < -0.05) g.script = 'sub';
  }
  const out = [];
  for (const g of line) {
    const last = out[out.length - 1];
    if (g.script && last?.script === g.script) { last.text += g.text; last.width = along(last, g) + g.width; } else out.push(g);
  }
  out.forEach((g) => { if (g.script) g.text = scriptText(g.text, g.script); });
  return out;
}

/** Puts pictures between the lines or, when a picture is as high as a line, between its letters. */
function placePictures(lines, images) {
  for (const image of images) {
    const height = image.y2 - image.y1;
    const middle = (image.y1 + image.y2) / 2;
    const glyph = (near) => ({
      text: image.text, picture: true, x: image.x1, y: near?.y ?? image.y1, dx: 1, dy: 0, width: image.x2 - image.x1,
      size: near?.size || height, order: near?.order ?? 0, color: near?.color || [0, 0, 0], bold: !!near?.bold, italic: false,
    });
    const isNear = (line) => {
      const g = line[0];
      const last = line[line.length - 1];
      const center = g.y + g.size * 0.3;
      return g.dx > 0.99 && height < g.size * 4 && Math.abs(center - middle) < Math.max(height / 2, g.size * 0.6) &&
        image.x1 < last.x + last.width + g.size * 4 && image.x2 > g.x - g.size * 4;
    };
    const distance = (line) => Math.abs(line[0].y + line[0].size * 0.3 - middle);
    const near = lines.filter(isNear).sort((a, b) => distance(a) - distance(b))[0];
    if (near) {
      const at = near.findIndex((g) => g.x + g.width / 2 > image.x1);
      near.splice(at === -1 ? near.length : at, 0, glyph(near[Math.max(0, at === -1 ? near.length - 1 : at - 1)]));
      continue;
    }
    // Below everything that is above it; text of other columns does not count
    let at = lines.findIndex((line) => line[0].y < middle && line[0].x < image.x2 + 5);
    if (at === -1) at = lines.length;
    lines.splice(at, 0, [glyph(null)]);
  }
}

function pageSpans({ glyphs, boxes }, images = []) {
  glyphs.forEach((g, i) => { g.order = i; });
  const fills = boxes.filter((b) => b.y2 - b.y1 > 3 && b.x2 - b.x1 > 1 && !b.line);
  const lines = boxes.filter((b) => b.line || (b.y2 - b.y1 <= 3 && b.x2 - b.x1 > 2));
  const spans = [];
  const pageLines = splitLines(glyphs).map(markScripts);
  placePictures(pageLines, images);
  for (const line of pageLines) {
    const left = Math.min(...line.map((g) => g.x));
    const right = Math.max(...line.map((g) => g.x + g.width));
    for (const g of line) {
      const cx = g.x + (g.width * g.dx) / 2 - g.size * 0.3 * g.dy;
      const cy = g.y + (g.width * g.dy) / 2 + g.size * 0.3 * g.dx;
      // The last box drawn under the text is the one seen behind it
      let bg = null;
      for (const b of fills) {
        if ((b.at <= g.order || b.at === glyphs.length) && cx > b.x1 && cx < b.x2 && cy > b.y1 && cy < b.y2) bg = b.color;
      }
      let underline = false;
      let strike = false;
      if (g.dx > 0.99) {
        for (const b of lines) {
          if (cx < b.x1 || cx > b.x2) continue;
          if (b.line) { underline = underline || (cy > b.y1 && cy < b.y2); continue; }
          // Borders of tables are wider than the text above them
          if (b.x1 < left - g.size || b.x2 > right + g.size) continue;
          const y = ((b.y1 + b.y2) / 2 - g.y) / (g.size || 1);
          if (y > -0.25 && y < 0.03) underline = true;
          else if (y > 0.15 && y < 0.45) strike = true;
        }
      }
      const style = { bold: g.bold, italic: g.italic, underline, strike, color: colorName(...g.color), bg };
      const last = spans[spans.length - 1];
      const same = last && Object.keys(style).every((k) => last.style[k] === style[k]);
      if (same) last.text += g.text;
      else spans.push({ text: g.text, style });
    }
    spans.push({ text: '\n', style: {} });
  }
  return spans;
}

/** What pdf-parse does itself. */
async function plainPage(page) {
  const { items } = await page.getTextContent();
  let text = '';
  let y;
  for (const item of items) {
    text += (y === undefined || y === item.transform[5] ? '' : '\n') + item.str;
    y = item.transform[5];
  }
  return text;
}

/**
 * Returns { numpages, spans }. pictures: PictureList (pictures.js) that gets the pictures of the
 * file and the pages to be shown to the AI.
 */
async function readPdf(buffer, pictures = null) {
  const spans = [];
  const deadline = Date.now() + TIME_BUDGET_MS;
  let pages = null;
  if (pictures) {
    try {
      pages = await openPages(buffer);
      pictures.onClose.push(() => pages.close());
    } catch (err) {
      console.warn('[pdfText] pictures will not be read:', err.message);
    }
  }
  const showPage = (index, own, places = []) => spans.push(
    { text: pictures.addPage(() => pages.render(index), places), style: null }, ...own, { text: `${pageEnd}\n\n`, style: null }
  );

  const readPages = () => pdf(buffer, {
    version: 'v1.10.100',
    async pagerender(page) {
      const plain = await plainPage(page);
      let rich = [];
      let look = { objects: 0, images: [], cover: 0 };
      try { if (pages) look = pages.layout(page.pageIndex); } catch (err) { console.warn('[pdfText] no layout of a page:', err.message); }
      const letters = plain.replace(/\s/g, '').length;
      // Little text on a page with something drawn on it, or a scan with text recognized by a program
      let whole = (letters < 20 && look.objects > 0 && (look.images.length > 0 || look.objects > 3)) || look.cover > 0.6;
      if (plain.trim() && Date.now() < deadline) {
        try {
          const drawn = await replay(page);
          drawn.boxes.push(...await annotationBoxes(page, drawn.glyphs.length));
          // A page that lost letters on the way is read as plain text
          const size = (text) => text.replace(/\s/g, '').length;
          if (size(drawn.glyphs.map((g) => g.text).join('')) >= size(plain) * 0.95) {
            whole = whole || (!!pages && (drawn.math || drawn.drawing));
            const images = whole ? [] : look.images.map((box) => ({ ...box, text: pictures.add(() => pages.render(page.pageIndex, box)) }));
            rich = pageSpans(drawn, images);
          }
        } catch (err) {
          console.warn('[pdfText] page without formatting:', err.message);
        }
      }
      if (!rich.length && !whole && look.images.length) whole = true; // there is no place for the pictures
      const own = rich.length ? rich : [{ text: plain, style: {} }];
      if (whole) showPage(page.pageIndex, own, look.places);
      else spans.push(...own, { text: '\n\n', style: {} });
      page.cleanup();
      return '';
    },
  });

  let numpages;
  try {
    ({ numpages } = await readPages());
  } catch (err) {
    // A damaged file that Chrome's engine still opens
    if (!pages) throw err;
    console.warn('[pdfText] only the looks of the pages are left:', err.message);
    spans.length = 0;
    pictures.items.length = 0;
    numpages = pages.count;
    for (let i = 0; i < numpages; i++) showPage(i, []);
  }
  return { numpages, spans };
}

module.exports = { readPdf };
