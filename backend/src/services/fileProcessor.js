const mammoth = require('mammoth');
const crypto = require('crypto');
const WordExtractor = require('word-extractor');
const { readPdf } = require('./pdfText');
const { readDocx } = require('./docxText');
const { readDoc } = require('./docText');
const { renderMarks, stripMarks } = require('./textMarks');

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
async function withMarks(read, plain) {
  try {
    const text = renderMarks(await read());
    const size = (s) => s.replace(/\s/g, '').length;
    if (size(stripMarks(text)) >= size(plain) * 0.95) return text;
    console.warn('[fileProcessor] formatting reader lost some text, using plain text');
  } catch (err) {
    console.warn('[fileProcessor] could not read formatting, using plain text:', err.message);
  }
  return plain;
}

async function readLegacyDoc(buffer) {
  const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b; // actually a .docx
  if (isZip) {
    const raw = await mammoth.extractRawText({ buffer });
    return withMarks(() => readDocx(buffer), raw.value || '');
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
    return withMarks(() => readDoc(buffer), plain);
  }
  // RTF or HTML saved with a .doc extension
  const asText = decodeText(buffer);
  if (asText.startsWith('{\\rtf')) {
    throw new Error('Этот .doc на самом деле RTF. Сохраните его в Word как .docx и загрузите повторно.');
  }
  return asText.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
}

/** text has marks of formatting; stripMarks() gives the plain text. */
async function processFile(buffer, mimetype, filename) {
  const hash = crypto.createHash('sha256').update(buffer).digest('hex');
  const ext = filename.toLowerCase().split('.').pop();

  let text = '';
  let hasImages = false;
  let imageWarnings = [];

  if (mimetype === 'application/pdf' || ext === 'pdf') {
    const result = await readPdf(buffer);
    text = renderMarks(result.spans);

    // Heuristic: very little text per page likely means image-based PDF
    const charsPerPage = result.numpages > 0 ? stripMarks(text).trim().length / result.numpages : 0;
    if (charsPerPage < 80 && result.numpages > 0) {
      hasImages = true;
      imageWarnings.push('PDF содержит мало текста — возможно, страницы состоят из изображений');
    }
  } else if (
    mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === 'docx'
  ) {
    const htmlResult = await mammoth.convertToHtml({ buffer });
    const rawResult = await mammoth.extractRawText({ buffer });
    text = await withMarks(() => readDocx(buffer), rawResult.value || '');

    // Detect embedded images via HTML output
    if (htmlResult.value.includes('<img')) {
      hasImages = true;
      imageWarnings.push('В документе обнаружены встроенные изображения');
    }

    // Also check mammoth messages for image warnings
    const imgMessages = htmlResult.messages.filter(
      (m) => m.type === 'warning' && /image|drawing|picture/i.test(m.message)
    );
    if (imgMessages.length > 0) {
      hasImages = true;
      imageWarnings.push('Документ содержит графические элементы (рисунки/схемы)');
    }
  } else if (ext === 'doc' || (mimetype === 'application/msword' && ext !== 'txt')) {
    // Old binary Word format: mammoth can't read it, word-extractor can.
    // Some ".doc" files are really .docx or RTF/HTML saved with a .doc name — try those too.
    text = await readLegacyDoc(buffer);
  } else if (ext === 'txt' || mimetype === 'text/plain') {
    text = decodeText(buffer);
  } else {
    throw new Error('Неподдерживаемый формат файла. Используйте PDF, DOC, DOCX или TXT.');
  }

  if (stripMarks(text).trim().length < 50) {
    throw new Error(
      'Не удалось извлечь текст из файла. Возможно, документ состоит только из изображений.'
    );
  }

  return { text, hasImages, imageWarnings, hash };
}

module.exports = { processFile, decodeText };
