import { h, button, toast, busy, dialog } from './ui.js';
import * as store from './store.js';
import { FULL, orderCorners } from './scan.js';

const { docs } = store;
const app = document.getElementById('app');
const FILTERS = { none: 'Gốc', white: 'Nền trắng', gray: 'Xám', bw: 'Đen trắng' };

// ---- điều hướng ----

let leave = []; // dọn dẹp khi rời màn hình: tắt camera, thu hồi URL ảnh
let visit = 0;
const go = (path) => (location.hash = '#/' + path);

async function route() {
  leave.forEach((fn) => fn());
  leave = [];
  const turn = ++visit;
  const [name = '', id, pid] = location.hash.slice(2).split('/');
  const doc = docs.get(id);
  const page = doc?.pages.find((p) => p.id === pid);
  let view;
  if (name === 'cam') view = cameraView(doc);
  else if (name === 'doc' && doc) view = await docView(doc);
  else if (name === 'page' && page) view = await pageView(doc, page);
  else if (name === 'crop' && page) view = await cropView(doc, page);
  else view = await libraryView();
  if (turn !== visit) return;
  app.className = name || 'lib';
  app.replaceChildren(...view);
}

async function blobUrl(kind, page) {
  const url = URL.createObjectURL(await store.getImage(kind, page));
  leave.push(() => URL.revokeObjectURL(url));
  return url;
}

const back = (path, label) => h('a', { href: '#/' + path, className: 'back' }, '‹ ' + label);

// ---- thư viện ----

const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase();

async function libraryView() {
  const sorted = [...docs.values()].filter((d) => d.pages.length).sort((a, b) => b.updated - a.updated);
  const cards = await Promise.all(
    sorted.map(async (d) => {
      const el = h('a', { href: '#/doc/' + d.id, className: 'card' },
        h('img', { src: await blobUrl('p', d.pages[0]), alt: '' }),
        h('strong', {}, d.name),
        h('small', {}, `${d.pages.length} trang, ${new Date(d.updated).toLocaleDateString('vi-VN')}`));
      return { el, text: plain([d.name, ...d.pages.map((p) => p.text ?? '')].join('\n')) };
    }));
  const none = h('p', { className: 'empty', hidden: true }, 'Không tìm thấy. Nội dung chỉ tìm được ở tài liệu đã nhận dạng chữ.');
  const filter = (e) => {
    const q = plain(e.target.value.trim());
    cards.forEach((c) => (c.el.hidden = !c.text.includes(q)));
    none.hidden = cards.some((c) => !c.el.hidden);
  };
  return [
    h('header', {}, h('h1', {}, 'Tài liệu'), button('Công cụ PDF', toolsDialog, 'quiet')),
    cards.length
      ? h('input', { type: 'search', placeholder: 'Tìm theo tên hoặc nội dung', 'aria-label': 'Tìm tài liệu', oninput: filter })
      : h('div', { className: 'empty' }, h('p', {}, 'Chưa có tài liệu nào.'), h('p', {}, 'Bấm Quét để chụp giấy tờ, hoặc chọn ảnh có sẵn. Mọi thứ chỉ nằm trên máy này.')),
    h('div', { className: 'grid' }, cards.map((c) => c.el)),
    none,
    h('footer', {}, addButtons(null)),
  ];
}

// doc = null thì tạo tài liệu mới
function addButtons(doc) {
  const input = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => importImages(doc, [...input.files]) });
  return [button('Quét', () => go('cam/' + (doc?.id ?? 'new')), 'scan'), button('Chọn ảnh', () => input.click()), input];
}

async function importImages(doc, files) {
  if (!files.length) return;
  const errors = [];
  await busy('Đang xử lý ảnh…', async (show) => {
    doc ??= store.createDoc();
    for (const [i, file] of files.entries()) {
      show(`Đang xử lý ảnh ${i + 1}/${files.length}`);
      // Một ảnh hỏng không làm mất các ảnh còn lại.
      await store.addPage(doc.id, file).catch((e) => {
        if (e.name === 'QuotaExceededError') throw e;
        errors.push(e.message);
      });
    }
  });
  if (errors.length) toast(errors.join(' '));
  if (!docs.get(doc.id).pages.length) return docs.delete(doc.id);
  location.hash === '#/doc/' + doc.id ? route() : go('doc/' + doc.id);
}

