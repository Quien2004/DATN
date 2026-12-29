# Kiểm kê chỉ đọc · 29/12/2026

API Web công khai cấu hình trong dự án: GET /station/node01 trả 200, có latest, hourly, forecasts (24), quality và history. Mẫu quan sát 07:19:24 UTC. Đây không phải bằng chứng về lịch job 24/7 hay khóa DB. Không lưu payload.
Local không có .env, deploy/private hoặc models. Cổng trong .env.example (5433) và tunnel 15432 không nhận kết nối. Không dùng dịch vụ ở cổng khác khi chưa xác định đúng DB.

Đối chiếu [sai khác mã](research.md). Khi có kết nối chỉ đọc tới DB đích, kiểm tra information_schema.columns, pg_indexes của forecasts, các nhóm theo device_id, run_source, weather_source, issued_at, origin_utc, model; đếm distinct horizon_h và đối chiếu nhật ký job theo giờ. Nếu thiếu run_source không chạy truy vấn phụ thuộc cột này. Chưa sửa schema, chưa xác nhận quyền, lịch chạy, script trên VPS hay tính liên tục 24h.
