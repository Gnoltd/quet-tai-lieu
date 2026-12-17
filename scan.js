// Xử lý ảnh bằng OpenCV. Góc luôn theo thứ tự: trên-trái, trên-phải, dưới-phải, dưới-trái, toạ độ 0..1.

export const FULL = [[0, 0], [1, 0], [1, 1], [0, 1]];

export function orderCorners(pts) {
  const cx = pts.reduce((s, p) => s + p[0], 0) / 4;
  const cy = pts.reduce((s, p) => s + p[1], 0) / 4;
  const ring = [...pts].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  const start = ring.reduce((best, p, i) => (p[0] + p[1] < ring[best][0] + ring[best][1] ? i : best), 0);
  return [...ring.slice(start), ...ring.slice(0, start)];
}

// OpenCV.js không tự giải phóng bộ nhớ: mọi Mat tạo qua keep() được xoá khi xong.
function scoped(fn) {
  const mats = [];
  try {
    return fn((m) => (mats.push(m), m));
  } finally {
    mats.forEach((m) => m.delete());
  }
}

// img: ImageData đã thu nhỏ (cạnh dài khoảng 480px). Trả về 4 góc, hoặc null nếu không thấy giấy.
export function detect(cv, img) {
  return scoped((keep) => {
    const total = img.width * img.height;
    const src = keep(cv.matFromImageData(img));
    const gray = keep(new cv.Mat());
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);
    const kernel = keep(cv.Mat.ones(3, 3, cv.CV_8U));

    const edges = keep(new cv.Mat());
    cv.Canny(gray, edges, 30, 90);
    cv.dilate(edges, edges, kernel);
    const bright = keep(new cv.Mat());
    cv.threshold(gray, bright, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);

    let best = null;
    let bestArea = total * 0.12;
    for (const mask of [edges, bright]) {
      const contours = keep(new cv.MatVector());
      cv.findContours(mask, contours, keep(new cv.Mat()), cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
      for (let i = 0; i < contours.size(); i++) {
        const hull = keep(new cv.Mat());
        cv.convexHull(keep(contours.get(i)), hull);
        const hullArea = cv.contourArea(hull);
        if (hullArea <= bestArea || hullArea > total * 0.97) continue;
        const perimeter = cv.arcLength(hull, true);
        for (const eps of [0.02, 0.04, 0.06]) {
          const quad = keep(new cv.Mat());
          cv.approxPolyDP(hull, quad, eps * perimeter, true);
          if (quad.rows !== 4) continue;
          const area = cv.contourArea(quad);
          const d = quad.data32S;
          const pts = [0, 2, 4, 6].map((k) => [d[k] / img.width, d[k + 1] / img.height]);
          // Cả 4 góc nằm trên mép ảnh thường là vệt bóng đổ, không phải giấy.
          const onFrame = pts.every((p) => p.some((v) => v < 0.01 || v > 0.99));
          if (area > bestArea && area > hullArea * 0.9 && !onFrame) {
            bestArea = area;
            best = pts;
          }
          break;
        }
      }
    }
    if (!best) return null;
    // Viền dò được nằm hơi ra ngoài mép giấy; thu vào 1% để không dính nền bàn.
    const [cx, cy] = [0, 1].map((k) => best.reduce((s, p) => s + p[k], 0) / 4);
    return orderCorners(best.map(([x, y]) => [cx + (x - cx) * 0.99, cy + (y - cy) * 0.99]));
  });
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Tỉ lệ rộng/cao thật của tờ giấy khi chụp nghiêng (Zhang & He, "Whiteboard scanning", 2004).
// shortcut: coi tâm ống kính ở giữa ảnh, nên ảnh đã cắt lệch trước khi chọn có thể sai tỉ lệ vài %.
function trueRatio(px, width, height) {
  const [tl, tr, br, bl] = px.map(([x, y]) => [x - width / 2, y - height / 2, 1]);
  const diagonal = cross(tl, br);
  const k2 = dot(diagonal, bl) / dot(cross(tr, br), bl);
  const k3 = dot(diagonal, tr) / dot(cross(bl, br), tr);
  const n2 = tr.map((v, i) => k2 * v - tl[i]);
  const n3 = bl.map((v, i) => k3 * v - tl[i]);
  // Tiêu cự suy từ ảnh không ổn định khi chụp gần thẳng; ngoài khoảng hợp lý thì lấy mức của điện thoại.
  const size = Math.hypot(width, height);
  const guess = Math.sqrt(-(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]));
  const f = guess > 0.45 * size && guess < 1.5 * size ? guess : 0.65 * size;
  const length = (n) => Math.hypot(n[0] / f, n[1] / f, n[2]);
  return length(n2) / length(n3);
}

