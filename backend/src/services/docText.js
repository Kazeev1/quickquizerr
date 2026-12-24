const WordOleExtractor = require('word-extractor/lib/word-ole-extractor');
const BufferReader = require('word-extractor/lib/buffer-reader');
const { colorName } = require('./textMarks');
const { scriptText } = require('./mathText');
const { findBlip, readDrawings } = require('./docPictures');

/**
 * Text of an old binary .doc with its formatting (see textMarks.js). word-extractor reads the text;
 * here its pass over character properties also remembers bold, colour and so on ([MS-DOC] 2.6.1).
 * Pictures and old formulas become placeholders for the AI (pictures.js).
 */

// Ico: the 16 colours of old Word, 0 is automatic
const ICO = [null, null, 'blue', 'cyan', 'green', 'pink', 'red', 'yellow', 'white', 'blue', 'cyan', 'green', 'purple', 'red', 'orange', 'gray', 'gray'];
const background = (ico) => (ICO[ico] === 'white' ? null : ICO[ico] || (ico === 1 ? 'black' : null));
const rgb = (b, o, isBackground) => (b[o + 3] === 0xff ? null : colorName(b[o], b[o + 1], b[o + 2], isBackground));
const OPERAND = [1, 1, 2, 4, 2, 2, null, 3]; // size by spra, null: the first byte tells

/** Character styles («Строгий»/Strong and the like): number of a style → what it sets. */
function readCharacterStyles(buffer, table) {
  const styles = new Map();
  const at = buffer.readUInt32LE(0x00a2);
  const end = at + buffer.readUInt32LE(0x00a6);
  const count = table.readUInt16LE(at + 2);
  const baseSize = table.readUInt16LE(at + 4);
  let o = at + 2 + table.readUInt16LE(at);
  for (let i = 0; i < count && o + 2 <= end; i++) {
    const size = table.readUInt16LE(o);
    const std = table.subarray(o + 2, o + 2 + size);
    o += 2 + size;
    if (size < baseSize + 4 || (std.readUInt16LE(2) & 0xf) !== 2) continue;
    const upx = baseSize + 4 + std.readUInt16LE(baseSize) * 2; // after the name and its zero
    if (upx + 2 > size) continue;
    styles.set(i, readStyle(std.subarray(upx + 2, upx + 2 + std.readUInt16LE(upx))));
  }
  return styles;
}

function readStyle(grpprl, characterStyles = null) {
  let style = {};
  for (let o = 0; o + 2 < grpprl.length;) {
    const sprm = grpprl.readUInt16LE(o);
    o += 2;
    const size = OPERAND[sprm >> 13] ?? grpprl[o] + 1;
    if (o + size > grpprl.length) break;
    // 0x81: the opposite of the paragraph style, which is almost always plain
    const on = grpprl[o] === 1 || grpprl[o] === 0x81;
    if (sprm === 0x4a30) style = { ...characterStyles?.get(grpprl.readUInt16LE(o)), ...style };
    else if (sprm === 0x0835) style.bold = on;
    else if (sprm === 0x0836) style.italic = on;
    else if (sprm === 0x0837) style.strike = on;
    else if (sprm === 0x2a48) style.script = [null, 'sup', 'sub'][grpprl[o]] || null;
    else if (sprm === 0x6a03) style.picture = grpprl.readUInt32LE(o); // place in the «Data» stream
    else if (sprm === 0x2a3e) style.underline = grpprl[o] !== 0;
    else if (sprm === 0x2a42) style.color = style.color ?? ICO[grpprl[o]] ?? null;
    else if (sprm === 0x6870) style.color = rgb(grpprl, o, false);
    else if (sprm === 0x2a0c) style.bg = background(grpprl[o]);
    else if (sprm === 0xca71 && size >= 9) style.bg = style.bg ?? rgb(grpprl, o + 5, true);
    o += size;
  }
  return style;
}

class StyledExtractor extends WordOleExtractor {
  constructor(pictures) {
    super();
    this.pictures = pictures;
    this.data = null; // stream with the pictures that stand in the text
    this.drawings = new Map(); // place in the text → picture that text flows around
  }

