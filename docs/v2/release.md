# Phát hành và quay lại

**Chưa thay đổi VPS.** Không áp dụng cấu hình Nginx trực tiếp khi chưa biết vhost và đường dẫn hiện hành. Tệp [nhiptho.conf](../../infrastructure/nginx/nhiptho.conf) là đoạn ghép vào server TLS, không phải toàn bộ vhost. Không thay proxy nếu máy chủ không dùng Nginx.

## Diễn tập localhost đã thực hiện

- Bản Expo đã tách module: từ mobile, xuất bundle bằng `npx expo export --platform all --output-dir dist`, sau đó chạy `node build-hosted.cjs` một lần trên bản xuất sạch.
- Khởi động Web V2 tại cổng 3000. Từ apps/web chạy `node tests/rollback.mjs`. Máy chủ thử chỉ nghe loopback, đổi nội dung cùng origin từ Expo Web sang Next.js rồi về Expo Web. Dữ liệu hồ sơ và hội thoại là mẫu trong Chrome tạm, không tác động hồ sơ thật. Đã xác nhận chiều đọc dữ liệu cũ, sửa tên trong V2, mở hội thoại ở Expo sau khi quay lại, không có lỗi JavaScript. Không kiểm tra gửi push hoặc HTTPS bằng bước này.
- `node tests/live.mjs`: so AQI với mẫu mới hơn của snapshot/dust, mở dự báo, lịch sử thật và cập nhật ảnh. Sau khi dừng bản đang chạy, từ thư mục Web chạy `node tests/admin-isolated.mjs` với bản build trỏ loopback 8100. Bài thử tự mở Web/API, dùng tài khoản tạm, đọc trạm thật, kiểm tra CSV, phiên và đăng xuất.

## Trước khi chuyển lưu lượng

1. Đối chiếu [kiểm kê](data-audit.md), [truy vấn chỉ đọc](../../scripts/audit-v2.sql), [lịch job](jobs.md). Cần đúng DB, role chỉ đọc và nhật ký bộ ghi. Không dùng job cũ ba mốc thay nguồn 24 mốc.
2. Lưu cấu hình proxy cũ, đường dẫn release, toàn bộ dist Expo, manifest, sw.js, icon, bundle và các route API/Expo Go. Giữ bản đã phát hành độc lập với bản thử. Không ghi đè dist bằng mã Next. Không đưa .env.local, khóa hoặc dữ liệu cá nhân vào release.
3. Chạy API mới ở loopback 8100 và Web ở 3000 dưới tài khoản dịch vụ. Dùng [hướng dẫn VPS](production.md) để cấu hình DB tài khoản riêng, cookie HTTPS và cấp tài khoản qua CLI. Nếu dùng STATION_ORIGIN, bảo đảm /station/ vẫn tới backend cũ, không tạo vòng lặp. Không chuyển /go-api/, /station/push/ hoặc tài nguyên Expo sang Next.
4. Tại staging, xác nhận chứng chỉ, kiểm tra cấu hình Nginx trước reload, thử health, snapshot, dust, history, lỗi 401, CSV so với DB, hồ sơ thử, đăng ký và hủy push trên thiết bị thử. Kiểm tra mở từ thông báo, không lặp, cả khi trang đóng. Kiểm tra Expo Go và kết quả 24 giờ. Chỉ đổi lưu lượng sau khi các phần còn thiếu được xác minh.

## Khi phải quay lại

Nếu trạm ngừng cập nhật, số đo sai, hồ sơ không đọc được, push trùng hoặc Expo lỗi: khôi phục vhost và release tĩnh đã lưu, kiểm tra cấu hình trước reload, trả cả sw.js, manifest và icon về phiên bản cũ tại cùng origin. Kiểm tra lại ở trình duyệt đã từng cài app và hồ sơ mới. Không xóa localStorage, không khôi phục đè DB đang thu mẫu. Job độc lập có quy trình dừng riêng trong jobs.md.
