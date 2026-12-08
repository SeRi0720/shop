# Kết quả đo tải T2 — nhóm cấu hình 6 GB: `6G-1B`, `6G-2B`, `6G-3B`

VM **6 GB RAM** (`total` đo được 5360 MB), 4 vCPU, 2 backend NestJS sau Nginx (WAF `Off`), Postgres, Redis; số broker Kafka lần lượt **1, 2, 3**. Đo ngày 04/12/2026, mỗi cấu hình 3 lượt (tổng 9 lượt), kịch bản `k6/e2e-ramp.js` với tham số mặc định. Mốc so sánh theo kế hoạch: `6G-1B` so với bản gốc `4G-1B` (đổi một biến: RAM 4 → 6 GB); `6G-2B` và `6G-3B` so với `6G-1B` (đổi một biến: số broker). `6G-2B` là ô đo bổ sung ngoài kế hoạch gốc. Số bản gốc lấy từ `ke-hoach-test-tai-extra.md`, mục 6, 8, 9.

---

## 1. Tóm tắt

- **`6G-1B` (thêm RAM, 1 broker): giữ nguyên khả năng tải của bản gốc.** Bậc bền vững là **80 đơn/giây** ở 2/3 lượt (lượt 1 tụt về 40 vì p95 trễ thông báo 1,17 giây ở bậc 80, vượt ngưỡng 1 giây sát nút). p95 trễ thông báo ở bậc 80 là 289 ms (142 ms–1,17 s), chồng lấp dải bản gốc 116–822 ms. Khác biệt duy nhất vượt dải là RAM: `available` thấp nhất 3479 MB so với 1364 MB, swap luôn bằng 0.
- **`6G-2B` (2 broker): giảm một bậc, còn 40 đơn/giây** ở cả 3 lượt. p95 trễ thông báo ở bậc 80 là 1,66 s (1,60 s–1,81 s), dải **không chồng** dải của `6G-1B` (289 ms (142 ms–1,17 s)); trần nhận đơn giảm từ ~151 xuống ~138 đơn/giây.
- **`6G-3B` (3 broker, `min.insync.replicas=2`): cũng 40 đơn/giây, nhưng điểm gãy tệ hơn nhiều.** p95 trễ thông báo ở bậc 80 là 10,6 s (9,59 s–17,1 s), ở 160 đơn/giây là ~97 giây; trần nhận đơn ~129 đơn/giây.
- **RAM không phải yếu tố giới hạn ở 6 GB:** swap bằng 0 ở cả 9 lượt, không `OOMKilled`, `available` thấp nhất 3457 / 2895 / 2427 MB (1 / 2 / 3 broker). Mỗi broker thêm làm `available` giảm ~0,5 GB.
- **Nguyên nhân:** mỗi broker thêm lấy đi CPU của VM 4 vCPU dùng chung. Tổng CPU các broker ở bậc 40–160 là ~33% core (1 broker), ~60% (2 broker), ~83–105% (3 broker). Hậu quả: CPU VM ở bậc 80 là 65,9 / 74,1 / 81,5%, consumer `builder` xử lý ít dần ở các bậc quá tải (bậc 160: 44 / 27 / 17 msg/s), hàng đợi dài ra và trễ thông báo tăng.
- **Đúng đắn:** 0 lỗi 409/5xx, 0 thông báo trùng, DLT không có message ở 9/9 lượt. Không mất thông báo được xác nhận ở **8/9 lượt**; lượt `6G-3B` L3 thiếu 164 sự kiện lúc ghi `db-totals.txt` (nhiều khả năng chưa xả xong, chưa xác nhận được; mục 4.5).

---

## 2. Phạm vi và điều kiện đo

| Mục | `6G-1B` | `6G-2B` | `6G-3B` |
|---|---|---|---|
| Số broker Kafka, RF | 1, RF=1 | 2, RF=2 | 3, RF=3 |
| `min.insync.replicas` | 1 | 1 | 2 |
| `kafka-cluster.sh` | "ĐẠT: RF=1" | "ĐẠT: RF=2" | "ĐẠT: RF=3" |
| `total` RAM đo được | 5360 MB | 5360 MB | 5360 MB |
| Thời điểm bắt đầu (giờ VN) | L1 10:16:43; L2 12:02:31; L3 12:16:29 | L1 10:37:31; L2 10:50:10; L3 11:05:03 | L1 11:24:41; L2 11:37:03; L3 11:49:17 |
| Vai trò | ô so với bản gốc `4G-1B` | **ô bổ sung**, so với `6G-1B` | so với `6G-1B` |

Các điều kiện chung:

- Topic `order.created` và `notification` 3 partition (RF bằng số broker); 2 topic DLT 1 partition.
- Kịch bản T2: `POST /cart/items` rồi `POST /orders` (COD), bậc `5, 10, 20, 40, 80, 120, 160` đơn/giây, mỗi bậc 60 giây, 98 VU đặt đơn + 1 VU nghe WebSocket admin, `DRAIN=60` giây.
- Cấu hình ứng dụng (`config.txt`): WAF `Off`, `LOGIN_RATE=1000r/m`, `DATABASE_POOL_MAX=5`, `CACHE_ENABLED=true`; consumer Kafka chỉ bật ở `backend-1`.
- Heap 512 MB và `mem_limit` 1 GiB mỗi broker.
- DB được khôi phục trước mỗi lượt (`orders=5829`, `processed_events=11658` giống nhau cả 9 lượt).
- Không có T1 trong gói số liệu.

**Định nghĩa dùng trong báo cáo**

- **Trễ thông báo** = lúc nhận `notification:new` qua WebSocket trừ lúc nhận phản hồi `POST /orders` (đồng hồ k6).
- **Bậc bền vững** = bậc cao nhất có p95 trễ thông báo < 1 giây.
- Bậc 120 và 160 có `dropped_iterations` (k6 hết VU) nên các số ở hai bậc này là **cận dưới** của độ trễ thực.

---

## 3. Kiểm tra tính hợp lệ của từng lượt

