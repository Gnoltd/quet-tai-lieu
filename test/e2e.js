// Chạy thật trên Chrome với camera giả: quét -> chỉnh -> ký -> OCR -> xuất -> offline.
// SHOTS=<thư mục> để lưu ảnh màn hình.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const PORT = 8791;
const URL_ = process.env.APP_URL ?? `http://127.0.0.1:${PORT}/`; // APP_URL=... để thử bản đã đưa lên mạng
const dir = mkdtempSync(join(tmpdir(), 'quet-'));
const root = new URL('../public', import.meta.url).pathname;
let server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', root], { stdio: 'ignore' });
const step = (s) => console.log('✔', s);

function distance(a, b) {
  let prev = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1]));
    prev = row;
  }
  return prev[b.length];
}

// Tờ giấy nghiêng trên bàn tối, có bóng đổ.
const scene = `<body style="margin:0;width:1600px;height:1200px;background:#4a3a2c;display:grid;place-items:center;overflow:hidden">
<div style="width:720px;height:1018px;background:linear-gradient(100deg,#f4efe2,#b9b2a3);transform:perspective(2400px) rotateX(14deg) rotateZ(-5deg);padding:70px;box-sizing:border-box;font:27px/1.7 Arial;color:#222">
<h1 style="font-size:44px;margin:0 0 20px">HỢP ĐỒNG THUÊ NHÀ</h1><p>Hôm nay, ngày 17 tháng 12 năm 2026, tại Hà Nội.</p><p>Bên A: Nguyễn Văn Đường</p><p>Bên B: Trần Thị Ánh Tuyết</p><p>Giá thuê mỗi tháng là 5.500.000 đồng, thanh toán trước ngày mùng 5.</p></div></body>`;

