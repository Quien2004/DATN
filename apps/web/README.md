# Nhịp Thở Web

Từ apps/web với Node 26 và npm: `npm ci`, `npm run dev -- --hostname 127.0.0.1` (cổng 3000).
Chạy API theo [hướng dẫn](../api/README.md). Next chuyển tiếp /api/v1 tới http://127.0.0.1:8100; nếu dùng STATION_API khác phải đặt trước build/dev, không đưa thông tin DB vào web.
Kiểm tra: `npm run typecheck`, `npm run build`, `npm test` (Chrome). Chạy bản đã build: `npm start -- --hostname 127.0.0.1`.
Không cần cài Expo trong thư mục này.
