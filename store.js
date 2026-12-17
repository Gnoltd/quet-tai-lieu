import * as db from './db.js';
import { FULL } from './scan.js';

export const docs = new Map();
export const load = async () => (await db.allDocs()).forEach((d) => docs.set(d.id, d));
export const getImage = (kind, page) => db.getBlob(`${kind}:${page.id}`);

// Mọi lần ghi chạy lần lượt để quét liên tục và chỉnh sửa không đè lên nhau.
let queue = Promise.resolve();
const locked = (fn) => (queue = queue.catch(() => {}).then(fn));

export const createDoc = () => {
  const now = Date.now();
  const doc = { id: crypto.randomUUID(), name: 'Tài liệu ' + new Date(now).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }), created: now, updated: now, pages: [] };
  docs.set(doc.id, doc);
  return doc;
};

const commit = (id, change, put, del) =>
  locked(async () => {
    const doc = docs.get(id);
    const next = { ...doc, ...change(doc), updated: Date.now() };
    await db.save(next, put, del);
    docs.set(id, next);
  });

export const rename = (id, name) => commit(id, () => ({ name }));
export const deleteDoc = (id) => locked(async () => (await db.removeDoc(docs.get(id)), docs.delete(id)));
export const deletePage = (id, pid) => commit(id, (d) => ({ pages: d.pages.filter((p) => p.id !== pid) }), {}, ['o:' + pid, 'p:' + pid]);
export const movePage = (id, pid, step) =>
  commit(id, (d) => {
    const pages = [...d.pages];
    const i = pages.findIndex((p) => p.id === pid);
    const [page] = pages.splice(i, 1);
    pages.splice(i + step, 0, page);
    return { pages };
  });

// Sửa một trang và dựng lại ảnh. Chữ đã nhận dạng hết đúng khi vị trí trên trang đổi.
export async function updatePage(id, pid, changes) {
  const next = { ...docs.get(id).pages.find((p) => p.id === pid), ...changes };
  if ('corners' in changes || 'rot' in changes) next.text = next.words = null;
  const blob = await render(next, await toCanvas(await getImage('o', next)));
  await commit(id, (d) => ({ pages: d.pages.map((p) => (p.id === pid ? next : p)) }), { ['p:' + pid]: blob });
}

export const setText = (id, pid, { text, words }) => commit(id, (d) => ({ pages: d.pages.map((p) => (p.id === pid ? { ...p, text, words } : p)) }));

export async function addPage(id, source) {
  const canvas = await toCanvas(source);
  const page = { id: crypto.randomUUID(), corners: (await detect(canvas)) ?? FULL, filter: 'white', rot: 0, signs: [], text: null, words: null };
  const put = { ['o:' + page.id]: await toJpeg(canvas, 0.92), ['p:' + page.id]: await render(page, canvas) };
  await commit(id, (d) => ({ pages: [...d.pages, page] }), put);
}

// ---- xử lý ảnh ----

const worker = new Worker(new URL('scan-worker.js', import.meta.url));
const waiting = new Map();
let seq = 0;
worker.onmessage = ({ data: { id, result, error } }) => {
  const { resolve, reject } = waiting.get(id);
  waiting.delete(id);
  error ? reject(new Error('Không xử lý được ảnh: ' + error)) : resolve(result);
};
worker.onerror = () => {
  waiting.forEach(({ reject }) => reject(new Error('Không tải được bộ xử lý ảnh. Hãy tải lại trang.')));
  waiting.clear();
};
const call = (msg) =>
  new Promise((resolve, reject) => {
    waiting.set(++seq, { resolve, reject });
    worker.postMessage({ ...msg, id: seq }, [msg.img.data.buffer]);
  });

const pixels = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);

function draw(source, w, h, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// shortcut: giới hạn cạnh dài 4000px (dư cho A4 300dpi) vì Safari iOS không cho canvas quá lớn.
export async function toCanvas(source) {
  if (source instanceof HTMLVideoElement) return draw(source, source.videoWidth, source.videoHeight, 4000);
  let bitmap;
  try {
    bitmap = await createImageBitmap(source);
  } catch {
    throw new Error(`Không đọc được ảnh ${source.name ? `"${source.name}"` : ''}. Hãy dùng JPG hoặc PNG.`);
  }
  const canvas = draw(bitmap, bitmap.width, bitmap.height, 4000);
  bitmap.close();
  return canvas;
}

export const detect = (source) => {
  const small = draw(source, source.videoWidth ?? source.width, source.videoHeight ?? source.height, 480);
  return call({ op: 'detect', img: pixels(small) });
};

const toJpeg = (canvas, quality) =>
  new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không tạo được ảnh.'))), 'image/jpeg', quality));

const loadImage = async (src) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
};

async function render(page, original) {
  const out = await call({ op: 'warp', img: pixels(original), corners: page.corners, filter: page.filter });
  const base = document.createElement('canvas');
  base.width = out.width;
  base.height = out.height;
  base.getContext('2d').putImageData(new ImageData(out.data, out.width, out.height), 0, 0);

  const canvas = document.createElement('canvas');
  const sideways = page.rot % 180 !== 0;
  canvas.width = sideways ? out.height : out.width;
  canvas.height = sideways ? out.width : out.height;
  const ctx = canvas.getContext('2d');
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((page.rot * Math.PI) / 180);
  ctx.translate(-out.width / 2, -out.height / 2);
  ctx.drawImage(base, 0, 0);
  for (const s of page.signs) {
    const w = s.size * Math.max(out.width, out.height);
    ctx.save();
    ctx.translate(s.x * out.width, s.y * out.height);
    ctx.rotate((-s.rot * Math.PI) / 180);
    ctx.drawImage(await loadImage(s.img), -w / 2, (-w * s.ratio) / 2, w, w * s.ratio);
    ctx.restore();
  }
  return toJpeg(canvas, 0.85);
}

// Đổi tâm chữ ký từ trang đang nhìn (đã xoay) về trang chưa xoay.
export const unrotate = (u, v, rot) => ({ 0: [u, v], 90: [v, 1 - u], 180: [1 - u, 1 - v], 270: [1 - v, u] })[rot];