// ---- camera ----

function cameraView(doc) {
  const video = h('video', { autoplay: true, muted: true, playsInline: true });
  const outline = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.append(outline);
  const hint = h('p', { className: 'hint', role: 'status' }, 'Đang mở camera…');
  const shutter = button('', capture, 'shutter', { 'aria-label': 'Chụp', disabled: true });
  const done = button('Xong', finish, 'scan', { disabled: true });
  let count = 0;
  let saving = Promise.resolve();
  let stopped = false;
  let stream;
  leave.push(() => {
    stopped = true;
    stream?.getTracks().forEach((t) => t.stop());
  });

  async function start() {
    try {
      if (!navigator.mediaDevices) throw new Error('insecure');
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
    } catch (e) {
      hint.textContent = {
        NotAllowedError: 'Trình duyệt chưa được phép dùng camera. Hãy cấp quyền trong cài đặt trang, hoặc quay lại và bấm Chọn ảnh.',
        NotFoundError: 'Máy này không có camera. Hãy quay lại và bấm Chọn ảnh.',
      }[e.name] ?? (window.isSecureContext ? 'Không mở được camera. Hãy quay lại và bấm Chọn ảnh.' : 'Camera chỉ chạy trên địa chỉ HTTPS. Hãy quay lại và bấm Chọn ảnh.');
      return;
    }
    if (stopped) return stream.getTracks().forEach((t) => t.stop());
    video.srcObject = stream;
    await video.play().catch(() => {});
    while (!stopped) {
      if (video.videoWidth) {
        const corners = await store.detect(video).catch(() => null);
        shutter.disabled = false;
        svg.setAttribute('viewBox', `0 0 ${video.videoWidth} ${video.videoHeight}`);
        outline.setAttribute('points', (corners ?? []).map(([x, y]) => [x * video.videoWidth, y * video.videoHeight]).join(' '));
        if (!count) hint.textContent = corners ? 'Đã thấy giấy, bấm để chụp' : 'Đưa cả tờ giấy vào khung hình';
      }
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  async function capture() {
    const shot = await store.toCanvas(video);
    doc ??= store.createDoc();
    const { id } = doc;
    count++;
    video.animate([{ opacity: 0.2 }, { opacity: 1 }], 250);
    done.disabled = false;
    done.textContent = `Xong (${count})`;
    hint.textContent = `Đã chụp ${count} trang, chụp tiếp hoặc bấm Xong`;
    saving = saving.then(() => store.addPage(id, shot)).catch((e) => toast(e.message));
  }

  async function finish() {
    await busy('Đang xử lý trang…', () => saving);
    if (docs.get(doc.id).pages.length) location.replace('#/doc/' + doc.id);
    else docs.delete(doc.id);
  }

  start();
  return [
    h('div', { className: 'viewfinder' }, video, svg),
    hint,
    h('footer', {}, h('a', { href: doc ? '#/doc/' + doc.id : '#/', className: 'btn' }, 'Huỷ'), shutter, done),
  ];
}

// ---- tài liệu ----

async function docView(doc) {
  const pages = await Promise.all(
    doc.pages.map(async (p, i) =>
      h('a', { href: `#/page/${doc.id}/${p.id}`, className: 'card' }, h('img', { src: await blobUrl('p', p), alt: `Trang ${i + 1}` }), h('small', {}, `Trang ${i + 1}`))));
  const name = h('input', {
    className: 'title', value: doc.name, 'aria-label': 'Tên tài liệu', enterKeyHint: 'done',
    onkeydown: (e) => e.key === 'Enter' && name.blur(),
    onchange: () => ((name.value = name.value.trim() || doc.name), store.rename(doc.id, name.value).catch((e) => toast(e.message))),
  });
  const remove = async () => {
    if (!confirm(`Xoá "${docs.get(doc.id).name}" và ${doc.pages.length} trang? Không khôi phục được.`)) return;
    await busy('Đang xoá…', () => store.deleteDoc(doc.id));
    location.replace('#/');
  };
  return [
    h('header', {}, back('', 'Tài liệu'), button('Xoá', remove, 'quiet danger')),
    name,
    h('div', { className: 'grid' }, pages),
    h('footer', {}, addButtons(doc), button('Nhận dạng chữ', () => showText(doc.id)), button('Xuất file', () => exportDialog(doc.id))),
  ];
}

async function recognizeAll(id, show) {
  const { recognize } = await import('./ocr.js');
  const { pages } = docs.get(id);
  for (const [i, page] of pages.entries()) {
    if (page.text != null) continue;
    show(`Đang nhận dạng chữ trang ${i + 1}/${pages.length}`);
    const blob = await store.getImage('p', page);
    const { width, height } = await createImageBitmap(blob);
    await store.setText(id, page.id, await recognize(blob, width, height));
  }
}

const textOf = (id) => docs.get(id).pages.map((p) => p.text ?? '').join('\n\n').trim();

async function showText(id) {
  await busy('Đang chuẩn bị nhận dạng chữ…', (show) => recognizeAll(id, show));
  if (docs.get(id).pages.some((p) => p.text == null)) return;
  const area = h('textarea', { value: textOf(id) || 'Không thấy chữ nào.', readOnly: true, rows: 16, 'aria-label': 'Văn bản nhận dạng được' });
  const copy = () => navigator.clipboard.writeText(area.value).then(() => toast('Đã sao chép'), () => (area.select(), toast('Không sao chép tự động được, hãy chép phần đã chọn.')));
  dialog('Văn bản', area, h('div', { className: 'actions' }, button('Sao chép', copy, 'scan')));
}

// ---- xuất file ----

const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
const PDF = 'application/pdf';

function exportDialog(id) {
  const doc = docs.get(id);
  const format = h('select', { onchange: () => (pdfOnly.hidden = format.value !== 'pdf') },
    h('option', { value: 'pdf' }, 'PDF'), h('option', { value: 'jpg' }, 'Ảnh JPG, mỗi trang một file'), h('option', { value: 'txt' }, 'Văn bản (TXT)'));
  const searchable = h('input', { type: 'checkbox', checked: true });
  const password = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'Để trống nếu không cần' });
  const pdfOnly = h('div', {},
    h('label', { className: 'check' }, searchable, 'Tìm và chép được chữ trong PDF'),
    h('label', {}, 'Mật khẩu mở file', password));

  const run = async () => {
    const files = await busy('Đang tạo file…', async (show) => {
      const name = doc.name.replace(/[\\/:*?"<>|]+/g, '-');
      if (format.value === 'txt') {
        await recognizeAll(id, show);
        return [new File([textOf(id)], name + '.txt', { type: 'text/plain' })];
      }
      if (format.value === 'pdf' && searchable.checked) await recognizeAll(id, show);
      show('Đang tạo file…');
      const { pages } = docs.get(id);
      const blobs = await Promise.all(pages.map((p) => store.getImage('p', p)));
      if (format.value === 'jpg') return blobs.map((b, i) => new File([b], `${name} - ${i + 1}.jpg`, { type: 'image/jpeg' }));
      const { buildPdf } = await import('./pdf.js');
      const fontBytes = searchable.checked && (await (await fetch('vendor/NotoSans_400Regular.ttf')).arrayBuffer());
      const input = await Promise.all(pages.map(async (p, i) => ({ jpg: await bytesOf(blobs[i]), words: searchable.checked ? p.words : [] })));
      return [new File([await buildPdf(input, { title: doc.name, password: password.value, fontBytes })], name + '.pdf', { type: PDF })];
    });
    if (files) (el.close(), resultDialog(files));
  };
  const el = dialog('Xuất file', h('label', {}, 'Định dạng', format), pdfOnly, h('div', { className: 'actions' }, button('Tạo file', run, 'scan')));
}

// Tạo xong mới hiện nút lưu: trình duyệt chỉ cho chia sẻ ngay sau một lần bấm.
function resultDialog(files) {
  const urls = files.map((f) => URL.createObjectURL(f));
  const size = (n) => (n > 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' MB' : Math.ceil(n / 1000) + ' KB');
  const share = () => navigator.share({ files }).catch((e) => e.name !== 'AbortError' && toast('Không chia sẻ được, hãy bấm vào tên file để tải về.'));
  const el = dialog('File đã sẵn sàng',
    h('ul', { className: 'files' }, files.map((f, i) => h('li', {}, h('a', { href: urls[i], download: f.name }, 'Tải về ' + f.name), h('small', {}, size(f.size))))),
    navigator.canShare?.({ files }) && h('div', { className: 'actions' }, button('Chia sẻ', share, 'scan')));
  el.addEventListener('close', () => urls.forEach((u) => URL.revokeObjectURL(u)));
}

// ---- công cụ PDF ----

function toolsDialog() {
  let files = [];
  const list = h('ol', { className: 'files' });
  const draw = () =>
    list.replaceChildren(...files.map((f, i) => h('li', {}, f.name, i > 0 && button('Lên', () => ([files[i - 1], files[i]] = [f, files[i - 1]], draw()), 'quiet', { 'aria-label': `Đưa ${f.name} lên trên` }))));
  const mergeInput = h('input', { type: 'file', accept: PDF, multiple: true, onchange: () => ((files = [...files, ...mergeInput.files]), (mergeInput.value = ''), draw()) });
  const splitInput = h('input', { type: 'file', accept: PDF });
  const ranges = h('input', { placeholder: 'Ví dụ: 1-3, 5' });

  const run = async (name, make) => {
    const bytes = await busy('Đang tạo PDF…', async () => make(await import('./pdf.js')));
    if (bytes) (el.close(), resultDialog([new File([bytes], name, { type: PDF })]));
  };
  const read = async (f) => ({ name: f.name, bytes: await bytesOf(f) });
  const merge = () => (files.length < 2 ? toast('Chọn ít nhất 2 file PDF.') : run('Đã ghép.pdf', async (pdf) => pdf.mergePdfs(await Promise.all(files.map(read)))));
  const split = () => {
    const [f] = splitInput.files;
    f ? run(f.name.replace(/\.pdf$/i, '') + ' - tách.pdf', async (pdf) => pdf.extractPages(await read(f), ranges.value)) : toast('Chọn file PDF cần tách.');
  };
  const el = dialog('Công cụ PDF',
    h('h3', {}, 'Ghép PDF'), h('label', {}, 'Chọn các file, theo thứ tự ghép', mergeInput), list, h('div', { className: 'actions' }, button('Ghép', merge, 'scan')),
    h('h3', {}, 'Tách trang'), h('label', {}, 'File PDF', splitInput), h('label', {}, 'Trang cần lấy', ranges), h('div', { className: 'actions' }, button('Tách', split, 'scan')));
}

// ---- một trang ----

async function stage(kind, page, alt) {
  const img = h('img', { src: await blobUrl(kind, page), alt, draggable: false });
  await img.decode();
  const el = h('div', { className: 'stage' }, img);
  el.style.setProperty('--ratio', img.naturalWidth / img.naturalHeight);
  return { el, img };
}

// Kéo bằng chuột/ngón tay; move nhận toạ độ 0..1 trong khung.
function draggable(el, frame, move, end = () => {}) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    el.focus();
    el.setPointerCapture(e.pointerId);
    const onMove = (ev) => {
      const r = frame.getBoundingClientRect();
      move(clamp((ev.clientX - r.left) / r.width), clamp((ev.clientY - r.top) / r.height));
    };
    el.addEventListener('pointermove', onMove);
    const stop = () => (el.removeEventListener('pointermove', onMove), end());
    el.addEventListener('lostpointercapture', stop, { once: true });
  });
}
const clamp = (v) => Math.min(1, Math.max(0, v));
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

