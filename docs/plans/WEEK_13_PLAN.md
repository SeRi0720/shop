# Kế hoạch Tuần 13 (rút gọn): đo tải k6

> **Trạng thái (07/12/2026):** chưa bắt đầu. `[ ]` chưa làm, `[x]` đã xác nhận; `(điền)` chờ số; **(đề xuất)** chưa duyệt. Số QĐ tiếp theo QĐ 21.
> Đo từ máy chính vào VM `https://192.168.99.144` (LAN, không tunnel). Tham chiếu: `PROJECT_CONTEXT.md` mục 8, 12.2; công cụ có sẵn: `k6/e2e-ramp.js`, `failover.js`, `scripts/db-snapshot.sh`, `t2-monitor-vm.sh`, `analyze_e2e.py`.

## 1. Mục tiêu và điều kiện xong

Trả lời bằng số: (1) 1 so với 2 instance; (2) có so với không cache; (3) chi phí WAF; (4) chi phí truy vấn `isActive` của `JwtStrategy`; (5) thống kê có cần cache không. Kèm: rate limit đăng nhập, chat chéo instance, RAM an toàn.

**Xong khi:**

- [ ] Bảng k6 (mục 5) điền đủ R1, R3, R4, R5 và O1, O3 (O2 lấy từ T2).
- [ ] Chi phí `JwtStrategy` và p95 thống kê có số, kèm kết luận "cache / không cache".
- [ ] Rate limit và chat chéo instance kiểm xong; một instance tắt giữa tải vẫn phục vụ (T3 đã đo; chỉ chạy lại nếu còn giờ).
- [ ] Không lượt nào `available` < 300 MB hoặc OOM.
- [ ] Bàn giao tuần 14 (mục 6) xong, `git status` sạch, commit.

**Ngoài phạm vi:** tính năng mới; sửa mã ứng dụng (trừ khi k6 lộ lỗi); Prometheus/Grafana; cluster Kafka, 3 instance; `DetectionOnly`; ZAP, CI (tuần 14); báo cáo (tuần 15). Nhánh `measure-extra` có thêm compose Kafka cluster nhưng **không dùng trong tuần này**.

## 2. Quyết định (đề xuất, cần xác nhận)

- **QĐ 22. Tốc độ đến cố định** (`ramping-arrival-rate`), không dùng số VU cố định (VU cố định tự gửi chậm lại khi máy chủ chậm, che điểm gãy). Thêm `k6/read-ramp.js` (4 request như `read.js`, không `sleep`).
- **QĐ 23. Số lượt:** 2 lượt mỗi cấu hình, bậc **90 giây**; lượt thứ 3 chỉ khi hai lượt lệch > 15%. Một lượt hiệu chuẩn chọn `RATES` rồi **khóa cho mọi cấu hình**. Kiểm `dropped_iterations`; k6 chạm trần VU thì ghi "cận dưới".
- **QĐ 24. Cấu hình 1 instance** = `stop backend-2`, chờ 30 giây (Nginx vẫn dò, vài request chậm 2 giây ảnh hưởng p99, ít ảnh hưởng p95).
- **QĐ 25. Cache:** đổi `CACHE_ENABLED` trong `.env` VM rồi `up -d --force-recreate backend-1 backend-2`; cache bật thì chạy khởi động 90 giây trước bậc đầu (TTL 60 giây).
- **QĐ 26. WAF:** lượt chính `Off`; R5 và O3 chỉ đổi `MODSEC_RULE_ENGINE=On`. Chạy thử 60 giây trước, **không được có 403**.
- **QĐ 27. `JwtStrategy`:** chỉ đo (a) số truy vấn mỗi request (chênh `xact_commit` của `pg_stat_database` chia số request `GET /api/cart` có token) và (b) `EXPLAIN (ANALYZE, BUFFERS)` truy vấn `isActive` theo khóa chính; (c) so p95 `GET /api/cart` với `GET /api/products` cùng tốc độ làm cận. **Không làm A/B sửa mã.** Cache `isActive` chỉ khi truy vấn chiếm **> 10% p95 (đề xuất)** và khi đó là việc của tuần 14 (kèm hạn chế: khóa tài khoản trễ một TTL).
- **QĐ 28. Thống kê:** một lượt ADMIN gọi 4 endpoint `admin/stats/*` ở 2 → 8 req/s trên dữ liệu hiện có (ghi số dòng `orders`). Cache thống kê chỉ khi **p95 > 1 giây (đề xuất)**, việc của tuần 14.
- **QĐ 29. Bậc "bền vững" (đề xuất):** lỗi < 1%, `dropped_iterations` = 0, p95 < 500 ms. So sánh cấu hình bằng p95 ở bậc chưa bão hòa, không dùng p99.

