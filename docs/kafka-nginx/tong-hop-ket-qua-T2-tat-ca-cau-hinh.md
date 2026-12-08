# Tổng hợp kết quả đo tải T2 — `2G-1B`, `4G-2B`, `6G-1B`, `6G-2B`, `6G-3B`

Báo cáo gộp kết quả **kịch bản T2** (đặt đơn từ đầu đến cuối: `POST /cart/items` → `POST /orders` → thông báo `notification:new` qua WebSocket) của 5 cấu hình, mỗi cấu hình 3 lượt (15 lượt). T1 không nằm trong báo cáo này. Mốc so sánh là bản gốc `4G-1B` (số lấy từ `ke-hoach-test-tai-extra.md`, mục 6, 8, 9; bản gốc không được đo lại). Các số chi tiết hơn nằm trong ba báo cáo riêng: `ket-qua-test-tai-T2-2G-1B.md`, `ket-qua-test-tai-T2-4G-2B.md`, `ket-qua-test-tai-T2-6G.md`.

---

## 1. Kết quả ổn định cuối cùng (tóm tắt)

**Bậc ổn định cuối cùng** = bậc đơn/giây cao nhất mà p95 trễ thông báo vẫn dưới 1 giây (lấy trung vị 3 lượt). Mỗi ô là **trung vị (min–max)** của 3 lượt.

| Cấu hình | RAM `total` (MB) | Broker | Bậc ổn định cuối cùng (đơn/giây) | Từng lượt L1 / L2 / L3 | p95 thông báo tại bậc ổn định | p95 `POST /orders` tại bậc ổn định | p95 thông báo ở 80 đơn/giây | Trần nhận đơn (đơn/giây) | `available` thấp nhất (MB) |
|---|---|---|---|---|---|---|---|---|---|
| `4G-1B` (gốc, theo kế hoạch) | 3.350 | 1 | **~80** | không có số từng lượt | ≤ 40 đơn/giây: 20–30 ms | 24–58 ms (ở 80) | 116–822 ms | không có số | 1364 |
| `2G-1B` | 1.594 | 1 | **80** | 80 / 80 / 80 | 674 ms (217 ms–991 ms) | 29,8 ms (25,5 ms–40,6 ms) | **674 ms** (217 ms–991 ms) | ~144 | 381 (368–416) |
| `4G-2B` | 3.350 | 2 | **40** | 40 / 40 / 40 | 57 ms (30 ms–142 ms) | 23,5 ms (16,4 ms–35,6 ms) | **7,88 s** (2,59 s–15,1 s) | ~136 | 1047 (1041–1093) |
| `6G-1B` | 5.360 | 1 | **80** | 40 / 80 / 80 | 289 ms (142 ms–1,17 s) | 25,8 ms (23,6 ms–37,8 ms) | **289 ms** (142 ms–1,17 s) | ~151 | 3479 (3457–3517) |
| `6G-2B` | 5.360 | 2 | **40** | 40 / 40 / 40 | 33 ms (29 ms–35 ms) | 18,8 ms (16,1 ms–19,4 ms) | **1,66 s** (1,60 s–1,81 s) | ~138 | 2958 (2895–2965) |
| `6G-3B` | 5.360 | 3 | **40** | 40 / 40 / 40 | 52 ms (46 ms–144 ms) | 25,1 ms (23,8 ms–32,3 ms) | **10,6 s** (9,59 s–17,1 s) | ~129 | 2453 (2427–2486) |

**Đọc nhanh:**

- **1 broker (`2G-1B`, `6G-1B`) giữ ổn định ở 80 đơn/giây**, bằng bản gốc, bất kể RAM 2 GB hay 6 GB.
- **2 broker (`4G-2B`, `6G-2B`) và 3 broker (`6G-3B`) chỉ ổn định ở 40 đơn/giây**, tức giảm một bậc so với bản gốc, bất kể RAM 4 GB hay 6 GB.
- **Càng nhiều broker, độ trễ càng cao ở cùng tải và trần nhận đơn càng thấp:** ở 80 đơn/giây p95 thông báo là 0,29 giây (6G-1B) → 1,66 giây (6G-2B) → 10,6 giây (6G-3B).
- **RAM không quyết định bậc ổn định:** `available` thấp nhất từ 381 MB (2 GB) đến 3479 MB (6 GB), swap tối đa 819 MB (2 GB) hoặc 0; cả 15 lượt không có `OOMKilled`, không restart.
- **Nguyên nhân chính:** mỗi broker thêm tiêu tốn ~28–30% core của VM 4 vCPU dùng chung, làm CPU bão hòa sớm hơn và consumer `builder` xử lý chậm khi quá tải (mục 6).

---

## 2. Phạm vi, thiết kế và cách đọc

