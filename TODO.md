# TODO – Đồ án IoT giám sát, dự báo và cảnh báo chất lượng không khí tại Đà Nẵng

**29/12/2026 · [Kế hoạch Nhịp Thở V2](docs/v2/plan.md)** — giao diện Next.js, API và cấu trúc mã nguồn. Đối chiếu luồng 3 mốc với 24 mốc trước khi áp dụng tiêu chí số dòng dự báo bên dưới.

**Rà soát ngày 18/12/2026** · Giờ Việt Nam (UTC+7) trừ khi ghi khác · Hạn nộp và bảo vệ chưa xác nhận.

**Việc tiếp theo** là tách dự báo chạy bù khỏi dự báo trực tiếp, sau đó ghi dự báo tự động mỗi giờ để đánh giá trên số đo thật.

- Mục 1 ghi nhận phần đã có trong mã nguồn, dữ liệu hoặc kết quả kiểm thử.
- Mục 2 liệt kê việc cần hoàn tất theo thứ tự ưu tiên. Mục 4 dành cho nâng cấp đề xuất.
- Chỉ đánh dấu [x] khi có bằng chứng hoàn thành. Giữ nguyên dữ liệu gốc trong `measurements`, chỉ thêm bản ghi mới.

## 1. Đã làm và đã kiểm tra

### Thu thập, đồng bộ và xử lý

- [x] Node01 dùng ESP8266, SDS011 và DHT11. Firmware `firmware/node/node/node.ino` kiểm tra checksum SDS011 và gửi JSON qua Serial mỗi 2 giây.
- [x] `logger/serial_logger.py` ghi CSV theo ngày UTC và hỗ trợ PostgreSQL, tự kết nối lại, đệm tối đa 5.000 mẫu. Có `start_logger.bat` để khởi động lại logger trên Windows.
- [x] Đã có dữ liệu từ Raspberry Pi 4 trong `data/raw_pi/` từ 11 đến 18/12. `scripts/pull_from_pi.ps1` hỗ trợ kéo thủ công, nhập cả CSV cũ ở `data/raw/` và chạy QC.
- [x] `dashboard/auto_sync.py` chạy SCP → `logger/import_csv.py` → QC khi mở ứng dụng và lặp sau mỗi lần nghỉ 120 giây. Import bỏ qua khóa trùng (device_id, ts). Dashboard đọc bằng SELECT, tiến trình đồng bộ riêng có ghi DB.
- [x] PostgreSQL 16 chạy trong Docker tại cổng 5433. Đã kiểm tra đủ 5 bảng. `db/init.sql` tạo `measurements`, mã QC và ghi dự báo tạo các bảng còn lại.
- [x] `src/qc.py` gộp phút, gắn 8 cờ, cập nhật `agg_1min`, `aqi_hourly`, `aqi_daily`. Hỗ trợ `--watch 60`, `--since` và `--dry-run`. Độ ẩm >80% và >90% chỉ gắn cờ, chưa hiệu chỉnh PM.
- [x] `src/aqi.py` và `src/aqi_breakpoints.py` dùng US EPA 2024, NowCast 12 giờ. Giờ đủ dữ liệu khi có ≥45 phút hợp lệ, ngày tính theo giờ Việt Nam cần ≥18 giờ hợp lệ.
- [x] Chạy `.venv\Scripts\python.exe tests/test_aqi.py` ngày 18/12, đạt 5/5 nhóm kiểm thử AQI và QC.

### Dashboard và dự báo

