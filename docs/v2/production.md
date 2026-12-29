# Vận hành Nhịp Thở trên VPS Linux

Dành cho người quản trị máy chủ. Đây là cấu hình mẫu, **chưa áp dụng lên máy chủ đang phục vụ**. Thử trước trên tên miền staging có HTTPS; thay mọi giá trị mẫu. Đọc [quy trình chuyển đổi và quay lại](release.md) trước khi đổi lưu lượng. Không chuyển nguyên môi trường ảo, node_modules, kho SQLite hay tệp bí mật từ máy cá nhân.

## 1. Chuẩn bị

- Tên miền trỏ tới VPS, TLS hợp lệ, Nginx và systemd. Dùng đúng một origin cho Web và API. Chỉ cho phép truy cập cổng 3000 và 8100 từ loopback. Không công khai PostgreSQL.
- Cài Node/npm, Python có venv và các công cụ PostgreSQL. Tạo hai tài khoản dịch vụ hệ điều hành không có quyền sudo: nhiptho-api và nhiptho-web. Cấp quyền đọc bản phát hành tương ứng; chỉ dịch vụ API nhận cấu hình DB. Không đặt thông tin bí mật trong thư mục Web hay biến NEXT_PUBLIC_*.
- Giải nén source vào thư mục release mới, ví dụ /opt/nhiptho/releases/r1. Mỗi release có .venv riêng. Xây dựng bằng tài khoản triển khai, không phải root. Chạy các lệnh từ thư mục chứa README gốc:

~~~bash
python3 -m venv .venv
.venv/bin/python -m pip install -r apps/api/requirements.txt
npm ci --prefix apps/web
STATION_API=http://127.0.0.1:8100 ADMIN_API=http://127.0.0.1:8100 npm run build --prefix apps/web
~~~

Nếu cần mô phỏng, cài thêm phụ thuộc trong [deploy/requirements.txt](../../deploy/requirements.txt) và cung cấp các gói tin cậy models/xgb_h3h.joblib, xgb_h6h.joblib, xgb_h24h.joblib. Không dùng tệp không rõ nguồn gốc. Các gói này không thay thế mô hình phát hành 24 mốc.

## 2. Kho tài khoản PostgreSQL riêng

Trên PostgreSQL do bạn quản lý, tạo role và DB **mới** cho xác thực. Ví dụ trong psql với DBA, dùng lệnh nhập mật khẩu tương tác để tránh ghi mật khẩu vào lịch sử:

~~~sql
CREATE ROLE nt_auth LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
\password nt_auth
CREATE DATABASE nt_accounts OWNER nt_auth;
REVOKE CONNECT ON DATABASE nt_accounts FROM PUBLIC;
GRANT CONNECT ON DATABASE nt_accounts TO nt_auth;
~~~

Không chạy lệnh tạo nếu tên đã dùng; yêu cầu DBA cấp DB riêng. Role này chỉ quản lý DB tài khoản, không có quyền ghi DB cảm biến. Tạo /etc/nhiptho/api.env trên VPS, chủ sở hữu root, quyền 0600, không đưa vào Git. systemd đọc tệp này trước khi hạ quyền. Ví dụ:

~~~dotenv
APP_ENV=production
APP_ORIGIN=https://air.example.org
AUTH_DSN=postgresql://nt_auth:REPLACE@127.0.0.1:5432/nt_accounts
STATION_ORIGIN=https://station.example.org
# AUTH_OTP_KEY=REPLACE_WITH_FERNET_KEY
~~~

APP_ORIGIN phải đúng địa chỉ trên thanh trình duyệt, có https:// và **không có dấu / ở cuối**. Mật khẩu trong URI phải mã hóa các ký tự đặc biệt. Nếu DB nằm trên máy khác, xác minh TLS của PostgreSQL. Chọn đúng một nguồn trạm:

- STATION_ORIGIN: máy chủ cũ có /station/node01, không phải đường dẫn Web mới. Không chuyển /station/ về API mới.
- STATION_DSN: bỏ STATION_ORIGIN và dùng role chỉ đọc đã đối chiếu với [kiểm kê](data-audit.md). Không dùng AUTH_DSN thay cho STATION_DSN. Không chạy init.sql cũ để tạo kho dự báo 24 giờ.

Khởi tạo schema và tài khoản từ **thư mục release** trên máy chủ. Ví dụ sau cho quản trị viên có quyền đọc tệp cấu hình. Dùng source tin cậy. Nếu dùng tài khoản triển khai không phải root, cấp quyền đọc cấu hình qua kênh quản lý bí mật tương ứng.

~~~bash
.venv/bin/python -m apps.api.manage --env-file /etc/nhiptho/api.env init
.venv/bin/python -m apps.api.manage --env-file /etc/nhiptho/api.env create quantri --role admin
.venv/bin/python -m apps.api.manage --env-file /etc/nhiptho/api.env create baocao --role viewer
~~~