  async extractWordDocument(document, buffer) {
    if (this.pictures) {
      try {
        const stream = document.stream('Data');
        if (stream) this.data = await this.streamBuffer(stream);
      } catch { /* the text is still there */ }
    }
    return super.extractWordDocument(document, buffer);
  }

  /** Placeholder of a picture, '' when there is none. */
  picture(blip) {
    return blip ? this.pictures.add(async () => blip) : '';
  }

  writeCharacterProperties(buffer, table) {
    this.runs = [];
    let styles = null;
    try { styles = readCharacterStyles(buffer, table); } catch { /* direct formatting is still there */ }
    const fc = buffer.readUInt32LE(0x00fa);
    const count = (buffer.readUInt32LE(0x00fe) - 4) / 8;
    for (let i = 0; i < count; i++) {
      const page = table.readUInt32LE(fc + (count + 1) * 4 + i * 4) & 0x3fffff;
      const block = buffer.subarray(page * 512, (page + 1) * 512);
      const crun = block[511];
      for (let j = 0; j < crun; j++) {
        const at = block[(crun + 1) * 4 + j] * 2;
        if (!at) continue;
        this.runs.push({
          start: block.readUInt32LE(j * 4),
          end: block.readUInt32LE((j + 1) * 4),
          style: readStyle(block.subarray(at + 1, at + 1 + block[at]), styles),
        });
      }
    }
    this.runs.sort((a, b) => a.start - b.start);
    if (this.pictures) {
      try { this.drawings = readDrawings(buffer, table); } catch { /* pictures in the text are still there */ }
    }
    super.writeCharacterProperties(buffer, table);
  }

  /** Main text and notes; service characters are handled like in word-extractor's clean(). */
  spans() {
    const b = this._boundaries;
    const parts = [[0, b.ccpText], [b.ccpText, b.ccpText + b.ccpFtn]];
    const notes = b.ccpText + b.ccpFtn + b.ccpHdd + b.ccpAtn;
    parts.push([notes, notes + b.ccpEdn]);
    const inPart = (cp) => parts.some(([s, e]) => cp >= s && cp < e);
    const spans = [];
    const fields = []; // inside a field: true while it is its code, not its result
    const none = {};
    for (const piece of this._pieces) {
      let r = -1; // the last run starting before the character
      let lo = 0;
      let hi = this.runs.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (this.runs[m].start <= piece.startFilePos) { lo = m + 1; r = m; } else hi = m; }
      for (let i = 0; i < piece.text.length; i++) {
        const fc = piece.startFilePos + i * piece.bpc;
        while (r + 1 < this.runs.length && this.runs[r + 1].start <= fc) r++;
        if (!inPart(piece.startCp + i)) continue;
        let ch = piece.text[i];
        const code = ch.charCodeAt(0);
        if (code === 0x13) { fields.push(true); continue; }
        if (code === 0x14) { fields[fields.length - 1] = false; continue; }
        if (code === 0x15) { fields.pop(); continue; }
        if (fields.includes(true)) continue;
        const style = r >= 0 && fc < this.runs[r].end ? this.runs[r].style : none;
        if (code === 0x01 && style.picture !== undefined && this.data) ch = this.picture(findBlip(this.data, style.picture));
        else if (code === 0x08) ch = this.picture(this.drawings.get(piece.startCp + i));
        else if ([0x07, 0x0a, 0x0b, 0x0c, 0x0d].includes(code)) ch = '\n';
        else if (code === 0x1e) ch = '-';
        else if (code < 0x20 && code !== 0x09) continue;
        const last = spans[spans.length - 1];
        if (last && last.style === style) last.text += ch;
        else spans.push({ text: ch, style });
      }
    }
    return spans.map((s) => (s.style.script ? { ...s, text: scriptText(s.text, s.style.script) } : s));
  }
}

/** pictures: PictureList (pictures.js) for the pictures of the file. */
async function readDoc(buffer, pictures = null) {
  const extractor = new StyledExtractor(pictures);
  const reader = new BufferReader(buffer);
  await reader.open();
  try {
    await extractor.extract(reader);
  } finally {
    await reader.close();
  }
  return extractor.spans();
}

module.exports = { readDoc };