- [x] `dashboard/app.py` hiển thị AQI, trạng thái trễ, biểu đồ PM, nhiệt độ/độ ẩm, AQI giờ, bảng ngày, cờ QC và khoảng trống >5 phút. Có xử lý lỗi DB và bản sửa biểu đồ Plotly.
- [x] `dashboard/hourly_table.py` lọc ngày, giờ, số phút và xuất CSV. Có mô phỏng thay đổi đầu vào và xem chỉ số mô hình.
- [x] `src/predict.py` tạo 32 đặc trưng từ 9 mốc cách nhau 3 giờ trong 24 giờ. Kết hợp nhiệt độ/độ ẩm node với gió, mưa, áp suất Open-Meteo và có giá trị dự phòng.
- [x] Dashboard chạy XGBoost, vẽ đường nối thực đo với +3h, +6h, +24h, có bảng cả 3 mốc và cảnh báo PM2.5 ≥35 µg/m³ cho mốc đang chọn. Giao diện hiện dùng bộ chọn thay cho 3 thẻ riêng.
- [x] `src/log_forecast.py` ghi RF và XGBoost vào `forecasts`, bỏ qua dữ liệu cũ hơn 15 phút. `src/backfill_forecast.py` tính lại dự báo quá khứ. Còn vấn đề phân biệt nguồn ở mục 2.

### Dữ liệu ngoài và huấn luyện

- [x] `src/fetch_external.py` tải Open-Meteo. `data/raw/external_README.md` ghi nhận 34.080 giờ từ 01/01/2023 đến 20/11/2026 UTC, gồm 11.360 mốc CAMS gốc.
- [x] `src/features.py` dùng mốc PM gốc 3 giờ cho nhãn và đặc trưng trễ, tính đặc trưng thời tiết theo giờ và kiểm tra rò rỉ dữ liệu tương lai.
- [x] `src/train.py` chia theo thời gian 70/15/15, khoảng cách 24 giờ, TimeSeriesSplit, 3 mô hình cơ sở, RF và XGBoost. Có 6 tệp mô hình, 3 biểu đồ huấn luyện và 15 dòng kết quả trong `reports/metrics.csv`.
- [x] `src/compare_external.py` đã có hai báo cáo tháng 11 trong `reports/so_sanh_*.csv` (7 và 16 dòng, có giờ trùng). Nhận xét DHT11 cao hơn ERA5 khoảng 2,6 °C ngày 26/11 còn sơ bộ.

### Đối chiếu PostgreSQL lúc 22:02 ngày 18/12

| Nội dung | Kết quả |
|---|---|
| Node01 | 386.887 mẫu từ 23:31 ngày 25/11 đến 22:01 ngày 18/12, 12.927 dòng tổng hợp phút |
| Chất lượng | 214/219 giờ đủ phút, 210 giờ có AQI. Từ 12–17/12 mỗi ngày đủ 24 giờ. Ngày 18/12 đang có 22 giờ hợp lệ |
| Gián đoạn lớn | 27/11 08:22 đến 10/12 16:12 và 11/12 05:48 đến 14:05 |
| Dự báo | 507 dòng RF và 507 dòng XGBoost cho 169 mốc phát hành từ 11/12 15:00 đến 18/12 15:00. Tất cả có cùng thời điểm tạo 18/12 15:52:50, phù hợp với một lần chạy bù |

**Sai số MAE của PM2.5 (µg/m³), càng thấp càng tốt.** Cột dữ liệu ngoài lấy từ tập kiểm tra trong `metrics.csv`. Các cột node là kết quả đối chiếu sơ bộ bằng truy vấn chỉ đọc.

| Mốc | XGBoost ngoài | Giảm MAE so với giữ nguyên trên dữ liệu ngoài | Số cặp node mỗi mô hình | Giữ nguyên PM2.5 node | RF node | XGBoost node |
|---|---:|---:|---:|---:|---:|---:|
| +3h | 3,31 | 20,0% | 145 | 4,43 | 4,95 | 4,54 |
| +6h | 4,52 | 26,7% | 145 | 4,85 | 5,09 | 4,61 |
| +24h | 5,64 | 6,5% | 127 | 5,01 | 6,42 | 5,77 |

Quy ước tạm cho node là chọn `valid_anchors = 9`, lấy trung bình PM2.5 trong 60 phút kết thúc tại `target_time` (ít nhất 45 giá trị, đến 22:01 ngày 18/12), dùng `pm25_now` làm mốc so sánh. XGBoost chỉ tốt hơn giữ nguyên ở +6h trong mẫu này. Mỗi hạn dự báo chỉ có một quan sát ≥35 µg/m³. Chưa đủ để kết luận về cảnh báo hoặc hiệu quả vận hành trực tiếp.