| Cấu hình | Đổi gì | So với mốc | RAM `total` đo được | Broker (RF; `min.insync.replicas`) | Ngày đo (giờ VN) |
|---|---|---|---|---|---|
| `4G-1B` (gốc) | — | — | 3350 MB | 1 (RF=1; 1) | theo kế hoạch, không đo lại |
| `2G-1B` | RAM 4 → 2 GB | `4G-1B` | 1594 MB | 1 (RF=1; 1) | 05/12 |
| `4G-2B` | broker 1 → 2 | `4G-1B` | 3350 MB | 2 (RF=2; 1) | 03/12 |
| `6G-1B` | RAM 4 → 6 GB | `4G-1B` | 5360 MB | 1 (RF=1; 1) | 04/12 |
| `6G-2B` | broker 1 → 2 (**ô bổ sung**) | `6G-1B` | 5360 MB | 2 (RF=2; 1) | 04/12 |
| `6G-3B` | broker 1 → 3 | `6G-1B` | 5360 MB | 3 (RF=3; **2**) | 04/12 |

Điều kiện chung: VM 4 vCPU, 2 backend NestJS sau Nginx (WAF `Off`), `DATABASE_POOL_MAX=5`, `CACHE_ENABLED=true`, consumer Kafka chỉ chạy ở `backend-1`; broker heap 512 MB, `mem_limit` 1 GiB; DB khôi phục trước mỗi lượt. Kịch bản `k6/e2e-ramp.js` với bậc `5, 10, 20, 40, 80, 120, 160` đơn/giây, mỗi bậc 60 giây, 98 VU đặt đơn + 1 VU nghe WebSocket, `DRAIN=60` giây, tổng 500 giây mỗi lượt. Cả 15 lượt đạt điều kiện hợp lệ (CPU máy chính ≤ 70%, RAM trống máy chính ≥ 4,7 GB, không `OOMKilled`, không restart, không có `ALERT`; riêng `4G-2B` không có bằng chứng `dmesg`).

**Cách đọc số:**

- **Trễ thông báo** = lúc nhận `notification:new` trừ lúc nhận phản hồi `POST /orders` (đồng hồ k6).
- **Bậc 120 và 160 là cận dưới** của độ trễ thực, vì k6 hết VU (`dropped_iterations`).
- Ngưỡng ổn định của `6G-1B` lệch giữa các lượt (40 / 80 / 80), do p95 ở bậc 80 của L1 là 1,17 giây, sát ngưỡng 1 giây.
- Chỉ nêu là "khác biệt" khi dải min–max của hai bên không chồng nhau.

---

## 3. Độ trễ

### 3.1 p95 trễ thông báo theo bậc

| Bậc | Đơn/giây | `2G-1B` | `4G-2B` | `6G-1B` | `6G-2B` | `6G-3B` |
|---|---|---|---|---|---|---|
| 0 | 5 | 30 ms (27 ms–33 ms) | 32 ms (32 ms–35 ms) | 27 ms (26 ms–27 ms) | 35 ms (32 ms–39 ms) | 42 ms (39 ms–44 ms) |
| 1 | 10 | 23 ms (23 ms–24 ms) | 27 ms (26 ms–28 ms) | 22 ms (22 ms–24 ms) | 29 ms (27 ms–31 ms) | 32 ms (30 ms–33 ms) |
| 2 | 20 | 23 ms (22 ms–23 ms) | 26 ms (25 ms–33 ms) | 22 ms (21 ms–24 ms) | 26 ms (26 ms–27 ms) | 33 ms (33 ms–38 ms) |
| 3 | 40 | 26 ms (25 ms–27 ms) | 57 ms (30 ms–142 ms) | 24 ms (24 ms–27 ms) | 33 ms (29 ms–35 ms) | 52 ms (46 ms–144 ms) |
| 4 | 80 | 674 ms (217 ms–991 ms) | 7,88 s (2,59 s–15,1 s) | 289 ms (142 ms–1,17 s) | 1,66 s (1,60 s–1,81 s) | 10,6 s (9,59 s–17,1 s) |
| 5 | 120 | 48,1 s (46,2 s–61,6 s) | 82,8 s (75,6 s–92,6 s) | 47,4 s (39,8 s–55,1 s) | 78,5 s (77,7 s–79,7 s) | 94,3 s (93,8 s–95,0 s) |
| 6 | 160 | 63,7 s (62,0 s–67,7 s) | 88,2 s (81,9 s–96,2 s) | 65,5 s (61,3 s–65,8 s) | 84,2 s (83,2 s–85,9 s) | 97,1 s (96,7 s–97,8 s) |

Từ bậc 0 đến 40 đơn/giây, mọi cấu hình đều ổn (p95 từ vài chục đến ~57 ms); sự khác biệt xuất hiện rõ ở 80 đơn/giây, rồi vọt lên hàng chục giây ở 120 và 160 đơn/giây.

### 3.2 Hai bậc chung: 40 đơn/giây (ổn định ở mọi cấu hình) và 80 đơn/giây (điểm gãy)

Trung vị 3 lượt, bậc 40 đơn/giây:

| Cấu hình | p50 | p95 | p99 | max |
|---|---|---|---|---|
| `2G-1B` | 18 ms | 26 ms | 41 ms | 94 ms |
| `4G-2B` | 20 ms | 57 ms | 110 ms | 168 ms |
| `6G-1B` | 18 ms | 24 ms | 30 ms | 52 ms |
| `6G-2B` | 20 ms | 33 ms | 47 ms | 75 ms |
| `6G-3B` | 21 ms | 52 ms | 81 ms | 177 ms |

