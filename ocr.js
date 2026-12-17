import Tesseract from './vendor/tesseract.esm.min.js';

let worker;

function getWorker() {
  const vendor = new URL('vendor/', import.meta.url).href;
  worker ??= Tesseract.createWorker(['vie', 'eng'], 1, {
    workerPath: vendor + 'worker.min.js',
    corePath: vendor + 'tesseract-core-simd-lstm.wasm.js',
    langPath: vendor.slice(0, -1),
    workerBlobURL: false,
    cacheMethod: 'none',
  }).catch((e) => {
    worker = undefined; // cho phép thử lại
    throw e;
  });
  return worker;
}

// words: khung chữ theo tỉ lệ 0..1 của trang, dùng để đặt lớp chữ ẩn trong PDF.
export async function recognize(blob, width, height) {
  const { data } = await (await getWorker()).recognize(blob, {}, { text: true, blocks: true });
  const words = (data.blocks ?? [])
    .flatMap((b) => b.paragraphs)
    .flatMap((p) => p.lines)
    .flatMap((l) => l.words)
    .map(({ text, bbox: b }) => ({ t: text, x: b.x0 / width, y: b.y0 / height, w: (b.x1 - b.x0) / width, h: (b.y1 - b.y0) / height }));
  return { text: data.text.trim(), words };
}
