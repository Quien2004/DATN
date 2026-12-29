# Nhịp Thở V2 — Kế hoạch sửa giao diện và tổ chức lại mã nguồn

**29/12/2026 · Đang triển khai · [Điểm tiếp tục](progress.md).** Đường dẫn trong checklist tính từ gốc kho DATN. Chỉ đánh dấu xong khi có bằng chứng kiểm thử. [TODO hiện tại](../../TODO.md) vẫn theo dõi phần nghiên cứu, phần cứng và báo cáo.

**Mốc demo đầu tiên:** mở trang Tổng quan trên điện thoại và laptop, biết trạm nào đang đo, dữ liệu mới đến đâu, chỉ số nào đáng chú ý và diễn biến 24 giờ. Làm bản này trước khi chuyển chatbot, admin hoặc di chuyển thư mục cũ. Bản dùng dữ liệu mẫu phải có nhãn “Dữ liệu minh họa”; không tự chuyển sang mẫu khi API lỗi.

## Phạm vi và nguyên tắc

- Next.js App Router + TypeScript cho Web; FastAPI là lớp đọc PostgreSQL dùng chung. Duy trì Expo native và Streamlit trong lúc chuyển. Không đổi firmware, huấn luyện lại mô hình hay di chuyển DB chỉ để đổi UI.
- Không có đặc tả hoặc quy ước chuyển đổi riêng trong kho. Các mã REQ bên dưới nhóm mục tiêu đã trao đổi, không phải tính năng bổ sung. Ưu tiên bảo toàn nghiệp vụ, đường dẫn API và dữ liệu cá nhân. [Các điểm đã đối chiếu](research.md).
- **Thứ tự:** 1 → 2 → 3 cho bản demo dữ liệu thật. Có thể làm T006–T007 ngay sau T003 bằng mẫu. Sau 3, làm 4 và 5 độc lập. Chuyển Web ở 6 sau 4; chỉ thay Streamlit khi 5 đã đạt. Nếu sát hạn bảo vệ, dừng ở bản demo song song, giữ nguyên đường dẫn đang phục vụ người dùng.

## 1. Chốt hiện trạng và dựng khung · P0 · REQ-001

- [x] T001 [Plan:1.1] Lập bảng màn hình, thao tác, API, khóa lưu trữ, thông báo và lệnh chạy cũ trong `docs/v2/baseline.md`. Lưu ảnh trước sửa ở 390 và 1440 px; chạy lại bộ test JS và Python, ghi cả lỗi môi trường. [Source: mobile/App.js] [Source: dashboard/app.py]
- [ ] T002 [Plan:1.1] So sánh chỉ đọc schema, khóa duy nhất, nguồn chạy, số mốc mỗi lần phát hành và lịch job local/VPS; ghi sai khác vào `docs/v2/data-audit.md`. Kiểm kê script triển khai thiếu, không chạy deploy để thử. [Source: src/log_forecast.py] [Source: src/forecast_snapshot.py] [Source: deploy/vps.py]
- [x] T003 [P] [Plan:1.1] Tạo `apps/web/package.json`, `apps/web/src/app/layout.tsx`, cấu hình TypeScript nghiêm ngặt, Tailwind và lệnh dev/build/test trong `apps/web/README.md`. Không đổi lockfile và lệnh chạy Expo.

**Đạt khi:** Web build độc lập; xác định được dữ liệu nào có thể dùng thật, dữ liệu nào còn thiếu. Mốc đối chiếu JS đã quan sát: 93/93, không thay cho kiểm thử trình duyệt.

## 2. Một nguồn dữ liệu chính thức · P0 · REQ-002

