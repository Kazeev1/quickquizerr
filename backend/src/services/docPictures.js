const zlib = require('zlib');

/** Pictures of an old binary .doc: OfficeArt records ([MS-ODRAW]) in its streams. */

const HEADER = 8;
const BLIPS = new Set([0xf01a, 0xf01b, 0xf01d, 0xf01e, 0xf01f, 0xf029, 0xf02a]); // EMF, WMF, JPEG, PNG, DIB, TIFF, JPEG
const BSE = 0xf007; // a wrapper around a blip in the store of the file
const PIB = 0x0104; // property of a shape: number of its picture in the store
const MAX_UNPACKED = 100e6;

function* records(buffer, from, to) {
  for (let o = from; o + HEADER <= to;) {
    const type = buffer.readUInt16LE(o + 2);
    const start = o + HEADER;
    const end = start + buffer.readUInt32LE(o + 4);
    if (type < 0xf000 || end > to) return;
    yield { type, instance: buffer.readUInt16LE(o) >> 4, container: (buffer[o] & 0xf) === 0xf, start, end };
    o = end;
  }
}

/** A picture file out of a blip record. */
function blipBytes(buffer, { type, instance, start, end }) {
  const two = [0x217, 0x3d5, 0x46b, 0x6e3, 0x6e1, 0x7a9, 0x6e5, 0x543].includes(instance); // two ids instead of one
  let at = start + (two ? 32 : 16);
  if (type === 0xf01a || type === 0xf01b) {
    const packed = buffer[at + 32] === 0;
    const bytes = buffer.subarray(at + 34, end);
    return packed ? zlib.inflateSync(bytes, { maxOutputLength: MAX_UNPACKED }) : bytes;
  }
  at += 1;
  const bytes = buffer.subarray(at, end);
  if (type !== 0xf01f) return bytes;
  // A DIB is a .bmp without its first 14 bytes
  const info = bytes.readUInt32LE(0);
  const bits = bytes.readUInt16LE(14);
  const colors = bytes.readUInt32LE(32) || (bits <= 8 ? 1 << bits : 0);
  const masks = bytes.readUInt32LE(16) === 3 && info === 40 ? 12 : 0;
  const head = Buffer.alloc(14);
  head.write('BM', 'latin1');
  head.writeUInt32LE(14 + bytes.length, 2);
  head.writeUInt32LE(14 + info + masks + colors * 4, 10);
  return Buffer.concat([head, bytes]);
}

/** The first picture among the records. */
function searchBlip(buffer, from, to) {
  for (const r of records(buffer, from, to)) {
    let found = null;
    if (BLIPS.has(r.type)) found = blipBytes(buffer, r);
    else if (r.type === BSE) found = searchBlip(buffer, r.start + 36 + buffer[r.start + 33], r.end);
    else if (r.container) found = searchBlip(buffer, r.start, r.end);
    if (found) return found;
  }
  return null;
}

/** Picture that stands in the text; at is its place in the «Data» stream. null when it can't be read. */
function findBlip(data, at) {
  try {
    const size = data.readUInt32LE(at);
    const header = data.readUInt16LE(at + 4);
    const kind = data.readInt16LE(at + 6);
    let from = at + header;
    const to = Math.min(at + size, data.length);
    if (kind === 0x66) from += 1 + data[from]; // the name of a linked file
    // Word 6 and 95 kept the drawing itself, without records
    if (kind === 8) return Buffer.from(data.subarray(from, to));
    return searchBlip(data, from, to);
  } catch {
    return null;
  }
}

/** Pictures that text flows around: place in the text → picture file. */
function readDrawings(main, table) {
  const drawings = new Map();
  const anchors = main.readUInt32LE(0x01da);
  const anchorsSize = main.readUInt32LE(0x01de);
  const art = main.readUInt32LE(0x022a);
  const artEnd = art + main.readUInt32LE(0x022e);
  if (!anchorsSize || artEnd === art) return drawings;

  const [group] = records(table, art, artEnd);
  if (!group) return drawings;
  const store = [];
  for (const r of records(table, group.start, group.end)) {
    if (r.type === 0xf001) store.push(...records(table, r.start, r.end));
  }
  const pictureOf = (number) => {
    const entry = store[number - 1];
    if (!entry) return null;
    if (entry.type !== BSE) return BLIPS.has(entry.type) ? blipBytes(table, entry) : null;
    const place = table.readUInt32LE(entry.start + 28);
    const size = table.readUInt32LE(entry.start + 20);
    return searchBlip(table, entry.start + 36 + table[entry.start + 33], entry.end) || searchBlip(main, place, Math.min(place + size, main.length));
  };

  const numbers = new Map(); // shape → number of its picture
  const readShapes = (from, to) => {
    let shape = null;
    for (const r of records(table, from, to)) {
      if (r.type === 0xf00a) shape = table.readUInt32LE(r.start);
      else if (r.type === 0xf00b) {
        for (let i = 0; i < r.instance; i++) {
          const o = r.start + i * 6;
          if ((table.readUInt16LE(o) & 0x3fff) === PIB) numbers.set(shape, table.readUInt32LE(o + 2));
        }
      } else if (r.container) {
        const inner = readShapes(r.start, r.end);
        shape = shape ?? inner;
      }
    }
    return shape;
  };
  for (let o = group.end; o + 1 + HEADER <= artEnd;) {
    const [drawing] = records(table, o + 1, artEnd); // one byte tells the text from headers
    if (!drawing) break;
    readShapes(drawing.start, drawing.end);
    o = drawing.end;
  }

  const count = (anchorsSize - 4) / 30;
  for (let i = 0; i < count; i++) {
    const place = table.readUInt32LE(anchors + i * 4);
    const shape = table.readUInt32LE(anchors + (count + 1) * 4 + i * 26);
    const number = numbers.get(shape);
    if (!number) continue;
    try {
      const picture = pictureOf(number);
      if (picture) drawings.set(place, picture);
    } catch { /* one broken picture */ }
  }
  return drawings;
}

module.exports = { findBlip, readDrawings };
