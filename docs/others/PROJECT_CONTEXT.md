# PROJECT_CONTEXT_CODE: Đồ án tốt nghiệp "Web bán hàng công nghệ" (phần kỹ thuật)

> Context phần **kỹ thuật** của đồ án cá nhân. Báo cáo ở `REPORT.md` (gồm quy tắc viết LaTeX). Chi tiết từng tuần: `WEEK_9_PLAN.md` đến `WEEK_13_PLAN.md`, `docs/`. Tuần 12: `ke-hoach-kafka-nginx.md`, `L1`-`L6` (kiến trúc Kafka, giao hàng và xử lý lỗi, thư viện client, cân bằng tải Nginx, đồng bộ giữa instance, phương pháp đo tải), `T1-lenh-ngay-2.md`.
> File này chỉ giữ **quyết định, quy tắc, trạng thái và bẫy không suy ra được từ code**; cấu hình chi tiết đọc trong repo. Số mục giữ như file gốc (có chỗ nhảy số) vì các file khác tham chiếu. **Cập nhật 07/12/2026: tuần 1-12 xong, đang vào tuần 13.**

## 0. Hướng dẫn cho AI

1. Đọc hết trước khi trả lời; trả lời bằng **tiếng Việt**, đi thẳng vào vấn đề.
2. Techstack và kiến trúc (mục 4, 5) đã chốt. Chỉ đề xuất đổi khi có lý do mạnh và nêu rõ lý do.
3. Chỉ hỗ trợ đúng tuần hiện tại (mục 11), trừ khi tôi hỏi tuần khác. Không tự thêm tính năng ngoài danh sách (mục 10).
4. Chi phí dịch vụ 0 đồng: không đề xuất dịch vụ trả phí.
5. Tôi dùng Windows: lệnh dạng PowerShell; thư mục gốc `D:\code\shop`. Code TypeScript, gọn, đúng phạm vi.
6. Không chắc về phiên bản thư viện/API thì nói rõ và bảo tôi kiểm tra tài liệu chính thức, đừng đoán.
7. Khi tôi báo lỗi, yêu cầu nguyên văn thông báo lỗi và lệnh đã chạy nếu chưa có.
8. Đồ án bảo vệ trước hội đồng: giải thích ngắn lý do đằng sau code, không chỉ đưa code. Nói thẳng rủi ro; nhắc khi có nguy cơ trễ mốc hoặc vượt phạm vi.
9. **RAM:** khả dụng thực tế ~15,8 GB, Brave/Chrome + VS Code đã chiếm 8,4-9,1 GB. Khi đề xuất chạy thêm gì (Docker, VM, nhiều container) phải nhắc kiểm RAM trống trước; khi chạy VM phải `wsl --shutdown` và theo quy trình đo ở 12.2.
10. Giao diện theo "Nguyên tắc thiết kế giao diện" (cuối mục 4); nguồn sự thật là `frontend/src/index.css`, lệch nhau thì hỏi tôi trước khi sửa.

## 1. Tổng quan và ràng buộc

- **Đề tài:** website bán hàng công nghệ. Đồ án tốt nghiệp cá nhân, một người làm, 25-30 giờ/tuần, 16 tuần (quy định khối lượng của trường xem file báo cáo).
- **Mốc cứng:** web xong trong 8 tuần đầu; 8 tuần sau dành cho Kafka, cân bằng tải, tường lửa, triển khai.
- **Chiến lược:** giai đoạn 1 modular monolith; giai đoạn 2 **giữ nguyên monolith** (không tách microservice), bổ sung Kafka, Redis, cân bằng tải nhiều instance, tường lửa, hạ tầng triển khai.
- **Yêu cầu đề bài:** Frontend (xem sản phẩm, giỏ hàng, đặt hàng, thanh toán, chat người dùng-admin); Backend (quản lý sản phẩm, đơn hàng, người dùng, thống kê); CSDL; tường lửa; cân bằng tải; Kafka.
- **Máy:** Windows 16 GB; giai đoạn 2 chạy trong VM Ubuntu Server (VMware) trên chính máy này.
- **Chi phí 0 đồng:** không VPS, tên miền, cloud có thẻ thanh toán.
- **Một môi trường duy nhất ngoài máy dev:** VM cục bộ cho demo và đo số liệu. Không có production thật (không tên miền, HA, giám sát, sao lưu định kỳ; dữ liệu dựa vào snapshot VM và dữ liệu mẫu dựng lại được). File Compose cho VM là `docker-compose.vm.yml`, không dùng chữ `prod`.

## 4. Techstack đã chốt

| Hạng mục       | Lựa chọn                                                                                                                                                                                                              | Ghi chú                                                                                                                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ngôn ngữ       | TypeScript toàn bộ                                                                                                                                                                                                    |                                                                                                                                                                                                     |
| Frontend       | React + Vite + Tailwind + shadcn/ui (Radix, preset Nova) + TanStack Query; biểu đồ Recharts (màu `--chart-1..5`)                                                                                                      | Không Redux                                                                                                                                                                                         |
| Backend        | NestJS 12                                                                                                                                                                                                             | Kafka dùng lớp mỏng tự viết trên client Node, không dùng `@nestjs/microservices`                                                                                                                    |
| ORM / CSDL     | Prisma **ghim 7.9.1** (không dùng Prisma 8); PostgreSQL                                                                                                                                                               | ACID cho đơn và kho; JSONB                                                                                                                                                                          |
| Chat           | Socket.IO                                                                                                                                                                                                             | Tin nhắn lưu PostgreSQL                                                                                                                                                                             |
| Thanh toán     | COD, VNPay sandbox (xác nhận bằng IPN; `querydr` tắt bằng cờ, QĐ 14)                                                                                                                                                  |                                                                                                                                                                                                     |
| Redis          | `redis:8.8`, `--maxmemory 64mb --maxmemory-policy allkeys-lru`, tắt lưu đĩa; `ioredis` **6.0.0**; `@socket.io/redis-adapter` **8.3.0** (ghim)                                                                         | Cache sản phẩm công khai (fail-open) + adapter Socket.IO + bộ đếm rate limit chat. Giỏ hàng lưu PostgreSQL                                                                                          |
| Kafka          | 1 broker KRaft `apache/kafka:4.4.0` (heap 512 MB) + Kafka UI `kafbat/kafka-ui:1.5.0` (profile `tools`); client `@confluentinc/kafka-javascript` **1.11.0** (ghim)                                                     | Không dùng `kafkajs` (hết bảo trì) hay Kafka UI của Provectus. Lý do chọn client ở L3, **dựng lại từ bằng chứng, không phải biên bản lúc chọn**: đối chiếu với lý do thật trước khi đưa vào báo cáo |
| LB + WAF       | Nginx **1.30.6** trong image `owasp/modsecurity-crs:4.25.2-nginx-alpine-...-lts@sha256:...` (tag và digest ghim trong `nginx/Dockerfile`; ModSecurity v3.0.17, CRS 4.25.2), đóng cùng frontend thành image `web`; UFW | Ghim LTS + digest để bộ luật không đổi giữa chừng; `least_conn`, `zone`, `resolve` cần Nginx ≥ 1.27.3                                                                                               |
| VM giai đoạn 2 | Ubuntu Server LTS, **4 vCPU, 4 GB RAM** (`total` 3350 MB do `crashkernel`), swapfile 2 GB, hostname `shop-vm`; VMware, kiểu mạng: NAT                                                                                 | **VM đo k6 cố định 4 GB** để so sánh được; VM demo có thể 5-6 GB                                                                                                                                    |
| HTTPS          | mkcert cấp cho IP VM (SAN: IP, `localhost`, `127.0.0.1`) ở `nginx/certs/` ngoài Git; TLS 1.2/1.3; cổng 80 chuyển 301                                                                                                  | Chỉ tin trên máy cài CA mkcert; đổi IP VM thì tạo lại chứng chỉ                                                                                                                                     |
| Triển khai     | Docker Compose trong VM; image backend nhiều tầng trên `node:24.22.1-trixie-slim`; mọi container có `mem_limit`; chỉ `web` publish 80 và 443                                                                          | Không Kubernetes                                                                                                                                                                                    |
| CI / Test      | GitHub Actions (lint, test, build, không deploy); Jest, k6, OWASP ZAP 2.17.0 (Java 17, Automation Framework)                                                                                                          | Mục 9                                                                                                                                                                                               |
| Khác           | DBeaver, Postman/Bruno, dbdiagram.io, PlantUML; tunnel Tailscale Funnel (dự phòng ngrok)                                                                                                                              | QĐ 13, 12.3                                                                                                                                                                                         |