export function outputSize(px, width, height) {
  let w = Math.max(dist(px[0], px[1]), dist(px[3], px[2]));
  let h = Math.max(dist(px[0], px[3]), dist(px[1], px[2]));
  let ratio = trueRatio(px, width, height) || w / h;
  // Sai số nhỏ thì đưa về đúng A4. Ngưỡng 5% để không kéo méo ảnh 4:3.
  if (Math.abs(Math.max(ratio, 1 / ratio) / Math.SQRT2 - 1) < 0.05) ratio = ratio > 1 ? Math.SQRT2 : Math.SQRT1_2;
  if (w / h < ratio) w = h * ratio;
  else h = w / ratio;
  return [Math.max(1, Math.round(w)), Math.max(1, Math.round(h))];
}

// Chia cho nền giấy ước lượng để xoá bóng và ngả màu.
function flatten(cv, keep, channel) {
  const { cols, rows } = channel;
  const scale = Math.min(1, 400 / Math.max(cols, rows));
  const bg = keep(new cv.Mat());
  cv.resize(channel, bg, new cv.Size(Math.max(1, Math.round(cols * scale)), Math.max(1, Math.round(rows * scale))), 0, 0, cv.INTER_AREA);
  cv.dilate(bg, bg, keep(cv.Mat.ones(9, 9, cv.CV_8U)));
  cv.medianBlur(bg, bg, 21);
  cv.resize(bg, bg, new cv.Size(cols, rows), 0, 0, cv.INTER_LINEAR);
  cv.divide(channel, bg, channel, 255);
}

// Kéo nền về trắng hẳn và chữ đậm hơn.
const punch = (mat) => mat.convertTo(mat, -1, 1.35, -70);

export function warp(cv, img, corners, filter) {
  return scoped((keep) => {
    const px = corners.map(([x, y]) => [x * img.width, y * img.height]);
    const [w, h] = outputSize(px, img.width, img.height);
    const src = keep(cv.matFromImageData(img));
    const from = keep(cv.matFromArray(4, 1, cv.CV_32FC2, px.flat()));
    const to = keep(cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, w, 0, w, h, 0, h]));
    const out = keep(new cv.Mat());
    cv.warpPerspective(src, out, keep(cv.getPerspectiveTransform(from, to)), new cv.Size(w, h), cv.INTER_LINEAR, cv.BORDER_REPLICATE);

    if (filter === 'white') {
      const channels = keep(new cv.MatVector());
      cv.split(out, channels);
      const rgb = [0, 1, 2, 3].map((i) => keep(channels.get(i)));
      rgb.slice(0, 3).forEach((c) => (flatten(cv, keep, c), punch(c)));
      const merged = keep(new cv.MatVector());
      rgb.forEach((c) => merged.push_back(c));
      cv.merge(merged, out);
    } else if (filter === 'gray' || filter === 'bw') {
      const gray = keep(new cv.Mat());
      cv.cvtColor(out, gray, cv.COLOR_RGBA2GRAY);
      flatten(cv, keep, gray);
      if (filter === 'bw') cv.threshold(gray, gray, 190, 255, cv.THRESH_BINARY);
      else punch(gray);
      cv.cvtColor(gray, out, cv.COLOR_GRAY2RGBA);
    }
    return { data: new Uint8ClampedArray(out.data), width: w, height: h };
  });
}