**Cần xác nhận:** nhánh chuẩn để đo (`measure-extra`, `test` hay `main`); T6 và ngày 6 chốt của tuần 12 đã xong chưa (T6 cần Kafka UI nên không làm cùng phiên đo); các ngưỡng QĐ 27-29.

## 3. Lịch (5 ngày, ~17 giờ, còn dư ~12 giờ làm đệm hoặc lặp lượt)

Quy tắc mọi phiên đo: `wsl --shutdown` trước khi bật VM; đóng VS Code, DBeaver, trình duyệt; tắt Kafka UI và tunnel; container dev dừng (`docker ps` chỉ `shop-vm-*`); dùng `docker-compose.measure.yml` chồng lên `docker-compose.vm.yml` (consumer Kafka chỉ ở `backend-1`); `DATABASE_POOL_MAX=5`; `LOGIN_RATE=1000r/s` (nếu không, `setup` đăng nhập hàng loạt bị 429); sau mỗi lượt ghi `free -m`, `OOMKilled`, `RestartCount`, `dmesg | grep -i oom`, RAM trống Windows.

1. **Ngày 1 (~3 giờ): chuẩn bị.** Chốt nhánh; dọn VM; ghi `COUNTS` dữ liệu và tạo dump chuẩn (`db-snapshot.sh dump`); viết `k6/read-ramp.js`, `k6/auth-read.js` (đăng nhập sẵn N tài khoản ở `setup`, gọi `GET /api/cart`), `k6/stats.js`, `k6/ratelimit.js`; chạy thử 60 giây mỗi kịch bản (0 lỗi, 0 lần 403, 0 lần 429).
2. **Ngày 2 (~4 giờ): đường đọc, 2 instance.** Hiệu chuẩn rồi khóa `RATES`; R4 × 2 (cache bật); R3 × 2 (cache tắt).
3. **Ngày 3 (~3 giờ): 1 instance và WAF.** R1 × 2 (`stop backend-2`, cache tắt, bật lại backend-2 sau đó); R5 × 2 (`On`).
4. **Ngày 4 (~4 giờ): đường ghi.** `db-snapshot.sh restore` trước mỗi lượt; O1 (1 instance, `Off`) × 2; O3 (2 instance, `On`) × 1; O2 lấy từ lượt `Off` của T2 nếu cấu hình khớp (pool 5, consumer ở một instance).
5. **Ngày 5 (~3 giờ): chi phí riêng, hành vi, chốt.** `JwtStrategy` (QĐ 27); thống kê (QĐ 28); rate limit (`LOGIN_RATE=5r/m`, `k6/ratelimit.js`, đặt lại); chat chéo instance (hai socket vào hai instance, xác nhận bằng `up=` trong `access.log`, tin đến hai chiều); điền bảng mục 5; bàn giao mục 6.

**Cắt khi trễ (theo thứ tự):** lượt thứ 2 của R1 và O1; thống kê; chat chéo instance. **Không cắt:** R3-R5, O3, rate limit, RAM từng lượt, bàn giao tuần 14.

## 4. Checklist

