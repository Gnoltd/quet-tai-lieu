import { PDFDocument, pushGraphicsState, popGraphicsState, setTextRenderingMode, setCharacterSqueeze, TextRenderingMode } from './vendor/pdf-lib.esm.min.js';
import fontkit from './vendor/fontkit.js';

const A4 = [595.28, 841.89];

// pages: [{ jpg: Uint8Array, words?: [{t,x,y,w,h}] }]
export async function buildPdf(pages, { title, password, fontBytes }) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  let font;
  if (pages.some((p) => p.words?.length)) {
    pdf.registerFontkit(fontkit);
    font = await pdf.embedFont(fontBytes, { subset: true });
  }
  for (const { jpg, words = [] } of pages) {
    const image = await pdf.embedJpg(jpg);
    const [boxW, boxH] = image.width > image.height ? [A4[1], A4[0]] : A4;
    const scale = Math.min(boxW / image.width, boxH / image.height);
    const W = image.width * scale;
    const H = image.height * scale;
    const page = pdf.addPage([W, H]);
    page.drawImage(image, { x: 0, y: 0, width: W, height: H });
    for (const { t, x, y, w, h } of words) {
      const size = Math.max(1, h * H);
      const natural = font.widthOfTextAtSize(t, size);
      if (!natural) continue;
      page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible), setCharacterSqueeze((100 * w * W) / natural));
      // Dấu cách cuối để các từ không dính nhau khi sao chép.
      page.drawText(t + ' ', { x: x * W, y: H - (y + h * 0.8) * H, size, font });
      page.pushOperators(popGraphicsState());
    }
  }
  if (password) await pdf.encrypt({ userPassword: password, ownerPassword: password });
  return pdf.save();
}

async function open(file) {
  const bytes = file.bytes;
  let pdf;
  try {
    pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
  } catch {
    throw new Error(`Không đọc được "${file.name}". File có thể bị hỏng hoặc không phải PDF.`);
  }
  if (pdf.isEncrypted) throw new Error(`"${file.name}" có mật khẩu. Hãy gỡ mật khẩu rồi thử lại.`);
  return pdf;
}

export async function mergePdfs(files) {
  const out = await PDFDocument.create();
  for (const file of files) {
    const src = await open(file);
    (await out.copyPages(src, src.getPageIndices())).forEach((p) => out.addPage(p));
  }
  return out.save();
}

export async function extractPages(file, ranges) {
  const src = await open(file);
  const out = await PDFDocument.create();
  (await out.copyPages(src, parseRanges(ranges, src.getPageCount()))).forEach((p) => out.addPage(p));
  return out.save();
}

// "1-3, 5" -> [0, 1, 2, 4]
export function parseRanges(text, count) {
  const pages = text.split(',').map((s) => s.trim()).filter(Boolean).flatMap((part) => {
    const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    const from = Number(m?.[1]);
    const to = Number(m?.[2] ?? m?.[1]);
    if (!m || from < 1 || to > count || from > to) throw new Error(`"${part}" không hợp lệ. File có ${count} trang, nhập ví dụ: 1-3, 5`);
    return Array.from({ length: to - from + 1 }, (_, i) => from - 1 + i);
  });
  if (!pages.length) throw new Error('Nhập số trang cần tách, ví dụ: 1-3, 5');
  return pages;
}
