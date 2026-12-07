# Kế hoạch hoàn thiện đồ án: Kafka, cân bằng tải nginx, đồng bộ 2 backend

Repo: https://github.com/SeRi0720/shop (nhánh `waf`).
**Tiến độ (22/11/2026):** ngày 1 xong (T3, L4); ngày 2 xong (T1, L1, L6; còn vài việc nhỏ ở dòng **Còn lại** của T1); **ngày 3 xong T2 (đo 19/11/2026) và L2 (22/11/2026); T6 chưa làm**; **T5 xong (22/11/2026)**; trạng thái các mục khác (T4, T6, L3, L5...) chưa cập nhật trong file này, điền khi chốt. Mục đã xong chỉ giữ kết luận và con trỏ tới file chi tiết; mục chưa làm giữ đủ hướng dẫn.
Dành cho các agent nhận việc. Đọc mục 0 trước khi bắt đầu.

## Nhận xét của giảng viên (nguồn của kế hoạch)

- Tìm hiểu lại lý thuyết, cách triển khai Kafka, cân bằng tải nginx (chi tiết, toàn bộ).
- Test khả năng chịu tải của Kafka.
- 4 câu hỏi: Kafka triển khai bằng thư viện nào? Chịu tải tối đa? Khi 1 backend down, request chuyển sang backend còn lại bằng cách nào? 2 backend đã đồng bộ chưa?

## 0. Trạng thái hiện tại của code

### Kafka

- Client: `@confluentinc/kafka-javascript` 1.11.0 (binding librdkafka, API tương thích KafkaJS). Chỉ `backend/src/kafka/kafka.client.ts` import thư viện này.
- Broker: `apache/kafka:4.4.0`, KRaft, 1 node, heap 512M, `mem_limit 1g` (`docker-compose.vm.yml`).
- Producer: `idempotent: true`, `acks: -1`.
- Topic (`kafka.constants.ts`): `order.created` và `notification` 3 partition; `order.created.dlt` và `notification.dlt` 1 partition; tất cả `replicationFactor: 1`.
- Consumer group (`notification/notification.service.ts`): `shop.notification-builder` (đọc `order.created`), `shop.notification-sender` (đọc `notification`).
- Xử lý lỗi (`message-processor.ts`): retry 3 lần, backoff gấp đôi (1s, 2s, 4s). `InvalidEventError` đi thẳng dead-letter.
- Chống trùng: bảng `processed_events` (`idempotency.service.ts`), dọn sau 14 ngày bằng cron 3h sáng.
- Chịu tải: **đã có số đo Kafka thuần (T1)**: trần bão hòa ~387 nghìn msg/s (96 MiB/s) ở cấu hình ứng dụng, tải thật ~8 msg/s (chi tiết ở T1 và `L6-phuong-phap-do-tai.md` mục 7). **Đã đo end-to-end (T2, 19/11/2026):** luồng thông báo giữ p95 dưới 1 giây tới ~80 đơn/giây khi WAF `Off` và ~40 đơn/giây khi `DetectionOnly`; giới hạn do CPU của VM (4 vCPU) và tốc độ xử lý của consumer (~133 thông báo/giây mỗi instance), không do Kafka hay `DATABASE_POOL_MAX=5` (chi tiết ở T2 và `L2-giao-hang-va-xu-ly-loi-kafka.md` mục 7-8). `k6/orders-20.js` chỉ 1 VU, 20 lượt (kịch bản T2 là `k6/e2e-ramp.js`); `k6/read.js` chỉ đo HTTP đọc.

### nginx

- `nginx/conf.d/shop.conf`: `upstream backend` (`backend-1:3000`, `backend-2:3000`, `least_conn`, `max_fails=3 fail_timeout=10s`, `keepalive 16`, `resolve`). **QĐ 20 (sau T3):** thêm `upstream backend_ws` cho `/api/socket.io/` (`zone` riêng, `least_conn`, không `keepalive`) để bộ đếm WebSocket không lẫn vào HTTP.
- `snippets/proxy.conf` chỉ còn `proxy_pass http://backend;` + `include` `proxy-common.conf` (`proxy_connect_timeout 2s`, `Upgrade/Connection` cho WebSocket); location WebSocket tự đặt `proxy_pass http://backend_ws;`. Không khai báo `proxy_next_upstream`, `proxy_read_timeout`, `proxy_next_upstream_tries` nên dùng mặc định (`error timeout`); **đã đo ở T3, quyết định giữ mặc định (QĐ 21)**.
- Chỉ health check thụ động (nginx OSS không có active check). Image ghim digest dùng nginx 1.30.6 (≥ 1.27.3) nên `resolve` dùng được (đã kiểm 17/11/2026).
- Rate limit đăng nhập ở nginx (`limit_req zone=login`).

### Vì sao dùng `least_conn`

Trong repo chưa có tài liệu ghi lý do chọn thuật toán (comment duy nhất chỉ nói nó "phải đứng trước `keepalive`"). Phần dưới là lập luận từ đặc tính tải; người làm đồ án cần tự xác nhận đây là lý do của mình.

