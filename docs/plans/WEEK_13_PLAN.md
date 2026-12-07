# Kế hoạch Tuần 13: Đo tải k6 (1 và nhiều instance, có và không cache, chi phí WAF, chi phí `JwtStrategy`, thống kê, rate limit)

> **Trạng thái (07/12/2026):** chưa bắt đầu. Tuần 12 đã xong theo người thực hiện; tệp này chưa nhập kết quả nào của tuần 13. Quy ước như `WEEK_11_PLAN`: `[ ]` chưa làm, `[x]` đã xác nhận đạt; `(điền)` là số hoặc kết quả còn thiếu; **(đề xuất)** là giá trị tôi chọn, chưa được bạn duyệt; **Cần xác nhận** là việc chỉ làm sau khi bạn đồng ý. Số QĐ tiếp theo QĐ 21 của tuần 12.
>
> **Bối cảnh:** đồ án web bán hàng công nghệ, giai đoạn 2, tuần 13/16 (10 hạ tầng, 11 ModSecurity, 12 Kafka và cân bằng tải, **13 k6**, 14 triển khai, 15 báo cáo, 16 dự phòng). Hạ tầng và số đo trước đó: `PROJECT_CONTEXT.md` mục 5, 8, 12.2, 12.9, 12.10; `WEEK_10_PLAN.md`, `WEEK_11_PLAN.md`; `L6-phuong-phap-do-tai.md` (đối chiếu phương pháp trước khi khóa QĐ 22, 23). Công cụ có sẵn: `k6/read.js`, `orders-20.js`, `failover.js`, `ws-hold.js`, `e2e-ramp.js`; `scripts/db-snapshot.sh`, `t2-monitor-vm.sh`, `analyze_e2e.py`, `summarize_t2_monitor.py`, `failover-vm.sh`.
>
> **Nhánh:** repo đang ở `measure-extra` (đi trước `test` một commit `cb4d673`, thêm `docker-compose.kafka-cluster.yml`, `scripts/kafka-cluster.sh`, `scripts/db-snapshot.sh`). `PROJECT_CONTEXT` ghi `main` chậm 23 commit so với `test`. **Cần xác nhận** nhánh chuẩn cho mọi lượt đo (mục 0).

## 0. Kiểm điều kiện đầu vào (làm trước khi đo)

Đây là việc kiểm, chưa phải kết luận. Mỗi dòng ghi kết quả vào Phụ lục C (ô "cấu hình lúc đo").

- **Dọn VM** (mục 5 "Việc kế tiếp" của `PROJECT_CONTEXT`): `KAFKA_CONSUMERS_ENABLED` về cấu hình đo (dùng `docker-compose.measure.yml`, consumer chỉ ở `backend-1`); `DATABASE_POOL_MAX=5` (lượt T2 cuối để 10); `LOGIN_RATE` nới trong phiên đo, `5r/m` ở phiên rate limit; `MODSEC_RULE_ENGINE` theo Phụ lục C (T4 để `Off`); `git status` sạch; Kafka UI và tunnel tắt; container dev (`shop-postgres-1`, `shop-redis-1`) đã dừng (`docker ps` chỉ `shop-vm-*`).
- **Trạng thái dữ liệu:** T2 đã tạo 219.020 đơn, T3, T4 thêm vài nghìn. Chạy `scripts/db-snapshot.sh` chế độ `restore` hay đo trên dữ liệu hiện có ảnh hưởng thẳng đến kết quả thống kê (K12) và kích thước bảng. Ghi `orders`, `order_items`, `users`, `processed_events` (dòng `COUNTS` của script) **trước mọi lượt**. **(điền: dump chuẩn `~/measure/pg-clean.dump` chụp lúc nào, có bao nhiêu đơn)**.
- **Máy chính:** `wsl --shutdown`, đóng VS Code, DBeaver, Brave/Chrome (trừ một tab ghi chú nếu cần); ghi RAM trống Windows trước và sau mỗi phiên. Ghi bản `k6` (`k6 version`) và CPU máy chính lúc chạy k6 (Task Manager): k6 chạy cùng máy với VM nên máy chính cũng có thể là nút cổ chai.
- **Kiểm mạng VM:** kiểu mạng VMware vẫn là `NAT` ở mục 4 của `PROJECT_CONTEXT`; điền trước khi đo vì số độ trễ gồm cả đường mạng ảo.

## 1. Mục tiêu và điều kiện xong

**Phạm vi:** đo từ máy chính vào VM (`https://192.168.99.144`, qua LAN, không qua tunnel) để trả lời bằng số năm câu hỏi: (1) 1 so với 2 instance backend; (2) có so với không cache Redis; (3) chi phí của WAF (`Off` so với `On`); (4) chi phí truy vấn `isActive` của `JwtStrategy` ở mỗi request có đăng nhập; (5) thống kê có cần cache không. Kèm: kiểm rate limit riêng, chat đúng khi hai bên nối vào hai instance khác nhau, hệ thống vẫn phục vụ khi một instance tắt giữa tải, RAM không chạm ngưỡng dừng.

**Xong khi** (lấy từ mục 8 của `PROJECT_CONTEXT`, thêm tiêu chí đo được):

