const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { symbolFonts } = require('./symbolFonts');

/**
 * Pictures of a file on their way to the AI. The readers (docxText, docText, pdfText) leave
 * placeholders in the text, readPictures() replaces them with what the AI saw there:
 *   a picture   ﷐5﷑                 a screenshot, a photo, a drawing or an old formula
 *   a page      ﷒5﷑its text﷓        a PDF page that plain text can't show: a scan, formulas.
 *                                   Its text stays if the AI can't read the page.
 * A map, scheme or graph also stays a picture: its description gets the id of the saved picture
 * (pictureStore.js), and people see a button instead of it.
 * The delimiters are Unicode noncharacters, real documents never have them.
 */

const PICTURE = /\uFDD0(\d+)\uFDD1/g;
const PAGE = /\uFDD2(\d+)\uFDD1([^\uFDD3]*)\uFDD3/g;
const letters = (s) => s.replace(/⟦[^⟦⟧\n]*⟧/g, '').replace(/[^\p{L}\p{N}]/gu, '').length;

const MAX_PICTURES = 200; // different ones in one file; the same picture is read once
const SMALL_PER_REQUEST = 8;
const CONCURRENCY = 4;
const MAX_SIDE = 1800;
const MAX_PIXELS = 60e6; // a bigger picture would take too much memory

/** Pictures of one file. load() gives a Buffer (any format Word knows) or { width, height, data } in RGBA. */
class PictureList {
  constructor() {
    this.items = [];
    this.onClose = [];
  }

  add(load, name = '') {
    this.items.push({ load, name, page: false });
    return `\uFDD0${this.items.length - 1}\uFDD1`;
  }

  /** Start of a page; close it with pageEnd. places: where its pictures are, as shares of the page. */
  addPage(load, places = []) {
    this.items.push({ load, name: '', page: true, places });
    return `\uFDD2${this.items.length - 1}\uFDD1`;
  }

  close() {
    this.onClose.forEach((f) => f());
    this.onClose = [];
  }
}
const pageEnd = '\uFDD3';

/** The text without the pictures: only what the file itself says. */
const withoutPictures = (text) => text.replace(PICTURE, '').replace(PAGE, '$2');

// ── Any picture → PNG or JPEG the AI accepts ─────────────

let canvas = null;
function getCanvas() {
  if (!canvas) {
    canvas = require('@napi-rs/canvas');
    // The server may have no fonts at all, and Windows drawings hold text, not pixels
    const dir = path.join(path.dirname(require.resolve('dejavu-fonts-ttf/package.json')), 'ttf');
    for (const [file, names] of [
      ['DejaVuSans.ttf', ['Arial', 'Calibri', 'Tahoma', 'Verdana', 'Segoe UI', 'sans-serif']],
      ['DejaVuSerif.ttf', ['Times New Roman', 'Times', 'Cambria', 'Cambria Math', 'Euclid', 'serif']],
    ]) {
      for (const name of names) if (!canvas.GlobalFonts.has(name)) canvas.GlobalFonts.registerFromPath(path.join(dir, file), name);
    }
    for (const [name, font] of symbolFonts(fs.readFileSync(path.join(dir, 'DejaVuSans.ttf')))) canvas.GlobalFonts.register(font, name);
  }
  return canvas;
}

const isMetafile = (b) =>
  b.length > 44 && (b.readUInt32LE(0) === 0x9ac6cdd7 || // WMF with a header
    (b.readUInt32LE(0) === 1 && b.toString('latin1', 40, 44) === ' EMF') ||
    (b.readUInt16LE(0) <= 2 && b.readUInt16LE(0) > 0 && b.readUInt16LE(2) === 9)); // bare WMF