async function pageView(doc, page) {
  const i = doc.pages.indexOf(page);
  const { el } = await stage('p', page, `Trang ${i + 1}`);
  const update = async (changes) => (await busy('Đang xử lý…', () => store.updatePage(doc.id, page.id, changes)), route());
  const move = async (step) => (await busy('Đang chuyển…', () => store.movePage(doc.id, page.id, step)), route());
  const remove = async () => {
    if (!confirm(`Xoá trang ${i + 1}? Không khôi phục được.`)) return;
    if (doc.pages.length === 1) return await busy('Đang xoá…', () => store.deleteDoc(doc.id)), location.replace('#/');
    await busy('Đang xoá…', () => store.deletePage(doc.id, page.id));
    location.replace('#/doc/' + doc.id);
  };
  const tools = h('div', { className: 'tools' },
    button('Xoay', () => update({ rot: (page.rot + 90) % 360 })),
    button('Cắt viền', () => go(`crop/${doc.id}/${page.id}`)),
    button('Ký tên', () => signatureDialog((sig) => placeSignature(el, footer, page, sig, update))),
    page.signs.length > 0 && button('Xoá chữ ký', () => update({ signs: [] })),
    button('Lên trước', () => move(-1), '', { disabled: i === 0 }),
    button('Ra sau', () => move(1), '', { disabled: i === doc.pages.length - 1 }),
    button('Xoá trang', remove, 'danger'));
  const filters = h('div', { className: 'segmented', role: 'group', 'aria-label': 'Bộ lọc' },
    Object.entries(FILTERS).map(([key, label]) => button(label, () => key !== page.filter && update({ filter: key }), '', { 'aria-pressed': String(key === page.filter) })));
  const footer = h('footer', {}, filters, tools);
  return [h('header', {}, back('doc/' + doc.id, doc.name), h('span', {}, `${i + 1}/${doc.pages.length}`)), el, footer];
}

