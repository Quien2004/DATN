# Căn cứ chọn phạm vi V2 — 29/12/2026

- [App.js](../../mobile/App.js#L3748) giới hạn khung chính ở 560px. Thay vì chỉ bỏ giới hạn và kéo giãn bố cục điện thoại, dựng trang Tổng quan riêng trên Next.js. Giữ Expo native để không phải thay đồng thời các tích hợp thiết bị.
- [Metro](../../mobile/metro.config.js) chạy script Python cho dữ liệu LAN. [Bộ đọc](../../deploy/mobile_read.py) có cả truy vấn và kích hoạt SHAP. Tách FastAPI đọc dữ liệu, không khởi chạy tiến trình Python cho từng request từ Next.js.
- [DDL và INSERT cũ](../../src/log_forecast.py#L40) không khai báo run_source; [bộ đọc](../../src/forecast_snapshot.py) lọc run_source='cli' và đủ 24 mốc. [Cấu hình node](../../src/node_inputs.py) dùng 1–24h trong khi [dự báo cũ](../../src/predict.py#L34) dùng 3/6/24h. Đây là khác biệt trong kho, chưa chứng minh DB thật bị lỗi. Không áp tiêu chí 6 dòng/giờ trong [TODO](../../TODO.md) cho luồng mới khi chưa kiểm tra bộ ghi đang chạy.
- [Đóng gói VPS](../../deploy/vps.py#L126) tham chiếu deploy/install.sh, deploy/backup.sh và deploy/mqtt_logger.py không có trong bản làm việc lúc kiểm tra. Xác minh nguồn script trước khi triển khai. Không kết luận VPS thiếu các tệp này.
- [Đồng bộ Web cũ](../../deploy/hosted/sync_app.py) phụ thuộc bundle Expo. Cần luồng phát hành riêng và thử lại push trên cùng origin. Chưa kiểm tra máy chủ, schema thực, giao diện live hoặc ngày bảo vệ.