Không có tài khoản mặc định. Không đặt mật khẩu trên dòng lệnh. Production khóa tạo tài khoản qua trình duyệt, kể cả khi DB trống. Lệnh init tạo các bảng nt_accounts, nt_sessions, nt_limits nếu chưa tồn tại. Sau khởi tạo có thể tách owner và role chạy API; role chạy cần SELECT, INSERT, UPDATE, DELETE trên ba bảng, không cần tạo bảng.

### Xác thực hai lớp (tùy chọn)

Tạo khóa Fernet trên máy chủ bằng lệnh sau, trong terminal riêng không ghi hình. Lưu kết quả vào AUTH_OTP_KEY ở tệp bí mật, sao lưu khóa **riêng** khỏi DB, rồi khởi động lại API nếu đang chạy.

~~~bash
.venv/bin/python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
.venv/bin/python -m apps.api.manage --env-file /etc/nhiptho/api.env enable-otp quantri
~~~

Nhập khóa TOTP được hiển thị một lần vào ứng dụng xác thực của chủ tài khoản, xác nhận mã 6 số. Khóa TOTP khác khóa Fernet. Đồng bộ đồng hồ máy chủ; mã đã dùng để đăng nhập không dùng lại trong cùng chu kỳ 30 giây. Khi mất thiết bị, người vận hành xác minh chủ tài khoản, dùng disable-otp rồi đăng ký lại. Không tự thay khóa Fernet khi đang có tài khoản dùng TOTP.

## 3. Chạy dịch vụ và chuyển tiếp HTTPS

Trỏ /opt/nhiptho/current đến release đã kiểm thử. Kiểm tra đường dẫn thực của node bằng command -v node và sửa [unit Web](../../infrastructure/systemd/nhiptho-web.service) nếu không phải /usr/bin/node. [Unit API](../../infrastructure/systemd/nhiptho-api.service) dùng .venv của release. Với bản staging độc lập, sau khi xác nhận tên unit và cổng chưa bị sử dụng, chạy bằng quyền quản trị:

~~~bash
install -m 0644 infrastructure/systemd/nhiptho-*.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now nhiptho-api nhiptho-web
systemctl status nhiptho-api nhiptho-web
curl -fsS http://127.0.0.1:8100/api/v1/health
curl -fsS http://127.0.0.1:3000/admin/login -o /dev/null
~~~

Ghép [đoạn Nginx](../../infrastructure/nginx/nhiptho.conf) vào vhost TLS thử, không ghi đè cấu hình có sẵn. Mẫu giả định Nginx trực tiếp nhận kết nối người dùng; nếu qua CDN cần thiết lập IP thật từ proxy tin cậy. Chuyển toàn bộ /api/v1/ đến API và phần Web tới Next. Giữ nguyên route cũ của trạm, push và Expo. Kiểm tra nginx -t rồi mới reload. Chưa có TLS hoặc chưa xác nhận origin thì không mở cho người dùng.

## 4. Kiểm tra và phục hồi

1. Qua HTTPS: /api/v1/health trả 200, /api/v1/stations/node01/snapshot có dữ liệu trạm, /api/v1/admin/metrics trả 401 khi chưa đăng nhập. /api/v1/admin/auth/session phải trả setup=false.
2. Đăng nhập /admin/login, tải lại, kiểm tra bảng, đối chiếu thời điểm, tải CSV và đăng xuất. Sau đăng xuất metrics trả 401. Viewer không được tải CSV hoặc chạy mô phỏng. Kiểm tra cookie Secure, HttpOnly, SameSite=Strict. Khi lỗi xem journalctl -u nhiptho-api -u nhiptho-web, không ghi mật khẩu/cookie vào log.
3. Sao lưu DB tài khoản bằng tài khoản backup có quyền phù hợp, dùng pgpass hoặc secret manager. Lưu tệp mã hóa ngoài máy chủ, đặt lịch theo nhu cầu, theo dõi kết quả và thử phục hồi định kỳ. Ví dụ dưới dùng kết nối mặc định của PostgreSQL, phục hồi vào **DB mới, không phải DB đang chạy**:

~~~bash
umask 077
pg_dump -Fc -f nt_accounts.dump nt_accounts
createdb -O nt_auth nt_restore_test
pg_restore --exit-on-error -d nt_restore_test nt_accounts.dump
psql -d nt_restore_test -c 'DELETE FROM nt_sessions;'
~~~

4. Trước khi đưa DB khôi phục vào sử dụng, kiểm tra quyền, các tài khoản đã khóa sau thời điểm backup, thay mật khẩu khi cần và thu hồi phiên cũ. DB trạm và mô hình có vòng đời riêng; sao lưu theo quy trình của đơn vị vận hành. Nếu bản phát hành mới gặp lỗi, quay lại release/vhost đã lưu theo [release.md](release.md); không ghi đè DB trạm hay chạy hai worker. Xem [lịch đồng bộ](jobs.md).

Đã kiểm tra logic PostgreSQL và diễn tập dump/restore bằng cụm tạm. Chưa xác nhận cấu hình systemd, TLS, DB trạm, push thiết bị hay lịch 24 giờ trên VPS thật.
