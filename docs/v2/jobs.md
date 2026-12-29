# Đồng bộ và dự báo độc lập

**Trạng thái: chưa kích hoạt.** Không lập lịch mới trên VPS trước khi đối chiếu job đang phát hành 24 mốc và xác nhận nguồn nạp dữ liệu. Không chạy song song hai bộ ghi. Bản này chỉ dành cho node01, XGB, schema có run_source, input_features JSON và weather_source. Không chạy trên bảng 3 mốc hoặc dùng mô hình không tin cậy.

1. Dùng môi trường có deploy/requirements.txt, cấu hình DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME ở gốc. Kiểm tra khóa duy nhất và mô hình models/node24, nguồn node-only-24-v2. Tài khoản worker tách biệt tài khoản chỉ đọc của Web.
2. Từ gốc chạy `python -m services.pipeline.run` mặc định chỉ đọc, kiểm tra bộ dự báo và không chạy SCP. Kiểm thử riêng trên DB phục hồi. Xác minh đủ cả 24 mốc, đúng cột và đối chiếu PM với bộ ghi hiện hữu trước khi thay thế.
3. Khi dùng nhánh SCP: đặt NHIPTHO_EXTERNAL_SYNC=1 cho Streamlit và worker, khởi động lại Streamlit để dừng luồng cũ. Chạy một lần mỗi giờ phút 05 bằng scheduler, lệnh `python -m services.pipeline.run --publish --sync-pi`. Nếu dữ liệu đã được logger và QC riêng cung cấp thì bỏ --sync-pi. Không bật SCP trên luồng MQTT. Không tắt đồng bộ cũ trước khi đường thay thế đã kiểm tra.
4. Khóa phiên PostgreSQL 7242401 chống hai worker V2 chạy đồng thời; không khóa job cũ. Mỗi giờ đã có dòng CLI thì dừng để kiểm tra, không tự bù bản lỗi. Thiếu mẫu, mô hình sai, lỗi lệnh hoặc ghi thiếu mốc thì không phát hành. Dữ liệu đã nạp trước bước dự báo vẫn giữ nguyên.
5. Lưu stdout, stderr và timestamp từ scheduler vào nơi riêng, kiểm tra 24 giờ liên tiếp khi Streamlit tắt. Mỗi giờ phải có một bộ 1–24 cùng issued_at/origin_utc hoặc lý do bỏ qua. Đối chiếu /snapshot; kiểm tra không phát lại khi chạy hai lần cùng giờ. Nếu sai, dừng scheduler mới trước rồi mới phục hồi job cũ, bỏ NHIPTHO_EXTERNAL_SYNC và khởi động lại nếu trước đó dùng Streamlit. Không xóa mẫu hoặc gắn nhãn lại lịch sử.

Chưa có thông tin xác nhận lịch, quyền và schema trên VPS. Không coi test mô hình giả lập là kiểm thử vận hành.