| Điều kiện | Ngưỡng / yêu cầu | `6G-1B` (L1 / L2 / L3) | `6G-2B` | `6G-3B` |
|---|---|---|---|---|
| `kafka-cluster.sh N` báo "ĐẠT" | đạt | đạt cả 3 | đạt cả 3 | đạt cả 3 |
| `config.txt` (WAF `Off`, `LOGIN_RATE` nới, pool 5, consumer đúng) | đúng | đúng cả 3 | đúng cả 3 | đúng cả 3 |
| CPU máy chính lớn nhất | ≤ ~80% | 54% / 48% / 59% | 49% / 69% / 60% | 63% / 50% / 56% |
| RAM trống thấp nhất của máy chính (MB) | ≥ ~2 GB | 7.420 / 4.754 / 4.767 | 5.695 / 5.673 / 5.331 | 4.888 / 4.866 / 4.811 |
| `OOMKilled` / `RestartCount` (mọi container, kể cả broker phụ) | false / 0 | false / 0 | false / 0 | false / 0 |
| `dmesg` có dòng OOM | không | không | không | không |
| `ALERT` (`available` < 300 MB) trong `events.txt` | không | không | không | không |
| Số `processed_events` có sẵn trước khi đo | giống nhau (DB khôi phục) | 5.829 | 5.829 | 5.829 |

Cả 9 lượt đạt điều kiện **hợp lệ**, không cần đo lại. Lượt có CPU máy chính cao nhất là `6G-2B` L2 (69%), vẫn dưới ngưỡng 80%.

---

## 4. Kết quả khả năng tải

### 4.1 Bảng tổng hợp (mẫu mục 6 của kế hoạch)

Mỗi ô là **trung vị 3 lượt (min–max)**. Cột `6G-1B` so với bản gốc `4G-1B`; hai cột `6G-2B`, `6G-3B` so với `6G-1B`.

| Thông số | Gốc `4G-1B` | `6G-1B` | `6G-2B` | `6G-3B` |
|---|---|---|---|---|
| `total` RAM đo được (MB) | 3350 | 5360 (+60,0% so với gốc) | 5360 (0%) | 5360 (0%) |
| T1: msg/s, MB/s | 386.922 (377.501–392.619); 96 | không có trong gói | không có trong gói | không có trong gói |
| T2: đơn/giây bền vững tối đa | ~80 | **80** (40–80; L1 = 40) | **40** (40–40) | **40** (40–40) |
| T2: p95 thông báo ở 20 đơn/giây | ≤ 40 đơn/giây: 20–30 ms | 22 ms (21 ms–24 ms) | 26 ms (26 ms–27 ms) | 33 ms (33 ms–38 ms) |
| T2: p95 thông báo ở 40 đơn/giây | ≤ 40 đơn/giây: 20–30 ms | 24 ms (24 ms–27 ms) | 33 ms (29 ms–35 ms) | 52 ms (46 ms–144 ms) |
| T2: p95 thông báo ở 80 đơn/giây | 116–822 ms | 289 ms (142 ms–1,17 s) | **1,66 s (1,60 s–1,81 s)** | **10,6 s (9,59 s–17,1 s)** |
| T2: p95 thông báo ở 120 đơn/giây (cận dưới) | 18,7–80 giây | 47,4 s (39,8 s–55,1 s) | 78,5 s (77,7 s–79,7 s) | 94,3 s (93,8 s–95,0 s) |
| T2: p95 thông báo ở 160 đơn/giây (cận dưới) | 51–77 giây | 65,5 s (61,3 s–65,8 s) | 84,2 s (83,2 s–85,9 s) | 97,1 s (96,7 s–97,8 s) |
| T2: p95 `POST /orders` ở bậc bền vững cao nhất | 24–58 ms (ở 80) | 25,8 ms (23,6 ms–37,8 ms) (ở 80) | 18,8 ms (16,1 ms–19,4 ms) (ở 40) | 25,1 ms (23,8 ms–32,3 ms) (ở 40) |
| T2: p95 `POST /orders` ở 80 đơn/giây | 24–58 ms | 25,8 ms (23,6 ms–37,8 ms) | 33,7 ms (33,3 ms–39,2 ms) | 123,7 ms (56,8 ms–366,6 ms) |
| T2: p95 `POST /orders` ở 120 đơn/giây (cận dưới) | 44–353 ms | 203,4 ms (62,7 ms–286,0 ms) | 268,6 ms (188,9 ms–314,5 ms) | 396,9 ms (363,6 ms–432,0 ms) |
| T2: p95 `POST /orders` ở 160 đơn/giây (cận dưới) | 256–406 ms | 280,0 ms (270,9 ms–313,0 ms) | 343,2 ms (336,0 ms–366,5 ms) | 390,6 ms (381,7 ms–409,0 ms) |
| `dropped_iterations` | không có số | 440 (391–620) | 1.263 (1.226–1.274) | 2.213 (2.087–2.221) |
| Lỗi 409, 5xx / trùng | 0 / 0 / 0 (409, 5xx, mất, trùng) | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| Mất thông báo | 0 | 0 (3/3 lượt xác nhận) | 0 (3/3 lượt xác nhận) | 0 ở 2/3 lượt; **L3 thiếu 164 lúc ghi, chưa xác nhận** |
| CPU VM đỉnh (%) (mẫu cao nhất, bậc 0–6) | kế hoạch không có số | 95 (94–96) | 99 (98–99) | 100 (99–100) |
| `available` thấp nhất (MB) | 1364 (T2) | **3479 (3457–3517)** (+155,1%) | **2958 (2895–2965)** (−15,0% so với `6G-1B`) | **2453 (2427–2486)** (−29,5% so với `6G-1B`) |
| Swap tối đa (MB) | kế hoạch không có số | 0 (0–0) | 0 (0–0) | 0 (0–0) |
| `OOMKilled` / `RestartCount` | false / 0 | false / 0 | false / 0 | false / 0 |

Cách đọc nhanh: dải p95 thông báo ở bậc 80 của ba cấu hình `6G` **rời nhau** (1B: 0,14–1,17 giây; 2B: 1,60–1,81 giây; 3B: 9,6–17,1 giây), nên khác biệt giữa số broker vượt dải min–max của cả hai bên.