Trung vị 3 lượt, bậc 80 đơn/giây:

| Cấu hình | p50 | p95 | p99 | max |
|---|---|---|---|---|
| `2G-1B` | 22 ms | 674 ms | 907 ms | 1,17 s |
| `4G-2B` | 5,67 s | 7,88 s | 8,47 s | 9,32 s |
| `6G-1B` | 22 ms | 289 ms | 539 ms | 894 ms |
| `6G-2B` | 615 ms | 1,66 s | 1,98 s | 2,30 s |
| `6G-3B` | 5,57 s | 10,6 s | 16,6 s | 19,9 s |

- **Ở 40 đơn/giây:** p50 chỉ 18–21 ms ở mọi cấu hình; p95 là 24–26 ms với 1 broker, 33 ms (`6G-2B`) đến 57 ms (`4G-2B`) với 2 broker, 52 ms với 3 broker. Nhiều broker làm tăng độ trễ nền và đuôi phân phối (p99 ở lượt xấu nhất lên tới ~0,39 giây với `4G-2B` và ~0,25 giây với `6G-3B`).
- **Ở 80 đơn/giây:** 1 broker còn dưới 1 giây (p50 ~22 ms), 2 broker đã có p50 từ 0,6 giây (`6G-2B`) đến 5,7 giây (`4G-2B`) và p95 từ 1,7 giây đến 7,9 giây, 3 broker p50 ~5,6 giây và p95 ~10,6 giây. Dải p95 của `6G-1B` (0,14–1,17 giây), `6G-2B` (1,60–1,81 giây) và `6G-3B` (9,6–17,1 giây) **rời nhau**.

### 3.3 Vùng quá tải (120 và 160 đơn/giây) và thời gian xả hàng đợi

Các p95 dưới đây là cận dưới. "Thời gian xả ước tính" = lag đầu pha drain chia tốc độ xả của `builder`.

| Cấu hình | p95 ở 120/s | p95 ở 160/s | Trễ lớn nhất cả bài | Lag `builder` lớn nhất ở bậc 160 | Lag đầu pha drain | Tốc độ xả (msg/s) | Thời gian xả ước tính (giây) |
|---|---|---|---|---|---|---|---|
| `2G-1B` | 48,1 s (46,2 s–61,6 s) | 63,7 s (62,0 s–67,7 s) | 64,8 s | 8.030 | 7.285 | 121 | 60 |
| `4G-2B` | 82,8 s (75,6 s–92,6 s) | 88,2 s (81,9 s–96,2 s) | 89,3 s | 10.106 | 9.434 | 114 | 83 |
| `6G-1B` | 47,4 s (39,8 s–55,1 s) | 65,5 s (61,3 s–65,8 s) | 66,9 s | 8.111 | 6.771 | 118 | 57 |
| `6G-2B` | 78,5 s (77,7 s–79,7 s) | 84,2 s (83,2 s–85,9 s) | 85,5 s | 8.979 | 9.843 | 114 | 86 |
| `6G-3B` | 94,3 s (93,8 s–95,0 s) | 97,1 s (96,7 s–97,8 s) | 97,9 s | 11.154 | 10.318 | 111 | 93 |

- Trễ thông báo lớn nhất cả bài gần bằng thời gian xả ước tính (ví dụ `6G-3B`: 97,9 giây so với ~93 giây; `6G-2B`: 85,5 so với ~86 giây). Đó là dấu hiệu của hàng đợi đầy, không phải thông báo rơi.
- 1 broker (`2G-1B`, `6G-1B`) xả xong gần trong 60 giây `DRAIN`; 2 và 3 broker cần ~83–93 giây, nên một phần đuôi thông báo đến sau khi k6 ngừng nghe (mục 7).

### 3.4 Độ trễ HTTP (`POST /orders`, `POST /cart/items`)

p95 `POST /orders`:

| Bậc | Đơn/giây | `2G-1B` | `4G-2B` | `6G-1B` | `6G-2B` | `6G-3B` |
|---|---|---|---|---|---|---|
| 0 | 5 | 19,9 ms (15,6 ms–21,0 ms) | 17,1 ms (15,6 ms–18,1 ms) | 15,8 ms (15,7 ms–15,9 ms) | 18,2 ms (17,1 ms–21,3 ms) | 18,5 ms (18,1 ms–18,9 ms) |
| 1 | 10 | 14,5 ms (14,4 ms–14,9 ms) | 15,9 ms (13,7 ms–17,2 ms) | 13,6 ms (12,9 ms–14,5 ms) | 16,6 ms (15,8 ms–18,7 ms) | 16,9 ms (16,7 ms–17,9 ms) |
| 2 | 20 | 13,9 ms (13,0 ms–14,1 ms) | 14,9 ms (13,5 ms–20,1 ms) | 13,1 ms (13,1 ms–15,6 ms) | 14,5 ms (14,5 ms–16,0 ms) | 18,6 ms (18,1 ms–19,7 ms) |
| 3 | 40 | 16,5 ms (15,9 ms–17,6 ms) | 23,5 ms (16,4 ms–35,6 ms) | 15,9 ms (15,3 ms–18,6 ms) | 18,8 ms (16,1 ms–19,4 ms) | 25,1 ms (23,8 ms–32,3 ms) |
| 4 | 80 | 29,8 ms (25,5 ms–40,6 ms) | 180,3 ms (45,0 ms–211,2 ms) | 25,8 ms (23,6 ms–37,8 ms) | 33,7 ms (33,3 ms–39,2 ms) | 123,7 ms (56,8 ms–366,6 ms) |
| 5 | 120 | 333,2 ms (200,5 ms–338,9 ms) | 379,1 ms (314,9 ms–401,5 ms) | 203,4 ms (62,7 ms–286,0 ms) | 268,6 ms (188,9 ms–314,5 ms) | 396,9 ms (363,6 ms–432,0 ms) |
| 6 | 160 | 329,2 ms (326,8 ms–337,8 ms) | 366,5 ms (365,1 ms–383,2 ms) | 280,0 ms (270,9 ms–313,0 ms) | 343,2 ms (336,0 ms–366,5 ms) | 390,6 ms (381,7 ms–409,0 ms) |

p95 `POST /cart/items`:

| Bậc | Đơn/giây | `2G-1B` | `4G-2B` | `6G-1B` | `6G-2B` | `6G-3B` |
|---|---|---|---|---|---|---|
| 0 | 5 | 16,7 ms (14,1 ms–22,3 ms) | 15,8 ms (13,0 ms–15,8 ms) | 14,2 ms (13,5 ms–15,7 ms) | 17,2 ms (15,1 ms–18,0 ms) | 17,3 ms (16,7 ms–18,2 ms) |
| 1 | 10 | 12,6 ms (12,1 ms–13,6 ms) | 12,9 ms (12,8 ms–14,9 ms) | 12,0 ms (11,3 ms–12,9 ms) | 15,4 ms (13,4 ms–15,4 ms) | 15,0 ms (14,6 ms–15,0 ms) |
| 2 | 20 | 12,0 ms (11,6 ms–12,5 ms) | 12,9 ms (12,8 ms–20,2 ms) | 11,8 ms (11,5 ms–14,9 ms) | 13,1 ms (12,7 ms–13,7 ms) | 17,6 ms (16,6 ms–17,7 ms) |
| 3 | 40 | 14,7 ms (13,9 ms–15,6 ms) | 20,9 ms (16,1 ms–32,4 ms) | 13,9 ms (13,5 ms–16,3 ms) | 17,1 ms (15,3 ms–17,4 ms) | 23,0 ms (21,4 ms–29,2 ms) |
| 4 | 80 | 27,7 ms (22,7 ms–38,1 ms) | 333,8 ms (45,1 ms–396,7 ms) | 23,3 ms (22,2 ms–35,4 ms) | 31,7 ms (31,3 ms–37,3 ms) | 186,1 ms (55,6 ms–701,3 ms) |
| 5 | 120 | 643,2 ms (409,9 ms–675,3 ms) | 737,4 ms (611,3 ms–798,0 ms) | 379,7 ms (78,8 ms–562,3 ms) | 521,8 ms (343,5 ms–602,4 ms) | 743,4 ms (703,2 ms–864,5 ms) |
| 6 | 160 | 645,4 ms (644,2 ms–666,3 ms) | 709,0 ms (683,5 ms–731,6 ms) | 514,6 ms (513,6 ms–617,6 ms) | 652,2 ms (647,5 ms–693,9 ms) | 748,8 ms (731,7 ms–788,8 ms) |

Độ trễ HTTP thấp (≤ ~40 ms) đến hết bậc 40 ở mọi cấu hình và vẫn thấp hơn nhiều so với độ trễ thông báo ngay cả khi quá tải. Nút thắt vì vậy nằm ở xử lý bất đồng bộ phía sau (broker và consumer), không nằm ở lúc nhận đơn.

### 3.5 Tải đạt được và trần nhận đơn

| Cấu hình | Đơn OK ở 120/s (đơn/giây) | Đơn OK ở 160/s (đơn/giây) | Tổng đơn / 26.100 mục tiêu | `dropped_iterations` |
|---|---|---|---|---|
| `2G-1B` | 115,2 | 144,0 | 24.668 (94,5%) | 1.044 (904–1.045) |
| `4G-2B` | 113,5 | 135,9 | 24.080 (92,3%) | 1.632 (1.343–1.826) |
| `6G-1B` | 118,2 | 151,1 | 25.272 (96,8%) | 440 (391–620) |
| `6G-2B` | 117,0 | 138,4 | 24.449 (93,7%) | 1.263 (1.226–1.274) |
| `6G-3B` | 111,1 | 128,9 | 23.499 (90,0%) | 2.213 (2.087–2.221) |