- [ ] Bảng req/s, p95, tỷ lệ lỗi cho năm cấu hình đọc R1-R5 (Phụ lục C), mỗi cấu hình **ít nhất 3 lượt**, báo trung vị và khoảng min-max (QĐ 23).
- [ ] Chi phí WAF có số: R4 (`Off`) so với R5 (`On`) trên đường đọc; O2 so với O3 trên đường đặt đơn (T2 chưa đo `On`).
- [ ] Chi phí `JwtStrategy`: số truy vấn mỗi request, thời gian truy vấn, và chênh lệch độ trễ; kết luận **có cần cache `isActive` hay không** theo ngưỡng ở QĐ 27 (K11).
- [ ] Thống kê: p95 bốn endpoint `admin/stats/*` trên bộ dữ liệu đã ghi số dòng; kết luận có mở lại cache thống kê hay không theo QĐ 28 (K12).
- [ ] Rate limit đăng nhập `5r/m` kiểm riêng: số 401 rồi 429 theo k6 (K13).
- [ ] Chat đúng khi hai socket ở hai instance khác nhau (bằng chứng `up=` trong `access.log`) (K14).
- [ ] Tắt một instance lúc đang tải: hệ thống vẫn phục vụ, tỷ lệ 5xx ghi rõ, so với T3 (K15).
- [ ] Mỗi lượt có `free -m`, `OOMKilled`, `RestartCount`, `dmesg | grep -i oom`; không lượt nào `available` < 300 MB (K16).
- [ ] Tài liệu theo QĐ 31 cập nhật; `git status` sạch; commit.

**Ngoài phạm vi:** tính năng mới; sửa mã ứng dụng để tăng số (chỉ sửa khi k6 lộ lỗi, và ghi rõ); cache cho `JwtStrategy` hoặc thống kê **trừ khi vượt ngưỡng và được xác nhận**; Prometheus, Grafana (đã chốt không thêm vào cấu hình đo); outbox, cluster Kafka thật, `Idempotency-Key` (quyết định 29/11); đo qua tunnel; ZAP, CI, rà `mem_limit` (tuần 14); viết báo cáo đầy đủ (tuần 15); paranoia > 1; k6 trình duyệt.

## 2. Các quyết định (QĐ)