### 4.2 Trễ thông báo (p95) theo bậc

| Bậc | Đơn/giây | `6G-1B` | `6G-2B` | `6G-3B` |
|---|---|---|---|---|
| 0 | 5 | **27 ms** (26 ms–27 ms) | **35 ms** (32 ms–39 ms) | **42 ms** (39 ms–44 ms) |
| 1 | 10 | **22 ms** (22 ms–24 ms) | **29 ms** (27 ms–31 ms) | **32 ms** (30 ms–33 ms) |
| 2 | 20 | **22 ms** (21 ms–24 ms) | **26 ms** (26 ms–27 ms) | **33 ms** (33 ms–38 ms) |
| 3 | 40 | **24 ms** (24 ms–27 ms) | **33 ms** (29 ms–35 ms) | **52 ms** (46 ms–144 ms) |
| 4 | 80 | **289 ms** (142 ms–1,17 s) | **1,66 s** (1,60 s–1,81 s) | **10,6 s** (9,59 s–17,1 s) |
| 5 | 120 | **47,4 s** (39,8 s–55,1 s) | **78,5 s** (77,7 s–79,7 s) | **94,3 s** (93,8 s–95,0 s) |
| 6 | 160 | **65,5 s** (61,3 s–65,8 s) | **84,2 s** (83,2 s–85,9 s) | **97,1 s** (96,7 s–97,8 s) |

Chi tiết từng lượt ở hai bậc quanh ngưỡng:

| Cấu hình | Lượt | p95 ở 40/s | p95 ở 80/s | p99 ở 80/s | max ở 80/s | Bậc bền vững của lượt |
|---|---|---|---|---|---|---|
| `6G-1B` | L1 | 27 ms | 1,17 s | 1,50 s | 1,90 s | 40 |
| `6G-1B` | L2 | 24 ms | 142 ms | 206 ms | 283 ms | 80 |
| `6G-1B` | L3 | 24 ms | 289 ms | 539 ms | 894 ms | 80 |
| `6G-2B` | L1 | 35 ms | 1,60 s | 1,94 s | 2,30 s | 40 |
| `6G-2B` | L2 | 33 ms | 1,81 s | 2,17 s | 2,53 s | 40 |
| `6G-2B` | L3 | 29 ms | 1,66 s | 1,98 s | 2,28 s | 40 |
| `6G-3B` | L1 | 144 ms | 17,1 s | 18,9 s | 23,8 s | 40 |
| `6G-3B` | L2 | 52 ms | 10,6 s | 13,5 s | 19,9 s | 40 |
| `6G-3B` | L3 | 46 ms | 9,59 s | 16,6 s | 19,2 s | 40 |

### 4.3 Độ trễ `POST /orders` và `POST /cart/items`

p95 `POST /orders`:

| Bậc | Đơn/giây | `6G-1B` | `6G-2B` | `6G-3B` |
|---|---|---|---|---|
| 0 | 5 | **15,8 ms** (15,7 ms–15,9 ms) | **18,2 ms** (17,1 ms–21,3 ms) | **18,5 ms** (18,1 ms–18,9 ms) |
| 1 | 10 | **13,6 ms** (12,9 ms–14,5 ms) | **16,6 ms** (15,8 ms–18,7 ms) | **16,9 ms** (16,7 ms–17,9 ms) |
| 2 | 20 | **13,1 ms** (13,1 ms–15,6 ms) | **14,5 ms** (14,5 ms–16,0 ms) | **18,6 ms** (18,1 ms–19,7 ms) |
| 3 | 40 | **15,9 ms** (15,3 ms–18,6 ms) | **18,8 ms** (16,1 ms–19,4 ms) | **25,1 ms** (23,8 ms–32,3 ms) |
| 4 | 80 | **25,8 ms** (23,6 ms–37,8 ms) | **33,7 ms** (33,3 ms–39,2 ms) | **123,7 ms** (56,8 ms–366,6 ms) |
| 5 | 120 | **203,4 ms** (62,7 ms–286,0 ms) | **268,6 ms** (188,9 ms–314,5 ms) | **396,9 ms** (363,6 ms–432,0 ms) |
| 6 | 160 | **280,0 ms** (270,9 ms–313,0 ms) | **343,2 ms** (336,0 ms–366,5 ms) | **390,6 ms** (381,7 ms–409,0 ms) |

p95 `POST /cart/items`:

| Bậc | Đơn/giây | `6G-1B` | `6G-2B` | `6G-3B` |
|---|---|---|---|---|
| 0 | 5 | **14,2 ms** (13,5 ms–15,7 ms) | **17,2 ms** (15,1 ms–18,0 ms) | **17,3 ms** (16,7 ms–18,2 ms) |
| 1 | 10 | **12,0 ms** (11,3 ms–12,9 ms) | **15,4 ms** (13,4 ms–15,4 ms) | **15,0 ms** (14,6 ms–15,0 ms) |
| 2 | 20 | **11,8 ms** (11,5 ms–14,9 ms) | **13,1 ms** (12,7 ms–13,7 ms) | **17,6 ms** (16,6 ms–17,7 ms) |
| 3 | 40 | **13,9 ms** (13,5 ms–16,3 ms) | **17,1 ms** (15,3 ms–17,4 ms) | **23,0 ms** (21,4 ms–29,2 ms) |
| 4 | 80 | **23,3 ms** (22,2 ms–35,4 ms) | **31,7 ms** (31,3 ms–37,3 ms) | **186,1 ms** (55,6 ms–701,3 ms) |
| 5 | 120 | **379,7 ms** (78,8 ms–562,3 ms) | **521,8 ms** (343,5 ms–602,4 ms) | **743,4 ms** (703,2 ms–864,5 ms) |
| 6 | 160 | **514,6 ms** (513,6 ms–617,6 ms) | **652,2 ms** (647,5 ms–693,9 ms) | **748,8 ms** (731,7 ms–788,8 ms) |