- [ ] K1 Điều kiện phiên đo đủ; cấu hình thực tế (instance, cache, WAF, `LOGIN_RATE`, pool, consumer) được ghi cho từng lượt.
- [ ] K2 Chạy thử 60 giây ở `On` và `Off`: 0 lỗi, 0 lần 403, 0 lần 429.
- [ ] K3 `RATES` hiệu chuẩn và khóa.
- [ ] K4 R1, R3, R4, R5 (mỗi cấu hình ≥ 2 lượt).
- [ ] K5 O1, O3 (≥ 1 lượt `On`); mất, trùng, 409, 5xx đều 0.
- [ ] K6 `JwtStrategy` (a), (b), (c) có số; kết luận so với ngưỡng.
- [ ] K7 Thống kê: p95 bốn endpoint kèm số dòng `orders`; kết luận.
- [ ] K8 Rate limit: số 401 rồi 429; chờ thì đăng nhập lại được; cờ nới được đặt lại.
- [ ] K9 Chat chéo instance đúng, có bằng chứng `up=`.
- [ ] K10 RAM mọi lượt: `available` ≥ 300 MB, không OOM, `RestartCount` 0.

## 5. Bảng kết quả (điền trong tuần 13)

Mỗi ô: trung vị (min-max). `RATES` khóa: (điền). Điểm gãy theo QĐ 29.

| Cấu hình | Instance | Cache | WAF   | Điểm gãy (req/s) | p95 tại điểm gãy (ms) | Tỷ lệ lỗi | `dropped_iterations` | CPU VM / `web` (%) |
| -------- | -------- | ----- | ----- | ---------------- | --------------------- | --------- | -------------------- | ------------------ |
| R1       | 1        | tắt   | `Off` | (điền)           | (điền)                | (điền)    | (điền)               | (điền)             |
| R3       | 2        | tắt   | `Off` | (điền)           | (điền)                | (điền)    | (điền)               | (điền)             |
| R4       | 2        | bật   | `Off` | (điền)           | (điền)                | (điền)    | (điền)               | (điền)             |
| R5       | 2        | bật   | `On`  | (điền)           | (điền)                | (điền)    | (điền)               | (điền)             |

So sánh: R1-R3 (instance), R3-R4 (cache), R4-R5 (chi phí WAF).

| Đặt đơn | Instance | WAF   | Bậc bền vững (đơn/s) | p95 thông báo (ms) | Mất / trùng / 409 / 5xx |
| ------- | -------- | ----- | -------------------- | ------------------ | ----------------------- |
| O1      | 1        | `Off` | (điền)               | (điền)             | (điền)                  |
| O2 (T2) | 2        | `Off` | ~80                  | 20-30 ở ≤ 40       | 0                       |
| O3      | 2        | `On`  | (điền)               | (điền)             | (điền)                  |

**Chi phí riêng:** `JwtStrategy`: truy vấn/request (điền), `EXPLAIN` (điền ms), chênh p95 (điền) → (cache / không). Thống kê: p95 4 endpoint (điền), số dòng `orders` (điền) → (cache / không). Rate limit: 401 (điền), 429 (điền). Chat chéo instance: (đạt / lỗi). RAM: `available` thấp nhất (điền) MB, `OOMKilled` (điền), mốc tuần 12: 1262 / 1364 / 1729 MB.

## 6. Bàn giao cho tuần 14

Tuần 14 cần các thứ sau; mục nào chưa xong thì tuần 13 chưa kết thúc.