- **QĐ 22. Mô hình tải: tốc độ đến cố định (`ramping-arrival-rate`), không dùng số VU cố định.** `constant-vus` (như `read.js`) giảm tốc độ gửi khi máy chủ chậm, nên che mất điểm gãy. Mỗi bậc giữ tốc độ gửi, đo độ trễ và `dropped_iterations`. Đối chiếu với L6 trước khi khóa. `k6/read.js` giữ nguyên (smoke); thêm `k6/read-ramp.js` (cùng bốn request và `QUERIES` như `read.js`, không `sleep`).
- **QĐ 23. Độ tin cậy của số đo.** Mỗi cấu hình đọc ≥ 3 lượt, bậc **120 giây** (T2 chỉ 60 giây). Hiệu chuẩn một lượt làm bậc nằm quanh điểm gãy rồi **khóa `RATES` cho mọi lượt** (không đổi giữa các cấu hình, nếu không không so được). T2 bị k6 chặn ở 98 VU nên số ở bậc 120-160 là cận dưới: nâng `preAllocatedVUs`, `maxVUs`; sau mỗi lượt kiểm `dropped_iterations` và `vus_max`; còn chạm trần thì ghi "cận dưới". Đường ghi (đặt đơn) dùng lại `e2e-ramp.js` với bậc 60 giây để so được với T2; 1-2 lượt `On` (QĐ 26) là mới.
- **QĐ 24. Cấu hình 1 instance = `stop backend-2`, không sửa Nginx.** Nginx vẫn dò backend chết thụ động (T3: request dò chậm thêm ~2 giây, chu kỳ ~13 giây) nên p99 của lượt 1 instance có vài request chậm 2 giây; p95 ít bị ảnh hưởng. Chờ ≥ 30 giây sau `stop` rồi mới đo; đếm số dòng `access.log` có `up=` lỗi. Phương án khác (đổi `upstream` còn một `server`, phải `build web`) đổi cấu hình đã chốt: **Cần xác nhận** nếu muốn bỏ nhiễu dò.
- **QĐ 25. Cache:** đổi `CACHE_ENABLED` trong `.env` VM (backend đọc `env_file: .env`), rồi `up -d --force-recreate backend-1 backend-2` với cả hai file Compose. Cache bật: **chạy 90 giây khởi động trước khi tính bậc đầu** (TTL 60 giây, khóa phiên bản `cache:catalog:ver`). Redis vẫn bật ở mọi lượt vì còn adapter Socket.IO và bộ đếm rate limit chat. Tỷ lệ trúng cache ước lượng bằng chênh lệch `keyspace_hits`, `keyspace_misses` của `redis-cli INFO stats` trước/sau lượt (gián tiếp: gồm cả `GET` khóa phiên bản); ghi rõ là ước lượng.
- **QĐ 26. WAF:** k6 chính ở `Off` (`SecRuleEngine Off`, module vẫn nạp, hạn chế 12.9). Lượt chi phí WAF là R5 (2 instance, cache bật, `On`) và O3 (đặt đơn, `On`), chỉ đổi cờ so với R4 và O2. Trước lượt dài chạy thử 60 giây ở `On` kiểm **không có 403** (User-Agent của k6, luật 913100 chặn công cụ quét; ngoại lệ chỉ thêm khi có hàng ở Phụ lục F của `WEEK_11_PLAN`). `DetectionOnly` là tùy chọn (T2 đã đo cho đặt đơn). Ghi CPU của container `web` theo `docker stats` (T2: `web` 105-134% CPU ở `DetectionOnly`).
- **QĐ 27. Chi phí `JwtStrategy` đo theo ba tầng, rẻ trước:** (a) số truy vấn mỗi request: chênh lệch `xact_commit` của `pg_stat_database` (database `shop`) trước/sau N request `GET /api/cart` có token, chia N; (b) thời gian một truy vấn: `EXPLAIN (ANALYZE, BUFFERS)` của `SELECT id, role, "isActive" FROM users WHERE id = $1` (tìm theo khóa chính); (c) chênh lệch độ trễ và req/s: `GET /api/cart` (có guard) so với `GET /api/products` (không guard) cùng tốc độ, ghi rõ hai endpoint khác khối lượng việc nên chỉ là cận. **Chỉ khi (a)-(c) cho thấy truy vấn `isActive` chiếm phần đáng kể mới làm A/B trên nhánh tạm (không commit): thêm cache TTL ngắn vào `findAuthState`, chạy lại (c).** Ngưỡng "đáng kể": **(đề xuất) > 10% p95 của `GET /api/cart` ở tốc độ bằng 50% điểm gãy**; **Cần xác nhận** ngưỡng. Nếu cache thì phải ghi hạn chế mới: khóa tài khoản trễ tối đa một TTL (hiện khóa có hiệu lực ngay, mục 6 của `PROJECT_CONTEXT`).
- **QĐ 28. Thống kê:** kịch bản chỉ ADMIN, bốn endpoint `GET /api/admin/stats/{summary,revenue,top-products,order-status}`, tốc độ thấp (**(đề xuất)** 2 → 4 → 8 req/s mỗi endpoint, bậc 60 giây). Đo trên **hai bộ dữ liệu**: dump chuẩn (nhỏ) và trạng thái sau T2 (hàng trăm nghìn đơn), ghi số dòng. Mốc quyết định **(đề xuất)**: p95 > 1 giây ở tốc độ thấp nhất trên dữ liệu thực tế thì cân nhắc cache thống kê (mở lại hướng đã cắt ở tuần 9); **Cần xác nhận** trước khi làm. Không cache mặc định.
- **QĐ 29. Thứ tự đổi cấu hình:** gom theo phiên để giảm số lần tạo lại container (mỗi lần tạo lại cần chờ `healthy` và khởi động nguội): phiên A (2 instance, `Off`): cache bật rồi tắt; phiên B (1 instance, `Off`): cache tắt rồi bật; phiên C (`On`); phiên D (đặt đơn). Không chạy k6 cùng ZAP, không bật Kafka UI, tunnel luôn tắt. Ma trận ở Phụ lục C.
- **QĐ 30. Tiêu chí "bền vững" của một bậc (đề xuất, cần xác nhận):** tỷ lệ lỗi < 1% (như ngưỡng `read.js`), `dropped_iterations` = 0, p95 < 500 ms cho đọc. Điểm gãy = bậc cao nhất thỏa cả ba. T1 cho thấy p99 ở chế độ bão hòa dao động mạnh nên **so sánh cấu hình bằng p95 ở bậc chưa bão hòa**, không dùng p99.
- **QĐ 31. Tài liệu cần cập nhật (ngày 7;** `/docs` ngoài Git):
  - `PROJECT_CONTEXT.md`: mục 8 (tuần 13 xong), 11 (tiến độ), 12.2 (RAM các lượt đo), 12.9 (hạn chế đo tải mới), kết quả chính tuần 13 cạnh T1-T5.
  - Tệp `L7-ket-qua-k6.md` (tên đề xuất, theo mẫu L1-L6): phương pháp, bảng, giải thích số.
  - `docs/vm-setup.md`: lệnh đổi cờ đo, quy trình phiên đo.

**Cần xác nhận:** nhánh chuẩn; ngưỡng QĐ 27, 28, 30; có bỏ nhiễu dò Nginx ở QĐ 24 không; có chạy thử 3 instance (`scale3`) và Kafka 1/2/3 broker (`docker-compose.kafka-cluster.yml`, chỉ để đo tải, không nói về chịu lỗi) trong tuần này không (tùy chọn, mục 3, "Cắt khi trễ").

## 3. Thứ tự làm và mốc

Cả tuần làm trong VM, quy tắc chuyển môi trường như tuần 10 và 11 (`wsl --shutdown`, kiểm RAM trống Windows trước khi bật gì). Quỹ giờ ~29 giờ, đệm ~1 giờ. Một lượt đọc đầy đủ: 7 bậc × 120 giây ≈ 14 phút, cộng khởi động và chờ hạ tải ≈ 17-18 phút; 15 lượt ≈ 4,5 giờ riêng thời gian chạy.