const launch = (args = []) => chromium.launch({ channel: 'chrome', args });
let browser = await launch();
try {
  const maker = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
  await maker.setContent(scene);
  const photo = join(dir, 'giấy tờ.jpg');
  await maker.screenshot({ path: photo, type: 'jpeg', quality: 92 });
  writeFileSync(join(dir, 'cam.mjpeg'), readFileSync(photo));
  writeFileSync(join(dir, 'hỏng.jpg'), 'không phải ảnh');
  await browser.close();

  browser = await launch(['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${join(dir, 'cam.mjpeg')}`]);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['camera'], acceptDownloads: true, colorScheme: process.env.DARK ? 'dark' : 'light' });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => d.accept());
  const shot = (name) => process.env.SHOTS && page.screenshot({ path: join(process.env.SHOTS, name + '.png') });
  const idle = () => page.waitForFunction(() => !document.querySelector('#busy').open);
  const tap = (name) => page.getByRole('button', { name, exact: true }).click();
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

  await page.goto(URL_);
  await page.getByText('Chưa có tài liệu nào.').waitFor();
  await shot('1-trong');

  // --- camera ---
  await tap('Quét');
  await page.getByText('Đã thấy giấy, bấm để chụp').waitFor();
  await shot('2-camera');
  await tap('Chụp');
  await page.getByText('Đã chụp 1 trang', { exact: false }).waitFor();
  await tap('Chụp');
  await tap('Xong (2)');
  await page.locator('main.doc .card').nth(1).waitFor();
  assert.equal(await page.locator('main.doc .card').count(), 2);
  step('chụp 2 trang bằng camera');

  // --- chọn ảnh, có 1 file hỏng ---
  await page.locator('input[type=file]').setInputFiles([photo, join(dir, 'hỏng.jpg')]);
  await page.getByText('Không đọc được ảnh "hỏng.jpg"', { exact: false }).waitFor();
  await page.locator('main.doc .card').nth(2).waitFor();
  step('chọn ảnh; file hỏng báo lỗi, ảnh tốt vẫn vào');
  await page.getByLabel('Tên tài liệu').fill('Hợp đồng thuê nhà');
  await page.getByLabel('Tên tài liệu').press('Enter');
  await shot('3-tai-lieu');

  // --- trang ---
  await page.locator('main.doc .card').nth(2).click();
  await page.locator('main.page .stage img').waitFor();
  const size = () => page.locator('.stage img').first().evaluate((i) => [i.naturalWidth, i.naturalHeight]);
  const [w, hgt] = await size();
  assert.ok(Math.abs(hgt / w - Math.SQRT2) < 0.08, `tỉ lệ trang ${hgt / w}`);
  await shot('4-trang');
  assert.ok((await overflow()) <= 0, 'tràn ngang');
  for (const f of ['Xám', 'Đen trắng', 'Gốc', 'Nền trắng']) {
    await tap(f);
    await page.locator(`.segmented [aria-pressed=true]:text-is("${f}")`).waitFor();
    await idle();
  }
  step('4 bộ lọc');

  await tap('Cắt viền');
  await page.locator('.handle').nth(3).waitFor();
  await page.waitForTimeout(200);
  const box = await page.locator('.handle').first().boundingBox();
  await page.mouse.move(box.x + 22, box.y + 22);
  await page.mouse.down();
  await page.mouse.move(box.x + 40, box.y + 60, { steps: 4 });
  await shot('5-cat');
  await page.mouse.up();
  await tap('Lấy cả ảnh');
  await tap('Xong');
  await page.locator('main.page .stage img').waitFor();
  await idle();
  assert.deepEqual(await size(), [1600, 1200]);
  await tap('Cắt viền');
  await page.locator('.handle').nth(3).waitFor();
  await tap('Tự nhận viền');
  await idle();
  await tap('Xong');
  await page.locator('main.page .stage img').waitFor();
  await idle();
  assert.deepEqual(await size(), [w, hgt]);
  step('cắt viền: cả ảnh rồi tự nhận lại');

  // --- ký khi trang đang xoay, rồi xoay tiếp: chữ ký phải đi theo trang ---
  await tap('Xoay');
  await page.waitForFunction(() => document.querySelector('.stage img').naturalWidth > document.querySelector('.stage img').naturalHeight);
  await idle();
  await tap('Ký tên');
  const pad = await page.locator('.pad').boundingBox();
  await page.mouse.move(pad.x + 60, pad.y + 90);
  await page.mouse.down();
  for (let i = 1; i < 24; i++) await page.mouse.move(pad.x + 60 + i * 8, pad.y + 70 + 35 * Math.sin(i / 1.6));
  await page.mouse.up();
  await shot('6-ky');
  await tap('Dùng chữ ký này');
  await page.locator('.mark').waitFor();
  await shot('7-dat-chu-ky');
  await tap('Đặt chữ ký');
  await page.getByRole('button', { name: 'Xoá chữ ký' }).waitFor();
  await idle();
  // Tâm vùng mực xanh, theo tỉ lệ trang
  const ink = () => page.locator('.stage img').first().evaluate((img) => {
    const c = Object.assign(document.createElement('canvas'), { width: 400, height: Math.round((400 * img.naturalHeight) / img.naturalWidth) });
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let n = 0, sx = 0, sy = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 2] - d[i] > 50) (n++, (sx += (i / 4) % c.width), (sy += Math.floor(i / 4 / c.width)));
    return n && [sx / n / c.width, sy / n / c.height];
  });
  const near = (got, want) => assert.ok(got && Math.hypot(got[0] - want[0], got[1] - want[1]) < 0.06, `chữ ký ở ${got}, cần ${want}`);
  near(await ink(), [0.7, 0.8]);
  const turns = [[0.2, 0.7], [0.3, 0.2], [0.8, 0.3]];
  for (const want of turns) {
    const before = await page.locator('.stage img').first().getAttribute('src');
    await tap('Xoay');
    await page.waitForFunction((b) => document.querySelector('.stage img').src !== b, before);
    await idle();
    near(await ink(), want);
  }
  await shot('8-da-ky');
  step('chữ ký đúng chỗ ở cả 4 hướng xoay');

  await tap('Lên trước');
  await page.getByText('2/3', { exact: true }).waitFor();
  await idle();
  await page.locator('a.back').click();
  await page.locator('main.doc .card').nth(2).click();
  await page.locator('main.page').waitFor();
  await tap('Xoá trang');
  await page.locator('main.doc .card').nth(1).waitFor();
  assert.equal(await page.locator('main.doc .card').count(), 2);
  step('chuyển và xoá trang');

  // --- OCR ---
  await tap('Nhận dạng chữ');
  const text = await page.getByLabel('Văn bản nhận dạng được').inputValue();
  if (process.env.SHOTS) console.log(text);
  // OCR không bao giờ đúng tuyệt đối: đo tỉ lệ ký tự sai trên cả 2 trang.
  const truth = 'HỢP ĐỒNG THUÊ NHÀ Hôm nay, ngày 17 tháng 12 năm 2026, tại Hà Nội. Bên A: Nguyễn Văn Đường Bên B: Trần Thị Ánh Tuyết Giá thuê mỗi tháng là 5.500.000 đồng, thanh toán trước ngày mùng 5.';
  const wrong = distance(text.replace(/\s+/g, ' ').trim(), `${truth} ${truth}`) / (2 * truth.length);
  assert.ok(wrong < 0.05, `OCR sai ${(wrong * 100).toFixed(1)}%:\n${text}`);
  await shot('9-ocr');
  await tap('Đóng');
  step(`OCR tiếng Việt, sai ${(wrong * 100).toFixed(1)}% ký tự`);

  // --- xuất ---
  const exportFile = async (format, password) => {
    await tap('Xuất file');
    await page.getByLabel('Định dạng').selectOption(format);
    if (password) await page.getByLabel('Mật khẩu mở file').fill(password);
    if (format === 'pdf') await shot('10-xuat');
    await tap('Tạo file');
    const links = page.locator('.files a');
    await links.first().waitFor();
    const saved = [];
    for (const link of await links.all()) {
      const [dl] = await Promise.all([page.waitForEvent('download'), link.click()]);
      const path = join(dir, (password ? 'khoá ' : '') + dl.suggestedFilename());
      await dl.saveAs(path);
      saved.push(path);
    }
    await tap('Đóng');
    return saved;
  };
  const [pdf] = await exportFile('pdf');
  const [locked] = await exportFile('pdf', 'bí mật');
  assert.equal((await exportFile('jpg')).length, 2);
  const [txt] = await exportFile('txt');
  assert.ok(readFileSync(txt, 'utf8').includes('Nguyễn Văn Đường'));
  step('xuất PDF, PDF có mật khẩu, JPG, TXT');

  // --- công cụ PDF ---
  await page.locator('a.back').click();
  await tap('Công cụ PDF');
  await page.getByLabel('Chọn các file', { exact: false }).setInputFiles([pdf, locked]);
  await tap('Ghép');
  await page.getByText('có mật khẩu', { exact: false }).waitFor();
  await tap('Đóng');
  await tap('Công cụ PDF');
  await page.getByLabel('Chọn các file', { exact: false }).setInputFiles([pdf]);
  await page.getByLabel('Chọn các file', { exact: false }).setInputFiles([pdf]);
  await shot('11-cong-cu');
  await tap('Ghép');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.files a').click()]);
  const merged = join(dir, 'ghép.pdf');
  await dl.saveAs(merged);
  await tap('Đóng');
  await tap('Công cụ PDF');
  await page.getByLabel('File PDF', { exact: true }).setInputFiles(merged);
  await page.getByLabel('Trang cần lấy').fill('9');
  await tap('Tách');
  await page.getByText('File có 4 trang', { exact: false }).waitFor();
  await page.getByLabel('Trang cần lấy').fill('2-4');
  await tap('Tách');
  await page.locator('.files a').waitFor();
  await tap('Đóng');
  step('ghép, tách PDF, báo lỗi đúng');

  // --- tìm kiếm không dấu, offline ---
  await page.evaluate(() => navigator.serviceWorker.ready);
  server.kill();
  await context.setOffline(true);
  await page.reload();
  await page.locator('main .card').waitFor();
  await page.getByLabel('Tìm tài liệu').fill('anh tuyet');
  assert.equal(await page.locator('.card:visible').count(), 1);
  await page.getByLabel('Tìm tài liệu').fill('không có đâu');
  assert.equal(await page.locator('.card:visible').count(), 0);
  await page.getByLabel('Tìm tài liệu').fill('');
  await shot('12-thu-vien');
  await page.locator('.card').click();
  await page.locator('main.doc').waitFor();
  await page.locator('input[type=file]').setInputFiles([photo]);
  await page.locator('main.doc .card').nth(2).waitFor();
  await tap('Nhận dạng chữ');
  await page.getByLabel('Văn bản nhận dạng được').waitFor();
  await tap('Đóng');
  await exportFile('pdf');
  step('mất mạng: mở lại, tìm, quét, OCR và xuất PDF vẫn chạy');

  assert.ok((await overflow()) <= 0, 'tràn ngang');
  const unexpected = errors.filter((e) => !/Parameter not found|hỏng|mật khẩu|không hợp lệ|Failed to load resource|ERR_|sw\.js/.test(e));
  assert.deepEqual(unexpected, []);
  console.log('File mẫu:', dir);
} finally {
  await browser.close();
  server.kill();
}