Độ trễ HTTP vẫn thấp (≤ ~40 ms) đến hết bậc 40 ở mọi cấu hình. Từ bậc 80, `POST /cart/items` tăng sớm hơn `POST /orders` và tăng nhiều hơn khi số broker nhiều hơn (bậc 80, trung vị `/orders`: 25,8 ms (23,6 ms–37,8 ms) / 33,7 ms (33,3 ms–39,2 ms) / 123,7 ms (56,8 ms–366,6 ms)). HTTP vẫn phản hồi nhanh hơn nhiều so với độ trễ thông báo, nên nút thắt nằm ở xử lý bất đồng bộ phía sau chứ không phải lúc nhận đơn.

### 4.4 Tải thực tế đạt được

Ô là "đơn OK (đơn/giây) [min–max]" ở từng bậc.

| Bậc | Mục tiêu (đơn/giây) | `6G-1B` đơn OK (đơn/giây) | `6G-2B` | `6G-3B` |
|---|---|---|---|---|
| 0 | 5 | 299 (5,0) [299–299] | 299 (5,0) [299–299] | 299 (5,0) [299–299] |
| 1 | 10 | 588 (9,8) [588–588] | 588 (9,8) [588–588] | 588 (9,8) [588–588] |
| 2 | 20 | 1.175 (19,6) [1.175–1.175] | 1.175 (19,6) [1.175–1.175] | 1.175 (19,6) [1.175–1.175] |
| 3 | 40 | 2.350 (39,2) [2.350–2.350] | 2.350 (39,2) [2.350–2.350] | 2.350 (39,2) [2.350–2.350] |
| 4 | 80 | 4.700 (78,3) [4.700–4.700] | 4.700 (78,3) [4.700–4.700] | 4.700 (78,3) [4.698–4.700] |
| 5 | 120 | 7.095 (118,2) [7.031–7.100] | 7.021 (117,0) [6.986–7.100] | 6.667 (111,1) [6.637–6.779] |
| 6 | 160 | 9.065 (151,1) [8.949–9.109] | 8.305 (138,4) [8.274–8.351] | 7.734 (128,9) [7.714–7.750] |
| **Tổng** | 26.100 | 25.272 (96,8%) [25.092–25.321] | 24.449 (93,7%) [24.438–24.486] | 23.499 (90,0%) [23.491–23.625] |
| `dropped_iterations` | | **440** (391–620) | **1.263** (1.226–1.274) | **2.213** (2.087–2.221) |

Đến bậc 80 cả ba cấu hình đẩy đủ 4.700 đơn mỗi bậc (97,9% mục tiêu; phần thiếu là do đoạn tăng tốc 5 giây đầu bậc). Ở bậc 120 và 160 k6 hết VU và chỉ đạt khoảng 111–118 và 129–151 đơn/giây. **Trần nhận đơn giảm theo số broker: ~151 → ~138 → ~129 đơn/giây** (1 / 2 / 3 broker).

### 4.5 Tính đúng đắn của dữ liệu

| Cấu hình | Lượt | `orders_ok` k6 | Đơn `k6-t2-%` trong DB | `processed_events` builder / sender (trừ 5.829 có sẵn) | `LOG-END` `order.created` / `notification` lúc ghi | Lag cuối builder / sender (`lag-final`) | Chưa nhận thông báo |
|---|---|---|---|---|---|---|---|
| `6G-1B` | L1 | 25.272 | 25.272 | 25.272 / 25.272 | 25.272 / 25.272 | 0 / 0 | 1.041 |
| `6G-1B` | L2 | 25.321 | 25.321 | 25.321 / 25.321 | 25.321 / 25.321 | 0 / 0 | 1.012 |
| `6G-1B` | L3 | 25.092 | 25.092 | 25.092 / 25.092 | 25.092 / 25.092 | 0 / 0 | 282 |
| `6G-2B` | L1 | 24.438 | 24.438 | 24.438 / 24.438 | 24.438 / 24.128 | 729 / 404 | 3.505 |
| `6G-2B` | L2 | 24.449 | 24.449 | 24.449 / 24.449 | 24.449 / 23.872 | 884 / 290 | 3.695 |
| `6G-2B` | L3 | 24.486 | 24.486 | 24.486 / 24.486 | 24.486 / 24.008 | 642 / 146 | 3.644 |
| `6G-3B` | L1 | 23.491 | 23.491 | 23.491 / 23.491 | 23.491 / 21.654 | 2.001 / 152 | 4.876 |
| `6G-3B` | L2 | 23.499 | 23.499 | 23.499 / 23.499 | 23.499 / 21.897 | 1.748 / 132 | 4.803 |
| `6G-3B` | L3 | 23.625 | 23.625 | 23.461 / 23.460 **(thiếu 164)** | 23.625 / 21.901 | 2.136 / 397 | 4.936 |

Cách đọc:

- **`6G-1B`:** lag cuối bằng 0, mọi số khớp ngay lúc ghi.
- **`6G-2B` và `6G-3B`:** lúc ghi `lag-final` / `LOG-END`, `builder` còn tồn 642–2.136 message (không đạt tiêu chí "lag cuối 0" tại thời điểm đó, vì `DRAIN` 60 giây không đủ xả hết). Tuy nhiên `db-totals.txt` (ghi muộn hơn) cho thấy số `processed_events` của builder và sender đã bằng đúng số đơn ở **8/9 lượt**, tức không mất, không trùng.
- **Ngoại lệ `6G-3B` L3:** lúc ghi `db-totals.txt`, builder mới xử lý 23.461 / 23.625 và sender 23.460 (thiếu 164, khoảng 0,7%). Cùng thời điểm, các lượt khác của cấu hình này đã khớp hoàn toàn; lượt L3 có lag cuối lớn nhất (2.136) và số xử lý vẫn tăng giữa `db-check` và `db-totals` (22.001 → 23.461). Đây phù hợp với việc chưa xả xong, nhưng gói không có số đo sau đó, nên **chưa xác nhận được** lượt này; không có bằng chứng mất (DLT không tăng, không có `thử lại`).
- **Các chỉ tiêu khác, 9/9 lượt:** 0 lỗi 409/5xx/khác, 0 lỗi giỏ hàng, 0 thông báo trùng, độ trễ âm 0, DLT 0 → 0, 0 dòng log `bỏ qua trùng` / `thử lại` / `dlt`, 100% phản hồi HTTP ở Nginx là 201, WebSocket admin mở 1 lần và không đứt.
- **Đơn "chưa nhận thông báo"** (1.041 / 1.012 / 282 ở 1B; 3.505 / 3.695 / 3.644 ở 2B; 4.876 / 4.803 / 4.936 ở 3B) là các đơn có id lớn nhất, tức phần đuôi chưa tới khi k6 ngừng nghe (xem 6.5), không phải mất.