1. **Ngày 1 (~4 giờ): chuẩn bị.** Mục 0; `k6/read-ramp.js`, `k6/auth-read.js` (đăng nhập sẵn N tài khoản trong `setup`, rồi `GET /api/cart` và `GET /api/products` cùng tốc độ), `k6/stats.js` (ADMIN), `k6/ratelimit.js` (khoảng 30 dòng); tổng quát hóa `t2-monitor-vm.sh` để dùng cho kịch bản đọc (ghi cấu hình, `free -m` mỗi 15 giây, `docker stats`, `OOMKilled`, `RestartCount`, `dmesg`); chạy thử 60 giây từng kịch bản: không lỗi, không 403, không 429. **Mốc:** năm kịch bản chạy được, Phụ lục C điền ô cấu hình nền.
2. **Ngày 2 (~4,5 giờ): hiệu chuẩn và phiên A.** Một lượt hiệu chuẩn ở cấu hình R4 để chọn `RATES`, **khóa `RATES`**; R4 × 3; R3 × 3 (QĐ 25: đổi `CACHE_ENABLED`, tạo lại backend).
3. **Ngày 3 (~4,5 giờ): phiên B (1 instance).** `stop backend-2`, chờ 30 giây; R1 × 3; R2 × 3. Phân tích sơ bộ R1-R4 bằng `analyze_*.py` (mở rộng cho k6 đọc) để phát hiện sớm số bất thường. **Mốc:** R1-R4 có 3 lượt mỗi cấu hình.
4. **Ngày 4 (~4,5 giờ): phiên C và D.** `On`: R5 × 3; đặt đơn: `db-snapshot.sh restore`, O1 (1 instance) × 3; O2 lấy từ T2 (4 lượt `Off`) nếu cấu hình giống (kiểm pool 5, cờ cache, consumer ở một instance), nếu không chạy lại 2 lượt; O3 (`On`) × 2. Mỗi lượt đặt đơn restore dump trước.
5. **Ngày 5 (~4,5 giờ): chi phí riêng và hành vi.** K11 (`JwtStrategy`: ba tầng QĐ 27), K12 (thống kê, hai bộ dữ liệu), K13 (đặt `LOGIN_RATE=5r/m`, chạy `k6/ratelimit.js`, đặt lại), K14 (chat chéo instance).
6. **Ngày 6 (~4,5 giờ): failover, lặp bù, phân tích.** K15 (tắt `backend-2` giữa tải đọc và đặt đơn, 1-2 lượt, so với T3); lặp lại lượt nào lệch lớn giữa 3 lượt (ghi lý do, không bỏ lượt xấu); phân tích số, dựng bảng Phụ lục E.
7. **Ngày 7 (~3 giờ): tài liệu và chốt.** QĐ 31; ghi hạn chế mới vào 12.9; điền Phụ lục C, E, F; dọn VM theo mục 0 (cờ về mặc định demo); `git status` không có `.env`, dump, log đo; commit. Nếu còn thời gian: ảnh biểu đồ cho chương đo tải (viết đầy đủ ở tuần 15).

**Cắt khi trễ (theo thứ tự):** (1) 3 instance, Kafka 2/3 broker, `DetectionOnly`; (2) lặp R1, R2 từ 3 xuống 2 lượt; (3) A/B nhánh tạm của QĐ 27 (giữ tầng (a)-(c)); (4) bộ dữ liệu lớn của K12. **Không cắt:** R3-R5 (nhiều instance, cache, WAF), O1 và O3, K13-K16, RAM từng lượt.

**Cần nhớ khi làm tiếp:**

- **Mỗi lượt ghi cấu hình thực tế** (backend: `KAFKA_CONSUMERS_ENABLED`, `DATABASE_POOL_MAX`, `CACHE_ENABLED`; web: `MODSEC_RULE_ENGINE`, `LOGIN_RATE`), như `t2-monitor-vm.sh` đã làm. Lượt không có dòng này không dùng.
- **Giữ nguyên cấu hình VM giữa các lượt cùng cấu hình**; chỉ đổi đúng một biến giữa hai cấu hình so sánh.
- **Đăng nhập hàng loạt ở `setup` cần `LOGIN_RATE=1000r/s`**; quên thì `setup` nhận 429 và số sai.
- **Sau `restore` backend đang dừng**: bật lại bằng `up -d` với cả hai file Compose, chờ `healthy`, rồi mới chạy k6.
- Thang xử lý khi thiếu RAM theo 12.2 vẫn áp dụng. **Ngưỡng dừng:** `available` < 300 MB hoặc có dòng OOM trong `dmesg`.

## 4. Checklist kiểm thử

`lint`, `test`, `build` (backend, frontend) xanh trước và sau tuần **nếu có sửa mã** (kể cả nhánh tạm của QĐ 27 phải bỏ trước khi commit). Lệnh trong VM là bash, trên máy chính là PowerShell. Bảng kết quả theo mẫu tuần 9-11, nằm ngoài tệp này.

**A. Chuẩn bị**