**Prisma:** ghim 7.9.1 cho `prisma`, `@prisma/client`, `@prisma/adapter-pg`; `schema.prisma` phải có `moduleFormat = "cjs"`; sau mỗi lần đổi schema hoặc clone repo chạy `npx prisma generate` (`src/generated` bị `.gitignore`). Chi tiết: `docs/troubleshooting.md`.

**Nguyên tắc thiết kế giao diện** (nguồn cho mục 4.2.1 của báo cáo; token ở `frontend/src/index.css`): phẳng, kẻ ô, chữ lớn kiểu tạp chí kỹ thuật. Nền `#F9F9F9`, chữ `#111111`, **màu nhấn duy nhất là cam `#FF5722` (`--cta`)** chỉ cho nút CTA và nhãn giá (chế độ tối đảo nền/chữ, cam giữ nguyên; biểu đồ thang xám, cam chỉ ở `--chart-5`). Chữ: Archivo (tiêu đề, nội dung), Space Mono (nhãn, nút, giá). Bo góc 0, không bóng/gradient/kính mờ, chia vùng bằng đường kẻ 1px, rê chuột đảo màu. Dùng lại component shadcn + Tailwind, không viết CSS riêng lẻ; không gán mã màu cứng, dùng token. Form: `react-hook-form` + `zod`, thông báo tiếng Việt. Mobile trước, nhãn gắn `htmlFor`, lớp trang trí `absolute` có `aria-hidden` và `pointer-events-none`, mỗi file chỉ export component. Tên cửa hàng từ hằng `APP_NAME` (`"TechShop"`).

## 5. Kiến trúc

**Modular monolith xuyên suốt hai giai đoạn, không microservice, không API Gateway.** Một backend NestJS gồm các module `auth`, `user`, `product`, `cart`, `order`, `payment`, `chat`, `notification`, `stats`, `health`; `kafka` và `redis` là module **hạ tầng** dùng chung. Module không truy vấn thẳng bảng của module khác, chỉ gọi qua service của module đó. **Ngoại lệ duy nhất: `StatsModule` (chỉ đọc)**: truy vấn thẳng `orders`, `payments`, `order_items` bằng SQL thuần (gọi qua service từng module thì phải kéo dữ liệu thô rồi ghép bằng code, chậm). Số người dùng mới vẫn qua `UserService.countNewUsers`.

```
Trình duyệt → Nginx (frontend tĩnh; LB nhiều instance; TLS mkcert + security header; WAF ModSecurity + CRS, chế độ do `MODSEC_RULE_ENGINE`; `limit_req` cho `/api/auth/login`) → Backend NestJS (monolith, 2 instance)
    → PostgreSQL (nguồn sự thật: đơn, kho, giỏ, chat)
    → Redis: cache sản phẩm công khai (fail-open) + adapter Socket.IO giữa các instance + bộ đếm rate limit chat dùng chung
    → Kafka: order.created → [nấc 1] → notification → [nấc 2] → log + Socket.IO tới admin
      (lỗi: <topic>.dlt; xử lý bất đồng bộ, ngoài transaction tạo đơn)
```

- Trừ tồn kho là transaction nội bộ (`SELECT ... FOR UPDATE`, mục 6), không qua Kafka, nên không cần Saga.
- Kafka chỉ xử lý side-effect **sau khi** đơn tạo xong (thông báo, log). Publish **sau commit, không `await`**: Kafka chết thì đơn vẫn tạo, chấp nhận mất sự kiện (at-most-once, L2). Retry trong tiến trình tối đa 3 lần (chờ gấp đôi từ `KAFKA_RETRY_BASE_MS`), dead-letter `<topic>.dlt`, chống trùng bằng bảng `processed_events` (duy nhất `(consumer, event_id)`). Consumer thống kê đã cắt ở tuần 9; chỉ mở lại nếu k6 cho thấy cần cache thống kê.
- **Cân bằng tải:** 2 instance backend (3 chỉ để thử, profile `scale3`) sau Nginx `least_conn`. HTTP đi upstream `backend`, WebSocket đi upstream riêng `backend_ws` để bộ đếm không lẫn nhau (QĐ 20). Không cần sticky session vì client chỉ dùng WebSocket. `proxy_connect_timeout 2s`, không thử lại POST đã gửi.
- **Cache sản phẩm (Redis):** chỉ 4 điểm đọc công khai (danh sách, chi tiết, danh mục, thương hiệu). Khóa có phiên bản `cache:catalog:ver` (`INCR` sau mọi ghi của product, category, brand); TTL 60 giây (danh sách, chi tiết), 300 giây (danh mục, thương hiệu). Không cache admin, giỏ, đơn. Fail-open. Cờ `CACHE_ENABLED` để đo có/không cache ở tuần 13.
- **Rate limit chat:** Redis, khóa `rl:chat:<userId>`, cửa sổ cố định 10 tin/10 giây (Lua `INCR` + `PEXPIRE`). Redis lỗi hoặc tắt thì quay về `LocalWindowLimiter` (đếm riêng từng instance, cảnh báo tối đa 1 lần/30 giây). Chỉ phụ thuộc `REDIS_ENABLED`, không phụ thuộc `CACHE_ENABLED`.
- `GET /api/health` trả `{ status, db, redis, kafka, uptimeSeconds }`; 503 chỉ khi DB lỗi (Redis, Kafka chỉ báo `degraded`); dùng cho healthcheck Docker. Nginx OSS chỉ kiểm tra thụ động (`max_fails`).
- Không lưu trạng thái người dùng trong bộ nhớ server (JWT, giỏ trong DB): điều kiện để cân bằng tải đúng.

**Giới hạn cần ghi trong báo cáo:** chạy trong VM cục bộ, không IP công khai thật (ra ngoài qua tunnel outbound), không chạy 24/7; Kafka một broker nên chưa chịu lỗi thật; cân bằng tải chỉ giữa các instance cùng một máy. Qua tunnel, nhà cung cấp có thể lọc hoặc giới hạn request trước khi tới ModSecurity, nên số liệu chính thức (ZAP, tấn công, k6, trước/sau WAF) đo từ máy cùng LAN với VM; tunnel chỉ để demo từ xa.

