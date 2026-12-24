/**
 * Looks of PDF pages: where the pictures are and what a page or its part looks like.
 * pdfText.js reads the letters, here PDFium (the PDF engine of Chrome, as WebAssembly) draws.
 */

const PAGE_SIDE = 1800; // px, about 150 dpi for A4: small print is still readable
const CROP_SCALE = 3; // 216 dpi
const CROP_SIDE = 1600;
const IMAGE = 3;
const FORM = 5;

let library = null;
const getLibrary = () => {
  library ??= require('@hyzyla/pdfium').PDFiumLibrary.init();
  return library;
};

const multiply = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** Some programs cut a picture into strips: parts that touch are one picture. */
function mergeBoxes(boxes) {
  const out = [];
  for (const box of boxes) {
    let b = box;
    for (let i = 0; i < out.length;) {
      const o = out[i];
      if (b.x1 <= o.x2 + 1 && o.x1 <= b.x2 + 1 && b.y1 <= o.y2 + 1 && o.y1 <= b.y2 + 1) {
        b = { x1: Math.min(b.x1, o.x1), y1: Math.min(b.y1, o.y1), x2: Math.max(b.x2, o.x2), y2: Math.max(b.y2, o.y2) };
        out.splice(i, 1);
        i = 0;
      } else i++;
    }
    out.push(b);
  }
  return out;
}

/** The wrapper of PDFium has no places of pictures, so its functions are called directly (the version is pinned). */
class PdfPages {
  constructor(document, module) {
    this.document = document;
    this.m = module;
    this.count = document.getPageCount();
  }

  withPage(index, use) {
    const page = this.document.getPage(index);
    try {
      return use(page.pageIdx, page.getOriginalSize());
    } finally {
      page.close();
    }
  }

  withMemory(size, use) {
    const { malloc, free } = this.m.wasmExports;
    const at = malloc(size);
    if (!at) throw new Error('PDFium is out of memory');
    try { return use(at); } finally { free(at); }
  }

  /** Point of the page → point of its drawing width × height (turned pages and margins included). */
  toDevice(page, width, height, x, y) {
    return this.withMemory(8, (at) => {
      this.m._FPDF_PageToDevice(page, 0, 0, width, height, 0, x, y, at, at + 4);
      return [this.m.HEAP32[at >> 2], this.m.HEAP32[(at >> 2) + 1]];
    });
  }

  /**
   * { objects, images: boxes in page coordinates, cover: share of the page under pictures,
   *   places: the same boxes as shares of the drawn page, from its top left corner }
   */
  layout(index) {
    return this.withPage(index, (page, size) => {
      const boxes = [];
      const floats = (count, call) => this.withMemory(count * 4, (at) => (
        call(at) ? Array.from(this.m.HEAPF32.subarray(at >> 2, (at >> 2) + count)) : null
      ));
      const visit = (object, matrix, depth) => {
        const type = this.m._FPDFPageObj_GetType(object);
        if (type === IMAGE) {
          const b = floats(4, (at) => this.m._FPDFPageObj_GetBounds(object, at, at + 4, at + 8, at + 12));
          if (!b) return;
          const xs = [];
          const ys = [];
          for (const x of [b[0], b[2]]) for (const y of [b[1], b[3]]) {
            xs.push(matrix[0] * x + matrix[2] * y + matrix[4]);
            ys.push(matrix[1] * x + matrix[3] * y + matrix[5]);
          }
          boxes.push({ x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) });
        } else if (type === FORM && depth < 5) {
          const own = floats(6, (at) => this.m._FPDFPageObj_GetMatrix(object, at));
          const inner = own ? multiply(matrix, own) : matrix;
          const count = this.m._FPDFFormObj_CountObjects(object);
          for (let i = 0; i < count && boxes.length < 500; i++) visit(this.m._FPDFFormObj_GetObject(object, i), inner, depth + 1);
        }
      };
      const objects = this.m._FPDFPage_CountObjects(page);
      for (let i = 0; i < objects && boxes.length < 500; i++) visit(this.m._FPDFPage_GetObject(page, i), [1, 0, 0, 1, 0, 0], 0);
      // Lines and dots drawn as pictures are not worth a look
      const images = mergeBoxes(boxes).filter((b) => b.x2 - b.x1 > 4 && b.y2 - b.y1 > 4);
      const area = images.reduce((sum, b) => sum + (b.x2 - b.x1) * (b.y2 - b.y1), 0);
      return { objects, images, cover: area / (size.originalWidth * size.originalHeight || 1), places: images.map((b) => {
        const side = 10000;
        const [ax, ay] = this.toDevice(page, side, side, b.x1, b.y1);
        const [bx, by] = this.toDevice(page, side, side, b.x2, b.y2);
        return { x1: Math.min(ax, bx) / side, y1: Math.min(ay, by) / side, x2: Math.max(ax, bx) / side, y2: Math.max(ay, by) / side };
      }) };
    });
  }

  /** The page, or the box of it, as { width, height, data } in RGBA. */
  render(index, box = null) {
    return this.withPage(index, (page, { originalWidth, originalHeight }) => {
      let scale = PAGE_SIDE / Math.max(originalWidth, originalHeight);
      if (box) scale = Math.min(CROP_SCALE, CROP_SIDE / Math.max(box.x2 - box.x1, box.y2 - box.y1));
      const full = [Math.ceil(originalWidth * scale), Math.ceil(originalHeight * scale)];
      let [left, top, right, bottom] = [0, 0, ...full];
      if (box) {
        const [ax, ay] = this.toDevice(page, ...full, box.x1, box.y1);
        const [bx, by] = this.toDevice(page, ...full, box.x2, box.y2);
        const pad = 4;
        left = Math.max(0, Math.min(ax, bx) - pad);
        top = Math.max(0, Math.min(ay, by) - pad);
        right = Math.min(full[0], Math.max(ax, bx) + pad);
        bottom = Math.min(full[1], Math.max(ay, by) + pad);
      }
      const width = right - left;
      const height = bottom - top;
      if (width < 4 || height < 4) return null; // outside of the visible page
      return this.withMemory(width * height * 4, (at) => {
        const bitmap = this.m._FPDFBitmap_CreateEx(width, height, 4, at, width * 4);
        try {
          this.m._FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
          // 0x01: with notes and highlights, 0x10: red first, as in RGBA
          this.m._FPDF_RenderPageBitmap(bitmap, page, -left, -top, ...full, 0, 0x11);
          return { width, height, data: this.m.HEAPU8.slice(at, at + width * height * 4) };
        } finally {
          this.m._FPDFBitmap_Destroy(bitmap);
        }
      });
    });
  }

  close() {
    this.document.destroy();
  }
}

async function openPages(buffer) {
  const lib = await getLibrary();
  return new PdfPages(await lib.loadDocument(buffer), lib.module);
}

module.exports = { openPages };