- [ ] K1 Điều kiện đầu vào (mục 0): RAM Windows, `k6 version`, `docker ps` chỉ `shop-vm-*`, tunnel và Kafka UI tắt, cấu hình VM ghi lại.
- [ ] K2 Chạy thử 60 giây từng kịch bản ở `On` và `Off`: 0 lỗi, 0 lần 403, 0 lần 429.
- [ ] K3 Hiệu chuẩn `RATES` và khóa (Phụ lục C); ghi `preAllocatedVUs`, `maxVUs`.

**B. Đường đọc**

- [ ] K4 R4: 2 instance, cache bật, `Off`, ×3.
- [ ] K5 R3: 2 instance, cache tắt, `Off`, ×3.
- [ ] K6 R1: 1 instance, cache tắt, `Off`, ×3.
- [ ] K7 R2: 1 instance, cache bật, `Off`, ×3.
- [ ] K8 R5: 2 instance, cache bật, `On`, ×3.

**C. Đường ghi**

- [ ] K9 O1 (1 instance, `Off`) ×3; O2 (2 instance, `Off`) từ T2 hoặc chạy lại; ghi mất/trùng/409/5xx (T2: 0).
- [ ] K10 O3 (2 instance, `On`) ×2; không 403 với luồng đặt đơn.

**D. Chi phí riêng**

- [ ] K11 `JwtStrategy`: số truy vấn mỗi request, `EXPLAIN (ANALYZE, BUFFERS)`, chênh lệch độ trễ; kết luận so với ngưỡng QĐ 27.
- [ ] K12 Thống kê: p95 bốn endpoint trên hai bộ dữ liệu (kèm số dòng); kết luận so với QĐ 28; đối chiếu một số liệu với `docs/stats-check.sql`.

**E. Hành vi**

- [ ] K13 Rate limit: `LOGIN_RATE=5r/m`, số 401 rồi 429, chờ thì đăng nhập đúng lại được (như BM15-BM16 của tuần 11, nay có số k6); đặt lại cờ nới sau khi đo.
- [ ] K14 Chat chéo instance: hai socket (USER, ADMIN) vào hai instance khác nhau (xác nhận bằng `up=` ở `/api/socket.io/` trong `access.log`); tin đến hai chiều; ghi số toast; `stop redis` lấy số fail-open nếu còn thời gian (tùy chọn, nợ của T5).
- [ ] K15 Tắt `backend-2` giữa tải đọc và đặt đơn (cache bật, `Off`): số 5xx, thời gian Nginx dò xong, so với T3 (6/7 lượt 0 lỗi 5xx, 1 lượt 1 lỗi 502).
- [ ] K16 RAM mỗi lượt: `free -m` trước, giữa, sau; `OOMKilled` false, `RestartCount` 0; `dmesg | grep -i oom` rỗng; `available` không dưới 300 MB; RAM trống Windows trước/sau.

## 5. Lưu ý kỹ thuật (lập luận để trả lời hội đồng)

- **Vì sao tốc độ đến cố định:** hệ thống thật nhận request theo thời điểm người dùng bấm, không chờ phản hồi trước đó. Với số VU cố định, máy chủ chậm thì k6 tự gửi ít đi và độ trễ nhìn đẹp hơn thực tế. `dropped_iterations` > 0 nghĩa là chính k6 hết VU, không phải máy chủ từ chối.
- **Mỗi lần chỉ đổi một biến, không chạy đủ tổ hợp:** tổ hợp đầy đủ (instance × cache × WAF × đọc/ghi) vượt quỹ giờ và RAM. Ma trận R1-R5 cho bốn so sánh sạch (R3-R4: cache; R1-R3 và R2-R4: instance; R4-R5: WAF). Không đo: 1 instance với WAF `On`, 3 instance (trừ tùy chọn). Nói rõ trong báo cáo.
- **1 so với 2 instance trên cùng một máy:** hai tiến trình Node chia 4 vCPU với Nginx, Postgres, Redis, Kafka. Mức tăng nhỏ hơn 2 lần không có nghĩa cân bằng tải kém; T2 đã cho thấy giới hạn nằm ở CPU VM. Số tuần 13 chỉ nói về VM này, không nói về mở rộng ngang trên nhiều máy (giới hạn đã ghi ở mục 5 của `PROJECT_CONTEXT`). Giả thuyết CPU là giả thuyết cho đến khi có `docker stats` hoặc `top` từng lượt.
- **Cache giảm tải nhưng đổi tính đúng:** tồn kho hiển thị trễ tối đa 60 giây (12.9). Tăng req/s nhờ cache không được trình bày như "ứng dụng nhanh hơn" mà như "đọc catalog không chạm Postgres". Giỏ và đơn vẫn đọc DB.
- **Chi phí WAF có hai phần:** xử lý luật (`On`) và nạp module (còn ở `Off`, hạn chế 12.9). R4 so với R5 chỉ đo phần đầu; không có lượt "gỡ module" nên chi phí tuyệt đối của WAF cao hơn số đo một chút.
- **Chi phí `JwtStrategy` là một truy vấn khóa chính qua pool 5 kết nối mỗi instance:** nếu pool, không phải truy vấn, mới là chỗ tắc thì thấy ở độ trễ chờ kết nối, không ở `EXPLAIN`. T2 đã bác bỏ giả thuyết "pool 5 là nút thắt" cho đường đặt đơn; đường đọc có guard chưa kiểm.
- **Thống kê phụ thuộc kích thước dữ liệu, không phụ thuộc số request:** doanh thu dùng `EXISTS` trên `payments` và SQL thuần; sau T2 bảng `orders` lớn hơn nhiều lần dữ liệu demo, nên ghi số dòng bên cạnh mọi số thời gian.
- **Máy chính và mạng ảo nằm trong số đo:** độ trễ gồm đường VMware; CPU máy chính cũng giới hạn k6. Đây là lý do mọi so sánh phải cùng máy, cùng phiên, và số tuyệt đối chỉ có giá trị cho cấu hình này.
- **Windows nén RAM thì số k6 sai mà không báo lỗi (12.2):** ghi RAM trống trước/sau; lượt nào Windows nén hoặc swap đáng kể thì bỏ và ghi lý do, không dùng.
- **`processed_events` và Kafka lag sau lượt đặt đơn:** chờ lag về 0 (`kafka-consumer-groups.sh --describe`) trước khi tính lượt kế tiếp; cron 3 giờ sáng xóa bản ghi cũ hơn 14 ngày nên không làm nhiễu trong tuần.

