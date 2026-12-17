// IndexedDB: "docs" giữ thông tin tài liệu, "blobs" giữ ảnh gốc (o:<id>) và ảnh đã xử lý (p:<id>).
const opening = new Promise((resolve, reject) => {
  const req = indexedDB.open('quet-tai-lieu', 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('docs', { keyPath: 'id' });
    req.result.createObjectStore('blobs');
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

// Chờ transaction hoàn tất, không chỉ request, để chắc chắn dữ liệu đã ghi.
async function run(mode, fn) {
  const tx = (await opening).transaction(['docs', 'blobs'], mode);
  const req = fn(tx.objectStore('docs'), tx.objectStore('blobs'));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const allDocs = () => run('readonly', (docs) => docs.getAll());
export const getBlob = (key) => run('readonly', (_, blobs) => blobs.get(key));

// Ghi tài liệu và ảnh cùng một transaction: hoặc lưu hết, hoặc không đổi gì.
export const save = (doc, put = {}, del = []) =>
  run('readwrite', (docs, blobs) => {
    docs.put(doc);
    for (const [key, blob] of Object.entries(put)) blobs.put(blob, key);
    del.forEach((key) => blobs.delete(key));
  });

export const removeDoc = (doc) =>
  run('readwrite', (docs, blobs) => {
    docs.delete(doc.id);
    doc.pages.forEach((p) => (blobs.delete('o:' + p.id), blobs.delete('p:' + p.id)));
  });
