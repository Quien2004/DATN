# Đối chiếu bản cũ · 29/12/2026

| Luồng | Hành vi cần giữ | Nguồn |
|---|---|---|
| Hôm nay | AQI quy đổi từ PM2.5 mẫu ≤120 giây, nhiệt độ, ẩm, ưu tiên cảnh báo bụi, đọc to, khuyến nghị | mobile/App.js, today.mjs |
| Chi tiết | Dự báo theo giờ cùng lần phát hành, cũ sau 2 giờ; đổi ngày, biểu đồ thực đo và dự báo | mobile/assistant/forecast.mjs, chart.mjs |
| Trợ lý | VI/EN, hỏi tiếp theo ngữ cảnh, xóa hội thoại, nhắc lịch | mobile/assistant, App.js |
| Của tôi | Hồ sơ, chữ lớn, lịch lặp, sửa/xóa, nhật ký, đặt lại | mobile/App.js, outings.mjs |
| Thông báo | Hộp thư, quyền hệ thống, nhắc giờ; push Web và native khác nhau | mobile/useInbox.js, reminders.js, PushSettings.web.js |
| Dashboard | Lọc thiết bị, thời gian, biểu đồ PM, QC, AQI, CSV, mô phỏng, kết quả mô hình | dashboard/app.py, hourly_table.py |

API Web cũ: GET /station/node01 (60s), /station/node01/dust (10s), /station/node01?day=YYYY-MM-DD (UTC+7); /station/push/key, /subscribe, /remove dưới cùng tiền tố push. Expo Go có đường /go-api riêng; giữ nguyên.
AsyncStorage: tiền tố @nhiptho/ với station, profile, chat, alarm, exposure, inbox-v1, live-alerts, outing-alerts, forecast-alerts. Không sao chép dữ liệu thật vào Git.

Chạy Expo từ mobile: npm ci rồi npm start. Streamlit từ gốc: streamlit run dashboard/app.py --server.address localhost (có thể kích hoạt đồng bộ, không chạy trên dữ liệu thật chỉ để chụp ảnh).
Mốc JS: 93/93. Python ban đầu thiếu plotly, sau cài còn 12/13 do thiếu watch_forecast. Xem [tiến độ](progress.md) cho kết quả sau sửa.