- `least_conn` chọn backend có ít kết nối đang xử lý nhất; round robin chia luân phiên, không quan tâm backend bận hay rảnh.
- Thời gian xử lý các request chênh lệch rất lớn: WebSocket chat giữ hàng giờ (`proxy_read_timeout 3600s`); đặt hàng chạy transaction có khóa dòng; truy vấn VNPay chờ tới 5 giây (`order-expiry.scheduler.ts`); upload ảnh tới 10 MB (`client_max_body_size 11m`); đọc catalog thường trả ngay từ cache Redis. Round robin có thể dồn kết nối dài vào một backend; `least_conn` bù bằng cách gửi request mới sang backend ít việc hơn.
- Không dùng `ip_hash`/`hash`: hệ thống không cần dính phiên (JWT stateless, refresh token trong DB, Socket.IO chỉ dùng websocket và phát qua Redis adapter). Hash theo IP làm lệch tải (nhiều người sau một NAT), và khi một backend chết thì mọi client gắn với nó bị đổi cùng lúc.
- Chỉ 2 backend nên `random two least_conn` không có lợi đáng kể.
- Giới hạn: `least_conn` đếm kết nối đang hoạt động, không đo CPU hay hàng đợi thực của Node.js; kết nối keepalive nhàn rỗi không được tính.
- **Kiểm chứng bằng T3 (17/11/2026):** khi backend chết, `least_conn` có 4 request chờ thêm 2 giây, round robin 50 (avg 7,1 ms so với 16,5 ms); cơ chế (kết nối treo được tính là bận) là suy luận, chưa đo từng request. Điểm yếu thật: khi WebSocket chung upstream với HTTP, sau khi backend quay lại (socket 0/20) HTTP chia 100%/0% khoảng 80 giây; tách `backend_ws` thì chia 49,8%/50,2% (một lượt đo). Chi tiết: `L4-can-bang-tai-nginx.md` mục 8.

### Cơ chế khi 1 backend down

`least_conn` chỉ chọn backend; việc loại backend lỗi và chuyển request do cơ chế khác. Kết quả T3 đã xác nhận bước 1-3:

1. **Phát hiện lỗi (passive).** Mỗi lần không kết nối được hoặc quá `proxy_connect_timeout 2s`, nginx đếm 1 fail; đủ `max_fails=3` trong `fail_timeout=10s` thì backend bị đánh dấu không khả dụng 10 giây, `least_conn` bỏ qua nó. _Đo:_ sau `kill`, IP cũ không phản hồi nên mỗi lần thử chờ đủ 2 giây (không bị từ chối ngay); nginx giữ IP cũ vì DNS báo `could not be resolved`, nên việc loại backend hoàn toàn dựa vào health check thụ động.
2. **Request đang gửi tới backend đúng lúc nó chết** (theo `proxy_next_upstream` mặc định `error timeout`):
   - Chưa gửi được (từ chối kết nối, quá thời gian kết nối): mọi phương thức, kể cả POST, được thử sang backend còn lại. _Đo:_ POST loại này retry thành công, nhiều lần, không lỗi.
   - Đã gửi rồi backend mới chết: GET/HEAD/PUT/DELETE được thử lại; POST/PATCH không (non-idempotent), client nhận 502. _Đo:_ 1 lần 502 trong 7 lượt.
   - WebSocket đang mở trên backend chết bị đứt; client Socket.IO tự nối lại sang backend còn sống (đo: 0/40).
3. **Backend sống lại.** Hết `fail_timeout`, nginx thử một request thật. _Đo:_ nginx dò mỗi ~13 giây; backend nhận request đầu 6,6-10,6 giây sau `start` (app sẵn sàng sau 1-3 giây, phần chờ chủ yếu là chu kỳ dò). Hiện tượng dồn tải khi quay lại **bị bác bỏ** khi không có WebSocket (5 giây đầu chia 166/174 đến 171/169); khi WebSocket chung upstream thì HTTP lệch 100/0 do bộ đếm WebSocket, không phải dồn tải. Nginx OSS không có `slow_start`.
4. **Kafka không đi qua nginx.** Khi backend chết, consumer group tự rebalance: partition của nó giao cho backend còn lại. **Chưa đo (T4).**

### Mức đồng bộ giữa 2 backend

| Đã đồng bộ                                                                                                                    | Chưa đồng bộ                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Postgres dùng chung; row lock khi đặt hàng và khi tự hủy đơn VNPay                                                            | `OrderExpiryScheduler` (mỗi phút) và `ProcessedEventsCleaner` (3h sáng) chạy ở cả 2 instance (an toàn nhưng lặp việc) |
| JWT stateless; refresh token lưu DB                                                                                           | `queryBackoffUntil` trong `order.service.ts` là Map cục bộ                                                            |
| Socket.IO qua Redis adapter (`redis/redis-io.adapter.ts`), chỉ transport websocket nên không cần sticky session               | Redis và Kafka chỉ 1 node (SPOF); Redis không bật persistence                                                         |
| Cache catalog qua Redis, key theo version (`redis/cache.service.ts`)                                                          | Thư mục `uploads` chỉ dùng chung nhờ 1 named volume (chỉ đúng khi 2 backend chạy cùng 1 host)                         |
| Kafka consumer group tự chia partition giữa 2 backend (T2: lúc rảnh chia 2:1, `backend-1` giữ partition 0 và 2)               |                                                                                                                       |
| `MessageRateLimiter` (`chat/message-rate-limiter.ts`) đếm trong Redis (khóa `rl:chat:<userId>`, T5); Redis lỗi thì đếm cục bộ |                                                                                                                       |

## 1. Phần lý thuyết