/** Returns { url, width, height, hash } or null when there is nothing to look at. */
async function prepare(source) {
  const { createCanvas, loadImage, ImageData } = getCanvas();
  let image;
  if (Buffer.isBuffer(source)) {
    let bytes = source;
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = zlib.gunzipSync(bytes, { maxOutputLength: 100e6 }); // .emz, .wmz
    if (isMetafile(bytes)) {
      const { convertMetafile } = await import('emf-converter');
      const drawn = await convertMetafile(new Uint8Array(bytes), { dpiScale: 3, maxWidth: MAX_SIDE, maxHeight: MAX_SIDE });
      if (!drawn) throw new Error('metafile was not drawn');
      bytes = Buffer.from(drawn.data);
    }
    image = await loadImage(bytes);
  } else {
    image = createCanvas(source.width, source.height);
    image.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(source.data), source.width, source.height), 0, 0);
  }
  const { width, height } = image;
  if (width < 4 || height < 4) return null; // a line or a dot
  if (width * height > MAX_PIXELS) throw new Error('the picture is too big');
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const out = createCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#fff'; // transparent pictures are drawn for white paper
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(image, 0, 0, out.width, out.height);
  const big = out.width * out.height > 500e3;
  const data = big ? await out.encode('jpeg', 88) : await out.encode('png');
  return {
    data,
    url: `data:image/${big ? 'jpeg' : 'png'};base64,${data.toString('base64')}`,
    small: out.width * out.height < 400e3,
    hash: crypto.createHash('sha1').update(data).digest('hex'),
  };
}

// ── Pictures that belong to questions ────────────────────

// [Рисунок: description @ left, top, right, bottom], the place is in percent of the picture
const FIGURE = /\[Рисунок:\s*([^\]@]*?)\s*(?:@\s*([\d.]+)[\s,;%]+([\d.]+)[\s,;%]+([\d.]+)[\s,;%]+([\d.]+)\s*%?\s*)?\]/g;
const FIGURE_SIDE = 1200;
const PAD = 0.02;

const area = (b) => Math.max(0, b.x2 - b.x1) * Math.max(0, b.y2 - b.y1);
const common = (a, b) => area({ x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), x2: Math.min(a.x2, b.x2), y2: Math.min(a.y2, b.y2) });

/** The AI points at a figure roughly; a picture of the PDF in the same place has exact borders. */
function figurePlace(numbers, places, only) {
  // A scan is one picture as big as the page, it says nothing about the figure
  const exact = places.filter((p) => area(p) < 0.6);
  if (numbers.some((n) => n === undefined)) return only && exact.length === 1 ? exact[0] : null;
  const [x1, y1, x2, y2] = numbers.map((n) => Math.min(100, Number(n)) / 100);
  const box = { x1, y1, x2, y2 };
  if (!(area(box) > 0.0005)) return null;
  const same = exact.find((p) => common(p, box) > 0.5 * Math.min(area(p), area(box)) && area(p) > area(box) * 0.4);
  if (same) return same;
  return { x1: Math.max(0, x1 - PAD), y1: Math.max(0, y1 - PAD), x2: Math.min(1, x2 + PAD), y2: Math.min(1, y2 + PAD) };
}

/** Saves the figures the AI named in its text and puts their ids into the descriptions. */
async function keepFigures(text, { data, page, places }, save) {
  const figures = [...text.matchAll(FIGURE)];
  if (!figures.length) return text;
  const { createCanvas, loadImage } = getCanvas();
  const image = await loadImage(data);
  let out = '';
  let end = 0;
  for (const m of figures) {
    const about = m[1].replace(/\s+/g, ' ');
    let place = figurePlace(m.slice(2, 6), places, figures.length === 1);
    // A picture from the text is the figure itself. On a page, a figure without a place stays a
    // description: the whole page would show other questions and their answers.
    if (!place && !page && figures.length === 1) place = { x1: 0, y1: 0, x2: 1, y2: 1 };
    let id = null;
    if (place) {
      const [x, y] = [place.x1 * image.width, place.y1 * image.height];
      const [w, h] = [(place.x2 - place.x1) * image.width, (place.y2 - place.y1) * image.height];
      const scale = Math.min(1, FIGURE_SIDE / Math.max(w, h));
      if (w >= 10 && h >= 10) {
        const crop = createCanvas(Math.round(w * scale), Math.round(h * scale));
        crop.getContext('2d').drawImage(image, x, y, w, h, 0, 0, crop.width, crop.height);
        id = save(await crop.encode('webp', 80), 'image/webp');
      }
    }
    out += `${text.slice(end, m.index)}[Рисунок${id ? ` ${id}` : ''}: ${about}]`;
    end = m.index + m[0].length;
  }
  return out + text.slice(end);
}

