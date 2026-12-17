# Quét tài liệu: kế hoạch

**Spec:** `../specs/2026-12-17-quet-tai-lieu-design.md`
**Kiến trúc:** HTML/JS tĩnh, không bước build. OpenCV chạy trong worker, pdf-lib tạo PDF, Tesseract OCR, IndexedDB lưu trữ. Thư viện nằm trong `vendor/`.

| File | Nhiệm vụ | Kiểm tra |
|---|---|---|
| `public/scan.js` | `detect(cv, img)`, `warp(cv, img, corners, filter)` | ảnh tổng hợp, so góc và độ sáng |
| `public/scan-worker.js` | bọc `scan.js` trong worker | chạy thật trên trình duyệt |
| `public/pdf.js` | `buildPdf`, `mergePdfs`, `extractPages`, `parseRanges` | chữ Việt đọc lại được, mật khẩu, khoảng trang sai |
| `public/ocr.js` | `recognize(blob)` trả `{text, words}` | ảnh chữ Việt |
| `public/db.js` | IndexedDB | lưu, tải lại trang |
| `public/app.js` | giao diện | Playwright: quét đến xuất |
| `public/sw.js` | offline | ngắt mạng rồi tải lại |

**Dễ hỏng nhất:** không nhận ra viền (dùng toàn ảnh); ảnh không đọc được (báo lỗi, giữ các ảnh khác); camera bị từ chối (mời chọn ảnh); PDF đầu vào có mật khẩu (báo rõ); bộ nhớ trình duyệt đầy (báo lỗi, không mất tài liệu cũ).