## 6. Rủi ro còn lại

| Rủi ro                                                                                        | Mức        | Cách xử lý                                                                                              |
| --------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------- |
| Windows hoặc VM hết RAM, số sai mà không báo lỗi                                              | Cao        | Quy tắc 12.2; ghi RAM Windows và `free -m` mỗi lượt; ngưỡng dừng 300 MB; không mở ZAP, Kafka UI         |
| `RATES` lệch giữa các cấu hình nên không so được                                              | Cao        | Hiệu chuẩn một lần ngày 2, khóa, ghi vào Phụ lục C; không đổi giữa chừng                                |
| k6 hoặc máy chính là nút cổ chai, số là cận dưới                                              | Cao        | Kiểm `dropped_iterations`, `vus_max`, CPU máy chính; ghi "cận dưới" khi chạm trần                       |
| Số đo ít lượt, dao động lớn (T3-T5 chỉ một lượt)                                              | Trung bình | ≥ 3 lượt, trung vị và min-max; lượt lệch lớn thì lặp, không bỏ lượt xấu                                 |
| Lượt sau chạy trên dữ liệu và cache khác lượt trước (đơn tăng, Redis nóng)                    | Trung bình | `db-snapshot.sh restore` (kèm `FLUSHALL`) trước mỗi lượt đặt đơn; khởi động cache 90 giây; ghi `COUNTS` |
| WAF `On` chặn nhầm k6 (User-Agent, payload)                                                   | Trung bình | K2 chạy thử ở `On`; ngoại lệ chỉ thêm có hàng ở Phụ lục F của tuần 11 và chạy lại BM7-BM10              |
| Nginx dò backend chết làm lượt 1 instance có request chậm 2 giây                              | Trung bình | Chờ 30 giây; báo p95 và đếm `up=` lỗi; ghi trong báo cáo (QĐ 24)                                        |
| `setup` đăng nhập hàng loạt bị 429 vì quên nới `LOGIN_RATE`                                   | Trung bình | Checklist mục 3; `k6/*.js` thoát sớm nếu `setup` nhận 429                                               |
| Phạm vi phình (cache `JwtStrategy`, cache thống kê, 3 broker, 3 instance) khi chưa được duyệt | Trung bình | Chỉ làm khi vượt ngưỡng và có xác nhận; thứ tự cắt ở mục 3                                              |
| Trễ mốc vì mỗi lượt 17-18 phút, 15+ lượt đọc                                                  | Trung bình | Gom theo phiên (QĐ 29), chạy phân tích trong lúc chờ; cắt theo thứ tự mục 3                             |

## 7. Bằng chứng cần lưu cho báo cáo

- **Cấu hình mỗi lượt:** dòng cấu hình từ script giám sát (instance, cache, WAF, `LOGIN_RATE`, pool, consumer), `k6 version`, dòng `COUNTS` của dữ liệu.
- **k6:** tệp tóm tắt JSON và chuỗi thời gian từng lượt (`--summary-export` và `--out json`), ngoài Git ở `measure\k6\` (máy chính) và `~/measure/` (VM); ghi cặp (cấu hình, lượt).
- **Đọc:** bảng R1-R5 (Phụ lục E), biểu đồ req/s và p95 theo bậc cho 1 và 2 instance, có và không cache; ước lượng tỷ lệ trúng cache (QĐ 25).
- **WAF:** R4 so với R5, O2 so với O3, CPU của `web`.
- **`JwtStrategy`:** số truy vấn mỗi request, kết quả `EXPLAIN (ANALYZE, BUFFERS)`, bảng độ trễ (c), kết luận so với ngưỡng.
- **Thống kê:** bảng p95 bốn endpoint kèm số dòng `orders`, `order_items`, `payments`.
- **Rate limit, chat, failover:** đầu ra `k6/ratelimit.js`; `access.log` có `up=` hai instance cho K14; số 5xx và dòng thời gian của K15, so với T3.
- **RAM:** Phụ lục G cho từng lượt, thay các dòng đo của 12.2.

**Hạn chế mới dự kiến đưa vào 12.9 (chốt khi có số):** số lượt mỗi cấu hình và bậc 120 giây; k6 và VM trên cùng một máy; mạng ảo nằm trong độ trễ; 1 instance chưa đo ở `On`; chi phí WAF không gồm phần nạp module; ước lượng cache bằng `INFO stats` là gián tiếp; điểm gãy theo tiêu chí QĐ 30; nếu cache `isActive`: khóa tài khoản trễ một TTL.

## Phụ lục A. Sơ đồ phiên đo

```
Máy chính (Windows, k6) ──https://192.168.99.144:443 (LAN, không qua tunnel)──┐
                                                                                ▼
