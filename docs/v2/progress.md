# Nhịp Thở V2 — điểm tiếp tục

Đọc [kế hoạch](plan.md), [căn cứ](research.md) và bản ghi mới nhất bên dưới trước khi sửa. Kiểm tra git status, giữ thay đổi chưa commit. Không dùng phần trăm bao phủ trong checkpoints làm phần trăm hoàn thành. Sau mỗi đợt ghi: mã việc, thay đổi, lệnh và kết quả, điều chưa xác minh, việc tiếp theo. Không ghi mật khẩu, token, bản dump hoặc thông tin hồ sơ thật.

## 29/12/2026 · Bắt đầu GĐ1

- T001: Node 26.15.0, chạy node --test tests/*.test.mjs từ mobile: 93/93 đạt. Chưa có ảnh đối chiếu.
- T002: chưa có .env, deploy/private, models hoặc data tại bản làm việc. Chưa truy cập VPS. Không khởi chạy script triển khai.
- T003: tạo cấu hình npm độc lập ở apps/web. Tiếp theo: cài gói, kiểm thử nền, kiểm tra nguồn DB và build.

## 29/12/2026 · GĐ1 → GĐ2

- T001 xong: [kiểm kê](baseline.md), ảnh Expo Web thật [390](screens/before-390.png) và [1440](screens/before-1440.png) từ Chrome hồ sơ trống. Thêm watch_forecast trong dashboard/app.py sau khi tái hiện lỗi. .venv/Scripts/python -m pytest tests -q: 13/13 đạt sau sửa. Chưa chạy UI Streamlit.
- T003 xong: từ apps/web, npm install và npm run build thành công (Next 16.5.3). Không đổi khóa Expo. .gitignore bỏ qua dependency, build, môi trường và báo cáo test; tài liệu vẫn được Git nhận.
- T002 một phần: [kiểm kê dữ liệu](data-audit.md). GET công khai trả đủ 24 mốc. Thiếu truy cập DB đích và nhật ký job, không chuyển production.
- Tiếp: T004–T005 dùng nguồn cấu hình tường minh (PostgreSQL chỉ đọc hoặc API Web hiện hữu), T006–T009. Không tự chuyển sang mẫu.

## 29/12/2026 · GĐ2 → GĐ3

- T004–T005: FastAPI apps/api, chế độ STATION_ORIGIN lấy từ Web cũ hoặc STATION_DSN chỉ đọc. Driver psycopg3 bị Windows chặn DLL, đã chuyển về psycopg2-binary cùng dự án cũ. Cấu hình chạy: [README API](../../apps/api/README.md), origin lấy từ deploy/vps.py HOST với https://. Không cần khóa trạm.
- .venv/Scripts/python -m pytest apps/api/tests tests -q: 23 đạt, 1 cảnh báo TestClient. Khởi động uvicorn localhost:8100; kiểm tra thật /snapshot, /dust, /history?day=2026-12-28 trả 200, 24 mốc, lịch sử 1440 mẫu và 24 điểm. Không xác minh PostgreSQL trực tiếp, chưa sửa job/DDL. API Expo cũ giữ riêng. Chỉ chạy cục bộ.
- Tiếp: T006–T009 giao diện và Playwright. Nếu khởi động lại, kiểm tra /api/v1/stations/node01/snapshot trước. T002 còn chờ.

## 29/12/2026 · GĐ3 → GĐ4

- T006–T009 xong: trang tổng quan, dự báo và lịch sử, hero ảnh Cầu Rồng sẵn có, cảnh báo ưu tiên, hai luồng polling, tách AQI mẫu/giờ/dự báo. npm run build đạt, npm test 7/7 trên Chrome. Lần chạy đầu trỏ nhầm server khung cũ ở 3100; đã chạy đúng bản build trên 3000. Khi sửa tiếp phải khởi động lại server build để không kiểm thử nhầm.
- Từ apps/web: node tests/live.mjs với API thật trả 24 dòng dự báo và 15 giờ lịch sử trong ngày ở lúc kiểm tra. Ảnh [360](screens/after-360.png), [390](screens/after-390.png), [768](screens/after-768.png), [1440](screens/after-1440.png). Xem http://127.0.0.1:3000 khi hai server đang chạy.
- Tiếp: T010 chia sẻ logic thuần, T011–T012 màn hình, dữ liệu cũ và push. T002 chưa đủ quyền truy cập dữ liệu vận hành.

## 29/12/2026 · GĐ4

- T010: packages/domain/src có entry TypeScript và các module thuần, mobile giữ các re-export, Metro theo dõi packages/domain. App.js từ 3918 xuống 542 dòng; các màn hình ở mobile/src/features và mobile/src/shared. npm ci mobile, node --test tests/*.test.mjs 93/93 và expo export --platform all (Web/iOS/Android) đạt. Chưa thử trên máy thật.
- T011–T012: các mục Web dùng hash, chat, lịch lặp, nhật ký, hồ sơ, trợ lý VI/EN, chữ lớn, inbox, SW và manifest. Đọc đúng localStorage @nhiptho/ như AsyncStorage Web. Build và 10/10 Playwright đạt cả đọc hồ sơ cũ, từ chối quyền push. Còn kiểm tra push với máy chủ thật, điều hướng thông báo và đối chiếu tính năng. Server Web cũ đã dừng để tránh dùng sai build. API 8100 đang chạy phiên bản GĐ2 qua STATION_ORIGIN.
- Tiếp: GĐ5 admin, tác vụ nền, chuẩn bị triển khai; không thay job trên VPS nếu chưa xác minh T002.

## 29/12/2026 · GĐ4–5 và diễn tập GĐ6 sau đăng xuất

- T011 đã có các luồng Web và tách màn hình Expo. T012 có kiểm thử đăng ký/hủy giả lập, từ chối quyền và click mở #inbox; chưa kiểm thử gửi nhận trên thiết bị thật. 12/12 Playwright đạt. T013: worker độc lập services/pipeline/run.py, mặc định chỉ đọc, khóa PostgreSQL và ghi nguyên bộ 24 mốc; chưa kích hoạt. [Vận hành](jobs.md).
- T014: /admin và API kiểm tra Bearer, lọc/CSV, QC, so sánh giờ, báo cáo, SHAP nếu có, mô phỏng tách riêng. 30/30 Python đạt. Kiểm tra 401 và đăng nhập thật với 15 dòng metrics, lịch sử thật. Chưa có DB trực tiếp để đối chiếu CSV/QC hoặc model để kiểm chứng mô phỏng. Không ghi dữ liệu VPS.
- T016: node tests/rollback.mjs đạt trên localhost cùng origin, dùng Expo Web export sau tách + Next thật; xác nhận giữ hồ sơ/hội thoại giả lập. Không phải diễn tập chuyển DNS hay thay proxy production.
- Sau đăng xuất: 8100 còn chạy API public GĐ2, 8101 API quản trị mới, 3000 production build Next với ADMIN_API trỏ 8101. Mã quản trị cục bộ trong apps/api/.env.local bị Git bỏ qua. Không in mã. Khi khởi động sạch dùng một API mới cho cả hai theo README và build lại Web.

## 29/12/2026 · Điểm tiếp tục sau kiểm thử tích hợp

- T016 hoàn thành trong phạm vi môi trường thử cục bộ: [quy trình quay lại](release.md), [README khởi động](../../README.md), đối chiếu dữ liệu giữa Expo và Web, ảnh sau sửa cập nhật. T015 mới có mẫu Nginx, chưa xác nhận staging HTTPS. VPS, firmware, lịch và DB thật không thay đổi.
- Kiểm tra mới nhất: Python 33/33 (1 cảnh báo TestClient); Expo 93/93; Next build, typecheck và Chrome 12/12; Web thật trả 24 mốc, kiểm tra AQI hiện trên giao diện khớp mẫu; admin 401 khi thiếu khóa, 15 dòng khi xác thực; diễn tập localhost giữ hồ sơ và chat. Thêm cache SHAP khớp lần phát hành và kiểm tra tính tổng, tránh gắn nhãn nguồn không có trong API công khai.
- **Phiên mới:** đọc [status.json](status.json), chạy node scripts/check-v2.mjs, git status và kiểm tra HTTP. Nếu các tiến trình đã tắt, dùng node scripts/start-v2.mjs. Nếu còn chạy, không mở thêm bản trùng. Tại thời điểm ghi: Web 3000, API cũ của phiên thử 8100, API quản trị 8101. Các sửa backend sau khởi động được test bằng pytest, sẽ nạp khi khởi động sạch. Script khởi động đã kiểm tra cú pháp và từ chối khi cổng bận.
- Còn T002, T012, T013, T014, T015: xem mục pending. Ưu tiên xác minh DB và lịch bằng [SQL chỉ đọc](../../scripts/audit-v2.sql). Không xem lỗi thiếu model/DB là dữ liệu 0, không tự chạy publish hay thay proxy. Chưa đẩy Git hoặc phát hành.

## 29/12/2026 · Giao diện Sông Hàn

- Đã khởi động sạch Web 3000 và API 8100 cùng phiên. Đã cài frontend-design và ui-ux-pro-max. UI-01 đang thực hiện, UI-02 chờ kiểm thử; hai mục mở rộng không tính vào 16 nhiệm vụ chuyển đổi.
- UI-01 xong: minh họa SVG theo giờ Việt Nam, thang 6 cấp AQI, giao diện sáng/tối dùng chung cả quản trị và điều hướng đáy. Typecheck đạt. UI-02 đang kiểm tra biểu đồ, ảnh và build.
- UI-02 xong: đường dự báo có điểm theo giờ, ngắt khi thiếu dữ liệu, chọn bằng chạm/chuột/phím mũi tên. Đã chỉnh hình cầu trên tablet và nhãn NowCast trên điện thoại. Giữ ảnh giao diện trước đợt sửa. Bản mới: [1440](screens/river-1440.png), [768](screens/river-768.png), [390](screens/river-390.png), [360](screens/river-360.png), [sáng](screens/river-light-1280.png).
- Build Next và typecheck đạt. Đã đổi bộ chọn đăng nhập trong hai bài test để phân biệt nút với tiêu đề mới. Chrome 13/13 đạt với dữ liệu mô phỏng; kiểm tra riêng trạm thật: 24 mốc dự báo, 16 hàng lịch sử lúc chạy, quản trị trả 401 nếu thiếu mã và 15 dòng khi đăng nhập. Kiểm tra thêm giao diện sáng 320–1280 px ở cỡ 100% và 125%, không tràn ngang.
- Bản đang xem: [Web cục bộ](http://127.0.0.1:3000/), API 8100. Dùng node scripts/start-v2.mjs nếu đã tắt. Không sửa backend, Expo hay VPS trong đợt giao diện. 11/16 mục gốc đã xong; tiếp theo vẫn T002 như [trạng thái](status.json).

## 29/12/2026 · ADM-01

- Tái hiện: metrics trả 200 sau xác thực, hourly trả 503 vì chỉ có API công khai, không có DB và mô hình cục bộ. Đang tách đăng nhập khỏi báo cáo và bổ sung chế độ PM2.5 theo phút.
- ADM-01 hoàn tất cục bộ. Đã thay mã quản trị cục bộ, khởi động lại Web 3000 + API 8100. Xác thực độc lập với báo cáo. Bảng tự tải, lọc ngày/giờ, xuất CSV và phân biệt nguồn. Lỗi từng phần, chỉ mở mô phỏng khi có thư viện và tệp mô hình. [Chế độ dữ liệu](../../apps/api/README.md), [máy tính](screens/admin-1360.png), [điện thoại](screens/admin-390.png).
- Next build, typecheck, Chrome 14/14, Python 34/34 (dùng thư mục tạm mới và -p no:cacheprovider do lỗi quyền cache mặc định). Kiểm tra thật: không mã trả 401, đăng nhập thành công, bảng và CSV 16 dòng giờ, báo cáo 15 dòng, đăng xuất thành công. T014 vẫn chờ đối chiếu PostgreSQL và mô hình, không thay VPS. Bước tiếp theo T002.

## 29/12/2026 · Tài khoản và bàn giao

- AUTH-01 đang thực hiện. Thay Bearer dùng chung bằng tài khoản riêng. Dùng SQLite cho bản cá nhân và PostgreSQL riêng cho xác thực production. Không ghi vào DB trạm.
- AUTH-01 đạt 39/39 Python. Cụm PostgreSQL 18 tạm, độc lập: kiểm tra tạo bảng, đăng nhập HTTPS giả lập, cookie Secure, thoát, pg_dump, phục hồi sang DB mới, đăng nhập và thu hồi quyền. Đã dừng cụm tạm. Không phải kiểm tra VPS. AUTH-02 đang nối Web.
- AUTH-02 đạt Next build, typecheck, 15/15 Chrome. Kiểm thử tích hợp trên kho SQLite tạm: tạo tài khoản, đăng nhập lại, tải lại, xem báo cáo 15 dòng, bảng và CSV 17 dòng từ API thật, đăng xuất và dùng lại cookie bị từ chối. Không tạo tài khoản mặc định. [Khởi tạo](screens/setup-390.png) · [Đăng nhập](screens/admin-login.png). Đang soạn tài liệu bàn giao.
- HANDOFF hoàn tất: [README bàn giao](../../README.md), [hướng dẫn VPS](production.md), mẫu cấu hình API, systemd và Nginx. Đã chạy lại 39/39 kiểm thử Python và build Web. Web 3000 + API 8100 hiện màn hình tạo tài khoản đầu tiên trên máy cá nhân. Không dùng mã quản trị cũ.
- Bản nén NhipTho-source.zip nằm cạnh thư mục DATN, không kèm cấu hình riêng, kho tài khoản, DB trạm, model, thư viện đã cài hoặc lịch sử Git. Đã giải nén vào thư mục tạm, cài mới từ requirements và lockfile: 23/23 kiểm thử API, build Next.js, typecheck và 15/15 Chrome đạt. Bổ sung kiểm tra đích API cục bộ trước khi chạy hai kịch bản đăng nhập thật.
- Hoàn thành 3/3 mục tài khoản và bàn giao. Kế hoạch V2 gốc vẫn 11/16; chưa thay VPS. Tiếp theo T002 kiểm kê DB và lịch job ở môi trường đích; T012–T015 cần bằng chứng thiết bị, worker, mô hình và staging.