Đến bậc 80, mọi cấu hình đều đẩy đủ 4.700 đơn mỗi bậc (97,9% mục tiêu, phần thiếu là do đoạn tăng tốc 5 giây đầu bậc). Từ bậc 120, k6 hết VU: trần nhận đơn là ~151 (`6G-1B`), ~144 (`2G-1B`), ~138 (`6G-2B`), ~136 (`4G-2B`), ~129 (`6G-3B`) đơn/giây, và `dropped_iterations` tăng theo số broker.

---

## 4. Tài nguyên

### 4.1 RAM

| Cấu hình | RAM `total` (MB) | `available` thấp nhất (MB) | Swap tối đa (MB) | Tổng đỉnh RAM container (MiB, cận trên) |
|---|---|---|---|---|
| `2G-1B` | 1.594 | 381 (368–416) | 819 (803–821) | 967 |
| `4G-2B` | 3.350 | 1047 (1041–1093) | 78 (42–90) | 2.056 |
| `6G-1B` | 5.360 | 3479 (3457–3517) | 0 (0–0) | 1.277 |
| `6G-2B` | 5.360 | 2958 (2895–2965) | 0 (0–0) | 1.945 |
| `6G-3B` | 5.360 | 2453 (2427–2486) | 0 (0–0) | 2.701 |

- **`2G-1B`** là cấu hình duy nhất dùng swap đáng kể (tối đa 819 MB, ~40% dung lượng swap) và có `available` thấp nhất rất thấp (381 MB, chỉ cao hơn ngưỡng cảnh báo 300 MB khoảng 80 MB); vẫn không OOM.
- **`4G-2B`** dùng swap rất ít (≤ 90 MB), `available` thấp nhất 1047 MB.
- **Ba cấu hình `6G`** không dùng swap; mỗi broker thêm làm `available` giảm khoảng 0,5 GB (3479 → 2958 → 2453 MB).
- So với bản gốc (`available` thấp nhất 1364 MB ở T2): `2G-1B` thấp hơn 72%, `4G-2B` thấp hơn 23%, `6G-1B` cao hơn 155%.

### 4.2 CPU VM (trung bình theo bậc, %)

Tính từ `vmstat.txt` bằng 100 − `id` (mẫu 5 giây).

| Bậc | Đơn/giây | `2G-1B` | `4G-2B` | `6G-1B` | `6G-2B` | `6G-3B` |
|---|---|---|---|---|---|---|
| 0 | 5 | 19,5 | 24,0 | 18,0 | 22,8 | 28,8 |
| 1 | 10 | 21,0 | 25,9 | 19,3 | 26,2 | 30,7 |
| 2 | 20 | 29,8 | 35,8 | 28,8 | 34,2 | 43,8 |
| 3 | 40 | 44,2 | 49,9 | 41,1 | 51,2 | 58,1 |
| 4 | 80 | 66,2 | 76,4 | 65,9 | 74,1 | 81,5 |
| 5 | 120 | 81,5 | 86,5 | 81,1 | 87,7 | 91,2 |
| 6 | 160 | 88,6 | 92,3 | 89,6 | 92,5 | 94,6 |
| Mẫu cao nhất (bậc 0–6) | | 98 | 99 | 95 | 99 | 100 |

CPU VM tăng theo số broker ở cùng tải (ví dụ ở 80 đơn/giây: 65,9% với `6G-1B`, 74,1% với `6G-2B`, 81,5% với `6G-3B`) và gần như **không phụ thuộc RAM** khi số broker như nhau (`2G-1B` 66,2% và `6G-1B` 65,9%; `4G-2B` 76,4% và `6G-2B` 74,1%). Mọi cấu hình đều chạm 98–100% ở mẫu cao nhất trừ `6G-1B` (95%).

### 4.3 CPU broker và tốc độ xử lý của consumer

"Builder xử lý" là tốc độ ghi vào topic `notification` (bằng tốc độ consumer `order.created` xử lý xong); đơn đến ở bậc 80, 120, 160 là ~78, ~115, ~144 đơn/giây.

| Cấu hình | Tổng CPU broker, TB bậc 3–6 (% core) | `backend-1` ở 160/s | `postgres` ở 160/s | Builder xử lý ở 80/s (msg/s) | Ở 120/s | Ở 160/s | Khi rảnh (drain) |
|---|---|---|---|---|---|---|---|
| `2G-1B` | 32 | 93 | 75 | 81 | 69 | 49 | 121 |
| `4G-2B` | 59 | 88 | 74 | 73 | 54 | 21 | 114 |
| `6G-1B` | 32 | 93 | 77 | 81 | 78 | 44 | 118 |
| `6G-2B` | 60 | 93 | 78 | 80 | 53 | 27 | 114 |
| `6G-3B` | 90 | 86 | 73 | 69 | 42 | 17 | 111 |

