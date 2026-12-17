# Quét tài liệu: thiết kế

**Mục đích:** web app cá nhân thay CamScanner, có các tính năng trả phí, không quảng cáo, không watermark, giấy tờ không rời khỏi máy.

**Phạm vi (đã duyệt trong chat):** quét bằng camera hoặc chọn ảnh, tự nhận viền và kéo 4 góc; bộ lọc gốc / nền trắng / xám / đen trắng; xoay, thêm, xoá, sắp xếp trang; OCR Việt + Anh; chữ ký; ghép/tách PDF; xuất PDF tìm kiếm được (có thể đặt mật khẩu), JPG, văn bản; tìm theo tên và nội dung; cài ra màn hình chính, chạy offline.

**Không làm:** tài khoản, đồng bộ, xuất Word/Excel, nhận dạng chữ viết tay.

**Các hướng đã cân nhắc**
- Xử lý hết trong trình duyệt, file tĩnh (chọn): riêng tư, offline, host miễn phí; đổi lại tải lần đầu khoảng 25 MB.
- Server Python xử lý ảnh/OCR: OCR mạnh hơn nhưng phải nuôi server và gửi giấy tờ đi.
- App native: camera tốt nhất nhưng không phải web.

**Ràng buộc:** camera cần HTTPS hoặc localhost. Safari có thể xoá dữ liệu web lâu không mở, nên file quan trọng cần tải về.