---

## 5. Tài nguyên

Ô là trung vị 3 lượt (min–max) nếu không ghi khác.

### 5.1 RAM VM theo bậc (`available` thấp nhất, MB)

| Bậc | Đơn/giây | `6G-1B` | `6G-2B` | `6G-3B` |
|---|---|---|---|---|
| 0 | 5 | **3666** (3613–3741) | **3176** (2965–3201) | **2715** (2704–2734) |
| 1 | 10 | **3628** (3479–3676) | **3168** (3070–3178) | **2713** (2706–2736) |
| 2 | 20 | **3627** (3548–3641) | **3147** (3091–3148) | **2626** (2613–2637) |
| 3 | 40 | **3601** (3569–3621) | **3115** (3027–3124) | **2578** (2561–2581) |
| 4 | 80 | **3533** (3511–3545) | **3023** (2986–3042) | **2486** (2427–2521) |
| 5 | 120 | **3517** (3481–3588) | **3011** (2989–3039) | **2502** (2492–2517) |
| 6 | 160 | **3517** (3457–3547) | **2978** (2895–3019) | **2454** (2453–2531) |
| drain | 0 (hết tải) | **3534** (3467–3579) | **2973** (2958–2985) | **2545** (2523–2572) |

Swap bằng 0 ở mọi bậc, mọi lượt. Trước khi chạy tải (`config.txt`), `available` là 3710–3876 MB (1B), 3312–3385 MB (2B), 2915–2960 MB (3B). Mỗi broker thêm làm `available` giảm khoảng 0,5 GB (3479 → 2958 → 2453 MB).

RAM đỉnh của từng container (`stats.csv`, lớn nhất trong 3 lượt, MiB):

| Container | `6G-1B` | `6G-2B` | `6G-3B` |
|---|---|---|---|
| `kafka` | 688 | 718 | 679 |
| `kafka-2` | — | 698 | 712 |
| `kafka-3` | — | — | 719 |
| `backend-1` | 179 | 192 | 183 |
| `backend-2` | 169 | 172 | 170 |
| `postgres` | 126 | 94 | 125 |
| `redis` | 56 | 10 | 54 |
| `web` | 59 | 61 | 59 |
| **Tổng các đỉnh** | 1.277 | 1.945 | 2.701 |

Mỗi broker đạt đỉnh ~680–720 MiB, dưới giới hạn 1 GiB. Tổng các đỉnh (cận trên, vì các đỉnh không cùng thời điểm) là 1,3 / 1,9 / 2,7 GB so với 5,2 GB của VM.

### 5.2 CPU VM theo bậc (trung bình, %)

Tính từ `vmstat.txt` bằng 100 − `id` (mẫu 5 giây, xem phụ lục).

| Bậc | Đơn/giây | `6G-1B` | `6G-2B` | `6G-3B` |
|---|---|---|---|---|
| 0 | 5 | **18,0** (17,1–18,3) | **22,8** (21,8–24,4) | **28,8** (28,2–30,2) |
| 1 | 10 | **19,3** (18,9–19,9) | **26,2** (24,5–27,1) | **30,7** (29,3–32,0) |
| 2 | 20 | **28,8** (28,4–29,1) | **34,2** (34,2–36,2) | **43,8** (42,6–44,2) |
| 3 | 40 | **41,1** (41,0–41,6) | **51,2** (48,7–51,5) | **58,1** (57,3–59,8) |
| 4 | 80 | **65,9** (65,0–66,2) | **74,1** (73,5–77,1) | **81,5** (79,1–81,6) |
| 5 | 120 | **81,1** (79,6–81,2) | **87,7** (87,4–87,8) | **91,2** (89,6–91,9) |
| 6 | 160 | **89,6** (89,5–90,3) | **92,5** (92,3–92,8) | **94,6** (94,4–94,8) |

### 5.3 CPU theo container (trung bình theo bậc, trung vị 3 lượt; 100% = 1 core)

| Bậc | Đơn/giây | Tổng CPU broker `6G-1B` | `6G-2B` | `6G-3B` | `backend-1` (1B / 2B / 3B) | `postgres` (1B / 2B / 3B) |
|---|---|---|---|---|---|---|
| 0 | 5 | 17 | 40 | 51 | 8 / 8 / 9 | 5 / 5 / 5 |
| 1 | 10 | 32 | 48 | 67 | 13 / 14 / 14 | 8 / 8 / 9 |
| 2 | 20 | 10 | 58 | 67 | 23 / 24 / 26 | 14 / 14 / 14 |
| 3 | 40 | 33 | 57 | 87 | 41 / 42 / 43 | 24 / 24 / 26 |
| 4 | 80 | 30 | 63 | 105 | 72 / 71 / 70 | 46 / 48 / 50 |
| 5 | 120 | 35 | 62 | 85 | 87 / 86 / 80 | 69 / 69 / 66 |
| 6 | 160 | 32 | 56 | 83 | 93 / 93 / 86 | 77 / 78 / 73 |
| drain | 0 | 21 | 43 | 57 | 31 / 35 / 36 | 10 / 12 / 12 |

Ở các bậc 3–6, tổng CPU các broker là ~30–35% core với 1 broker, ~56–63% với 2 broker và ~83–105% với 3 broker. `backend-1` và `postgres` có CPU gần như bằng nhau ở ba cấu hình (~70–93% và ~46–78% ở bậc 80–160). Nginx chia đơn tương đối đều giữa hai backend (ví dụ `6G-1B` L2: 12.487 và 12.828 đơn). Riêng `backend-1` còn chạy hai consumer Kafka.

