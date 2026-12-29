# Nhịp Thở — Giám sát chất lượng không khí tại Thanh Khê, Đà Nẵng

Nhịp Thở hiển thị số đo bụi mịn, nhiệt độ, độ ẩm, AQI ước tính và dự báo 24 giờ của trạm **node01**. Website dùng Next.js và FastAPI. Người dùng xem dữ liệu mà không cần tài khoản; khu vực quản trị yêu cầu đăng nhập.

**Bạn vừa nhận source?** Đọc mục 1 và 2 để chạy thử. Không cần Raspberry Pi, PostgreSQL, mật khẩu của tác giả hay tệp mô hình để mở bản Web cá nhân. Cần Internet và API trạm đang hoạt động để xem số liệu thật. Muốn tự vận hành trên máy chủ, đọc [hướng dẫn VPS](docs/v2/production.md).

![Tổng quan chất lượng không khí](docs/v2/screens/river-1440.png)

[Điện thoại](docs/v2/screens/river-390.png) · [Giao diện sáng](docs/v2/screens/river-light-1280.png) · [Đăng nhập](docs/v2/screens/admin-login.png) · [Quản trị](docs/v2/screens/admin-1360.png)

## 1. Cài và chạy lần đầu

Giải nén toàn bộ source. Mở terminal tại **thư mục chứa README này**, bên cạnh các thư mục apps, scripts, src, packages. Không chỉ sao chép riêng giao diện. Môi trường đã thử: Windows, Node.js 26, npm, Python 3.15 và Chrome. Chrome phục vụ kiểm thử tự động. Không dùng môi trường ảo hoặc node_modules sao chép từ máy khác.

### Windows — PowerShell

~~~powershell
node --version
npm.cmd --version
py --version
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r apps/api/requirements.txt
npm.cmd ci --prefix apps/web
node scripts/start-v2.mjs
~~~

Nếu không có lệnh py, thay bằng python đã cài trên máy. Không cần kích hoạt môi trường ảo bằng tay.

### Linux hoặc macOS — bản chạy cá nhân

~~~bash
python3 -m venv .venv
.venv/bin/python -m pip install -r apps/api/requirements.txt
npm ci --prefix apps/web
node scripts/start-v2.mjs
~~~

Lệnh cuối build Web, chạy FastAPI tại 8100 và Next.js tại 3000. Giữ cửa sổ terminal mở. Đợi dòng “Web http://127.0.0.1:3000” rồi mở:

| Địa chỉ trên máy đang chạy | Mục đích |
|---|---|
| [Trang chủ](http://127.0.0.1:3000/) | Xem trạm, dự báo, lịch sử, lịch trình và trợ lý |
| [Quản trị](http://127.0.0.1:3000/admin) | Tự chuyển sang màn hình khởi tạo hoặc đăng nhập nếu chưa có phiên |
| [Kiểm tra API](http://127.0.0.1:8100/api/v1/health) | Xác nhận tiến trình API hoạt động, không xác nhận cảm biến đang gửi dữ liệu |
| [Tài liệu API](http://127.0.0.1:8100/docs) | Xem cấu trúc các endpoint FastAPI |

Dừng bằng **Ctrl+C**. Các lần sau chỉ cần chạy `node scripts/start-v2.mjs`. Khi thay đổi thư viện, cài lại các phụ thuộc liên quan. Khi sửa giao diện, build lại bằng cách dừng và chạy lại lệnh trên, hoặc xem [chế độ phát triển](apps/web/README.md).

## 2. Tạo và sử dụng tài khoản quản trị

1. Trên máy cá nhân, mở [trang đăng nhập](http://127.0.0.1:3000/admin/login). Khi kho tài khoản còn trống, trang hiển thị **Tạo quản trị viên đầu tiên**.
2. Chọn tên đăng nhập 3–64 ký tự không dấu (ví dụ: quantri) **hoặc** địa chỉ email. Đây là một định danh duy nhất, không phải hai tên thay thế. Nhập mật khẩu riêng dài 12–128 ký tự và xác nhận.
3. Nhấn **Tạo tài khoản**. Trang đăng nhập tự động và đóng đăng ký. Không có tài khoản hoặc mật khẩu mặc định. Nếu đã có tài khoản, dùng màn hình **Đăng nhập**. Bỏ trống mã 6 số nếu chưa bật xác thực hai lớp.
4. Thử tải lại trang, lọc số liệu theo ngày/giờ, đối chiếu dự báo và tải CSV. Nhấn **Đăng xuất** để thu hồi phiên trên máy chủ.

Không dùng ADMIN_TOKEN, mật khẩu PostgreSQL hoặc mã lấy từ máy của tác giả. Tài khoản cục bộ nằm trong **.nhiptho/accounts.sqlite3** thuộc thư mục người dùng hệ điều hành, không nằm trong source. Các bản chạy cùng hồ sơ hệ điều hành mặc định dùng chung kho này. Bản cá nhân chỉ dành cho máy tin cậy, không đưa qua tunnel hoặc reverse proxy công khai. Trên VPS, tạo tài khoản bằng CLI, không đăng ký từ trình duyệt.

| Chức năng | Khách | viewer | admin |
|---|:---:|:---:|:---:|
| Xem trạm, dự báo, lịch sử công khai | Có | Có | Có |
| Xem bảng giờ, báo cáo quản trị | — | Có | Có |
| Xuất CSV quản trị, chạy mô phỏng khi có model | — | — | Có |

Quyền được kiểm tra tại API, không chỉ ẩn nút. Mật khẩu được băm bằng Argon2id. Cookie phiên HttpOnly, SameSite=Strict, hết hạn sau 8 giờ, thêm Secure khi chạy production. Giới hạn thử đăng nhập theo tài khoản và IP. Phiên bị thu hồi khi đổi mật khẩu, đổi quyền, khóa tài khoản hoặc thay cài đặt TOTP.

### Tạo thêm tài khoản, quên mật khẩu hoặc đổi quyền

Người có quyền vận hành trên máy dùng [CLI quản lý](apps/api/manage.py). Mở **terminal PowerShell thứ hai** tại gốc, dùng đúng người dùng hệ điều hành chạy ứng dụng. Các dòng sau là ví dụ độc lập, chỉ chọn thao tác cần thiết. Thay tên ví dụ bằng tên thật, không nhập mật khẩu trong dòng lệnh.

~~~powershell
$env:APP_ENV = "local"
.\.venv\Scripts\python.exe -m apps.api.manage create baocao --role viewer
.\.venv\Scripts\python.exe -m apps.api.manage reset quantri
.\.venv\Scripts\python.exe -m apps.api.manage role baocao --role admin
.\.venv\Scripts\python.exe -m apps.api.manage disable baocao
.\.venv\Scripts\python.exe -m apps.api.manage enable baocao
~~~

Nếu đã tùy chỉnh AUTH_SQLITE hoặc AUTH_OTP_KEY trong cấu hình API, thêm `--env-file apps/api/.env.local` ngay sau `apps.api.manage` để dùng cùng cấu hình. Giữ lại ít nhất một quản trị viên hoạt động. Quản lý TOTP và tài khoản máy chủ theo [quy trình vận hành](docs/v2/production.md).

## 3. Hệ thống hoạt động như thế nào?

1. Cảm biến và bộ thu thập gửi dữ liệu về hệ thống trạm. Phần thu thập và worker dự báo hoạt động độc lập với giao diện.
2. FastAPI đọc từ **một** nguồn: API HTTPS hiện có của trạm hoặc PostgreSQL chỉ đọc. Web gọi API qua cùng địa chỉ /api/v1/. Không đưa chuỗi kết nối vào mã trình duyệt.
3. Khi trang hiển thị, Web kiểm tra bụi mỗi 10 giây và lấy bản tổng hợp mỗi 60 giây. AQI từ mẫu mới, NowCast theo giờ và AQI dự báo là ba loại khác nhau. Dữ liệu thiếu/hết hạn không được tự thay bằng 0.
4. Bản Web hiển thị dự báo có sẵn, không tự huấn luyện hay ghi dự báo khi mở trang. Trợ lý hội thoại sử dụng quy tắc và dữ liệu trạm, không phải ChatGPT. Hồ sơ, lịch, nhật ký và hội thoại người dùng lưu trong trình duyệt, không đồng bộ qua tài khoản Admin.

Các mốc thời gian trên Web dùng giờ Việt Nam (UTC+7). Số đo cảm biến chỉ mang tính tham khảo, không thay thế trạm quan trắc chuẩn.

### Chọn nguồn dữ liệu

Không cần tạo tệp cấu hình khi dùng lệnh chạy nhanh mặc định. Để đổi nguồn, sao chép [mẫu cấu hình API](apps/api/.env.example) thành apps/api/.env.local, sửa giá trị rồi khởi động lại. Không ghi đè tệp riêng nếu đã có. [Mẫu gốc](.env.example) dành cho các thành phần thu thập và xử lý cũ, **không phải tài khoản Admin**.

| Cấu hình | Khi nào dùng |
|---|---|
| STATION_ORIGIN | API HTTPS hiện có. Mặc định trong [lệnh chạy cá nhân](scripts/start-v2.mjs). Bảng giờ và CSV chỉ có PM2.5, phút đo và khoảng gián đoạn. |
| STATION_DSN | Thay cho STATION_ORIGIN khi có DB trạm tương thích, quyền chỉ đọc. Cho phép xem thêm PM10, nhiệt độ, độ ẩm và cờ QC. |
| AUTH_SQLITE | Tùy chọn để tách kho tài khoản cá nhân. Không đặt bên trong thư mục công khai. |
| APP_ENV, APP_ORIGIN, AUTH_DSN, AUTH_OTP_KEY | Môi trường, tên miền HTTPS, DB tài khoản riêng và khóa mã hóa TOTP cho [bản máy chủ](docs/v2/production.md). |

Nếu nguồn đang chọn gặp lỗi, API không tự chuyển sang nguồn khác. Xem [hợp đồng dữ liệu](apps/api/README.md) và [kiểm kê DB](docs/v2/data-audit.md). Tệp [init.sql](db/init.sql) cũ không tạo đủ schema dự báo 24 giờ và không phải script khởi tạo tài khoản.

## 4. Sơ đồ source

| Đường dẫn | Nội dung và điểm bắt đầu |
|---|---|
| [apps/web](apps/web/README.md) | Next.js, TypeScript, Tailwind. [Trang chính](apps/web/src/app/page.tsx), [đăng nhập](apps/web/src/app/admin/login/page.tsx), [quản trị](apps/web/src/app/admin/page.tsx), [màn hình theo chức năng](apps/web/src/features). |
| [apps/api](apps/api/README.md) | [FastAPI](apps/api/app/main.py), [xác thực](apps/api/app/modules/auth), [API quản trị](apps/api/app/modules/admin), [dữ liệu trạm](apps/api/app/modules/stations). |
| [packages/domain](packages/domain/src/index.ts) | Logic dùng chung giữa Next.js và Expo: chỉ số, lịch, trợ lý, cảnh báo. |
| [mobile](mobile) | Ứng dụng Expo. Cài bằng npm ci --prefix mobile, chạy npm start --prefix mobile. Giữ nguyên vị trí tương đối với packages/domain. |
| [firmware](firmware), [logger](logger), [src](src) | Mã thiết bị, thu thập, tổng hợp, kiểm tra chất lượng dữ liệu, huấn luyện và dự báo. |
| [reports](reports) | [Báo cáo đánh giá](reports/metrics.csv) có sẵn, không phải dữ liệu trực tiếp hôm nay. |
| [services/pipeline](services/pipeline/run.py) | Worker dự báo riêng. Chưa bật trên VPS. Đọc [quy trình job](docs/v2/jobs.md) trước khi dùng. |
| [dashboard](dashboard), [deploy](deploy) | Streamlit và các công cụ vận hành cũ. Không chạy script đồng bộ Expo để phát hành Next.js. |
| [infrastructure](infrastructure), [docs/v2](docs/v2) | Mẫu Nginx, systemd, kế hoạch, trạng thái kiểm thử và quy trình triển khai. |

## 5. Kiểm thử

Dừng Web trước khi build lại. Từ gốc, sau khi cài phụ thuộc ở mục 1:

~~~powershell
.\.venv\Scripts\python.exe -m pytest apps/api/tests -q
npm.cmd run build --prefix apps/web
npm.cmd run typecheck --prefix apps/web
npm.cmd test --prefix apps/web
node scripts/check-v2.mjs
~~~

- Chrome chạy các tình huống Playwright với API giả lập trên cổng 3131. Để kiểm tra xuyên suốt bằng API trạm thật, cần cổng 3000/8100 trống và bản build mặc định. Tại apps/web chạy `node tests/admin-isolated.mjs`. Bài thử tạo và gỡ kho tài khoản tạm, kiểm tra đăng nhập, tải lại, CSV và thu hồi cookie. Cần Internet và trạm có dữ liệu trong ngày.
- Bộ kiểm thử cũ và worker cần các thư viện bổ sung, xem [phụ thuộc mô hình](deploy/requirements.txt). Cài đúng môi trường trước khi chạy `python -m pytest tests apps/api/tests -q`. Expo dùng `npm test --prefix mobile` sau khi cài phụ thuộc mobile.
- Lệnh check-v2 chỉ đối chiếu checklist và đường dẫn tài liệu, không thay cho kiểm thử nghiệp vụ.

## 6. Lỗi thường gặp

| Triệu chứng | Cách xử lý |
|---|---|
| Cổng 3000/8100 bận | Kiểm tra bản đã chạy. Dừng đúng terminal bằng Ctrl+C, không tắt tiến trình lạ. |
| Trang đăng nhập không còn nút tạo tài khoản | Máy đã có tài khoản hoặc đang ở production. Dùng CLI reset nếu quên mật khẩu. |
| 401 / 403 / 429 | Đăng nhập lại nếu hết phiên; kiểm tra quyền, tên miền và HTTPS nếu 403; đợi 5 phút khi bị giới hạn. |
| Trang chủ không có dữ liệu, API trả 503 | Kiểm tra kết nối tới nguồn, tên trạm, ngày đo và cấu hình. Không chạy đồng thời STATION_ORIGIN và STATION_DSN. |
| Thiếu QC, SHAP hoặc mô phỏng | QC đầy đủ cần DB trực tiếp. SHAP cần dữ liệu khớp lần phát hành. Mô phỏng cần thư viện và model riêng; source không kèm model thật. |

## 7. Bàn giao và triển khai

- Bản source không bao gồm mật khẩu, dữ liệu tài khoản cá nhân, môi trường ảo hay bản sao DB vận hành. Khi đóng gói lại, loại trừ .env riêng, .git, .venv, node_modules, .next, deploy/private, tệp khóa, thông tin Wi-Fi và DB cá nhân. Không nén thẳng cả thư mục làm việc có bí mật. Chuyển thông tin truy cập cần thiết qua kênh riêng.
- [Triển khai VPS và sao lưu](docs/v2/production.md) → [kiểm tra trước phát hành và quay lại](docs/v2/release.md). Bản hiện tại đã thử trên máy phát triển và PostgreSQL tạm, **chưa thay đổi VPS**. DB trạm, QC, mô hình, lịch job 24 giờ, Web Push thiết bị thật và TLS staging vẫn cần đối chiếu tại môi trường đích.
- Khi tiếp tục phát triển, đọc [kế hoạch](docs/v2/plan.md), [nhật ký](docs/v2/progress.md) và [trạng thái](docs/v2/status.json). Các ghi chú ADMIN_TOKEN trong nhật ký là lịch sử trước khi chuyển sang tài khoản.