// ---- cắt viền ----

async function cropView(doc, page) {
  const { el, img } = await stage('o', page, 'Ảnh gốc');
  let corners = page.corners.map((c) => [...c]);
  const outline = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 1 1');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.append(outline);
  const loupe = h('div', { className: 'loupe', hidden: true });
  loupe.style.backgroundImage = `url(${img.src})`;

  const handles = ['trên trái', 'trên phải', 'dưới phải', 'dưới trái'].map((label, i) => {
    const set = (x, y) => ((corners[i] = [clamp(x), clamp(y)]), draw());
    const handle = button('', null, 'handle', {
      'aria-label': `Góc ${label}, dùng phím mũi tên để chỉnh`,
      onkeydown: (e) => {
        const d = ARROWS[e.key];
        if (d) (e.preventDefault(), set(corners[i][0] + d[0] * 0.005, corners[i][1] + d[1] * 0.005));
      },
    });
    draggable(handle, el, (x, y) => {
      set(x, y);
      // Kính lúp hiện ở phía đối diện vì ngón tay che mất góc đang kéo.
      const zoom = 3 * el.clientWidth;
      loupe.hidden = false;
      loupe.classList.toggle('right', x < 0.5);
      loupe.style.backgroundSize = `${zoom}px auto`;
      loupe.style.backgroundPosition = `${60 - x * zoom}px ${60 - (y * zoom * img.naturalHeight) / img.naturalWidth}px`;
    }, () => (loupe.hidden = true));
    return handle;
  });
  const draw = () => {
    outline.setAttribute('points', corners.join(' '));
    handles.forEach((b, i) => ((b.style.left = corners[i][0] * 100 + '%'), (b.style.top = corners[i][1] * 100 + '%')));
  };
  const reset = (next) => ((corners = next.map((c) => [...c])), draw());
  const auto = async () => {
    const found = await busy('Đang tìm viền…', async () => store.detect(await store.toCanvas(await store.getImage('o', page))));
    found ? reset(found) : toast('Không thấy viền giấy, hãy kéo 4 góc bằng tay.');
  };
  const apply = async () => {
    const ok = await busy('Đang nắn phẳng…', async () => (await store.updatePage(doc.id, page.id, { corners: orderCorners(corners) }), true));
    if (ok) history.back();
  };
  el.append(svg, ...handles, loupe);
  draw();
  return [
    h('header', {}, h('h1', {}, 'Cắt viền')),
    el,
    h('footer', {}, button('Huỷ', () => history.back()), button('Tự nhận viền', auto), button('Lấy cả ảnh', () => reset(FULL)), button('Xong', apply, 'scan')),
  ];
}

