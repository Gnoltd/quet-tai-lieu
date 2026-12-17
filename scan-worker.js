importScripts('vendor/opencv.js');
// cv là Promise; module bên trong không được trả thẳng qua Promise khác nên gói trong object.
const ready = Promise.all([self.cv, import('./scan.js')]).then(([cv, scan]) => ({ cv, scan }));

self.onmessage = async ({ data: { id, op, img, corners, filter } }) => {
  try {
    const { cv, scan } = await ready;
    const result = op === 'detect' ? scan.detect(cv, img) : scan.warp(cv, img, corners, filter);
    self.postMessage({ id, result }, result?.data ? [result.data.buffer] : []);
  } catch (e) {
    self.postMessage({ id, error: typeof e === 'number' ? `OpenCV ${e}` : e.message });
  }
};
