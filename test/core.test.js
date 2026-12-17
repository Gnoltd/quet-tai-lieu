import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { detect, warp, orderCorners, outputSize, FULL } from '../public/scan.js';
import { buildPdf, mergePdfs, extractPages, parseRanges } from '../public/pdf.js';
import { PDFDocument } from '../public/vendor/pdf-lib.esm.min.js';

const cv = { m: null };
test.before(async () => { cv.m = await createRequire(import.meta.url)('@techstark/opencv-js'); });

// Vẽ tứ giác giấy có bóng đổ và một ô "chữ" lên nền bàn.
function photo(quad, { paper = 200, table = 70, w = 480, h = 360 } = {}) {
  const data = new Uint8ClampedArray(w * h * 4);
  const inside = (x, y) => quad.every((a, i) => {
    const b = quad[(i + 1) % 4];
    return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0;
  });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = inside(x, y) ? paper * (1 - 0.35 * (x / w)) : table;
    if (x > 200 && x < 260 && y > 150 && y < 156) v = 30;
    data.set([v, v, v, 255], (y * w + x) * 4);
  }
  return { data, width: w, height: h };
}
const QUAD = [[110, 40], [370, 60], [390, 320], [80, 300]];

test('tìm đúng 4 góc giấy', () => {
  const found = detect(cv.m, photo(QUAD));
  assert.ok(found);
  found.forEach(([x, y], i) => assert.ok(Math.hypot(x * 480 - QUAD[i][0], y * 360 - QUAD[i][1]) < 8, `góc ${i}: ${x * 480},${y * 360}`));
});
test('chỉ có bóng đổ thì trả null', () => assert.equal(detect(cv.m, photo([[-1, -1], [480, -1], [480, 360], [-1, 360]], { paper: 120 })), null));
test('thứ tự góc', () => assert.deepEqual(orderCorners([[9, 9], [0, 0], [0, 9], [9, 0]]), [[0, 0], [9, 0], [9, 9], [0, 9]]));
// Chiếu tờ giấy w×h nghiêng `tilt` độ qua ống kính tiêu cự f lên ảnh 4000×3000.
const project = (w, h, tilt, f, dist = 2.2 * h) => [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => {
  const a = (tilt * Math.PI) / 180;
  const z = dist + (y / 2) * Math.sin(a);
  return [2000 + (f * x) / 2 / z, 1500 + (f * (y / 2) * Math.cos(a)) / z];
});
test('chụp nghiêng vẫn đúng tỉ lệ giấy', () => {
  for (const [w, h] of [[210, 297], [80, 200], [100, 100]]) for (const tilt of [0, 10, 20, 30]) for (const f of [3000, 3400]) {
    const [ow, oh] = outputSize(project(w, h, tilt, f), 4000, 3000);
    assert.ok(Math.abs(ow / oh / (w / h) - 1) < 0.04, `${w}x${h} nghiêng ${tilt}: ${ow}x${oh}`);
  }
});
test('lấy cả ảnh 4:3 không bị méo', () => assert.deepEqual(outputSize([[0, 0], [4000, 0], [4000, 3000], [0, 3000]], 4000, 3000), [4000, 3000]));

for (const filter of ['white', 'gray', 'bw']) test(`bộ lọc ${filter} xoá bóng, giữ chữ`, () => {
  const out = warp(cv.m, photo(QUAD), detect(cv.m, photo(QUAD)), filter);
  const at = (fx, fy) => out.data[(Math.round(fy * out.height) * out.width + Math.round(fx * out.width)) * 4];
  assert.ok(at(0.1, 0.8) > 240 && at(0.9, 0.8) > 240, `nền ${at(0.1, 0.8)} ${at(0.9, 0.8)}`);
  let min = 255;
  for (let i = 0; i < out.data.length; i += 4) min = Math.min(min, out.data[i]);
  assert.ok(min < 60, `chữ ${min}`);
});
test('bộ lọc gốc giữ nguyên điểm ảnh', () => {
  const img = photo(QUAD);
  assert.equal(warp(cv.m, img, FULL, 'none').data[4 * (480 * 200 + 20)], 70);
});

// JPEG 1x1
const jpg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
const fontBytes = readFileSync(new URL('../public/vendor/NotoSans_400Regular.ttf', import.meta.url));
const page = { jpg, words: [{ t: 'Nguyễn', x: 0.1, y: 0.1, w: 0.2, h: 0.03 }] };

test('khoảng trang', () => {
  assert.deepEqual(parseRanges('1-3, 5', 5), [0, 1, 2, 4]);
  for (const bad of ['', '0', '6', '3-1', 'a', '1-']) assert.throws(() => parseRanges(bad, 5));
});
test('ghép, tách và chặn file có mật khẩu', async () => {
  const bytes = await buildPdf([page, page], { title: 'a', fontBytes });
  const merged = await mergePdfs([{ name: 'a', bytes }, { name: 'b', bytes }]);
  assert.equal((await PDFDocument.load(merged)).getPageCount(), 4);
  assert.equal((await PDFDocument.load(await extractPages({ name: 'm', bytes: merged }, '2-4'))).getPageCount(), 3);
  const locked = await buildPdf([page], { title: 'a', password: 'bí mật', fontBytes });
  await assert.rejects(mergePdfs([{ name: 'x', bytes: locked }]), /mật khẩu/);
  await assert.rejects(PDFDocument.load(locked));
  await assert.rejects(mergePdfs([{ name: 'x', bytes: new Uint8Array([1, 2]) }]), /Không đọc được/);
});