- **Tổng CPU broker** ~32% core với 1 broker, ~60% với 2 broker, ~90% với 3 broker: mỗi broker thêm tốn ~28–30% core (trung bình bậc 3–6).
- **`backend-1` và `postgres`** có CPU gần như nhau ở mọi cấu hình (~86–93% và ~73–78% ở 160 đơn/giây): hai thành phần này không phải biến số giữa các cấu hình, mà cùng bão hòa khi quá tải.
- **Khi VM rảnh (pha drain)**, `builder` xử lý 111–121 msg/s ở mọi cấu hình (gần như không đổi). Khi quá tải, tốc độ này rớt còn 49 / 21 / 44 / 27 / 17 msg/s ở 160 đơn/giây. Năng lực của consumer không đổi; thứ thay đổi là phần CPU nó giành được.

---

## 5. Đúng đắn của dữ liệu

| Cấu hình | Lỗi 409 / 5xx | Trùng | Mất (đối chiếu `processed_events` = số đơn) | Chưa nhận thông báo (cửa sổ nghe) |
|---|---|---|---|---|
| `2G-1B` | 0 / 0 | 0 | 3/3 lượt xác nhận (khớp đủ) | 1.141 / 526 / 354 |
| `4G-2B` | 0 / 0 | 0 | **chưa xác nhận** (không có `db-totals`; lag cuối còn 494–2.157) | 5.023 / 3.829 / 3.343 |
| `6G-1B` | 0 / 0 | 0 | 3/3 lượt xác nhận (khớp đủ) | 1.041 / 1.012 / 282 |
| `6G-2B` | 0 / 0 | 0 | 3/3 lượt xác nhận (khớp đủ) | 3.505 / 3.695 / 3.644 |
| `6G-3B` | 0 / 0 | 0 | 2/3 lượt xác nhận; **L3 thiếu 164 lúc ghi, chưa xác nhận** | 4.876 / 4.803 / 4.936 |

- **Lỗi và trùng:** 0 lỗi 409/5xx, 0 thông báo trùng, DLT không có message, 100% phản hồi HTTP ở Nginx là 201, ở cả 15 lượt.
- **Mất:** xác nhận bằng `processed_events` (builder và sender) bằng đúng số đơn: `2G-1B` 3/3 lượt, `6G-1B` 3/3, `6G-2B` 3/3, `6G-3B` 2/3 (lượt L3 thiếu 164 sự kiện lúc ghi, nhiều khả năng chưa xả xong). **`4G-2B` chưa xác nhận được** vì gói số liệu không có `db-totals.txt` và lag cuối còn 494–2.157 message; số đã xử lý vẫn tăng và DLT không tăng nên nhiều khả năng chỉ chưa xả xong, nhưng không có số sau khi xả để chốt.
- **"Chưa nhận thông báo"** là các đơn có id lớn nhất (phần đuôi), chưa tới khi k6 ngừng nghe sau 483 giây; không phải bằng chứng mất (mục 6.6).

---

## 6. Giải thích vì sao có sự khác biệt

### 6.1 Cơ chế chung: hệ thống là một hàng đợi dùng chung CPU

Chuỗi xử lý: `POST /orders` ghi DB và đẩy `order.created`; consumer `builder` đọc và đẩy `notification`; consumer `sender` gửi qua WebSocket. Mọi thứ chạy trên 1 VM 4 vCPU. Khi đơn đến nhanh hơn tốc độ `builder` xử lý, hàng đợi (lag) dài ra và độ trễ thông báo bằng khoảng lag chia tốc độ xả. Số đo khớp mô hình này: trễ lớn nhất cả bài sát thời gian xả ước tính ở cả 5 cấu hình (mục 3.3). HTTP vẫn nhanh vì phần nghẽn ở phía sau.

### 6.2 Vì sao 1 broker ổn định ở 80 đơn/giây (`2G-1B`, `6G-1B`)

- Ở bậc 80, `builder` xử lý ~81 msg/s so với ~78 đơn/giây đến, nên theo kịp; lag lớn nhất trung vị chỉ 247 (`2G-1B`) và 307 (`6G-1B`) message.
- CPU VM trung bình ~66%, còn dư để consumer giành được CPU.
- Từ bậc 120, CPU VM ~81% và 89–90% ở bậc 160; `backend-1` ~93% và `postgres` ~75–77% của một core; `builder` rớt xuống 69–78 msg/s (bậc 120) rồi 44–49 msg/s (bậc 160). Đây là điểm gãy, giống bản gốc.

### 6.3 Vì sao 2 và 3 broker mất một bậc

Bằng chứng cho thấy broker thêm lấy CPU của VM dùng chung:

- Tổng CPU broker ~32% → ~60% → ~90% core (1 → 2 → 3 broker).
- CPU VM ở 40 đơn/giây là ~41–44% (1 broker), ~50–51% (2 broker), 58% (3 broker); ở 80 đơn/giây là ~66% → ~74–76% → 81,5%.
- Hậu quả: ở 80 đơn/giây `builder` chỉ xử lý 80 msg/s (`6G-2B`), 73 msg/s (`4G-2B`) và 69 msg/s (`6G-3B`) so với ~78 đơn/giây đến, nên hàng đợi tích tụ (lag lớn nhất trung vị 307 / 714 / 720 so với 247–307 của 1 broker). Ở 160 đơn/giây, tốc độ này chỉ còn 27 / 21 / 17 msg/s.
- Vì vậy p95 ở 80 đơn/giây vượt 1 giây ở cả ba cấu hình nhiều broker, nên bậc ổn định là 40.