## 6. Mô hình dữ liệu và quy tắc nghiệp vụ

14 bảng (xem `backend/prisma/schema.prisma`, `docs/erd.dbml`). `processed_events` do `KafkaModule` sở hữu; cron 3 giờ sáng xóa bản ghi cũ hơn 14 ngày.

**Quyết định thiết kế (để trả lời hội đồng):**

- Giá (`price`, `unit_price`, `total_amount`) kiểu `int`, VND.
- `order_items` lưu `productName` và `unitPrice` tại thời điểm mua: hóa đơn cũ không đổi khi admin đổi giá.
- `products.isActive` để ẩn, không xóa cứng (sản phẩm đã có trong `order_items` không xóa được vì khóa ngoại).
- `products.specs` JSONB: mỗi loại sản phẩm có bộ thông số khác nhau.
- `refresh_tokens.tokenHash` lưu bản băm, dùng để thu hồi khi đăng xuất.
- `carts.userId`, `conversations.userId` là `@unique`: mỗi người dùng một giỏ, một hội thoại.
- Địa chỉ giao hàng nằm thẳng trên `orders`, không có bảng địa chỉ.
- `payments` có bản ghi cho cả VNPay lẫn COD (doanh thu truy vấn theo thực thể thanh toán, không rẽ nhánh theo `payment_method`), tạo **ngay trong transaction tạo đơn**: COD là `PENDING_ON_DELIVERY`, VNPay là `PENDING` (IPN chuyển sang `SUCCESS`/`FAILED`).

**Trạng thái đơn:** `PENDING`, `PAID`, `SHIPPING`, `COMPLETED`, `CANCELLED`. Chuyển hợp lệ: `PENDING → SHIPPING` (chỉ COD), `PENDING → PAID` (chỉ VNPAY, chỉ do IPN), `PENDING → CANCELLED`, `PAID → SHIPPING`, `PAID → CANCELLED` (chỉ admin), `SHIPPING → COMPLETED`. `COMPLETED`, `CANCELLED` là cuối; chuyển khác trả 409. Đơn COD không qua `PAID`: `payments` COD chuyển `PENDING_ON_DELIVERY → SUCCESS` khi đơn `COMPLETED`. Hủy đơn hoàn tồn kho và đặt `payments` thành `FAILED`.

**Quy tắc quan trọng**

- **Tạo đơn trong một transaction:** khóa giỏ, đọc giỏ, khóa dòng sản phẩm theo id tăng dần (chống deadlock), kiểm tồn kho, lấy tên/giá từ dòng đã khóa, tạo `orders` + `order_items`, trừ kho, ghi `payments`, xóa giỏ. Hai người mua chiếc cuối thì chỉ một đơn thành công, kho không âm. Giỏ rỗng hoặc đã đặt (mở 2 tab) trả lỗi rõ.
- **Xác thực:** JWT access token ngắn hạn, refresh token dài hạn (cookie `httpOnly`). Hai vai trò `USER`, `ADMIN` cùng bảng `users`, **cố định, không có chức năng đổi vai trò**: admin đầu tiên tạo bằng seed, người đăng ký mới luôn là `USER`. "Quản lý người dùng" chỉ gồm xem/tìm kiếm, khóa/mở khóa; chỉ khóa được `USER` (khóa ADMIN trả 409). Khóa có hiệu lực ngay vì `JwtStrategy` đọc `isActive` từ DB mỗi request (`findAuthState`, truy vấn theo khóa chính; chi phí đo ở tuần 13); người bị khóa không gửi được chat (`ACCOUNT_DISABLED`). Người dùng tự sửa họ tên và SĐT qua `PATCH /users/me` (SĐT `0xxxxxxxxx` hoặc `+84xxxxxxxxx`, `backend/src/common/phone.ts` khớp `frontend/src/features/auth/schemas.ts`).
- **VNPay:** URL thanh toán ký HMAC-SHA512. Trạng thái đơn chỉ đổi dựa trên **IPN** (kiểm chữ ký và số tiền) hoặc, khi bật `VNPAY_QUERY_ENABLED` (mặc định tắt, QĐ 14), kết quả queryDr do server gọi; không bao giờ dựa vào query của ReturnUrl. Cờ tắt: `/return` chỉ kiểm chữ ký rồi chuyển hướng `?vnpay=success|failed|pending` theo trạng thái `payments` đã lưu. Mọi đường đi qua cùng một hàm áp dụng kết quả, idempotent nhờ khóa dòng đơn và trạng thái `payments`.
  - Thanh toán thất bại: hủy đơn, hoàn kho (mỗi đơn một lần thanh toán).
  - IPN thành công đến khi đơn đã hủy: ghi `payments` `SUCCESS`, giữ nguyên trạng thái đơn, log cảnh báo; admin thấy cờ `LATE_PAID` ("đã hủy nhưng đã thu tiền, cần hoàn tiền thủ công").
  - Đơn VNPay `PENDING` quá hạn (+`EXPIRY_GRACE_MINUTES`, hằng số 10 trong `order.service.ts`) tự hủy. Cờ bật thì hỏi VNPay trước (truy vấn lỗi thì không hủy); cờ tắt thì hủy không hỏi, nên đơn đã trả tiền mà IPN không tới sẽ bị hủy và, nếu IPN đến muộn, ghi `LATE_PAID`. Hủy thủ công chỉ được sau khi URL hết hạn.
- **Giờ và thống kê:** lọc và thống kê theo ngày hiểu theo giờ VN (+07:00): `from` 00:00:00.000, `to` 23:59:59.999; cột thời gian là `timestamp(3)` lưu UTC. Truy vấn phức tạp viết SQL thuần (`$queryRaw`); `COUNT`/`SUM` trả `bigint`, phải ánh xạ sang `number` bằng `toNumber` (nếu không `JSON.stringify` ném lỗi).
- **Doanh thu:** đơn có `orders.status` thuộc `PAID`, `SHIPPING`, `COMPLETED` **và** tồn tại dòng `payments.status = SUCCESS` (dùng `EXISTS`, không `JOIN`, tránh tính hai lần). Số tiền là `orders.total_amount`; ngày quy về **ngày đặt** (`created_at`, giờ VN). Đơn bị hủy nhưng đã thu tiền VNPay không tính.

**Use case:** 3 actor: Khách, Người dùng (kế thừa Khách), Admin (đứng riêng). 15 use case; **use case 15 "Cập nhật thông tin cá nhân" thêm sau tuần 7, sơ đồ chưa vẽ lại.** Khách: Đăng nhập/Đăng ký (một bubble), Xem sản phẩm, Tìm kiếm. Người dùng: Thêm vào giỏ, Đặt hàng, Thanh toán, Xem lịch sử đơn, Chat với admin, Cập nhật thông tin cá nhân. Admin: Quản lý sản phẩm, đơn hàng, người dùng; Trả lời chat; Xem thống kê. `<<include>>`: Đặt hàng include Thêm giỏ và Thanh toán. Không tách actor "Khách hàng"; không gộp "Chat với admin" và "Trả lời chat".

## 8. Lộ trình

**Giai đoạn 1 (tuần 1-8): XONG, tag `v1.0`** (web đầy đủ, dữ liệu mẫu faker giữ các ca của quy tắc doanh thu, kiểm thử đầu cuối, báo cáo phần web, video demo).