// ---- chữ ký ----

function signatureDialog(use) {
  const saved = localStorage.getItem('signature');
  const pad = h('canvas', { width: 900, height: 360, className: 'pad', role: 'img', 'aria-label': 'Khung vẽ chữ ký' });
  const ctx = pad.getContext('2d', { willReadFrequently: true });
  Object.assign(ctx, { lineWidth: 7, lineCap: 'round', lineJoin: 'round', strokeStyle: '#1b2f7a' });
  let last = null;
  draggable(pad, pad, (u, v) => {
    const at = [u * pad.width, v * pad.height];
    ctx.beginPath();
    ctx.moveTo(...(last ?? at));
    ctx.lineTo(...at);
    ctx.stroke();
    last = at;
  }, () => (last = null));
  const pick = (url) => (el.close(), use(url));
  const save = () => {
    const url = trim(pad, ctx);
    if (!url) return toast('Hãy ký vào khung trước.');
    localStorage.setItem('signature', url);
    pick(url);
  };
  const el = dialog('Chữ ký',
    saved && h('button', { type: 'button', className: 'saved', onclick: () => pick(saved) }, h('img', { src: saved, alt: '' }), 'Dùng chữ ký đã lưu'),
    h('p', {}, saved ? 'Hoặc ký mới:' : 'Ký bằng ngón tay hoặc chuột:'), pad,
    h('div', { className: 'actions' }, button('Xoá nét', () => ctx.clearRect(0, 0, pad.width, pad.height)), button('Dùng chữ ký này', save, 'scan')));
}