Cơ chế sâu hơn (chi phí sao chép giữa các broker với RF bằng số broker, chờ xác nhận từ bản sao, và ở `6G-3B` còn `min.insync.replicas=2` buộc ít nhất hai bản sao xác nhận) là **suy luận** hợp lý từ số CPU; các gói số liệu không đo riêng chi phí này, và ở `6G-3B` hai biến (số broker và minISR) đổi cùng lúc nên không tách riêng được.

### 6.4 Vì sao RAM không quyết định bậc ổn định

- **1 broker, RAM 2 → 4 → 6 GB:** cùng bậc 80, cùng p95 ở bậc 120 (48,1 giây ở 2 GB và 47,4 giây ở 6 GB), cùng p95 ở 40 đơn/giây (26 và 24 ms), mặc dù `2G-1B` dùng tới 819 MB swap và `available` còn 368–416 MB.
- **2 broker, RAM 4 → 6 GB:** cùng bậc 40 ở cả hai.
- **Swap không phải nguồn trễ:** ở `2G-1B` I/O swap dao động 0,4–3,4 MB/s ở mọi bậc, không tăng theo tải, và `wa` trung bình dưới 1%. Trang nguội bị đẩy sang swap một lần rồi ổn định.
- **Ảnh hưởng nhỏ nhưng có thể thấy của RAM:** với 1 broker, trần nhận đơn là ~144 (`2G-1B`, dải 144,0–144,5) và ~151 đơn/giây (`6G-1B`, dải 149,2–151,8), `dropped_iterations` 1.044 so với 440; hai dải không chồng nhau. Với 2 broker, p95 ở 80 đơn/giây là 7,9 giây (`4G-2B`, 2,6–15,1) so với 1,7 giây (`6G-2B`, 1,60–1,81), `dropped_iterations` 1.632 so với 1.263. Hướng của khác biệt là nhiều RAM hơn thì tốt hơn một chút, nhưng gói số liệu không có thí nghiệm riêng để xác định nguyên nhân, và các cặp này còn khác ngày đo và tồn kho (mục 8), nên đây chỉ là quan sát, không phải kết luận nhân quả.

### 6.5 Vì sao độ trễ nền cao hơn khi nhiều broker, ngay cả ở tải nhẹ

Ở 40 đơn/giây, p95 là 24–26 ms (1 broker) so với 33–57 ms (2 broker) và 52 ms (3 broker), trong khi `builder` theo kịp ở mọi cấu hình (~40 msg/s, lag ~100–200). Nghĩa là chênh lệch này không do hàng đợi mà do mỗi bản ghi vào Kafka tốn thêm thời gian khi có nhiều broker hơn. Đây phù hợp với việc cần thêm bản sao xác nhận, nhưng chưa được đo trực tiếp.

### 6.6 Vì sao có "đơn chưa nhận thông báo" mà không phải mất

Cửa sổ nghe của k6 kết thúc ở 483 giây (3 giây khởi động + 420 giây của 7 bậc + `DRAIN` 60 giây). Cấu hình 1 broker xả xong gần trong 60 giây (chưa nhận chỉ 282–1.141 đơn). Cấu hình 2 và 3 broker cần ~83–93 giây nên phần đuôi lớn hơn (3.343–5.023 đơn). Các đơn này luôn là đơn có id lớn nhất, và (ở các lượt có số đối chiếu) số sự kiện đã xử lý cuối cùng bằng đúng số đơn.

### 6.7 Dao động giữa các lượt

Bậc 80 nằm đúng điểm gãy nên p95 dao động mạnh giữa các lượt (`4G-2B`: 2,6–15,1 giây; `6G-3B`: 9,6–17,1 giây; `6G-1B`: 0,14–1,17 giây), giống bản gốc (116–822 ms). Với dao động này chỉ kết luận được các khác biệt lớn, dứt khoát. Số liệu không đủ để quy dao động cho nguyên nhân cụ thể.

---

## 7. Kết luận cuối cùng