**Giai đoạn 2 (tuần 9-16).** Đã bỏ việc tách 4 service. Ngày 28/10/2026 đổi thứ tự theo GVHD: **10 hạ tầng, 11 ModSecurity, 12 Kafka và cân bằng tải, 13 k6, 14 triển khai, 15 báo cáo, 16 dự phòng**.

- **Tuần 9 (xong):** Kafka KRaft + Kafka UI; `KafkaModule` (`EventBus`, producer idempotent, runner consumer có retry và dead-letter); `NotificationModule`.
- **Tuần 10 (xong 03/11/2026):** Redis (cache + adapter), `/api/health`, Nginx `least_conn` 2 instance, image backend, `docker-compose.vm.yml`, VM Ubuntu; cổng RAM đạt (12.2).
- **Tuần 11 (xong 13/11/2026), nhánh `waf`:** ModSecurity + CRS (`DetectionOnly` rồi chặn thật; cờ để k6 đo khi WAF tắt); `limit_req` đăng nhập; HTTPS mkcert, security header, `COOKIE_SECURE=true`; UFW chỉ mở 22, 80, 443; tunnel Tailscale Funnel; IPN là kênh duy nhất đổi trạng thái VNPay; ZAP trước và sau WAF (máy chính, qua LAN). Số đo chi tiết ở `WEEK_11_PLAN`.
- **Tuần 12 (xong, 07/12/2026):** Kafka (thư viện client, độ tin cậy giao hàng), cân bằng tải và failover Nginx, đồng bộ giữa instance (rate limit chat qua Redis), đo T1-T5. Chi tiết bên dưới.
- **Tuần 13 (đang làm) — k6.** Kế hoạch ở `WEEK_13_PLAN.md`. Chạy từ máy chính vào VM qua LAN, tốc độ đến cố định (`ramping-arrival-rate`), mỗi cấu hình ≥ 3 lượt, bậc 120 giây. Ma trận: R1-R5 (đọc: 1/2 instance × có/không cache × WAF `Off`/`On`), O1-O3 (đặt đơn, so với T2), đo riêng chi phí `JwtStrategy` (số truy vấn mỗi request, `EXPLAIN`, chênh lệch độ trễ), thống kê (quyết định có cache hay không), rate limit `5r/m`, chat chéo instance, tắt một instance giữa tải. **Các lần đo chính khi ModSecurity `Off` và `limit_req` nới** (nếu bật, kịch bản đăng nhập bị chặn, số sai); lượt đo WAF `On` chỉ đổi cờ. Giữ nguyên cấu hình VM giữa các lượt; đóng Chrome/DBeaver; tắt Kafka UI và tunnel; consumer Kafka chỉ ở một instance (`docker-compose.measure.yml`). Sau mỗi lượt ghi `free -m`, `OOMKilled`, `RestartCount`, `dmesg | grep -i oom`. **Xong khi:** có bảng request/giây, p95, tỷ lệ lỗi, chi phí WAF; hệ thống vẫn phục vụ khi một instance tắt; chat đúng khi kết nối khác instance.
- **Tuần 14 — triển khai.** Rà `docker-compose.vm.yml` (secret trong `.env` ngoài Git, `mem_limit` mọi container); hoàn thiện `docs/vm-setup.md`; CI lint/test/build; test toàn hệ thống; k6 rút gọn và **ZAP lần cuối trên hệ thống hoàn chỉnh** (bản "sau WAF" cho báo cáo); snapshot VM. **Xong khi:** dựng lại từ compose theo `docs/vm-setup.md` mà chỉ sửa `.env`.
- **Tuần 15:** hoàn thiện báo cáo (Kafka, cân bằng tải + bảng k6, tường lửa + log WAF + ZAP, triển khai, hạn chế, hướng phát triển); slide; kịch bản demo; video dự phòng; xuất VM `.ova`. **Tuần 16:** dự phòng.

### Tuần 12: kết quả (xong)

**Mục tiêu:** trả lời bằng lý thuyết và số đo 4 câu hỏi của GVHD. **"Hoàn thiện hệ thống" (outbox, `order.paid`, cluster 3 broker, Prometheus/Grafana, `Idempotency-Key`) KHÔNG làm** (quyết định 29/11): hạn chế liên quan ở 12.9, 12.10 và đưa vào hướng phát triển.

**Câu trả lời cho GVHD:**

1. **Thư viện Kafka:** `@confluentinc/kafka-javascript` 1.11.0 (librdkafka 2.16.0), cô lập trong `kafka.client.ts` (L3).
2. **Chịu tải tối đa:** Kafka thuần ~387 nghìn msg/s (T1) so với tải thật ~8 msg/s; end-to-end p95 độ trễ thông báo dưới 1 giây tới ~80 đơn/giây (WAF `Off`) hoặc ~40 (`DetectionOnly`), trên mức đó chỉ trễ, không mất. Giới hạn do CPU VM và consumer xử lý tuần tự (~133 thông báo/giây mỗi instance), không do Kafka hay `DATABASE_POOL_MAX=5` (T2).
3. **1 backend down:** health check thụ động (`max_fails=3`, `fail_timeout=10s`, connect timeout 2 giây); request chưa gửi được thì thử sang backend còn lại (kể cả POST); đã gửi rồi thì POST không retry (client nhận 502, đo 1 lần trong 7 lượt). Kafka: consumer group rebalance, tắt êm ≤ 1,5 giây, bị giết ≈ 29 giây (T3, T4; L4).
4. **Đồng bộ:** Postgres và Redis dùng chung; điểm chưa đồng bộ duy nhất cần sửa là rate limit chat (T5 xong); hai cron và `queryBackoffUntil` giữ nguyên có chủ ý (L5).

