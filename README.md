# Quét tài liệu

Web app quét giấy tờ cá nhân. Mọi xử lý chạy trong trình duyệt, không có server.

```bash
npm install && npm run vendor   # chỉ cần khi cập nhật thư viện
npm start                       # http://127.0.0.1:8780
npm test                        # phần lõi
npm run e2e                     # chạy thật trên Chrome với camera giả
```

Địa chỉ dùng: https://gnoltd.github.io/quet-tai-lieu/ (nhánh `gh-pages` là bản sao của `public/`). Sau khi commit, cập nhật bằng:

```bash
git push && git subtree push --prefix public origin gh-pages
```

Khi cập nhật `public/vendor`, đổi `VERSION` trong `public/sw.js`.

Tài liệu nằm trong trình duyệt của từng máy. Xoá dữ liệu trang là mất, nên hãy xuất file quan trọng ra.

Thư viện trong `public/vendor`: OpenCV, Tesseract và dữ liệu tiếng Việt/Anh (Apache-2.0), pdf-lib và fontkit (MIT), Noto Sans (OFL-1.1).
