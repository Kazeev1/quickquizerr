/**
 * Stand-ins for the fonts Symbol and MT Extra. Old formulas (Equation Editor, MathType) are Windows
 * drawings that write ∞ as the letter ¥ of the font Symbol; without that font the letter itself would
 * be drawn. Here an ordinary font gets a new table of characters, where ¥ leads to the glyph of ∞.
 */

const SYMBOL_ROWS = {
  0x20: ' !∀#∃%&∍()∗+,−./',
  0x30: '0123456789:;<=>?',
  0x40: '≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟ',
  0x50: 'ΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_',
  0x60: '‾αβχδεφγηιϕκλμνο',
  0x70: 'πθρστυϖωξψζ{|}∼',
  0xa0: '€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓',
  0xb0: '°±″≥×∝∂•÷≠≡≈…⏐⎯↵',
  0xc0: 'ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉',
  0xd0: '∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓',
  0xe0: '◊〈®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪',
  0xf1: '〉∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭',
};
const MT_EXTRA = { K: '…', L: '⋯', M: '⋮', N: '⋰', O: '⋱', h: 'ℏ', l: 'ℓ', m: '∓', r: '→' };

const symbolMap = () => new Map(Object.entries(SYMBOL_ROWS).flatMap(
  ([first, row]) => [...row].map((char, i) => [Number(first) + i, char.codePointAt(0)])
));
const mtExtraMap = () => new Map(Object.entries(MT_EXTRA).map(([from, to]) => [from.charCodeAt(0), to.codePointAt(0)]));

/** Character → glyph of a font file, from its table of format 4 (the usual characters). */
function readCharacters(font, cmap) {
  for (let i = 0; i < font.readUInt16BE(cmap + 2); i++) {
    const t = cmap + font.readUInt32BE(cmap + 8 + i * 8);
    if (font.readUInt16BE(t) !== 4) continue;
    const size = font.readUInt16BE(t + 6); // number of segments × 2
    const glyphs = new Map();
    for (let s = 0; s < size; s += 2) {
      const end = font.readUInt16BE(t + 14 + s);
      const start = font.readUInt16BE(t + 16 + size + s);
      const delta = font.readUInt16BE(t + 16 + size * 2 + s);
      const offsetAt = t + 16 + size * 3 + s;
      const offset = font.readUInt16BE(offsetAt);
      for (let c = start; c <= end && c < 0xffff; c++) {
        let glyph = c;
        if (offset) glyph = font.readUInt16BE(offsetAt + offset + (c - start) * 2);
        if (glyph || !offset) glyphs.set(c, (glyph + delta) & 0xffff);
      }
    }
    return glyphs;
  }
  throw new Error('the font has no table of characters');
}

/** A copy of the font where some characters look like others. */
function remapFont(font, looks) {
  const count = font.readUInt16BE(4);
  const entry = Array.from({ length: count }, (_, i) => 12 + i * 16).find((o) => font.toString('latin1', o, o + 4) === 'cmap');
  const glyphs = readCharacters(font, font.readUInt32BE(entry + 8));
  const own = new Map(glyphs);
  for (const [from, to] of looks) {
    if (!glyphs.has(to)) continue;
    own.set(from, glyphs.get(to));
    own.set(0xf000 + from, glyphs.get(to)); // where Windows keeps characters of symbol fonts
  }

  // Format 12: a list of { first character, last character, glyph }, here one character each
  const chars = [...own].sort((a, b) => a[0] - b[0]);
  const table = Buffer.alloc(12 + 16 + chars.length * 12);
  table.writeUInt16BE(1, 2);
  table.writeUInt16BE(3, 4);
  table.writeUInt16BE(10, 6);
  table.writeUInt32BE(12, 8);
  table.writeUInt16BE(12, 12);
  table.writeUInt32BE(16 + chars.length * 12, 16);
  table.writeUInt32BE(chars.length, 24);
  chars.forEach(([char, glyph], i) => {
    table.writeUInt32BE(char, 28 + i * 12);
    table.writeUInt32BE(char, 32 + i * 12);
    table.writeUInt32BE(glyph, 36 + i * 12);
  });
  const padding = Buffer.alloc((4 - (font.length % 4)) % 4);
  const out = Buffer.concat([font, padding, table]);
  out.writeUInt32BE(font.length + padding.length, entry + 8);
  out.writeUInt32BE(table.length, entry + 12);
  return out;
}

const symbolFonts = (font) => [['Symbol', remapFont(font, symbolMap())], ['MT Extra', remapFont(font, mtExtraMap())]];

module.exports = { symbolFonts };