### 5.4 Consumer Kafka: tốc độ xử lý và lag (trung vị 3 lượt)

"Builder xử lý" là tốc độ ghi vào topic `notification` (`summary.txt`), bằng tốc độ consumer `order.created` đã xử lý xong.

| Bậc | Đơn đến TB (đơn/giây) | Builder xử lý (msg/s), trung vị: 1B / 2B / 3B | Lag builder lớn nhất, trung vị: 1B / 2B / 3B | Lag sender lớn nhất, trung vị: 1B / 2B / 3B |
|---|---|---|---|---|
| 0 | 5 / 5 / 5 | 5 / 5 / 5 | 22 / 22 / 21 | 21 / 24 / 20 |
| 1 | 10 / 10 / 10 | 10 / 10 / 10 | 48 / 35 / 34 | 46 / 34 / 33 |
| 2 | 20 / 20 / 20 | 20 / 20 / 20 | 82 / 78 / 76 | 79 / 75 / 73 |
| 3 | 39 / 39 / 39 | 40 / 41 / 40 | 172 / 141 / 189 | 167 / 136 / 182 |
| 4 | 78 / 78 / 78 | 81 / 80 / 69 | 307 / 307 / 720 | 293 / 243 / 58 |
| 5 | 118 / 117 / 111 | 78 / 53 / 42 | 2.604 / 3.000 / 4.476 | 135 / 186 / 46 |
| 6 | 151 / 138 / 129 | 44 / 27 / 17 | 8.111 / 8.979 / 11.154 | 82 / 51 / 56 |
| drain | 0 / 0 / 0 | 118 / 114 / 111 | 6.771 / 9.843 / 10.318 | 518 / 451 / 454 |

### 5.5 Kết nối Postgres (trung vị 3 lượt)

| Bậc | Kết nối Postgres TB, trung vị: 1B / 2B / 3B | `idle_in_tx`: 1B / 2B / 3B | `wait_Lock`: 1B / 2B / 3B |
|---|---|---|---|
| 0 (5/s) | 2,0 / 2,2 / 2,2 | 0,0 / 0,1 / 0,0 | 0,0 / 0,0 / 0,0 |
| 1 (10/s) | 2,2 / 2,4 / 2,2 | 0,1 / 0,0 / 0,1 | 0,0 / 0,0 / 0,0 |
| 2 (20/s) | 2,9 / 3,2 / 3,2 | 0,1 / 0,2 / 0,2 | 0,0 / 0,0 / 0,0 |
| 3 (40/s) | 4,5 / 4,8 / 5,9 | 0,2 / 0,3 / 0,5 | 0,0 / 0,0 / 0,0 |
| 4 (80/s) | 8,5 / 9,2 / 9,3 | 1,2 / 1,8 / 1,9 | 0,0 / 0,1 / 0,2 |
| 5 (120/s) | 10,0 / 10,0 / 10,0 | 3,0 / 4,2 / 3,4 | 0,2 / 0,4 / 0,5 |
| 6 (160/s) | 10,0 / 10,0 / 10,0 | 3,9 / 4,0 / 3,9 | 0,4 / 1,0 / 0,6 |

---

## 6. Giải thích nguyên nhân

### 6.1 `6G-1B`: thêm RAM không đổi ngưỡng tải

- Ngưỡng và độ trễ giống bản gốc: bền vững 80 đơn/giây (2/3 lượt), p95 thông báo ở 20 và 40 đơn/giây 22 ms (21 ms–24 ms) và 24 ms (24 ms–27 ms), ở 120 và 160 đơn/giây 47,4 s (39,8 s–55,1 s) và 65,5 s (61,3 s–65,8 s), nằm trong các dải bản gốc (≤ 40: 20–30 ms; 18,7–80 giây; 51–77 giây). Ở bậc 80, dải 289 ms (142 ms–1,17 s) chồng lấp dải bản gốc 116–822 ms, chỉ riêng L1 (1,17 giây) vượt mép trên.
- Cơ chế quá tải cũng giống: từ bậc 120, CPU VM trung bình ~80–90% (mẫu cao nhất 94–96%), `backend-1` ~87–93% của một core, `postgres` ~69–77%, `builder` chỉ xử lý 78 msg/s (bậc 120) rồi 44 msg/s (bậc 160) trong khi đơn đến 118 và 151 đơn/giây. Khi hết tải, `builder` xử lý ~118 msg/s và xả hết hàng đợi.
- RAM không còn là biến số: `available` thấp nhất 3479 MB, swap 0, VM còn dư ~3,5 GB. Vì ngưỡng không dịch lên so với bản gốc, tài nguyên giới hạn của T2 là CPU 4 vCPU, không phải RAM.

### 6.2 Vì sao thêm broker làm giảm khả năng tải (`6G-2B`, `6G-3B` so với `6G-1B`)

Các cấu hình `6G` chỉ khác nhau ở số broker (và `min.insync.replicas` ở 3B), nên chênh lệch có thể quy cho biến này. Bằng chứng:

- **Broker tốn CPU của VM dùng chung.** Tổng CPU các broker ở bậc 40–160: ~33% core (1 broker), ~60% (2 broker), ~83–105% (3 broker); mỗi broker thêm tốn ~25–40% core. CPU VM tăng theo: ở bậc 40 là 41 / 51 / 58%, ở bậc 80 là 65,9 / 74,1 / 81,5%, ở bậc 160 là 89,6 / 92,5 / 94,6%.
- **Trần nhận đơn giảm theo:** ~151 → ~138 → ~129 đơn/giây; `dropped_iterations` tăng 440 → 1.263 → 2.213.
- **Consumer `builder` rớt mạnh hơn khi bão hòa:** ở bậc 160 xử lý 44 / 27 / 17 msg/s, hàng đợi lớn nhất 8,1 / 9,0 / 11,2 nghìn message. Năng lực xử lý khi VM rảnh (pha drain) gần như không đổi (118 / 114 / 111 msg/s). Nghĩa là consumer không hỏng, nó bị thiếu CPU khi tranh với broker, backend và Postgres.
- **Hệ quả lên độ trễ:** hàng đợi `builder` tích tụ từ bậc 80, nên p95 thông báo vọt lên 1,7 giây (2B) và 10,6 giây (3B) ở bậc 80, cao dần tới 84 và 97 giây ở bậc 160.