// Cắt sát nét mực, trả null nếu khung trống.
function trim(canvas, ctx) {
  const { width, height } = canvas;
  const { data } = ctx.getImageData(0, 0, width, height);
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3]) ((x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (y0 = Math.min(y0, y)), (y1 = Math.max(y1, y)));
  if (x1 < 0) return null;
  const out = h('canvas', { width: x1 - x0 + 1, height: y1 - y0 + 1 });
  out.getContext('2d').drawImage(canvas, -x0, -y0);
  return out.toDataURL('image/png');
}

async function placeSignature(el, footer, page, url, update) {
  let [u, v, w] = [0.7, 0.8, 0.3]; // tâm và bề rộng theo tỉ lệ trang đang nhìn
  const img = h('img', { src: url, alt: '', draggable: false });
  await img.decode();
  const mark = button(img, null, 'mark', {
    'aria-label': 'Chữ ký, kéo hoặc dùng phím mũi tên để đặt vị trí',
    onkeydown: (e) => {
      const d = ARROWS[e.key];
      if (d) (e.preventDefault(), ([u, v] = [clamp(u + d[0] * 0.01), clamp(v + d[1] * 0.01)]), draw());
    },
  });
  const draw = () => Object.assign(mark.style, { left: u * 100 + '%', top: v * 100 + '%', width: w * 100 + '%' });
  draggable(mark, el, (x, y) => (([u, v] = [x, y]), draw()));
  const size = h('input', { type: 'range', min: 8, max: 80, value: w * 100, oninput: () => ((w = size.value / 100), draw()) });
  const place = () => {
    const [x, y] = store.unrotate(u, v, page.rot);
    const { clientWidth: W, clientHeight: H } = el;
    update({ signs: [...page.signs, { img: url, ratio: img.naturalHeight / img.naturalWidth, x, y, size: (w * W) / Math.max(W, H), rot: page.rot }] });
  };
  el.append(mark);
  draw();
  mark.focus();
  footer.replaceChildren(h('label', { className: 'size' }, 'Cỡ chữ ký', size), button('Huỷ', route), button('Đặt chữ ký', place, 'scan'));
}

// ---- khởi động ----

try {
  await store.load();
  addEventListener('hashchange', route);
  await route();
  navigator.storage?.persist?.(); // xin trình duyệt đừng tự xoá dữ liệu
  navigator.serviceWorker?.register('sw.js').catch((e) => console.warn('Không bật được chế độ offline', e));
} catch (e) {
  app.replaceChildren(h('p', { className: 'empty' }, 'Không mở được bộ nhớ trình duyệt. Hãy tắt chế độ ẩn danh rồi tải lại trang. ' + e.message));
}