1. **Kết quả ổn định cuối cùng:** `2G-1B` và `6G-1B` ổn định ở **80 đơn/giây** (bằng bản gốc); `4G-2B`, `6G-2B`, `6G-3B` ổn định ở **40 đơn/giây** (thấp hơn một bậc).
2. **Độ trễ:** ở mức ổn định, p95 thông báo là 24–57 ms (ở 40 đơn/giây) hoặc 0,29–0,67 giây (ở 80 đơn/giây với 1 broker). Ở 80 đơn/giây, độ trễ tăng mạnh theo số broker (0,29 → 1,66 → 10,6 giây ở 6 GB). Ở 120 và 160 đơn/giây, trễ thông báo từ 39,8 đến 97,8 giây ở mọi cấu hình, cao hơn khi nhiều broker hơn.
3. **Nguyên nhân khác biệt:** số broker, không phải RAM. Mỗi broker thêm tiêu tốn ~28–30% core của VM 4 vCPU dùng chung, làm CPU VM bão hòa sớm hơn và consumer `builder` thiếu CPU khi quá tải, khiến hàng đợi và độ trễ tăng. HTTP vẫn nhanh nên nút thắt nằm ở phía broker và consumer.
4. **Vai trò của RAM:** từ 2 GB đến 6 GB không dịch được bậc ổn định (swap tối đa 819 MB ở 2 GB, 0 ở 6 GB; không OOM ở cả 15 lượt). RAM chỉ cho thấy ảnh hưởng nhỏ lên trần nhận đơn và độ trễ ở điểm gãy (mục 6.4), chưa xác định được nguyên nhân.
5. **Đúng đắn:** 0 lỗi 409/5xx, 0 trùng, DLT rỗng ở mọi cấu hình; "không mất" được xác nhận ở `2G-1B`, `6G-1B`, `6G-2B` (3/3 lượt) và `6G-3B` (2/3 lượt); `4G-2B` và lượt `6G-3B` L3 chưa xác nhận được.
6. **Kết luận chung:** với kịch bản T2 trên VM 4 vCPU, cấu hình 1 broker đạt ~80 đơn/giây ổn định kể cả khi chỉ có 2 GB RAM; thêm broker (2 hoặc 3) làm giảm khả năng chịu tải xuống ~40 đơn/giây. Các cụm nhiều broker ở đây chỉ để đo tải, không nói về chịu lỗi.

---

## 8. Hạn chế

- Mỗi ô chỉ 3 lượt, bậc dài 60 giây, mỗi lượt đo 500 giây; chỉ kết luận được khác biệt lớn.
- Bản gốc `4G-1B` không được đo lại; số bản gốc chỉ có dải min–max hoặc một số, không có CPU VM đỉnh, swap tối đa, `dropped_iterations`. Bản gốc không khôi phục DB giữa lượt, còn các đợt này có khôi phục.
- Các cấu hình đo vào ba ngày khác nhau (`4G-2B` 03/12, `6G-*` 04/12, `2G-1B` 05/12) và tồn kho khác nhau (`4G-2B` 100.000, đặt thủ công sau `restore`; `6G-*` 1.000.000 đặt sẵn trong dump; không có file `stock-<nhãn>.txt` trong các gói). Không có đơn lỗi 409 ở mọi lượt nên tồn kho đủ, nhưng các yếu tố này chưa được tách khỏi so sánh giữa nhóm.
- Gói `4GB.zip` thiếu `db-totals.txt`, `post-check.txt`, `host-summary.txt`, `k6-stdout.txt` và `dmesg` không đọc được; các số tương ứng của `4G-2B` lấy từ `e2e-summary.json`, `host.csv`, `db-check.txt`, `lag-final.txt`, nên "không mất" không xác nhận được.
- `6G-2B` là ô bổ sung ngoài kế hoạch gốc; ở `6G-3B` đồng thời đổi cả số broker và `min.insync.replicas` (1 → 2).
- Các broker dùng chung CPU và đĩa của một VM; cụm nhiều broker chỉ để đo tải, không phản ánh cấu hình chịu lỗi.
- Bậc 120 và 160 là cận dưới của độ trễ thực do k6 hết VU.
- Cửa sổ nghe WebSocket đóng sau 483 giây nên 282–5.023 thông báo cuối chưa được ghi nhận dù (ở các lượt có số đối chiếu) đã được xử lý.
- `cpu-vm-by-step.txt` của cả 15 lượt bị ghi nhầm (chỉ có dòng `LOG-END`); CPU VM được tính lại từ `vmstat.txt` (mẫu 5 giây, ranh giới bậc dịch +3 giây theo `START`).
- Phân tích T2 dùng `k6-norm.log` (đã chuẩn hóa định dạng log). Không đo chịu lỗi.

---

## 9. Phụ lục: nguồn và cách tính

| Số liệu | File nguồn (từng thư mục lượt) |
|---|---|
| p95/p99/max trễ thông báo, đơn chưa nhận, trùng | `analyze.txt` |
| p95 `POST /orders`, `POST /cart/items`, đơn OK, `dropped_iterations` | `k6-stdout.txt` (`2G-1B`, `6G-*`) hoặc `e2e-summary.json` (`4G-2B`) |
| `available`, swap, CPU/RAM container, lag consumer, tốc độ `builder` | `summary.txt`, `free.csv`, `stats.csv` |
| CPU VM | `vmstat.txt` (100 − `id`; bậc k = [`START`+3+60k, `START`+3+60(k+1)) giây) |
| Mất/trùng | `db-totals.txt`, `db-check.txt`, `lag-final.txt`, `dlt.txt`, `log-check.txt`, `cluster/*.txt` |
| CPU/RAM máy chính | `host-summary.txt` / `host.csv` |

Trung vị lấy theo giá trị giữa của 3 lượt; "min–max" là giá trị nhỏ nhất và lớn nhất. "Thời gian xả ước tính" = lag `builder` đầu pha drain / tốc độ `builder` xử lý ở pha drain (trung vị 3 lượt).