## 2. Việc cần thực hiện

### P0 – Bảo đảm dữ liệu và lịch ghi dự báo

- [ ] Tách nguồn chạy bù và trực tiếp. `SUFFIX = ""` trong `src/backfill_forecast.py` khiến cả hai dùng chung tên mô hình và khóa chính. Thêm hậu tố hoặc trường nguồn vào khóa, xác minh và đánh dấu lô cũ sau khi sao lưu. Kiểm thử hai nguồn cùng giờ không chặn nhau khi dùng `ON CONFLICT DO NOTHING`.
- [ ] Lập lịch đồng bộ Pi → import → QC → `src/log_forecast.py` mỗi giờ độc lập với Streamlit. Chưa thấy lịch tương ứng trong Windows Task Scheduler. Kiểm tra 24 giờ liên tiếp, mỗi giờ đủ 6 dòng hoặc có lý do bỏ qua. Phân biệt thời điểm tạo với giờ phát hành làm tròn.
- [ ] Duy trì thu 24/7, kiểm tra tự khởi động lại Pi, đồng hồ NTP và khả năng phục hồi sau mất mạng. Nếu nhập bù quá 3 ngày, chạy QC với `--since YYYY-MM-DD` theo UTC từ ngày thiếu.
- [ ] Sao lưu định kỳ bằng `pg_dump`, giữ CSV riêng, thử phục hồi vào DB thử nghiệm. Kiểm tra khoảng trống hằng tuần.
- [ ] Xác nhận vị trí DHT11, tách nguồn nhiệt và che nắng mưa nếu cần. Ghi ngày thay đổi, vị trí, độ cao và ảnh lắp đặt.

### P1 – Kiểm chứng kết quả trước khi viết kết luận

- [ ] Viết script tái lập bảng MAE ở trên. Tách chạy bù và trực tiếp, kiểm tra cờ QC, độ phủ từng mốc, nguồn thời tiết, số cặp, MAE, RMSE, độ lệch và cảnh báo theo từng hạn. So sánh với giữ nguyên trên cùng tập giờ.
- [ ] Chạy lại `src/compare_external.py` với cả `"data/raw/20*.csv"` và `"data/raw_pi/20*.csv"` khi nguồn ngoài có dữ liệu tương ứng. Sau 2–3 tuần, phân tích riêng mốc CAMS gốc, ngày/đêm, độ ẩm và trung vị độ lệch. Đánh giá nhu cầu hiệu chỉnh CAMS → node trên giai đoạn kiểm tra độc lập.
- [ ] Chặn hoặc gắn nhãn dự báo khi dữ liệu dashboard cũ, thiếu nhiều mốc hoặc dùng thời tiết mặc định. Hiện một mốc chỉ cần PM2.5 **hoặc** PM10 là được tính. Kiểm tra đủ phút cho từng chất.
- [ ] Ghi rõ AQI dự báo chỉ quy đổi từ PM2.5, phân biệt với AQI NowCast quan trắc. Ghi nguồn chỉ số MAE/RMSE/R² trên giao diện và kiểm tra kỳ trung bình khi so sánh với quy chuẩn.
- [ ] Bổ sung kiểm thử import trùng, mất kết nối, thiếu mô hình, thiếu thời tiết, ngưỡng 35, dữ liệu cũ, chạy bù và luồng Pi → DB → dashboard. Thử demo khi mất mạng.