Cơ chế sâu hơn (chi phí sao chép giữa các broker, thêm chờ `acks` từ các bản sao; ở 3B còn `min.insync.replicas=2` buộc ít nhất hai bản sao xác nhận) là **suy luận** hợp lý từ số CPU nói trên; gói số liệu không đo riêng chi phí này. HTTP vẫn nhanh (mục 4.3), tức độ trễ tăng ở phía xử lý Kafka và consumer, không ở lúc nhận đơn.

### 6.3 RAM ở 6 GB có vai trò gì

Không đáng kể: swap bằng 0 ở cả 9 lượt, `available` thấp nhất ≥ 2427 MB (gấp ~8 lần ngưỡng cảnh báo 300 MB), không `OOMKilled`. RAM chỉ thể hiện ở chỗ mỗi broker chiếm khoảng 0,5 GB `available` và đỉnh ~680–720 MiB; 3 broker vẫn nằm gọn trong 6 GB, nên việc đo 3 broker ở 6 GB tránh được áp lực RAM như kế hoạch đã dự kiến.

### 6.4 Tách ảnh hưởng của số broker khỏi RAM

Đặt cạnh nhau các cấu hình đã đo (số của `2G-1B` và `4G-2B` lấy từ hai báo cáo trước):

| Cấu hình | Bậc bền vững (đơn/giây) | p95 thông báo ở 80 đơn/giây | p95 thông báo ở 160 đơn/giây (cận dưới) | `available` thấp nhất (MB) | Trần nhận đơn (đơn/giây) |
|---|---|---|---|---|---|
| `4G-1B` (gốc) | ~80 | 116–822 ms | 51–77 giây | 1364 | — |
| `2G-1B` | 80 | 674 ms (217–991) | 63,7 giây (62,0–67,7) | 381 | 144 |
| `6G-1B` | 80 (L1 = 40) | 289 ms (142 ms–1,17 s) | 65,5 s (61,3 s–65,8 s) | 3479 (3457–3517) | 151 |
| `4G-2B` | 40 | 7,9 giây (2,6–15,1) | 88,2 giây (81,9–96,2) | 1047 | 136 |
| `6G-2B` | 40 | 1,66 s (1,60 s–1,81 s) | 84,2 s (83,2 s–85,9 s) | 2958 (2895–2965) | 138 |
| `6G-3B` | 40 | 10,6 s (9,59 s–17,1 s) | 97,1 s (96,7 s–97,8 s) | 2453 (2427–2486) | 129 |

- **1 broker:** ở 2, 4 và 6 GB đều giữ ~80 đơn/giây. RAM thay đổi 3 lần không dịch được ngưỡng.
- **2 broker:** ở 4 và 6 GB đều chỉ còn 40 đơn/giây. Thêm RAM không phục hồi bậc 80.
- **Kết luận từ đối chiếu:** số broker (trên 1 VM 4 vCPU) quyết định bậc bền vững, RAM thì không. Có một khác biệt phụ: với 2 broker, p95 ở bậc 80 là 7,9 giây (4 GB) so với 1,7 giây (6 GB); hai dải không chồng nhau nhưng đều vượt ngưỡng 1 giây, nên bậc bền vững không đổi. Gói số liệu không đủ để giải thích khác biệt phụ này (không có thí nghiệm riêng cho nó).

### 6.5 Vì sao có đơn "chưa nhận thông báo" mà không phải mất

Cửa sổ nghe của k6 kết thúc ở 483 giây (3 giây khởi động + 420 giây của 7 bậc + `DRAIN` 60 giây). Lúc bắt đầu `DRAIN`, hàng đợi `builder` còn khoảng 6,8 nghìn (1B), 9,8 nghìn (2B), 10,3 nghìn (3B) message; xả ở 111–118 msg/s thì cần ~57 / ~86 / ~93 giây. Với 1 broker gần đủ trong 60 giây (chưa nhận chỉ 282–1.041); với 2 và 3 broker không đủ (3.505–4.936 đơn chưa nhận). Các đơn chưa nhận đều là đơn có id lớn nhất (phần đuôi của bài đo). Đối chiếu ở `db-totals.txt`: 8/9 lượt có số `processed_events` bằng đúng số đơn.

### 6.6 Dao động giữa các lượt

Ở bậc 80, p95 thông báo của `6G-1B` dao động 142 / 289 / 1.166 ms (lượt 1 vượt ngưỡng 1 giây); `6G-3B` dao động 9,6–17,1 giây. Bậc 80 nằm đúng điểm gãy của đường cong nên một chút cạnh tranh CPU là đủ làm p95 đổi nhiều (bản gốc cũng dao động 116–822 ms). Số liệu không đủ để quy cho nguyên nhân cụ thể, và theo kế hoạch không điều tra thêm. Ở `6G-2B`, dải rất hẹp (1,60–1,81 giây).

---

## 7. Kết luận