- [x] **L1. Kiến trúc Kafka.** Xong (18/11/2026) ở `L1-kien-truc-kafka.md`: bảng 16 khái niệm gắn với cấu hình/tệp trong repo, bằng chứng đo từ VM (`measure/kafka-t1/l1/`), 5 câu hỏi hội đồng dự kiến. Phát hiện: mỗi đơn có đúng một thông báo cùng chỉ số partition (key `orderId`); ISR chỉ có leader; quorum KRaft 1 voter; retention mặc định 7 ngày; Kafka không `fsync` thường xuyên. **Chưa kiểm:** hành vi khi broker chết hoặc VM mất điện (T4); mặc định "không nén" của client; câu hỏi hội đồng số 3 (broker chết thì mất gì) chờ T4.

- [x] **L2. Đảm bảo giao hàng và xử lý lỗi.** Xong (22/11/2026) ở `L2-giao-hang-va-xu-ly-loi-kafka.md` (10 mục): ba mức bảo đảm gắn với ba chặng (Postgres → Kafka là at-most-once vì publish sau commit không `await`; Kafka → consumer là at-least-once cộng `processed_events` thành effectively-once; Socket.IO tới admin là best-effort), bảng luồng 9 bước kèm sơ đồ PlantUML, bảng 4 nguồn xử lý trùng, ba cửa sổ rủi ro của `runOnce` (ghi dấu trước, chạy hiệu ứng sau), retry 1-2-4 giây và dead-letter, vì sao không dùng exactly-once của Kafka, bằng chứng đo từ T2 (mục 7), hành vi khi quá tải (mục 8), 7 câu hỏi hội đồng dự kiến.
  - **Bằng chứng chính (T2, 9 lượt, 219.020 đơn):** `processed_events` của builder và sender bằng số đơn; log backend cho thấy mỗi `eventId` và `orderId` xuất hiện đúng một lần, `orderId` liền mạch, 0 dòng `Bỏ qua trùng`, `thử lại sau`, `chuyển ... dlt`, 0 `WARN`/`ERROR`; offset DLT 0 → 0; lag cuối 0; mức tăng LOG-END-OFFSET của `order.created` bằng đúng số đơn k6 ghi nhận.
  - **Chưa kiểm chứng (chờ T4, ghi ở mục 9 của L2):** nhánh `Bỏ qua trùng`, retry và dead-letter chưa từng chạy; rebalance dưới tải; cửa sổ mất sự kiện ở chặng 1 (Kafka chết lúc đặt đơn, hướng xử lý là outbox); cấu hình đồng thời và chu kỳ commit offset của `@confluentinc/kafka-javascript` 1.11.0 (con số "5 giây" lấy từ PROJECT_CONTEXT, chưa kiểm cấu hình thực).

- [x] **L3. Lý do chọn thư viện client.**
      Phạm vi: so sánh `kafkajs`, `@confluentinc/kafka-javascript`, `node-rdkafka`.
      Hướng dẫn: nêu tiêu chí (bảo trì, hiệu năng, độ tương thích API). Giải thích vì sao code cô lập client trong một file (dễ thay thư viện).

- [x] **L4. Cân bằng tải nginx.** Xong (17/11/2026) ở `L4-can-bang-tai-nginx.md` (12 mục): bảng directive "mặc định / repo đang dùng / lý do", ba sơ đồ tuần tự (request chưa gửi, đã gửi rồi backend chết, backend sống lại), bảng 7 lượt đo T3 kèm kết luận F1-F7. Điều kiện đo: nginx 1.30.6, WAF `On`. **Còn 1 việc nhỏ:** đối chiếu các mặc định của module `proxy_*` với trang chính thức nginx.org (mới được tài liệu bên thứ ba khớp lại).

- [x] **L5. Đồng bộ giữa các instance.**
      Phạm vi: stateless, trạng thái dùng chung (DB, Redis), khóa phân tán, idempotency, fail-open.
      Hướng dẫn: dùng bảng "Mức đồng bộ" ở mục 0 làm khung. Mỗi dòng "chưa đồng bộ" ghi rõ hậu quả và hướng xử lý (liên kết tới T5). **Sau T5:** dòng `MessageRateLimiter` đã chuyển sang "Đã đồng bộ"; dùng số trước/sau của T5 (`OK=20` so với `OK=10`) làm bằng chứng.

- [x] **L6. Phương pháp đo tải.** Xong (18/11/2026) ở `L6-phuong-phap-do-tai.md` (10 mục): chỉ số và lý do chọn, hai chế độ tải (bão hòa, tốc độ cố định), mô hình mở so với đóng của k6, đo hai tầng và cách tìm nút thắt, định nghĩa điểm gãy (đạt dưới 97% mục tiêu, hoặc p99 trên 50 ms, hoặc có lỗi), mục 7 áp dụng vào T1, mục 9 là khung cho T2 và T4. File viết **sau** khi có số T1 (kế hoạch ghi viết trước) nên mục 7 dùng số thật làm ví dụ.

## 2. Phần thực hành