- [ ] **VM về cấu hình demo, không về cấu hình đo:** không dùng `docker-compose.measure.yml`; `CACHE_ENABLED=true`, `MODSEC_RULE_ENGINE` theo cấu hình demo, `LOGIN_RATE=5r/m`, `DATABASE_POOL_MAX=5`, `KAFKA_CONSUMERS_ENABLED` theo mặc định của `docker-compose.vm.yml`; `docker ps` chỉ `shop-vm-*`; `.env` ngoài Git.
- [ ] **Dữ liệu sạch:** dump chuẩn `~/measure/pg-clean.dump` (bản tuần 13 để lại hàng chục nghìn đơn, nên restore trước khi chụp snapshot VM).
- [ ] **Bốn kịch bản k6 mới commit vào repo** (`read-ramp.js`, `auth-read.js`, `stats.js`, `ratelimit.js`), kèm dòng lệnh chạy và `RATES` khóa, để tuần 14 chạy lại bản rút gọn bằng đúng các bậc này (kết quả R4 là mốc so sánh).
- [ ] **Kết luận cache:** `isActive` và thống kê có hay không cần cache. Nếu có, tuần 14 phải sửa mã và chạy lại `lint`, `test`, `test:e2e`, `build`; nếu không, ghi thành hạn chế vào 12.9.
- [ ] **Nhánh:** đã chốt nhánh nào được đưa lên `main` cho tuần 14; script `db-snapshot.sh` và các thay đổi `measure-extra` được giữ hay bỏ.
- [ ] **Tài liệu:** `PROJECT_CONTEXT.md` (mục 8, 11, 12.2 số RAM, 12.9 hạn chế đo tải mới); bảng mục 5 dùng cho báo cáo tuần 15. Hạn chế cần ghi: k6 và VM cùng một máy, độ trễ gồm mạng ảo; R1 và O1 chưa đo ở `On`; chi phí WAF không gồm phần nạp module (`Off` vẫn nạp); `RATES` và số lượt mỗi cấu hình ít (2).
- [ ] **Nợ tuần 12 nếu còn:** T6; chốt `lint`, `test`, `test:e2e`, `build`; cập nhật L2, L5 (`MessageRateLimiter` đã đồng bộ, `OK=20` → `OK=10`).

## 7. Lệnh chính

```powershell
# Máy chính
wsl --shutdown
k6 run -e HOST=192.168.99.144 -e RATES="(điền)" -e STEP=90 --summary-export measure\k6\R4-run1.json k6\read-ramp.js
```

```bash
# VM
DC="docker compose -f docker-compose.vm.yml -f docker-compose.measure.yml"
$DC up -d --force-recreate backend-1 backend-2     # sau khi đổi CACHE_ENABLED trong .env
$DC up -d web                                      # sau khi đổi MODSEC_RULE_ENGINE hoặc LOGIN_RATE
$DC stop backend-2 && sleep 30                     # cấu hình 1 instance; bật lại: $DC start backend-2
scripts/db-snapshot.sh restore                     # trước mỗi lượt đặt đơn; sau đó up -d backend-1 backend-2
$DC exec -T postgres psql -U shop -d shop -At -c "SELECT xact_commit FROM pg_stat_database WHERE datname='shop'"   # K6 (a), trước/sau
free -m; docker inspect -f '{{.Name}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}' $(docker ps -q); sudo dmesg | grep -i oom
```

## 8. Rủi ro chính

| Rủi ro                                       | Cách xử lý                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------- |
| Thiếu RAM, số sai mà không báo lỗi           | Quy tắc mục 3; ngưỡng dừng 300 MB; không bật Kafka UI, ZAP                |
| `RATES` lệch giữa cấu hình nên không so được | Hiệu chuẩn một lần, khóa, ghi vào bảng                                    |
| k6 hoặc máy chính là nút cổ chai             | Kiểm `dropped_iterations`, CPU máy chính; ghi "cận dưới"                  |
| Dữ liệu và cache khác nhau giữa lượt         | `restore` (kèm `FLUSHALL`) trước lượt đặt đơn; khởi động cache 90 giây    |
| WAF `On` chặn nhầm k6                        | Chạy thử K2; ngoại lệ chỉ thêm khi có hàng ở Phụ lục F của `WEEK_11_PLAN` |
| Quên nới `LOGIN_RATE` nên `setup` bị 429     | Kịch bản k6 thoát sớm nếu `setup` nhận 429                                |
