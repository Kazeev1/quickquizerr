const mammoth = require('mammoth');
const crypto = require('crypto');
const WordExtractor = require('word-extractor');
const { readPdf } = require('./pdfText');
const { readDocx } = require('./docxText');
const { readDoc } = require('./docText');
const { renderMarks, stripMarks } = require('./textMarks');
const { PictureList, withoutPictures } = require('./pictures');

/**
 * Plain text in an unknown encoding: UTF-8 (with or without BOM), UTF-16 with BOM,
 * otherwise Windows-1251 (Cyrillic files saved by old Windows Notepad/Word).
 */
function decodeText(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return new TextDecoder('utf-16le').decode(buffer.subarray(2));
  if (buffer[0] === 0xfe && buffer[1] === 0xff) return new TextDecoder('utf-16be').decode(buffer.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1251').decode(buffer);
  }
}

/**
 * Text with marks where its formatting changes: ⟦bold⟧Меркурий⟦/⟧ (services/textMarks.js).
 * If our reader fails or loses text, the plain text of the library is used.
 */
async function withMarks(read, plain, pictures) {
  try {
    const text = renderMarks(await read());
    const size = (s) => s.replace(/\s/g, '').length;
    if (size(stripMarks(withoutPictures(text))) >= size(plain) * 0.95) return text;
    console.warn('[fileProcessor] formatting reader lost some text, using plain text');
  } catch (err) {
    console.warn('[fileProcessor] could not read formatting, using plain text:', err.message);
  }
  pictures.items.length = 0; // their places were in the lost text
  return plain;
}

async function readLegacyDoc(buffer, pictures) {
  const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b; // actually a .docx
  if (isZip) {
    const raw = await mammoth.extractRawText({ buffer });
    return withMarks(() => readDocx(buffer, pictures), raw.value || '', pictures);
  }
  const isOle = buffer.length >= 4 && buffer.readUInt32BE(0) === 0xd0cf11e0; // real binary Word document
  if (isOle) {
    let plain;
    try {
      const doc = await new WordExtractor().extract(buffer);
      plain = [doc.getBody(), doc.getFootnotes(), doc.getEndnotes()].filter(Boolean).join('\n');
    } catch {
      throw new Error('Не удалось прочитать файл .doc. Сохраните его в Word как .docx и загрузите повторно.');
    }
    return withMarks(() => readDoc(buffer, pictures), plain, pictures);
  }
  // RTF or HTML saved with a .doc extension
  const asText = decodeText(buffer);
  if (asText.startsWith('{\\rtf')) {
    throw new Error('Этот .doc на самом деле RTF. Сохраните его в Word как .docx и загрузите повторно.');
  }
  return asText.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
}

const MIN_CHARS = 50;
const TOO_SHORT = 'Не удалось извлечь текст из файла: в нём почти ничего не написано.';
const charsOf = (text) => stripMarks(text).trim().length;

/**
 * Reads a file without the AI, so it is fast. Returns { text, pictures, hash }.
 * text has marks of formatting; stripMarks() gives the plain text.
 * pictures is null, or the pictures whose places are marked in the text: before using such a text
 * give it to readFilePictures() (aiService.js), and call pictures.close() at the end.
 */
async function processFile(buffer, mimetype, filename) {
  const hash = crypto.createHash('sha256').update(buffer).digest('hex');
  const ext = filename.toLowerCase().split('.').pop();
  const pictures = new PictureList();

  let text = '';
  try {
    if (mimetype === 'application/pdf' || ext === 'pdf') {
      text = renderMarks((await readPdf(buffer, pictures)).spans);
    } else if (
      mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      ext === 'docx'
    ) {
      const raw = await mammoth.extractRawText({ buffer });
      text = await withMarks(() => readDocx(buffer, pictures), raw.value || '', pictures);
    } else if (ext === 'doc' || (mimetype === 'application/msword' && ext !== 'txt')) {
      // Old binary Word format: mammoth can't read it, word-extractor can.
      // Some ".doc" files are really .docx or RTF/HTML saved with a .doc name — try those too.
      text = await readLegacyDoc(buffer, pictures);
    } else if (ext === 'txt' || mimetype === 'text/plain') {
      text = decodeText(buffer);
    } else {
      throw new Error('Неподдерживаемый формат файла. Используйте PDF, DOC, DOCX или TXT.');
    }
    if (!pictures.items.length && charsOf(text) < MIN_CHARS) throw new Error(TOO_SHORT);
  } catch (err) {
    pictures.close();
    throw err;
  }
  if (!pictures.items.length) pictures.close();
  return { text, pictures: pictures.items.length ? pictures : null, hash };
}

module.exports = { processFile, decodeText, charsOf, MIN_CHARS, TOO_SHORT };
