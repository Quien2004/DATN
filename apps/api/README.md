# API chỉ đọc

## Quản trị

Trang [Admin cục bộ](http://127.0.0.1:3000/admin) dùng tên đăng nhập hoặc email, mật khẩu Argon2id và TOTP nếu được bật. Không dùng mã Bearer cũ. Đọc [README bàn giao](../../README.md) và [quy trình VPS](../../docs/v2/production.md).

- Trong /api/v1/admin/auth: GET session, POST setup (chỉ lần đầu trên loopback cá nhân), POST login và POST logout. POST cần Origin chính xác và X-Nhiptho: admin. Cookie HttpOnly, SameSite=Strict, thời hạn 8 giờ; production dùng Secure. Các đường dẫn quản trị khác yêu cầu phiên hợp lệ. GET /api/v1/admin/capabilities trả nguồn và mốc mô phỏng có sẵn.
- Với STATION_ORIGIN, bảng giờ và CSV dùng các phút PM2.5 hợp lệ từ lịch sử trạm. Mỗi phút được tính một lần; không tính phút chưa kết thúc. Cột gap là số phút liên tiếp dài nhất thiếu PM2.5 trong từng giờ (kể cả độ trễ truyền dữ liệu), không kết luận trạm mất kết nối. Không có mẫu nào trong ngày thì trả bảng trống. Không nội suy.
- Với STATION_DSN, bảng dùng bản ghi agg_1min, có thêm PM10, nhiệt độ, độ ẩm và cờ QC. Bộ lọc 45 phút đếm số phút có bản ghi trong chế độ này. Không tự chuyển nguồn nếu DB lỗi.
- Kiểm thử độc lập với tài khoản thật: xem [phát hành](../../docs/v2/release.md). Không chụp ảnh khi dùng tài khoản cá nhân.

## Chọn nguồn

Từ gốc DATN: cài `pip install -r apps/api/requirements.txt` trong môi trường ảo. Chọn đúng một biến môi trường server:

- `STATION_ORIGIN`: origin HTTPS của Web Expo hiện tại, không có đường dẫn. Dùng khi chưa có DB trực tiếp. Không đặt trỏ về V2 sau chuyển đổi nếu đường /station không còn backend cũ.
- `STATION_DSN`: chuỗi kết nối PostgreSQL với tài khoản chỉ đọc. Không lưu giá trị vào Git. Cần bảng measurements, agg_1min, aqi_hourly và schema forecasts 24h. Schema dự báo cũ không được dùng thay dữ liệu đã phát hành.

Chạy cục bộ từ gốc bằng `node scripts/start-v2.mjs` hoặc đặt APP_ENV=local và nguồn trạm rồi chạy `python -m uvicorn apps.api.app.main:app --host 127.0.0.1 --port 8100 --no-proxy-headers`. Kiểm thử `python -m pytest apps/api/tests -q`. Xem /docs. /api/v1/health chỉ đo tiến trình; kiểm tra thêm /api/v1/stations/node01/snapshot để biết nguồn có hoạt động. Không có nguồn hoặc lỗi nguồn trả 503, không giả số đo. Backend cũ tiếp tục phục vụ Expo và push.