**Kết quả chính** (phân tích đầy đủ ở L tương ứng; số thô ngoài Git ở `~/measure/` trên VM và `measure\` trên máy chính):

- **T1 Kafka thuần (17-18/11, L6):** trung vị 3 lượt, payload 260 B: `base` (3 partition, `acks=all`, idempotent) **386.922 msg/s**; `acks=1` 453.412; 1 partition 341.064; 6 partition 388.274; 1 KiB 127.065; 10 KiB 10.963; gom lô tốt nhất 561.325. Từ ~1 KiB giới hạn ở số byte (~100-125 MiB/s); p99 chế độ bão hòa dao động quá lớn nên không dùng so sánh cấu hình. Không nghẽn CPU broker. Công cụ chạy trong container tạm, không trong container `kafka`.
- **T2 end-to-end (19/11, L2):** `k6/e2e-ramp.js` (5 → 160 đơn/giây, bậc 60 giây), 9 lượt, 219.020 đơn (4 `Off`, 2 `DetectionOnly`, 3 đối chứng). Không mất, không trùng, 0 lỗi 409/5xx. Độ trễ thông báo p95 20-30 ms đến 40 đơn/giây; bền vững tới ~80 (`Off`) hoặc ~40 (`DetectionOnly`, `web` dùng 105-134% CPU). Pool 10 không cải thiện so với pool 5.
- **T3 failover Nginx (17/11, L4):** 7 lượt, ~68 request/giây, `kill`/`stop` backend-1 ở +30 giây, WAF `On`. 6/7 lượt 0 lỗi 5xx; 1 lượt 1 lỗi 502 (`POST /cart/items` đã gửi đúng lúc backend chết). Nginx dò backend chết mỗi ~13 giây (request dò chậm thêm 2 giây); backend nhận request đầu 6,6-10,6 giây sau `start`; DNS không loại được backend. `least_conn` chung upstream với WebSocket làm HTTP chia 100%/0% sau failover; tách `backend_ws` thì 49,8%/50,2% (QĐ 20). Thêm `http_502 http_503` vào `proxy_next_upstream` không đổi kết quả (QĐ 21).
- **T4 backend down (20/11, L5):** `stop` và `kill` backend-1 giữa lúc tạo đơn (720 và 721 đơn), consumer bật ở cả hai backend, WAF `Off`. Không mất, không gửi lặp, DLT 0. `stop`: đổi chủ partition ≤ 1,5 giây, 0 `Bỏ qua trùng`. `kill`: ≈ 29 giây (khớp `session.timeout.ms` mặc định ~30 giây, chưa đối chiếu tài liệu), lag 86-92, **7 `Bỏ qua trùng`** (builder 4, sender 3): at-least-once xảy ra thật, `processed_events` biến thành effectively-once. Phần `scale3` chưa làm.
- **T5 rate limit chat qua Redis (22/11):** 2 socket cùng user gửi xen kẽ 20 tin: **trước `OK=20`, sau `OK=10`** (`scripts/t5-ratelimit-check.mjs`). Hai cron (`OrderExpiryScheduler`, `ProcessedEventsCleaner`) và `queryBackoffUntil` giữ nguyên có chủ ý (an toàn nhờ row lock và `processed_events`, chỉ lặp việc).

## 9. Chiến lược kiểm thử

**Tự động**

- Jest: tạo đơn và trừ kho trong transaction; hai người mua chiếc cuối; máy trạng thái và hoàn kho khi hủy; chữ ký VNPay, số tiền, IPN hai lần; nhánh cờ `VNPAY_QUERY_ENABLED` tắt; doanh thu (chỉ đơn `PAID`/`SHIPPING`/`COMPLETED` có `payments.SUCCESS`, biên múi giờ, tổng vượt 2^31) và khóa tài khoản (tích hợp trên `shop_test`); DTO hồ sơ; chống trùng sự kiện Kafka; rate limit chat dùng Redis.
  - `backend/jest.config.ts` phải có `'^(\\.{1,2}/.*)\\.js$': '$1'` trong `moduleNameMapper` (đặt trước `pathsToModuleNameMapper`), nếu không Jest báo `Cannot find module './internal/class.js'` (client Prisma 7 sinh file `.ts` nhưng import theo đuôi `.js`).
  - Với `jest.mock`, đừng dùng `jest.resetAllMocks()` mà không gán lại implementation trong `beforeEach`.
  - Kiểm test có tác dụng bằng cách tạm sửa code cho sai rồi xem ca tương ứng có đỏ không.
  - `chat.e2e-spec.ts` phải `.overrideProvider(RedisService)` vì `ChatModule` import `RedisModule`.
- `docs/stats-check.sql`: đối chiếu số liệu dashboard, viết khác cách với truy vấn trong ứng dụng.
- k6: chịu tải, so sánh 1 và nhiều instance, hiệu quả cache, rate limit (tuần 13). OWASP ZAP: trước và sau WAF (tuần 11, đã chạy); lần cuối tuần 14, bản này dùng cho báo cáo. GitHub Actions: lint, build, test mỗi lần push.

**Test tay (checklist, ghi thành bảng test case cho báo cáo):** đăng ký/đăng nhập/phân quyền/sửa hồ sơ; xem, tìm, lọc, phân trang, giỏ, checkout; admin CRUD sản phẩm, upload ảnh, quản lý đơn, khóa tài khoản, dashboard; chat realtime hai trình duyệt; VNPay sandbox đầu cuối (đơn thành `PAID` nhờ IPN qua tunnel); tắt một instance backend; UFW, SQLi, XSS, rate limit đăng nhập; giao diện điện thoại. Không viết test giao diện tự động (Playwright); nếu dư thời gian, chỉ một kịch bản "đăng nhập, thêm giỏ, đặt COD".

## 10. Kiểm soát phạm vi và thứ tự cắt

**Danh sách tính năng đã duyệt gồm cả Cập nhật thông tin cá nhân; không thêm tính năng khác** (đánh giá, mã giảm giá, gợi ý sản phẩm, wishlist...) trước khi qua tuần 8, và chỉ thêm sau đó nếu còn dư thời gian.

- **Cắt khi trễ, giai đoạn 1:** (1) biểu đồ thống kê nâng cao (giữ 3 biểu đồ cơ bản); (2) chat phụ (gửi ảnh, thông báo chưa đọc). **Không cắt:** xem sản phẩm, giỏ hàng, đặt hàng, đăng nhập.
- **Cắt khi trễ, giai đoạn 2:** kênh Socket.IO của thông báo (giữ kênh log), rồi toàn bộ Notification qua Kafka (đơn vẫn tạo bình thường). **Không cắt:** Kafka cho luồng đặt hàng, load test 1 và nhiều instance, WAF, UFW, IPN qua tunnel cố định (thiếu thì đơn VNPay không bao giờ `PAID`).
- **Cắt khi trễ, tuần 13 (theo thứ tự):** (1) 3 instance, Kafka 2/3 broker, `DetectionOnly`; (2) lặp R1, R2 từ 3 xuống 2 lượt; (3) A/B nhánh tạm của `JwtStrategy`; (4) bộ dữ liệu lớn của thống kê. **Không cắt:** R3-R5, O1, O3, rate limit, chat chéo instance, failover, RAM từng lượt.

## 11. Tiến độ hiện tại

Tuần 1-12 xong (tag `v1.0` ở tuần 8; tuần 11 làm trên nhánh `waf`; code tuần 12 ở `test`). **Đang vào tuần 13 (07/12/2026), chưa có số đo k6 nào.**

**Nhánh:** `measure-extra` (HEAD `cb4d673` "measure more") đi trước `test` (HEAD `4f1086b`) đúng 1 commit, thêm `docker-compose.kafka-cluster.yml` (chỉ để đo tải Kafka 1/2/3 broker, không nói về chịu lỗi), `scripts/kafka-cluster.sh`, `scripts/db-snapshot.sh` (`dump`/`restore` Postgres + `FLUSHALL` Redis trước mỗi lượt), chỉnh nhỏ ở `kafka/`, `notification/`, `k6/failover.js`, `nginx/`. `waf` dừng ở `3452749` (T4). `main` chậm 23 commit so với `test` (số ghi 28/11, chưa kiểm lại). **Chưa chốt nhánh chuẩn cho các lượt đo tuần 13.**

### Cấu hình cần nhớ (chỉ những điểm khó suy ra từ code)

**WAF / Nginx**

- Image chạy user `nginx` nên Nginx nghe 8080 (HTTPS 8443); compose map `80:8080` và `443:8443` (443 chỉ bind IP LAN của VM và `127.0.0.1`); healthcheck gọi `127.0.0.1:8080/nginx-health`.
- `nginx.conf` và `conf.d/shop.conf` chép thành template ở `/etc/nginx/templates/`. Phải giữ một `default.conf.template` rỗng vì entrypoint của image `sed` file này, thiếu thì container thoát. Compose phải có `LOGIN_RATE: ${LOGIN_RATE:-5r/m}` (mặc định bắt buộc, nếu không `nginx -t` lỗi vì `envsubst`).
- `ALLOWED_METHODS` phải thêm `PUT PATCH DELETE` (CRS mặc định chỉ `GET HEAD POST OPTIONS`). `MODSEC_AUDIT_LOG_PARTS=AHZ`, audit log JSON vào volume `waf_logs`.
- Ngoại lệ CRS ở `nginx/modsec/` (bảng đầy đủ ở Phụ lục F của `WEEK_11_PLAN`): `id:1000001` bỏ luật 920350 khi `Host` là IP VM `192.168.99.144`; `id:1000002` bỏ tham số `json.password` khỏi luật CRS ở `/api/auth/(login|register)`; `RESPONSE-999-...` để trống.
- `add_header` ở `location` thay thế cấp ngoài nên `snippets/security-headers.conf` được `include` ở cấp `server`, `/assets/` và `/index.html`; CSP `Report-Only`, không HSTS.
- Chứng chỉ ở `nginx/certs/` (ngoài Git, khóa `chmod 644` cho user `nginx`); `.gitignore` có `*.pem`, `*.key`, `nginx/certs/`.
- **Sửa Nginx hoặc frontend phải `build web`**; chỉ đổi `.env` thì `up -d web` đủ. Đường lui WAF: `git switch main`, `docker tag shop-web:vm-plain shop-web:vm`, `docker compose -f docker-compose.vm.yml up -d --no-build web` (phải đổi nhánh trước vì compose mới map `80:8080`).
- Đăng nhập thử cần email hợp lệ (`a@b.com`); `a@b.c` bị DTO trả 400. Mọi kịch bản k6 có đăng nhập hàng loạt ở `setup` phải nới `LOGIN_RATE` (ví dụ `1000r/s`), rồi trả về `5r/m`.
- **Tunnel (Tailscale Funnel, ngoài compose):** bật `sudo tailscale funnel --bg https+insecure://localhost:443` (origin là cổng 443; trỏ cổng 80 gây vòng lặp chuyển hướng), tắt `sudo tailscale funnel reset`. URL `*.ts.net` không đổi sau tắt/bật và khởi động lại VM.

**Compose và `.env`**

- `docker-compose.vm.yml` (project `shop-vm`; backend đọc `.env` qua `env_file`); `docker-compose.measure.yml` dùng **chồng lên** nó (consumer Kafka chỉ ở `backend-1`; `kafka-ui` profile `tools`, chỉ nghe `127.0.0.1:8081` của VM, xem qua `ssh -L 8081:127.0.0.1:8081`); không dùng file measure khi cần cả hai instance consume (T4). Đổi biến của backend (`CACHE_ENABLED`, `DATABASE_POOL_MAX`, `KAFKA_CONSUMERS_ENABLED`) thì `up -d --force-recreate backend-1 backend-2`.
- `.env` ngoài Git: `REDIS_ENABLED`, `REDIS_URL`, `CACHE_ENABLED`, `DATABASE_POOL_MAX`, `TRUST_PROXY` (số nguyên không âm; dev 0, VM 1), `COOKIE_SECURE`, `VNPAY_QUERY_ENABLED`, `MODSEC_RULE_ENGINE`, `LOGIN_RATE`, `VNPAY_RETURN_URL` (URL tunnel cố định), `KAFKA_CONSUMERS_ENABLED`.
- Backend Dockerfile dùng Debian (không Alpine: argon2 cần glibc ≥ 2.34). `RedisService` mở client trong constructor, `enableOfflineQueue: false`, fail-open; `swallowRejections` bọc `publish`/`subscribe` của adapter (nếu không Promise reject làm Node thoát).

**Kafka client (L3, T4; một phần chưa quan sát bằng thực nghiệm)**

- Ghim đúng 1.11.0 (1.x còn đổi mặc định giữa các bản nhỏ; không hạ xuống dưới 1.10.1 mà chưa kiểm lại lập luận at-least-once của L2).
- Repo chỉ đặt `groupId`, `fromBeginning: true`, `autoCommit: true` (consumer) và `idempotent: true`, `acks: -1` (producer). Còn lại là mặc định thư viện: `partitionsConsumedConcurrently` 1, `autoCommitInterval` 5 giây, `rebalanceTimeout` 300.000 ms, `session.timeout.ms` ~30 giây (quan sát ≈ 29 giây ở T4, chưa đối chiếu tài liệu), `linger.ms` 5 ms.
- App không log sự kiện rebalance (logger chỉ cho qua WARN trở lên): quan sát bằng `kafka-consumer-groups.sh --describe`.
- Image backend `trixie-slim` không nằm trong bảng nền tảng được hãng kiểm thử nhưng chạy ổn ở T1-T4; dựng image cần Internet để tải binary từ GitHub Releases.

**Công cụ đo:** `k6/` (`read.js`, `orders-20.js`, `failover.js`, `ws-hold.js`, `e2e-ramp.js`; tuần 13 sẽ thêm `read-ramp.js`, `auth-read.js`, `stats.js`, `ratelimit.js`) và `scripts/` (`db-snapshot.sh`, `failover-vm.sh`, `t2-monitor-vm.sh`, `t4-monitor-vm.sh`, `analyze_e2e.py`, `analyze_access_log.py`, `summarize_t2_monitor.py`, `conn-count.sh`, `kafka-cluster.sh`, `t5-ratelimit-check.mjs`); script trong home VM (ngoài Git): `~/ht-env.sh`, `~/measure.sh`, `~/ht16.sh`. Kafka CLI chạy trong container tạm cùng mạng `shop-vm_default`. Các k6 chạy HTTPS với `insecureSkipTLSVerify`.

### Lỗi đã gặp (đáng đưa vào báo cáo)

- `least_conn` đếm cả WebSocket nên instance giữ nhiều socket nhận ít request HTTP; sau failover HTTP chia 100%/0%. **Đã sửa bằng `upstream backend_ws` (QĐ 20).** Chụp bằng chứng chia tải lúc không có tab nào mở.
- `total` 3350 MB thay vì 4 GB do kernel giữ riêng 834 MB, trong đó `crashkernel` 512 MB (gỡ `kdump` lấy lại ~512 MB, chưa làm vì cổng RAM đã đạt). Ước lượng RAM ban đầu cao hơn số đo ~1 GB, nên đo sớm là đúng.
- Fail-open cho Redis và Kafka: thành phần phụ chết thì hệ thống chậm đi hoặc mất toast chứ không hỏng.
- T2: giả thuyết "nút thắt là Postgres hoặc pool 5" bị bác bỏ bằng đo. Lượt T2 đầu mất log backend vì container bị tạo lại, nên `t2-monitor-vm.sh` nay lưu log sau mỗi lượt.
- T5: `MessageRateLimiter` đếm trong bộ nhớ từng instance nên 2 socket cùng một người gửi được 20 tin thay vì 10; chuyển sang Redis còn 10.

### Còn mở / còn `(điền)`

- **Cần xác nhận đầu tuần 13:** nhánh chuẩn để đo; T6 (chụp Kafka UI 3 thời điểm, cần bật Kafka UI nên không làm cùng phiên đo k6) và ngày 6 chốt của tuần 12 (`lint`, `test`, `test:e2e`, `build`) đã xong hay chuyển nợ; ngưỡng QĐ 27, 28, 30; có chạy thử 3 instance và Kafka 1/2/3 broker không (tùy chọn).
- **Dọn VM trước khi đo:** `KAFKA_CONSUMERS_ENABLED` về cấu hình đo (T4 chạy cả hai bật); `DATABASE_POOL_MAX` về 5 (lượt T2 cuối để 10); `LOGIN_RATE` nới khi đo, `5r/m` ở phiên rate limit; `MODSEC_RULE_ENGINE` theo mục đích (T4 để `Off`); container dev dừng; Kafka UI và tunnel tắt; `git status` sạch. Ghi `COUNTS` của dữ liệu (T2 để lại hơn 219.000 đơn) và tạo dump chuẩn `~/measure/pg-clean.dump` bằng `db-snapshot.sh dump`.
- **Nợ tài liệu tuần 12 (nếu chưa làm):** L5 viết trước T5 nên mục 2.2 (1), 6.1, 8 (câu 1), 9 còn ghi `MessageRateLimiter` chưa đồng bộ, phải chuyển sang "đã đồng bộ" kèm `OK=20` → `OK=10`; L2 mục 9 còn các nhánh "chưa kiểm chứng" mà T4 và L3 đã trả lời một phần; số dòng code trong L3, L5 lấy từ nhánh `waf` (ví dụ `queryBackoffUntil` ~489-510 thành ~461-482 ở `test`): trích theo tên hàm; đối chiếu lý do chọn thư viện ở L3 với lý do thật lúc chọn; L4: đối chiếu mặc định `proxy_*` với nginx.org.
- **Quyết định chưa chốt:** CSP giữ `Report-Only` hay chặn thật (nếu giữ thì ghi rõ trong báo cáo); giới hạn Nginx chỉ cho `/ipn` đi qua với Host tunnel (QĐ 14 (h), tùy chọn, chưa làm); `volatile-lru` thay `allkeys-lru` cho Redis (cần xác nhận).
- **Chưa làm:** biến thể `querydr` (12.3); cách tạo trust store ZAP; RSS `tailscaled` lúc có chat (BM24).
- **Số liệu còn thiếu:** IP thật máy chính ở HT14 (`vnp_IpAddr`); RAM trống Windows (các mốc đo, cổng RAM); dung lượng phân vùng gốc sau khi mở rộng; kiểu mạng của VM (mục 4); số toast khi Redis tắt (đối chứng HT11); `docker stats` tuần 9 (Kafka, Kafka UI); số liệu tuần 11 còn thiếu ở `WEEK_11_PLAN` (Đạt/Lỗi BM6, BM11-BM14, BM24-BM28; Phụ lục C, E, E2; bảng đối chiếu ZAP BM26).
- **Tùy chọn tuần 12 chưa chạy (giữ cho báo cáo nếu còn giờ):** T1 (200.000/300.000 msg/s, đĩa Windows, mức 250.000/350.000); T2 (WAF `On` nay đã nằm trong O3 của tuần 13, `linger.ms` 1); T4 (lặp mỗi chế độ, `ExitCode` sau `stop`, đối chiếu `session.timeout.ms`, `kill` nhắm vào cửa sổ đã ghi dấu, Redis/Kafka chết, `scale3`); T5 (`stop redis` lấy số fail-open, `npm run test:e2e`, `docker inspect` xác nhận hai địa chỉ backend).

## 12. Rủi ro kỹ thuật đã xác định

Hạn chế ở 12.9 và 12.10 đã chấp nhận, ghi vào báo cáo. Chi tiết tuần 11 ở `WEEK_11_PLAN`.

### 12.2. OOM và tổng bộ nhớ

Hai nơi có thể hết RAM: (1) máy chính (15,8 GB khả dụng): VM 4 GB, k6, Docker Desktop/WSL2 và ZAP chạy cùng lúc; Windows nén/swap thì **số liệu k6 và ZAP sai mà không báo lỗi**; (2) trong VM: OOM Killer của kernel có thể chọn nhầm Postgres.

**Số đo (02/11/2026, 2 instance, Nginx trần):** Kafka ~611-619 MiB (heap 512M, `mem_limit` 1 GB phải lớn hơn heap); Postgres 67-81 MiB (`max_connections=50`, pool 5/instance); Redis ~66 MiB; mỗi backend 104-116 MiB (`mem_limit` 512 MB; 384 MB dễ OOM-kill lúc đo tải); `web` 43-62 MiB (`mem_limit` 384 MB); `tailscaled` ~35 MiB (tắt khi đo k6). VM: `used` ~1411-1591 / `available` ~1759-1939 MB, swap 0. **Cổng RAM tuần 10: đạt.** Tuần 12: `available` thấp nhất 1262 MB (T1), 1364 MB (T2), 1729 MB (T4); `OOMKilled` false, `RestartCount` 0. Mặc định 2 instance, chỉ lên 3 khi `available` đủ. **Ngưỡng dừng khi đo k6:** `available` < 300 MB hoặc có dòng OOM trong `dmesg`.

**Quy tắc:** mọi container có `mem_limit` và restart policy; swapfile 2 GB, `vm.swappiness=10` (đang dùng swap nhiều thì không đo k6); heap Kafka giữ 512 MB; trước khi bật VM `wsl --shutdown`, đóng bớt tab và DBeaver, kiểm RAM trống Windows. **Phiên đo:** VM đo cố định 4 GB (demo được 5-6 GB, ghi rõ trong báo cáo); đóng VS Code và DBeaver; không chạy k6 và ZAP cùng phiên (heap ZAP ~1 GB); ghi RAM trống Windows trước/sau; consumer Kafka chỉ ở 1 instance; sau mỗi lần k6 ghi `docker inspect -f '{{.State.OOMKilled}} {{.RestartCount}}'`, `free -m`, `dmesg | grep -i oom` (đo lúc đang tải); không thêm Prometheus/Grafana vào cấu hình đo.

**Thang xử lý khi thiếu RAM (theo thứ tự, đo lại mỗi bước):** (1) tắt Kafka UI và tunnel; (2) còn 2 instance; (3) heap Kafka 384 MB (đổi quyết định đã ghi, nêu lý do); (4) VM 5 GB nếu Windows còn chỗ; (5) cân nhắc `apache/kafka-native` (GraalVM, chưa xác minh, cần xác nhận vì đổi image đã chốt); (6) **không cắt Kafka**: thiếu thì giảm phạm vi đo k6.

### 12.3. IPN VNPay cần địa chỉ công khai

IPN là request từ máy chủ VNPay vào máy mình nên cần địa chỉ công khai (localhost nhận ReturnUrl nhưng không nhận IPN). **Quan sát 04/11/2026 (QĐ 14):** `querydr` ký đúng từ VM tới sandbox trả `99 Unexpected error` (nguồn ngoài báo cùng hiện tượng); các biến thể (secret sai, giao dịch không tồn tại, từ máy chính) **chưa chạy**, cần chạy trước khi ghi vào báo cáo. **Hướng đã chốt:** IPN là kênh duy nhất; `VNPAY_QUERY_ENABLED=false`; `/return` chỉ kiểm chữ ký và chuyển hướng theo trạng thái đã lưu; trang đơn tự tải lại mỗi 3 giây trong 90 giây khi `?vnpay=pending`; tự hủy quá hạn không hỏi VNPay. **Tunnel:** Quick Tunnel đổi URL mỗi lần, Cloudflare Named Tunnel cần tên miền nên loại; chọn Tailscale Funnel (dự phòng ngrok). Phiên thanh toán làm trọn trên URL tunnel; tên miền riêng kèm Bot Management/JS Challenge có thể chặn nhầm IPN (tạo ngoại lệ cho path IPN trước khi thử). Test hằng ngày không cần tunnel (Jest, test tích hợp, script giả lập IPN có ký).

### 12.9. Hạn chế đã chấp nhận (ghi vào báo cáo)

- **Người dùng, thống kê:** khóa không thu hồi refresh token và không ngắt socket đang mở (người bị khóa vẫn nhận tin nhưng không gửi được); mỗi request có đăng nhập thêm một truy vấn `isActive` (đo ở tuần 13, nếu đáng kể thì cache TTL ngắn, khi đó khóa tài khoản trễ tối đa một TTL); doanh thu quy về ngày đặt nên số ngày cũ có thể đổi khi đơn COD hoàn tất muộn; thống kê không cache.
- **Cache, Redis:** tồn kho hiển thị trễ tối đa một TTL (60 giây) vì đặt đơn không `bump` (giỏ và đơn đọc DB nên không sai kho); cache có thể cũ khi `bump()` thất bại lúc Redis chập chờn hoặc khi sửa DB bằng tay; khóa `cache:catalog:ver` có thể bị LRU đẩy (hiếm); Redis không mật khẩu, chỉ nối được trong mạng Compose.
- **Rate limit chat:** cửa sổ cố định nên sát mép lọt tối đa 2 lần giới hạn; Redis chết thì đếm riêng từng instance (tổng tới ~2 lần).
- **Nginx, health:** chỉ kiểm tra thụ động (request dò chậm thêm ~2 giây, chu kỳ ~13 giây); không chuyển được WebSocket đang sống (sau failover, socket ở lại backend còn lại đến khi client kết nối lại; đo 0/40); POST đã gửi tới backend đúng lúc nó chết thì nhận 502; `POST /cart/items` không idempotent; `POST /orders` chưa có `Idempotency-Key`, an toàn nhờ khóa giỏ (hướng phát triển); `/api/health` báo Kafka theo cờ nội bộ nên có thể trễ vài giây.
- **Tường lửa:** luật CRS 920350 khớp mọi request vì truy cập bằng IP (đã có ngoại lệ `id:1000001` theo IP VM); audit log chép lại giá trị khớp luật (đã xử lý `id:1000002`, chưa kiểm `sanitiseArg`), nằm ngoài Git, che trước khi chụp cho báo cáo, không tự xoay vòng nên xóa giữa các lần đo và kiểm `df -h`; "WAF tắt" là `SecRuleEngine Off` (module vẫn nạp, nên chi phí WAF đo ở tuần 13 không gồm phần nạp module); giữ tag CRS LTS từ tuần 11 đến 15 (đổi thì chạy lại BM7-BM11); chứng chỉ mkcert gắn với IP VM (đổi IP thì tạo lại chứng chỉ, `VNPAY_RETURN_URL` và ngoại lệ 920350); không HSTS (trình duyệt bỏ qua với IP); CSP cần `'unsafe-inline'` ở `style-src` và phụ thuộc Google Fonts; WAF không đọc khung WebSocket (QĐ 3: chat an toàn nhờ React escape, không nhờ WAF); `limit_req` đếm theo IP và chỉ cho đăng nhập (QĐ 7); UFW không chặn cổng Docker đã publish (QĐ 12); ZAP không thay kiểm thử thủ công (spec OpenAPI thiếu thân JSON, admin chỉ quét thụ động, spider thấy cùng 97 URL ở cả ba lượt nên chứng cứ về tác dụng WAF dựa vào BM7-BM10 và audit log).
- **VNPay, tunnel:** mất IPN thì đơn không tự `PAID`; đơn quá hạn bị hủy và tiền đã trừ phải hoàn thủ công qua `LATE_PAID`; khi `VNPAY_QUERY_ENABLED=false` không có kênh đối soát thứ hai; tunnel phụ thuộc dịch vụ miễn phí bên thứ ba, khi bật site công khai ra Internet, và qua tunnel mọi request có nguồn là tiến trình tunnel nên `limit_req` đếm chung một IP.
- **Đo tải (tuần 12):** 1-4 lượt mỗi cấu hình (T3, T4, T5 một lượt); mỗi bậc T2 chỉ 60 giây, k6 chặn ở 98 VU (số ở bậc 120-160 là cận dưới); T1 dùng client Java khác client ứng dụng, cú treo 1-2 giây chưa rõ nguyên nhân, điểm gãy do tải của Kafka chưa xác định; T2 chưa đo WAF `On` (tuần 13 bổ sung bằng O3).
- **Đo tải (tuần 13, dự kiến, chốt khi có số):** k6 và VM trên cùng một máy, độ trễ gồm đường mạng ảo; 1 instance chưa đo ở WAF `On`; tỷ lệ trúng cache ước lượng gián tiếp bằng `INFO stats` của Redis; lượt 1 instance còn nhiễu dò Nginx ~2 giây.

### 12.10. Hạn chế của Kafka (đã chấp nhận)

- **Mất sự kiện khi publish (Postgres → Kafka là at-most-once, L2):** Kafka chết đúng lúc đặt đơn hoặc process chết giữa commit và gửi thì đơn có mà `order.created` mất (mất thông báo, không ảnh hưởng tiền và kho). Transactional outbox **không làm** (quyết định 29/11), ghi vào hướng phát triển.
- **Cửa sổ "đã ghi dấu, hiệu ứng chưa chạy"** của chống trùng: process chết giữa hai bước thì mất một thông báo. Chấp nhận với thông báo, **không dùng mẫu này cho thanh toán**. T4 chưa loại trừ được (một lượt `kill`, không nhắm vào cửa sổ này).
- **Giao lại vài message sau sự cố** (commit offset định kỳ 5 giây theo tài liệu thư viện, chưa quan sát trực tiếp); chống trùng làm việc này vô hại (T4: `kill` 7 lần, `stop` 0 lần).
- **Retry giữ partition:** lúc chờ backoff (tối đa 1 + 2 + 4 giây) partition dừng; kênh đã gửi thành công có thể gửi lại một lần khi retry.
- **Hai instance chia 3 partition không đều** (backend-1 giữ 0 và 2, backend-2 giữ 1). Instance chết đột ngột thì 2/3 partition đứng ≈ 29 giây (thông báo trễ tới ~30 giây, không mất); tắt êm ≤ 1,5 giây.
- **Consumer xử lý tuần tự** (`partitionsConsumedConcurrently` = 1; ~133 thông báo/giây mỗi instance, T2). Giả thuyết chưa đo: builder `await publish` chịu `linger.ms` 5 ms (L3 mục 9.4); không ghi như nguyên nhân khi chưa thử.
- **Tắt êm backend chậm hơn dự kiến:** `docker compose stop backend-1` mất ~10 giây hơn `kill` (nghi chờ hết timeout rồi SIGKILL; chưa có `ExitCode`).
- **Toast chéo instance nhờ Redis adapter, mất khi Redis chết** (tin chat đã nằm trong DB; kênh log không ảnh hưởng). **Dead-letter** xem và phát lại thủ công (Kafka UI, `kafka-console-*`), không có consumer cho `.dlt`. **Một broker, không SASL/SSL;** hành vi khi broker hoặc Redis chết chưa đo. `seed:demo` ghi thẳng DB nên không phát sự kiện.
- **Vận hành:** broker dùng `127.0.0.1` (không `localhost`) trên máy chính và `kafka:29092` trong VM; đổi cấu hình listener/cluster thì xóa riêng volume Kafka (`docs/troubleshooting.md`), không đụng `postgres_data`.