1. **`6G-1B`:** giữ được ngưỡng ~80 đơn/giây của bản gốc `4G-1B` (2/3 lượt; L1 tụt về 40 vì p95 1,17 giây ở bậc 80). Mọi chỉ số độ trễ và lỗi nằm trong dải bản gốc, 0 lỗi, 0 mất, 0 trùng. Khác biệt vượt dải duy nhất là RAM: `total` 5360 MB (+60%) và `available` thấp nhất 3479 MB (+155%), swap 0. **Thêm RAM từ 4 lên 6 GB không làm tăng khả năng chịu tải.**
2. **`6G-2B`:** so với `6G-1B`, bền vững giảm từ 80 xuống **40 đơn/giây** ở cả 3 lượt; p95 thông báo ở bậc 80 là 1,6–1,8 giây (dải rời `6G-1B` 0,14–1,17 giây); trần nhận đơn ~138 (so với ~151); `available` giảm 15%.
3. **`6G-3B`:** cũng 40 đơn/giây nhưng điểm gãy tệ hơn: p95 ở bậc 80 là 9,6–17,1 giây (dải rời cả hai cấu hình còn lại), ~97 giây ở 160 đơn/giây; trần ~129; `available` giảm 29,5%. Không mất thông báo được xác nhận ở 2/3 lượt; lượt L3 thiếu 164 sự kiện lúc ghi, chưa xác nhận.
4. **Nguyên nhân chung:** trên 1 VM 4 vCPU dùng chung, mỗi broker thêm tốn ~25–40% core nên CPU bão hòa sớm hơn và consumer `builder` thiếu CPU khi quá tải, làm hàng đợi và độ trễ thông báo tăng. RAM không phải yếu tố giới hạn (swap 0, không OOM ở cả 9 lượt).
5. **Kết luận chung:** với kịch bản T2 trên VM 4 vCPU, **số broker là biến quyết định khả năng tải** (1 broker: ~80 đơn/giây; 2 hoặc 3 broker: ~40 đơn/giây và trần nhận đơn thấp dần), còn RAM từ 2 đến 6 GB không dịch được ngưỡng. Cụm nhiều broker ở đây chỉ để đo tải, không nói về chịu lỗi.

---

## 8. Hạn chế

- Mỗi ô chỉ 3 lượt, bậc dài 60 giây, mỗi lượt đo 500 giây; dao động ở bậc 80 rất rộng (`6G-1B` 0,14–1,17 giây; `6G-3B` 9,6–17,1 giây) nên chỉ kết luận được khác biệt lớn, dứt khoát. Ngưỡng bền vững của `6G-1B` lệch giữa các lượt (80, 80, 40) nên "80" là giá trị trung vị, không phải mọi lượt.
- Bản gốc `4G-1B` **không được đo lại**; số bản gốc chỉ có dải min–max hoặc một số, không có trung vị, CPU VM đỉnh, swap tối đa, `dropped_iterations`, nên một số chênh lệch % không tính được. Bản gốc không khôi phục DB giữa lượt, còn đợt này có khôi phục.
- Các broker dùng chung CPU và đĩa của một VM; cụm nhiều broker ở đây chỉ để đo tải, `min.insync.replicas` là 1, 1, 2 nên không phản ánh cấu hình chịu lỗi.
- `6G-2B` là ô bổ sung ngoài kế hoạch gốc.
- Không có T1 trong gói; không có `stock-<nhãn>.txt` (theo kế hoạch tồn kho ngày 3 là 1.000.000 đặt sẵn trong dump; không có đơn lỗi 409 nên tồn kho đủ).
- `6G-3B` L3: chưa xác nhận được 164 sự kiện (mục 4.5).
- Bậc 120 và 160 là cận dưới của độ trễ thực do k6 hết VU (`dropped_iterations`).
- Cửa sổ nghe WebSocket đóng sau 483 giây nên 282–4.936 thông báo cuối chưa được ghi nhận dù (ở 8/9 lượt) đã được xử lý.
- `db-check.txt` lọc theo mốc `START` nên lệch 0–6 đơn đầu so với `orders_ok`; dùng `db-totals.txt` và `LOG-END-OFFSET` để đối chiếu.
- `cpu-vm-by-step.txt` của cả 9 lượt bị ghi nhầm (chỉ chứa dòng `LOG-END order.created=... notification=...`, không có số CPU); số `LOG-END` trong đó được dùng ở 4.5, còn CPU VM được **tính lại từ `vmstat.txt`** (mẫu 5 giây, ranh giới bậc dịch +3 giây theo `START`).
- Ở 3 broker và `min.insync.replicas=2`, hai biến (số broker và minISR) đổi cùng lúc, nên không tách riêng ảnh hưởng của minISR được.
- Phân tích T2 dùng `k6-norm.log` (đã chuẩn hóa định dạng log).
- Chưa đo chịu lỗi.

---

## 9. Phụ lục: nguồn số liệu và cách tính

| Số liệu | File nguồn (trong `6GB.zip`, từng thư mục lượt) | Ghi chú |
|---|---|---|
| p95 trễ thông báo, đơn chưa nhận, trùng, WebSocket | `analyze.txt` | Từ `analyze_e2e.py` |
| p95 `POST /orders`, `POST /cart/items`, 409/5xx, `dropped_iterations`, đơn OK theo bậc | `k6-stdout.txt` | Bảng "T2: per step" |
| `available` / swap theo bậc, CPU và RAM container, kết nối Postgres, lag consumer | `summary.txt` | Từ `summarize_t2_monitor.py`, không dịch mốc bậc |
| `available` / swap tổng thể | `free.csv`, `config.txt`, `after.txt` | Mẫu 5 giây |
| CPU VM, swap I/O | `vmstat.txt` | CPU VM = 100 − `id`; bậc k = [`START` + 3 + 60k, `START` + 3 + 60(k+1)) giây |
| RAM đỉnh container | `stats.csv` | Lớn nhất trong 3 lượt |
| Mất/trùng | `db-totals.txt`, `db-check.txt`, `log-check.txt`, `dlt.txt`, `lag-final.txt`, `cpu-vm-by-step.txt` (chỉ dòng `LOG-END`), `post-check.txt`, `cluster/*.txt` | |
| CPU và RAM máy chính | `host-summary.txt`, `host.csv` | `host-summary.txt` và `k6-stdout.txt` là UTF-16 |
| Trạng thái HTTP và phân phối backend | `web.log` | |

Trung vị của 3 lượt lấy theo giá trị giữa; "min–max" là giá trị nhỏ nhất và lớn nhất trong 3 lượt. Chênh lệch % = (ô − mốc) / mốc, chỉ tính khi mốc có số đơn lẻ (`total` RAM, `available` thấp nhất). Số `2G-1B` và `4G-2B` ở mục 6.4 lấy từ hai báo cáo `ket-qua-test-tai-T2-2G-1B.md` và `ket-qua-test-tai-T2-4G-2B.md`.