- [x] T004 [Plan:2.1] Tạo `apps/api/app/modules/stations/repository.py` và `schemas.py`; dùng lại truy vấn đọc, tách phần tạo SHAP khỏi request. Đọc bản XGB đủ 1–24h cùng issued_at và origin_utc, không trộn lần chạy hoặc lấy chạy bù. Nếu schema thiếu, lập migration tương thích riêng sau sao lưu và thử phục hồi; không tự gắn nhãn dữ liệu cũ. [Source: deploy/mobile_read.py#snapshot,explanations] [Source: src/forecast_snapshot.py]
- [x] T005 [Plan:2.1] Tạo `apps/api/app/main.py`, `apps/api/app/modules/stations/router.py` và `apps/api/tests/test_stations.py`. Phục vụ GET /api/v1/stations/{id}/snapshot, /dust và /history?day=YYYY-MM-DD dưới cùng tiền tố trạm. Giữ /station/node01, ?day= và /dust qua lớp tương thích hoặc backend cũ. Đối chiếu phản hồi bằng cùng bộ dữ liệu. [Source: mobile/metro.config.js] [Source: deploy/chart_history.py]

**Đạt khi:** kiểm thử đủ/thiếu 24 mốc, hai lần phát hành xen kẽ, chạy bù, ngày UTC+7, mẫu quá 120 giây, mất DB và ngày sai. Dữ liệu thiếu trả trạng thái rõ ràng, không giả thành 0. Nếu chưa xác minh được bộ ghi 24h, vẫn hiển thị số đo thật và báo chưa có dự báo hợp lệ.

## 3. Tổng quan và dự báo responsive · P0 · REQ-003

- [x] T006 [US1] [Plan:3.1] Tạo `apps/web/src/app/globals.css` và `apps/web/src/components/layout/AppShell.tsx`. Dùng font hỗ trợ tiếng Việt, thang chữ/khoảng cách thống nhất, màu trạng thái kèm chữ. Desktop có điều hướng ngang, nội dung hai cột; mobile một cột, ưu tiên cảnh báo và số đo, không ép desktop vào 560px. [Source: mobile/App.js#Main]
- [x] T007 [US1] [Plan:3.1] Ghép `apps/web/src/app/page.tsx` từ các khối trong `apps/web/src/features/air-quality/` và `features/forecast/` cùng cấp. Đầu trang: trạm, thời điểm đo, cảnh báo, AQI và khuyến nghị; tiếp theo PM2.5, PM10, nhiệt độ, độ ẩm và biểu đồ. Phân biệt AQI ước tính tức thời, NowCast theo giờ và dự báo quy đổi PM2.5. [Source: mobile/App.js#Home] [Source: mobile/today.mjs#todayView]
- [x] T008 [US1] [Plan:3.1] Nối `apps/web/src/features/air-quality/useStation.ts` với API. Làm mới cảnh báo 10 giây, snapshot 60 giây; dừng khi ẩn, tải lại khi quay về, tránh ghi đè mẫu mới bằng mẫu cũ. Hiển thị đang tải, mất kết nối, dữ liệu cũ, thiếu cảm biến và nút thử lại. [Source: mobile/useStation.js]
- [x] T009 [US1] [Plan:3.1] Viết `apps/web/tests/overview.spec.ts`; chụp ảnh đối chiếu tại 360, 390, 768, 1440 px. Kiểm tra bàn phím, chữ lớn, tràn ngang, nhãn đơn vị, khoảng trống biểu đồ, cảnh báo bụi ưu tiên và không gợi ý giờ ra ngoài khi dự báo cũ.

**Đạt khi:** demo với API thật, đối chiếu cùng timestamp và giá trị với nguồn; ngắt mạng rồi phục hồi không cần tải lại trang. Không hiển thị số cũ như dữ liệu trực tiếp.

## 4. Hoàn thiện Web và tách logic Expo · P1 · REQ-004

- [x] T010 [US2] [Plan:4.1] Tách logic thuần vào `packages/domain/src/index.ts` theo từng nhóm, duy trì module xuất lại cho Expo và chạy test cũ sau mỗi lần. Không đưa React Native, lưu trữ hoặc push vào domain. [Source: mobile/air.mjs] [Source: mobile/outings.mjs] [Source: mobile/assistant/index.mjs]
- [x] T011 [US2] [Plan:4.1] Tạo các trang history, assistant, profile, outings và inbox trong `apps/web/src/app/`. Tách màn hình Expo vào `mobile/src/features/` mà không đổi điểm khởi động. Đối chiếu đổi ngày, hỏi tiếp, lịch lặp, nhật ký, VI/EN, chữ lớn, đọc nội dung và xóa dữ liệu. [Source: mobile/App.js] [Source: mobile/useInbox.js]
- [ ] T012 [US2] [Plan:4.1] Tạo `apps/web/src/lib/storage.ts` và `apps/web/public/sw.js`. Xác minh định dạng khóa cũ trên cùng origin, đọc tương thích trước khi ghi, không xóa bản cũ. Giữ manifest, đăng ký/hủy push, mở thông báo và chống gửi trùng. [Source: mobile/build-hosted.cjs] [Source: mobile/public/sw.js] [Source: mobile/PushSettings.web.js]

**Đạt khi:** nâng cấp thử từ hồ sơ có sẵn vẫn giữ lịch, hội thoại và hộp thư; từ chối quyền thông báo không làm hỏng ứng dụng; Expo vẫn chạy bằng quy trình cũ.

## 5. Quản trị và tác vụ nền · P1 · REQ-005

- [ ] T013 [US3] [Plan:5.1] Xác minh job thực tế trước khi bổ sung. Tách đồng bộ, QC và phát hành dự báo khỏi vòng đời UI; mô tả lịch, khóa chống chạy trùng và phục hồi trong `docs/v2/jobs.md`. [Source: dashboard/auto_sync.py#ensure_synced] [Source: src/log_forecast.py] [Source: src/backfill_forecast.py]
- [ ] T014 [US3] [Plan:5.1] Bảo vệ API quản trị tại `apps/api/app/modules/admin/router.py` và trang `apps/web/src/app/admin/page.tsx`. Chuyển bảng lọc, CSV, khoảng trống, QC, thực đo–dự báo, SHAP và sai số kèm nguồn, số mẫu, kỳ đánh giá. Mô phỏng tách khỏi dự báo chính thức. [Source: dashboard/app.py#render_app,render_what_if] [Source: dashboard/hourly_table.py]

**Đạt khi:** người không có quyền bị chặn cả ở API; số liệu và CSV đối chiếu đúng cùng kỳ; tắt Streamlit trên môi trường thử vẫn có nhật ký 24 giờ, mỗi lần phát hành đủ mốc theo hợp đồng hoặc có lý do bỏ qua.

## 6. Chuyển đổi có thể hoàn tác · P0 trước phát hành · REQ-006

- [ ] T015 [Plan:6.1] Chuẩn bị `infrastructure/nginx/nhiptho.conf` và `docs/v2/release.md`. Chạy V2 ở địa chỉ thử riêng, kiểm tra HTTPS, cấu hình bí mật phía server, health check, giữ API Expo và đường dẫn push. Không dùng script đồng bộ bundle Expo để ghi đè Next.js. [Source: deploy/hosted/sync_app.py] [Source: mobile/StationAccess.js]
- [x] T016 [Plan:6.1] Diễn tập chuyển và quay lại trên môi trường thử; ghi kết quả vào `docs/v2/release.md`. Cập nhật `README.md` với hướng dẫn cài, chạy, test và sơ đồ thư mục. Chỉ di chuyển từng thư mục cũ sau khi sửa các đường dẫn import, script và kiểm tra lại.

**Quay lại nếu** sai số đo cùng thời điểm, mất hồ sơ, lỗi push, Expo không đọc được dữ liệu hoặc API lỗi liên tục. Chuyển proxy về bản trước, khôi phục manifest/service worker tương ứng, kiểm tra lại trạm và Expo. Không phục hồi đè DB đang thu mẫu để xử lý lỗi UI. Chỉ gỡ bản cũ khi đã đối chiếu đủ chức năng.

## Bổ sung giao diện · REQ-003 · 29/12/2026

- [x] UI-01: Cảnh sông Hàn theo giờ, thang AQI có kim, chế độ sáng/tối, bàn phím và điều hướng di động. Không thay dữ liệu hay công thức.
- [x] UI-02: Đối chiếu biểu đồ và giao diện chung, kiểm thử Chrome, build và ảnh thật trước khi bàn giao.

Chọn bố cục “Sông Hàn”: canh trái, ưu tiên lời khuyên cạnh chỉ số, không lặp lại bốn thẻ trắng hoặc dùng bảng quản trị làm trang chủ. Be Vietnam Pro cho chữ và số dạng bảng. Nền đêm #0b1326, mặt bảng #14213a, chữ #f4f8ff, bạc hà #5ce5ce, xanh lam #78b8ff, vàng cầu #ffbf59. Màu AQI chỉ biểu thị cấp độ. Không bịa khoảng tin cậy hay số đo thiếu.

    [Trạm và thời gian                      ]
    [AQI · lời khuyên | Cầu Rồng và sông Hàn]
    [Dự báo tương tác       | Số đo hiện tại]

Trên điện thoại ưu tiên số đo trước dự báo; thanh điều hướng sát đáy, chừa vùng an toàn.

## Sửa trang quản trị · T014

- [x] ADM-01: Chế độ API trạm cho bảng giờ và CSV PM2.5, không giả lập QC. Kiểm tra đăng nhập, chức năng sẵn có, thông báo lỗi và thử với dữ liệu thật.

## Tài khoản và bàn giao · bổ sung T014

- [x] AUTH-01: Argon2id, phiên HttpOnly, giới hạn đăng nhập, phân quyền, TOTP tùy chọn và kho xác thực tách biệt.
- [x] AUTH-02: Tạo tài khoản đầu tiên trên máy cá nhân, đăng nhập, tải lại, đăng xuất và kiểm tra trình duyệt.
- [x] HANDOFF: README tiếng Việt, hướng dẫn cấp quyền, cấu hình VPS, backup, phục hồi, kiểm tra và giới hạn.

## Cấu trúc đích tối thiểu

| Vị trí | Trách nhiệm |
|---|---|
| `apps/web/src/app` | URL, layout, ghép trang; không chứa SQL hoặc thuật toán |
| `apps/web/src/features` | UI, hook, kiểm thử theo chức năng |
| `apps/web/src/components` | Thành phần giao diện dùng chung |
| `apps/api/app/modules` | API, kiểm tra đầu vào, nghiệp vụ và truy vấn |
| `packages/domain` | Quy tắc thuần dùng được trên Web và Expo |
| `mobile`, `src`, `logger`, `firmware` | Giữ đường dẫn cũ trong đợt đầu; không chuyển hàng loạt |

## Đối chiếu mục tiêu và bằng chứng dự kiến

| Mã | Mục tiêu | Bước | Bằng chứng để đóng việc |
|---|---|---|---|
| REQ-001 | Cấu trúc rõ, giữ mốc đối chiếu | 1.1 | T001–T003: baseline, kiểm kê DB, build độc lập |
| REQ-002 | Dữ liệu nhất quán | 2.1 | T004–T005: test truy vấn và hợp đồng API |
| REQ-003 | Giao diện responsive dễ đọc | 3.1 | T006–T009: ảnh trước/sau, test trình duyệt |
| REQ-004 | Giữ tính năng và dữ liệu người dùng | 4.1 | T010–T012: test domain, Expo, nâng cấp hồ sơ, push |
| REQ-005 | Quản trị độc lập, đúng nguồn | 5.1 | T013–T014: nhật ký job, test quyền, so sánh CSV |
| REQ-006 | Chuyển đổi an toàn | 6.1 | T015–T016: biên bản thử chuyển và quay lại |