VM Ubuntu 4 vCPU / 4 GB ── Nginx + ModSecurity (Off | On) ── least_conn ── backend-1 (consumer Kafka)
                                                                      └── backend-2 (R1, R2, O1: dừng)
  → Postgres (pool 5/instance), Redis (cache bật | tắt), Kafka 1 broker
Giám sát trong VM (mỗi 15 giây): free -m, docker stats, Kafka lag; sau lượt: OOMKilled, RestartCount, dmesg
```

## Phụ lục B. Biến môi trường và cờ

Giá trị bí mật không vào Git. Đổi biến của `web` (`MODSEC_RULE_ENGINE`, `LOGIN_RATE`): `up -d web`. Đổi biến của backend (`CACHE_ENABLED`, `DATABASE_POOL_MAX`, `KAFKA_CONSUMERS_ENABLED`): `up -d --force-recreate backend-1 backend-2`.

```
CACHE_ENABLED=true|false           # R1, R3: false; R2, R4, R5: true
MODSEC_RULE_ENGINE=Off|On          # R5, O3: On; còn lại Off (DetectionOnly tùy chọn)
LOGIN_RATE=1000r/s                 # mọi lượt đo; K13: 5r/m, đặt lại sau
DATABASE_POOL_MAX=5                # giữ 5 (T2 cuối để 10, phải đặt lại)
KAFKA_CONSUMERS_ENABLED=true       # backend-1; backend-2 false qua docker-compose.measure.yml
REDIS_ENABLED=true                 # luôn bật (adapter, rate limit chat)
```

## Phụ lục C. Ma trận cấu hình và phiên

Mọi lượt: tunnel tắt, Kafka UI tắt, `docker ps` chỉ `shop-vm-*`, `LOGIN_RATE` nới (trừ K13). Cột "Lượt" là số lượt tối thiểu.

| Mã  | Kịch bản                    | Instance | Cache | WAF            | Lượt | Ghi chú                                                      |
| --- | --------------------------- | -------- | ----- | -------------- | ---- | ------------------------------------------------------------ |
| R4  | `read-ramp.js`              | 2        | bật   | `Off`          | 3    | Baseline; dùng để hiệu chuẩn `RATES`                         |
| R3  | `read-ramp.js`              | 2        | tắt   | `Off`          | 3    | R3 so R4: hiệu quả cache                                     |
| R1  | `read-ramp.js`              | 1        | tắt   | `Off`          | 3    | R1 so R3: hiệu quả instance, không cache                     |
| R2  | `read-ramp.js`              | 1        | bật   | `Off`          | 3    | R2 so R4: hiệu quả instance, có cache                        |
| R5  | `read-ramp.js`              | 2        | bật   | `On`           | 3    | R5 so R4: chi phí WAF, đường đọc                             |
| O1  | `e2e-ramp.js` (bậc 60 giây) | 1        | bật   | `Off`          | 3    | Restore dump mỗi lượt                                        |
| O2  | `e2e-ramp.js`               | 2        | bật   | `Off`          | (T2) | Dùng 4 lượt `Off` của T2 nếu cấu hình khớp; nếu không 2 lượt |
| O3  | `e2e-ramp.js`               | 2        | bật   | `On`           | 2    | O3 so O2: chi phí WAF, đường ghi (T2 chưa đo)                |
| J   | `auth-read.js`              | 2        | bật   | `Off`          | 3    | K11; tốc độ (đề xuất) 50% điểm gãy của R4                    |
| S   | `stats.js`                  | 2        | bật   | `Off`          | 3    | K12; hai bộ dữ liệu                                          |
| L   | `ratelimit.js`              | 2        | bật   | bất kỳ, ghi rõ | 1-2  | K13; `LOGIN_RATE=5r/m`                                       |
| F   | `failover.js`               | 2 → 1    | bật   | `Off`          | 1-2  | K15; so với T3                                               |
| Tùy | `read-ramp.js`              | 3        | bật   | `Off`          | 1    | Chỉ khi `available` đủ (profile `scale3`); cắt đầu tiên      |

`RATES` đã khóa: **(điền sau hiệu chuẩn ngày 2)**. `preAllocatedVUs` / `maxVUs`: (điền).

## Phụ lục D. Lệnh hay dùng

```powershell
# Máy chính: RAM trước/sau, chạy k6 (ghi tệp tóm tắt cho từng lượt)
wsl --shutdown
Get-CimInstance Win32_OperatingSystem | Select-Object FreePhysicalMemory
k6 run -e HOST=192.168.99.144 -e RATES="(điền)" -e STEP=120 --summary-export measure\k6\R4-run1.json k6\read-ramp.js
k6 run -e HOST=192.168.99.144 k6\ratelimit.js        # K13: sau khi đặt LOGIN_RATE=5r/m
```

```bash
# VM: phiên đo (tệp measure chồng lên vm, consumer Kafka chỉ ở backend-1)
DC="docker compose -f docker-compose.vm.yml -f docker-compose.measure.yml"
$DC up -d --force-recreate backend-1 backend-2     # sau khi đổi CACHE_ENABLED trong .env
$DC up -d web                                      # sau khi đổi MODSEC_RULE_ENGINE hoặc LOGIN_RATE
$DC stop backend-2 && sleep 30                     # cấu hình 1 instance (QĐ 24); bật lại: $DC start backend-2
scripts/db-snapshot.sh restore                     # trước mỗi lượt đặt đơn; xong thì up -d backend-1 backend-2
$DC exec -T redis redis-cli INFO stats | grep -E "keyspace_(hits|misses)"   # trước và sau lượt (QĐ 25)
$DC exec -T postgres psql -U shop -d shop -At -c "SELECT xact_commit FROM pg_stat_database WHERE datname='shop'"   # K11 (a), trước/sau N request
$DC exec -T postgres psql -U shop -d shop -c "EXPLAIN (ANALYZE, BUFFERS) SELECT id, role, \"isActive\" FROM users WHERE id = 1"   # K11 (b); tên cột theo schema.prisma, kiểm lại
free -m; docker stats --no-stream
docker inspect -f '{{.Name}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}' $(docker ps -q)
sudo dmesg | grep -i oom
```

## Phụ lục E. Bảng kết quả đường đọc (điền trong tuần 13)

Mỗi ô: trung vị (min-max) của 3 lượt. Điểm gãy theo QĐ 30. `RATES` giống nhau ở mọi hàng.

| Cấu hình | Điểm gãy (req/s) | req/s tại bậc cao nhất bền vững | p95 tại bậc đó (ms) | Tỷ lệ lỗi | `dropped_iterations` | CPU VM / `web` (%) | Trúng cache (ước lượng) |
| -------- | ---------------- | ------------------------------- | ------------------- | --------- | -------------------- | ------------------ | ----------------------- |
| R1       | (điền)           | (điền)                          | (điền)              | (điền)    | (điền)               | (điền)             | không áp dụng           |
| R2       | (điền)           | (điền)                          | (điền)              | (điền)    | (điền)               | (điền)             | (điền)                  |
| R3       | (điền)           | (điền)                          | (điền)              | (điền)    | (điền)               | (điền)             | không áp dụng           |
| R4       | (điền)           | (điền)                          | (điền)              | (điền)    | (điền)               | (điền)             | (điền)                  |
| R5       | (điền)           | (điền)                          | (điền)              | (điền)    | (điền)               | (điền)             | (điền)                  |

**Đường ghi (O1-O3, so với T2):** (điền: bậc bền vững, p95 độ trễ thông báo, mất/trùng/409/5xx). **`JwtStrategy`:** truy vấn mỗi request (điền), `EXPLAIN` (điền), chênh lệch p95 (điền), kết luận (điền). **Thống kê:** (điền: p95 bốn endpoint, số dòng `orders`, hai bộ dữ liệu). **Rate limit:** (điền: số 401, số 429). **Failover (K15):** (điền).

## Phụ lục F. Mẫu sổ đo (một dòng mỗi lượt)

`mã lượt | giờ bắt đầu | dòng COUNTS | cấu hình thực tế (từ script) | RAM Windows trước/sau | free -m trước/giữa/sau | OOMKilled/RestartCount | dmesg OOM | ghi chú bất thường | tệp k6`. Lượt Windows nén RAM hoặc swap: ghi và không dùng.

## Phụ lục G. Bảng RAM các lượt đo (điền, thay các dòng đo của 12.2)

| Phiên | `available` thấp nhất (MB) | `used` cao nhất (MB) | Swap (MB) | RAM trống Windows trước / sau | `OOMKilled` / `RestartCount` |
| ----- | -------------------------- | -------------------- | --------- | ----------------------------- | ---------------------------- |
| A     | (điền)                     | (điền)               | (điền)    | (điền)                        | (điền)                       |
| B     | (điền)                     | (điền)               | (điền)    | (điền)                        | (điền)                       |
| C     | (điền)                     | (điền)               | (điền)    | (điền)                        | (điền)                       |
| D     | (điền)                     | (điền)               | (điền)    | (điền)                        | (điền)                       |
| J, S  | (điền)                     | (điền)               | (điền)    | (điền)                        | (điền)                       |

Mốc so sánh: tuần 12 `available` thấp nhất 1262 MB (T1), 1364 MB (T2), 1729 MB (T4); ngưỡng dừng 300 MB.