- [x] **T1. Đo tải Kafka thuần.** Xong (17-18/11/2026). Bảng số liệu ở `L6-phuong-phap-do-tai.md` mục 7; hướng dẫn chạy ở `T1-lenh-ngay-2.md`; số thô ở `~/measure/kafka-t1/` (VM) và `measure\kafka-t1\` (máy chính), ngoài Git. Ba phiên: 17/11 tối (ma trận cấu hình + dãy tốc độ cố định), 18/11 sáng (chạy lại dãy tốc độ cố định có khởi động, mở rộng tới 300 nghìn msg/s), 18/11 tối (thử nghiệm A/B về cú treo).
  - **Cách đo khác hướng dẫn (có lý do):** công cụ `kafka-*-perf-test.sh` chạy trong **container tạm** cùng mạng `shop-vm_default`, không trong container `kafka`: JVM công cụ thừa hưởng `KAFKA_HEAP_OPTS=-Xmx512M` của broker, cộng heap broker vượt `mem_limit` 1 GiB (nguy cơ OOM), và để `docker stats` broker không lẫn tài nguyên client. Container tạm `-m 512m`, heap 256M. `acks=1` phải đi cùng `enable.idempotence=false`. Bản 4.4 dùng `--command-property` (producer) và `--num-records` (consumer).
  - **Điều kiện:** VM VMware 4 vCPU, `total` 3350 MB; broker `mem_limit` 1 GiB, heap 512M, một node; payload ngẫu nhiên 260 B (đo từ envelope `order.created` thật), không nén; ghi tuần tự của đĩa VM (`dd`) ~206 MiB/s; client Java của công cụ Kafka, khác client của ứng dụng (librdkafka).
  - **Kết quả chính (trung vị 3 lượt, msg/s):** `base` (3 partition, `acks=all`, idempotent) 386.922 (96 MiB/s); `acks=1` 453.412; 1 partition 341.064; 6 partition 388.274; message 1 KiB 127.065 (124 MiB/s); message 10 KiB 10.963 (107 MiB/s); `batch=64k` 556.328; `linger=20` + `batch=128k` 561.325 (cao nhất 743.771, 184 MiB/s). Ở tốc độ cố định producer giữ được mục tiêu đến 300 nghìn msg/s (p50 0-1 ms; p99 từ vài ms đến hơn 1 giây tùy phiên).
  - **Nhận xét:** 1 partition thấp hơn 3 partition ~13%, 3 so với 6 không phân biệt được; `acks=1` so với `acks=all` chênh ~3% (trong nhiễu, nhất quán với RF=1); gom lô tăng thông lượng 20-44%; từ ~1 KiB trở lên giới hạn nằm ở số byte (~100-125 MiB/s); p99 ở chế độ bão hòa dao động 96-1470 ms giữa các lượt cùng cấu hình nên không dùng để so sánh cấu hình.
  - **Tài nguyên:** không nghẽn CPU broker (25-100% của một core, trần 400%); RAM broker chạm 1009-1020 MiB trên giới hạn 1 GiB ở 4 lượt bão hòa (`docker stats` gồm cả page cache); `available` VM thấp nhất 1262 MB (ngưỡng dừng 300 MB); không OOM, không restart; RAM trống Windows thấp nhất ~6 GB. `vmstat`: `st` luôn 0, iowait lớn nhất đi cùng p99 (Spearman +0,94, n=15).
  - **Kết luận cho câu "chịu tải tối đa":** trần bão hòa ~387 nghìn msg/s; tải thật ~8 msg/s (4 đơn/giây, mỗi đơn 2 message), dự trữ ít nhất 12.500 lần (lấy 100 nghìn msg/s làm mức thận trọng); Kafka không phải nút thắt, **T2 đã xác nhận** (xem T2). **Điểm gãy do tải chưa xác định được.**
  - **Hạn chế:** mỗi ô 3 lượt, biến động lớn; có cú treo 1-2 giây thỉnh thoảng đi cùng iowait cao (không do bộ lấy mẫu, `sync`, thứ tự lượt hay lượng dữ liệu chưa ghi; nguyên nhân gốc chưa xác định, L6 mục 7.5); từ 200.000 msg/s cửa sổ đo dưới 13 giây, mỗi lượt chỉ 6-11 mẫu `vmstat`; số consumer chỉ là cận trên (đọc dữ liệu nóng trong page cache); client đo khác client ứng dụng.
  - **Còn lại (nhỏ):** (1) tùy chọn: xác định điểm gãy do tải bằng cách chạy lại 200.000 và 300.000 msg/s, 3 lượt mỗi mức, khi VM không bị treo (A6 trong Phụ lục A của `T1-lenh-ngay-2.md`); (2) tùy chọn: ghi bộ đếm đĩa Windows song song để xem cú treo có đến từ máy chủ không (A7); (3) mở các tệp `.cons` kiểm giá trị consumer trùng nhau (1.289.491 và 1.044.932); (4) mức 250.000 và 350.000 msg/s chưa chạy.

- [x] **T2. Đo tải end-to-end qua ứng dụng.** Xong (đo 19/11/2026; bổ sung log backend, `lag-final` và `pg.csv` ngày 22/11/2026). Chín lượt, 219.020 đơn: `off-run1` đến `off-run4` (WAF `Off`), `det-run1` và `det-run2` (`DetectionOnly`), `off-hot` (mọi VU mua cùng một sản phẩm), `off-pool10` (`DATABASE_POOL_MAX=10`), `off-2consumers` (cả hai instance cùng consume, pool 10). Công cụ: `k6/e2e-ramp.js` (mô hình mở `ramping-arrival-rate`, 5/10/20/40/80/120/160 đơn/giây, mỗi bậc 60 giây, chờ thêm 60 giây, một admin giữ WebSocket ghi thời điểm nhận `notification:new`), `scripts/t2-monitor-vm.sh`, `scripts/analyze_e2e.py`, `scripts/summarize_t2_monitor.py`, `docker-compose.measure.yml`; hướng dẫn chạy ở tài liệu "T2 - Lệnh chạy bước 1 đến bước 3"; số thô ở `~/measure/t2/` (VM) và `measure\t2\` (máy chính), ngoài Git; phân tích đầy đủ ở `L2-giao-hang-va-xu-ly-loi-kafka.md` mục 7-8.
  - **Cách đo khác kế hoạch (có lý do):** viết kịch bản mới `e2e-ramp.js` thay vì mở rộng `orders-20.js`; độ trễ thông báo đo bằng đồng hồ của k6 (cả thời điểm nhận phản hồi `POST /orders` lẫn thời điểm nhận `notification:new`), tránh lệch giờ giữa máy chính và VM; công cụ Kafka CLI chạy trong container tạm như T1; consumer chỉ bật ở `backend-1` (quy tắc 3 của 12.2; `docker-compose.measure.yml`); lag lấy bằng CLI mỗi 15 giây, không bật Kafka UI khi đo (RAM). Chạy thêm ba lượt đối chứng ngoài kế hoạch (`off-hot`, `off-pool10`, `off-2consumers`) để tách nguyên nhân.
  - **Điều kiện:** VM 4 vCPU, `total` 3350 MB; một instance consume, 3 partition, `DATABASE_POOL_MAX=5` (trừ `off-pool10` và `off-2consumers` dùng 10), 10 sản phẩm tồn kho 1.000.000; k6 chạy ở máy chính vào VM, tối đa 98 VU. `off-2consumers` giữ pool 10 nên chỉ so sạch được với `off-pool10`.
  - **Tính đúng đắn (không mất, không trùng):** `processed_events` của builder và sender bằng số đơn ở cả chín lượt; log backend: mỗi `eventId` và `orderId` đúng một lần, `orderId` liền mạch (cả hai backend ở `off-2consumers`: 16.545 + 8.404 = 24.949), 0 `Bỏ qua trùng`, 0 retry, 0 chuyển DLT, 0 `WARN`/`ERROR`; offset DLT 0 → 0; lag cuối 0; `OOMKilled` false, `RestartCount` 0.
  - **Đường đặt đơn (HTTP):** 0 lỗi 409 và 5xx ở mọi bậc (một yêu cầu thêm giỏ thất bại ở `det-run2`, bậc 80, chưa rõ nguyên nhân). p95 của `POST /orders`: 12-36 ms đến 40 đơn/giây; 24-58 ms ở 80 đơn/giây khi `Off` (143-190 ms khi `DetectionOnly`); 44-353 ms ở 120 đơn/giây và 256-406 ms ở 160 khi `Off` (588-639 ms khi `DetectionOnly`). k6 hết VU (cảnh báo `Insufficient VUs`, 98 VU) ở bậc 120 và 160 nên số ở hai bậc đó là cận dưới.
  - **Độ trễ thông báo (đơn → admin nhận `notification:new`):** p50 16-19 ms, p95 20-30 ms đến 40 đơn/giây; ở 80 đơn/giây p95 116-822 ms khi `Off` và 1,4-2,9 giây khi `DetectionOnly`; từ 120 đơn/giây tăng không giới hạn (p95 18,7-80 giây ở 120; 51-77 giây ở 160). **Mức bền vững (p95 dưới 1 giây, mỗi bậc 60 giây): ~80 đơn/giây khi `Off`, ~40 đơn/giây khi `DetectionOnly`.** Quá mức đó không mất gì, chỉ trễ: backlog nằm trong Kafka rồi được xử lý hết sau tải.
  - **Nút thắt:** (1) **CPU của VM**: khi `Off`, từ 120 đơn/giây hàng đợi chạy `r` trung bình 7-9 (VM 4 vCPU), CPU rảnh 11-21%; khi `DetectionOnly`, CPU đã cạn từ 80 đơn/giây (rảnh 0-18%); `st` bằng 0, `wa` không quá 2%; (2) **consumer**: một instance xử lý ổn định ~133 thông báo/giây khi không có tải HTTP (đỉnh 140-141, ~7,5 ms mỗi thông báo, gần như không đổi theo WAF, pool hay sản phẩm), nhưng chỉ 23-88 thông báo/giây khi tải HTTP 120-160 đơn/giây vì tranh CPU; builder là chặng chậm hơn sender (lag builder 2.002-8.284, sender 45-101 ở bậc 120-160). **Không phải Kafka** (T1: ~387 nghìn msg/s) và **không phải `DATABASE_POOL_MAX=5`**: tăng lên 10 không cải thiện (p95 thông báo ở bậc 120 là 53,7 giây so với 29-44 giây khi pool 5). Giả thuyết "Postgres hoặc pool 5" của kế hoạch vì vậy **bị bác bỏ phần pool**; Postgres dùng 66-83% một core ở 120-160 đơn/giây (`off-run3`), chưa chạm trần riêng.
  - **Chi phí WAF:** `DetectionOnly` làm container `web` dùng 105-134% CPU (so với 12-20% khi `Off`), dời điểm gãy từ ~80 xuống ~40 đơn/giây; chỉ có `Off` và `DetectionOnly`, **chưa đo `On`**.
  - **Ba lượt đối chứng:** `off-hot`: `pg.csv` cho thấy trung bình 3,9 (bậc 120) và 5,5 (bậc 160) trong ~10 kết nối chờ khóa dòng (`wait_Lock`, so với 0-0,7 khi mười sản phẩm), k6 chỉ đạt 81,6% mục tiêu ở bậc 160, sender chậm còn 24 thông báo/giây (nguyên nhân consumer chậm là suy luận). `off-2consumers`: giảm phần đuôi 23-65% so với `off-pool10`, không nhân đôi vì CPU đã cạn và 3 partition chia 2:1 (`backend-1` giữ partition 0 và 2 xong lúc 459 giây, `backend-2` giữ partition 1 xong lúc 432 giây).
  - **Kết luận cho câu "chịu tải tối đa":** trong cấu hình đo, luồng đặt đơn và thông báo giữ p95 thông báo dưới 1 giây tới ~80 đơn/giây (WAF `Off`) hoặc ~40 (`DetectionOnly`), so với tải thật ~4 đơn/giây (dự trữ ~20 lần ở `Off`, ~10 lần ở `DetectionOnly`); trên mức đó hệ thống vẫn không mất thông báo, chỉ trễ. Giới hạn do CPU VM và consumer, không do Kafka.
  - **Hạn chế:** mỗi cấu hình 1-4 lượt; mỗi bậc chỉ 60 giây ("bền vững" chỉ nghĩa là giữ được trong 60 giây đó); p95 ở bậc 120 dao động mạnh giữa các lượt `Off` giống hệt nhau (HTTP 44-265 ms, thông báo 29-44 giây); k6 chặn ở 98 VU; chưa đo CPU máy chính; `vmstat` và `stats.csv` chỉ có bốn lượt (`off-run1`, `off-run3`, `det-run1`, `det-run2`); `pg.csv` chỉ có `off-hot`, so `wait_Lock` dùng `off-run1`/`off-run2` làm mốc; `off-run1` và `off-run3` không có mốc offset ngay trước nên không kiểm được mức tăng offset; chưa đọc được `dmesg` (cần `sudo`); số "~133 thông báo/giây" phù hợp với xử lý tuần tự nhưng chưa xác nhận từ cấu hình thư viện.
  - **Còn lại (nhỏ):** (1) T6 (chụp Kafka UI, xem bên dưới); (2) đọc tài liệu `@confluentinc/kafka-javascript` 1.11.0 về số message xử lý song song mỗi consumer và chu kỳ commit offset (câu hỏi mở ở mục 4); (3) tùy chọn: đo WAF `On`; (4) tùy chọn: `monitor-summary.txt` (lag theo bậc) của sáu lượt sau, nếu muốn vẽ biểu đồ lag; (5) trả `.env` về cấu hình mong muốn: lượt cuối `off-2consumers` để `DATABASE_POOL_MAX=10` (xem ngày 4).

- [x] **T3. Kiểm chứng failover nginx.** Xong (17/11/2026), 7 lượt đo: `baseline-kill`, `baseline-stop`, `retry-kill`, `retry-stop`, `lc-ws-kill`, `rr-ws-kill`, `split-ws-kill`. k6 chạy ở máy chính vào VM (`k6/failover.js`, ~68 request/giây gồm 4 đơn/giây, 150 giây), `kill` hoặc `stop` backend-1 ở giây +30 rồi `start` lại; nginx 1.30.6, WAF `On`. Số thô ở `~/measure/failover/` (VM); bảng và phân tích đầy đủ ở `L4-can-bang-tai-nginx.md` mục 8.
  - **Kết quả:** 0 lỗi 5xx ở 6/7 lượt, lượt còn lại 1 lỗi 502 (một `POST /cart/items` đã gửi đúng lúc backend chết). `kill` và `stop` gần như giống nhau. Thêm `proxy_next_upstream ... http_502 http_503` không đổi kết quả (DB khớp k6: 601/601 và 600/600) nên không giữ (QĐ 21). Chi tiết thời gian loại/nhận lại backend, so `least_conn` với round robin, và burst ở mục "Cơ chế khi 1 backend down" và "Vì sao dùng `least_conn`" ở trên.
  - **Idempotency:** `POST /orders` **chưa có** `Idempotency-Key`; gọi lại khi giỏ đã đặt nhận 409 nhờ khóa giỏ, nhưng nếu lần đầu đã commit mà phản hồi mất thì client thấy 409 dù đơn tồn tại. `POST /cart/items` không idempotent (cộng dồn số lượng; có bằng chứng ở `lc-ws-kill`). Vì vậy không cho retry POST; `Idempotency-Key` là hướng phát triển.
  - **Hạn chế:** mỗi cấu hình một lượt; tải thấp; chỉ `kill` và `stop`; lượt 1-6 dùng bản k6 có thể trùng tài khoản giữa các VU (đã sửa ở lượt 7; đơn `quantity=2` và 409 ở lượt round robin khớp nguyên nhân này nhưng chưa chứng minh); lượt 7 chạy không còn 3 dòng `proxy_next_upstream*` của lượt 3-6.

- [x] **T4. Kiểm chứng Kafka consumer khi backend down.**
      Hướng dẫn:
  - Bật consumer ở cả 2 backend (`KAFKA_CONSUMERS_ENABLED=true`), tạo đơn liên tục, dừng 1 backend, quan sát rebalance qua log (`Consumer ... đang nghe ...`).
  - Xác nhận không mất và không trùng thông báo: so số bản ghi `processed_events` với số đơn, và đếm số lần `Bỏ qua trùng` trong log backend.
  - **Lưu log backend ra tệp trước khi tạo lại container** (ở lượt T2 đầu tiên log đã mất vì container bị tạo lại; `scripts/t2-monitor-vm.sh` nay lưu `backend-1.log` và `backend-2.log` sau mỗi lượt, dùng lại cho T4).
  - **Đã có từ T2:** 9 lượt không có dòng `Bỏ qua trùng`, retry hay chuyển DLT nào, nên T4 là lần đầu cần thấy nhánh bỏ qua trùng chạy (đếm ≥ 1 sau khi dừng một backend lúc đang tạo đơn); lúc rảnh, partition chia 2:1 (`backend-1` giữ 0 và 2); chưa có rebalance dưới tải.
  - Sau khi đo, trả `KAFKA_CONSUMERS_ENABLED` về cấu hình đo.

- [x] **T5. Xử lý điểm "chưa đồng bộ" duy nhất cần sửa code.** Xong (22/11/2026). Code: `backend/src/chat/message-rate-limiter.ts` (viết lại), `chat/local-window-limiter.ts` (bộ đếm cũ đổi tên, làm dự phòng), `redis/redis.service.ts` (`hitWindow`), `redis/cache.types.ts` (`CounterStore`), `redis/testing/fake-counter-store.ts`; công cụ đo: `scripts/t5-ratelimit-check.mjs`.
  - **Thiết kế:** cửa sổ cố định 10 tin/10 giây theo `userId`, khóa `rl:chat:<userId>`. Một script Lua chạy `INCR` + `PEXPIRE` nguyên tử (tránh khóa không có TTL nếu tiến trình chết giữa hai lệnh; nhánh `PTTL < 0` tự chữa khóa mồ côi); các lượt sau không gia hạn cửa sổ nên spam không kéo dài thời gian bị chặn. `CounterStore` tách khỏi `CacheStore` vì cờ khác nhau: chỉ phụ thuộc `REDIS_ENABLED`, nên `CACHE_ENABLED=false` (đo tuần 13) không làm rate limit quay về đếm riêng từng instance.
  - **Fail-open:** Redis lỗi hoặc tắt thì không ném lỗi và không từ chối người dùng; chuyển sang bộ đếm cục bộ (đếm riêng từng instance, đúng hành vi trước T5), cảnh báo tối đa 1 lần/30 giây. Lệch nhẹ so với chữ "fail-open" của kế hoạch (cho qua hết); muốn cho qua hết thì đổi 1 dòng ở `catch`. Khi Redis chết, tổng toàn hệ thống có thể tới ~2 lần giới hạn.
  - **Test:** `message-rate-limiter.spec.ts` 10 ca (gồm "hai backend dùng chung bộ đếm: 6 tin ở A + 4 tin ở B thì tin kế tiếp ở đâu cũng bị chặn", Redis lỗi, Redis hồi phục, `countersEnabled=false`); `local-window-limiter.spec.ts` (4 ca cũ đổi tên); `chat.gateway.spec.ts` thêm ca `RATE_LIMITED` và ca token hết hạn không tiêu hao lượt; `chat.e2e-spec.ts` thêm `.overrideProvider(RedisService)` vì `ChatModule` nay import `RedisModule`. Thử 3 đột biến (lệch 1 đơn vị, bỏ Redis, bỏ fail-open): test đều đỏ đúng chỗ. Kiểm thêm với Redis 7.0 thật ngoài VM (17 ca, gồm Redis chết rồi sống lại). (điền: kết quả `npm run test:e2e` trên máy chính.)
  - **Kết quả đo trên VM** (`t5-ratelimit-check.mjs`: 2 socket cùng 1 user, gửi xen kẽ 20 tin): **trước T5 `OK=20`; sau T5 `OK=10`, `RATE_LIMITED=10`.** `redis-cli monitor` trong lúc chạy: đúng 20 lệnh `eval` lên cùng khóa `rl:chat:3` từ hai địa chỉ (172.18.0.5 và 172.18.0.6) thay phiên nhau; lượt đầu `INCR` + `PEXPIRE`, 19 lượt sau `INCR` + `PTTL` (không gia hạn); 20 lượt trong ~93 ms. Việc hai địa chỉ ứng với `backend-1` và `backend-2` là suy ra từ cấu hình Compose (điền: kết quả `docker inspect`).
  - **Hạn chế:** cửa sổ cố định nên sát mép cửa sổ có thể lọt tối đa 2 lần giới hạn (20 tin) trong thời gian ngắn; mỗi bên chỉ một lượt đo; mỗi tin chat thêm một vòng tới Redis trước khi lưu (Redis lỗi thì `commandTimeout` 500 ms, nhưng khi chưa nối thì lệnh lỗi ngay nên không làm chậm); Redis dùng `allkeys-lru` có thể đẩy khóa đếm (thiên về cho qua, không chặn nhầm).
  - **Còn lại:** (1) thử tắt Redis trên VM (`stop redis`, chạy lại script, `start redis`) để có số fail-open thật (chưa làm; kỳ vọng tổng `OK` tới ~20); (2) điền nơi lưu số thô (ví dụ `~/measure/t5/`); (3) hai cron (`OrderExpiryScheduler`, `ProcessedEventsCleaner`) và `queryBackoffUntil` **giữ nguyên có chủ ý**, không sửa code, ghi ở L5 (an toàn nhờ row lock và `processed_events`, chỉ lặp việc; `queryBackoffUntil` chỉ là tối ưu cục bộ).

- [ ] **T6. Số liệu và giám sát.**
      Hướng dẫn: dùng `kafka-ui` (profile `tools` trong `docker-compose.yml`) để chụp lag và throughput khi chạy T2 và T4. Theo dõi `/api/health` (trường `redis`, `kafka`) trong lúc test failover.
      T1 chạy không bật Kafka UI (giữ RAM); CPU và RAM broker lấy từ `docker stats`, `vmstat` (L6 mục 4.3 và 5).
      **Cập nhật (22/11/2026):** `docker-compose.vm.yml` trên nhánh `waf` không có `kafka-ui`; dịch vụ này nằm trong `docker-compose.measure.yml` (profile `tools`, chỉ nghe `127.0.0.1:8081` của VM, xem qua `ssh -L 8081:127.0.0.1:8081 <user>@<IP VM>`, JVM `-Xmx256m`, `mem_limit` 512m; kiểm `JAVA_OPTS` trong tài liệu kafbat nếu UI không khởi động). Ở T2, lag và msg/s vào topic lấy bằng CLI (`lag.csv`, `lag-final.txt`) nên T6 chỉ còn phần chụp màn hình: chụp 3 thời điểm (trước, trong, sau khi lag về 0) ở một lượt ngắn quanh 40-80 đơn/giây hoặc ở T4. Kafka UI thường không hiện throughput nếu chưa bật JMX (chưa kiểm bản 1.5.0): dùng msg/s từ `log_end_offset` trong `lag.csv`. **Chưa làm.**

## 3. Lịch thực hiện 6 ngày

Thứ tự xếp theo việc cần để trả lời 4 câu hỏi của GVHD; mỗi ngày có việc viết lý thuyết đi kèm để viết ngay khi số liệu còn mới.

- **Ngày 1 (xong):** T3 và L4. Kết quả ở T3 và L4.
- **Ngày 2 (xong):** đóng trình duyệt, `wsl --shutdown`, ghi `free -m` (trước đo: `total` 3350 MB, `used` 1126, `available` 2223, swap 16 KB; đĩa root còn 4,6 GB, dùng 75%); T1, L1, L6. Còn lại ở T1.

### Ngày 3 (xong T2 và L2; còn T6): tải end-to-end (tìm nút thắt)

1. **T2 (xong):** kịch bản ramp-up mới `k6/e2e-ramp.js`; đo consumer lag và độ trễ tới `notification:new`. Kết quả ở mục T2.
2. **(xong)** Lần đo chính để WAF `Off` (4 lượt), `DetectionOnly` (2 lượt), cộng ba lượt đối chứng. `available` thấp nhất ghi ở `after.txt` là 1.364 MB (sáu lượt sau), xa ngưỡng dừng 300 MB (QĐ 17).
3. **T6 (chưa làm):** chụp lag và throughput bằng Kafka UI.
4. **L2 (xong):** `L2-giao-hang-va-xu-ly-loi-kafka.md`.

### Ngày 4: đồng bộ và consumer khi backend down (câu "đã đồng bộ chưa")

1. **T4:** trước khi bắt đầu, kiểm `.env` và container (lượt T2 cuối `off-2consumers` để `DATABASE_POOL_MAX=10`; đưa về 5 nếu chưa, và **không** dùng `docker-compose.measure.yml` vì T4 cần cả hai instance consume). Bật consumer ở cả 2 backend, tắt 1 backend khi đang tạo đơn, quan sát rebalance, đối chiếu `processed_events` với số đơn và đếm `Bỏ qua trùng` từ log (lưu log trước khi tạo lại container). Sau đó trả `KAFKA_CONSUMERS_ENABLED` về cấu hình đo.
2. Viết **L5** ngay sau khi có kết quả T4; ghi rõ hai cron và `queryBackoffUntil` là quyết định giữ nguyên có chủ ý.
3. **T5 (xong 22/11/2026):** chuyển `MessageRateLimiter` sang Redis (fail-open) kèm test unit. Kết quả ở mục T5.

### Ngày 5: dự phòng và hoàn tất lý thuyết

1. Viết **L3** (lý do chọn thư viện client).
2. Làm bù các việc T1-T6 còn dở hoặc cần đo lại (kể cả T5 nếu chưa kịp).

### Ngày 6: chốt

1. Chạy lại `lint`, `test`, `test:e2e`, `build`; đo `free -m`, `docker stats`, `OOMKilled`, `RestartCount`.
2. Cập nhật `PROJECT_CONTEXT.md` (tiến độ tuần 12) và điền số liệu vào bảng báo cáo.
3. Rà L1-L6 để có câu trả lời đủ 4 câu hỏi của GVHD.

### Khi trễ

**Không cắt:** T1, T3, T4, T5 và các phần lý thuyết L1, L2, L4, L5, vì chúng trả lời trực tiếp câu hỏi của GVHD.

## 4. Câu hỏi còn mở

- [x] `POST /orders` đã có idempotency key chưa? **Trả lời (17/11/2026):** chưa (xem T3).
- [ ] Số message mỗi consumer xử lý song song (`partitionsConsumedConcurrently` hoặc tương đương) và chu kỳ commit offset thực tế của `@confluentinc/kafka-javascript` 1.11.0 là bao nhiêu? Cần đọc tài liệu thư viện; liên quan trực tiếp tới số ~133 thông báo/giây mỗi instance ở T2 và con số "5 giây" trong L2 (mục 9 của L2). Không còn câu hỏi mở nào khác trong file này.