## 3. Báo cáo và bảo vệ
- [ ] Chương tổng quan và cơ sở lý thuyết (AQI US EPA, NowCast, cảm biến SDS011/DHT11, CAMS/ERA5)
- [ ] Chương thiết kế phần cứng và kiến trúc hệ thống (vẽ sơ đồ khối)
- [ ] Chương phần mềm: thu dữ liệu, QC, dashboard
- [ ] Chương mô hình dự báo: phương pháp chống rò rỉ, kết quả, hạn chế
- [ ] Chương kết quả đo thực tế và so sánh với nguồn tham chiếu
- [ ] Chương kết luận và hướng phát triển
- [ ] Làm slide và tập demo (mở sẵn dashboard, 3 biểu đồ trong `reports/`, bảng `metrics.csv`)
- [ ] Ghi nguồn đầy đủ (Open-Meteo, CAMS, ERA5, US EPA), xem `data/raw/external_README.md`

---

## 4. Nâng cấp đề xuất

- [ ] **Độ tin cậy** – Sửa firmware để báo thiếu PM khi SDS011 ngừng gửi khung hợp lệ, tránh phát lại giá trị cũ. Kiểm thử bằng cách giả lập mất khung.
- [ ] **Đồng bộ** – Đưa địa chỉ Pi và đường dẫn vào cấu hình, tạo thư mục đích khi cài mới, chỉ kéo tệp thay đổi, kiểm tra mã thoát QC trong PowerShell và làm mới cả biểu đồ sau đồng bộ.
- [ ] **Khả năng cài lại** – Bổ sung README, danh sách thư viện có phiên bản, `.env.example` không chứa bí mật và hướng dẫn phục hồi mô hình. Sửa `--dry-run` của hai script dự báo vì hiện vẫn thực thi và commit DDL.
- [ ] **Mô hình** – Thử khoảng dự báo phân vị, tối ưu ngưỡng trên tập validation và đánh giá lại trên tập test. Recall XGBoost +24h trên dữ liệu ngoài hiện khoảng 19,6%.
- [ ] **Cảnh báo** – Telegram khi AQI hoặc dự báo vượt ngưỡng, node mất dữ liệu và phục hồi. Có chống gửi lặp.
- [ ] **Thực nghiệm** – Tìm trạm tham chiếu theo giờ tại Đà Nẵng, phân tích hoa gió ô nhiễm. Nếu có thiết bị, đặt node thứ hai cạnh node01 một tuần trước khi di chuyển, thử SHT31/BME280 và SSD/RTC cho Pi.

Hướng phát triển chỉ đưa vào báo cáo gồm MQTT, ESP32, OTA, WiFiManager, nội suy không gian hoặc LUR khi đủ node và hiệu chuẩn SDS011 khi có trạm chuẩn đo song song.

## 5. Kế hoạch và thông tin còn thiếu

| Thời gian đề xuất | Kết quả cần có |
|---|---|
| 18–23/12 | Tách nguồn, xác nhận lịch ghi 24 giờ, sao lưu, viết kiến trúc hệ thống |
| 24–30/12 | Đánh giá trên node, so sánh nguồn ngoài, viết chương kết quả và hạn chế |
| 31/12–10/01/2027 | Chốt mã, báo cáo, slide và tập demo theo hạn thực tế |

- [ ] Xác nhận ngày nộp, ngày bảo vệ và yêu cầu của giảng viên về số node, chức năng dự báo.
- [ ] Xác nhận thiết bị bổ sung hiện có và phạm vi nâng cấp sẽ triển khai.

## 6. Nhật ký

| Ngày | Việc đã làm |
|---|---|
| 25/11 | Viết logger, bắt đầu thu dữ liệu node01 |
| 26/11 | Tải dữ liệu ngoài, huấn luyện mô hình, viết QC/AQI và dashboard |
| 27/11 | Sửa dashboard (biểu đồ đường), thêm `qc.py --watch` |
| 27/11 – 10/12 | Logger bị ngắt, không có dữ liệu |
| 10/12 | Chạy `compare_external.py` (16 giờ), thảo luận hướng mở rộng đồ án, tạo file TODO này |
| 18/12 | Rà soát mã, CSV, mô hình và PostgreSQL. Chạy lại 5 nhóm kiểm thử, đối chiếu dự báo với node và cập nhật ưu tiên. |