// ── Reading ──────────────────────────────────────────────

/**
 * Text of a file with every picture replaced by its text.
 * file: { text, pictures }, transcribe(kind, images, pageText) → [text], see aiService;
 * save(data, mime) → id keeps a figure, see pictureStore.
 * onProgress(done, total). Never throws because of a picture.
 * Returns { text, read, failed, skipped }: how many different pictures were read or not.
 */
async function readPictures({ text, pictures }, { transcribe, save }, onProgress = () => {}) {
  if (!pictures) return { text, read: 0, failed: 0, skipped: 0 };
  const { items } = pictures;
  const pageTexts = new Map([...text.matchAll(PAGE)].map((m) => [Number(m[1]), m[2]]));
  const results = new Map(); // index of the item → text
  const byHash = new Map(); // small pictures that repeat: a logo, the same formula
  const limit = Math.min(items.length, MAX_PICTURES * 5);
  let started = 0;
  let read = 0;
  let failed = 0;
  let skipped = items.length - limit;
  let done = 0;
  let next = 0;
  let batch = [];

  const send = async (group, isPage) => {
    try {
      const texts = await transcribe(isPage ? 'page' : 'picture', group.map((g) => g.url), isPage ? pageTexts.get(group[0].index) || '' : '');
      for (const [i, g] of group.entries()) {
        if (texts[i] == null) { failed++; continue; }
        let seen = texts[i];
        try {
          seen = await keepFigures(seen, g, save);
        } catch (err) {
          console.warn('[pictures] a figure was not saved:', err.message);
          seen = seen.replace(FIGURE, '[Рисунок: $1]');
        }
        read++;
        g.indexes.forEach((index) => results.set(index, seen));
      }
    } catch (err) {
      console.error('[pictures] the AI could not read:', err.message);
      failed += group.length;
    }
    group.forEach((g) => { g.data = null; g.url = null; }); // free memory
    done += group.reduce((n, g) => n + g.indexes.length, 0);
    onProgress(Math.min(done, limit), limit);
  };

  const worker = async () => {
    while (next < limit) {
      const index = next++;
      const item = items[index];
      let shown = null;
      try {
        // Drawing a page blocks the server for a moment: let other requests through in between
        await new Promise((resolve) => setImmediate(resolve));
        const source = await item.load();
        shown = source && await prepare(source);
      } catch (err) {
        console.warn(`[pictures] could not open ${item.name || 'a picture'}:`, err.message);
        failed++;
        done++;
        continue;
      }
      if (!shown) { done++; continue; }
      const same = !item.page && byHash.get(shown.hash);
      if (same) { same.indexes.push(index); done++; continue; }
      if (started >= MAX_PICTURES) { skipped++; done++; continue; }
      started++;
      const entry = { index, indexes: [index], url: shown.url, data: shown.data, page: item.page, places: item.places || [] };
      if (item.page) { await send([entry], true); continue; }
      byHash.set(shown.hash, entry);
      if (!shown.small) { await send([entry], false); continue; }
      batch.push(entry);
      if (batch.length >= SMALL_PER_REQUEST) {
        const full = batch;
        batch = [];
        await send(full, false);
      }
    }
  };
  onProgress(0, limit);
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (batch.length) await send(batch, false);
  // A repeat found after its original had been sent
  for (const { indexes } of byHash.values()) {
    const found = indexes.find((i) => results.has(i));
    if (found !== undefined) indexes.forEach((i) => results.set(i, results.get(found)));
  }

  const clean = (s) => s.replace(/[\uFDD0-\uFDD3]/g, '').trim();
  const out = text
    .replace(PAGE, (_, id, own) => {
      const seen = clean(results.get(Number(id)) || '');
      // A page read only in part is worse than its own text
      return seen && letters(seen) >= letters(own) * 0.7 ? `${seen}\n` : own;
    })
    .replace(PICTURE, (_, id) => {
      const seen = clean(results.get(Number(id)) || '');
      if (!seen) return '';
      return seen.includes('\n') ? `\n${seen}\n` : ` ${seen} `;
    });
  return { text: out, read, failed, skipped };
}

module.exports = { PictureList, pageEnd, withoutPictures, readPictures };
