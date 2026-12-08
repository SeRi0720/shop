# Kết quả đo tải T2 — cấu hình `2G-1B`

VM **2 GB RAM**, **1 broker Kafka** (KRaft), 4 vCPU, 2 backend NestJS sau Nginx (WAF `Off`), Postgres, Redis. Đo ngày 05/12/2026, 3 lượt (`2G-1B_T2_L1` đến `L3`), kịch bản `k6/e2e-ramp.js` với tham số mặc định. Mốc so sánh: bản gốc `4G-1B` (số lấy từ `ke-hoach-test-tai-extra.md`, mục 6, 8, 9).

---

## 1. Tóm tắt

- **Khả năng tải không giảm so với bản gốc.** Cả 3 lượt đều giữ được **80 đơn/giây** (bậc 4) với p95 trễ thông báo dưới 1 giây; bản gốc cũng ~80 đơn/giây. Ở 80 đơn/giây, p95 trễ thông báo là 217–991 ms (trung vị 674 ms), chồng lấp với dải bản gốc 116–822 ms. Lượt 1 (991 ms) sát ngưỡng 1 giây.
- **Từ 120 đơn/giây trở lên, hệ thống quá tải theo đúng kiểu của bản gốc:** trễ thông báo tăng liên tục đến 46–68 giây, nhưng **không lỗi, không mất, không trùng** (0 lỗi 409/5xx, 0 mất/trùng, DLT không có message, lag cuối bằng 0).
- **Khác biệt duy nhất vượt dải min–max là RAM:** `total` 1594 MB (−52,4% so với 3350 MB), `available` thấp nhất 368–416 MB (trung vị 381 MB, **−72,1%** so với 1364 MB), swap lên 803–821 MB. Dù vậy **không OOM, không container nào restart**, `available` không chạm ngưỡng cảnh báo 300 MB.
- **Nguyên nhân giới hạn tải là CPU VM (4 vCPU) và tốc độ consumer `builder`**, không phải RAM và không phải Kafka (mục 6).

---

## 2. Phạm vi và điều kiện đo

| Mục | Giá trị |
|---|---|
| Cấu hình | `2G-1B`: RAM VM 2 GB (`total` đo được **1594 MB**), 1 broker Kafka, RF=1, `min.insync.replicas=1` |
| Topic | `order.created` và `notification` 3 partition; 2 topic DLT 1 partition (`kafka-cluster.sh 1` báo "ĐẠT: RF=1" cả 3 lượt) |
| Kịch bản | T2: `POST /cart/items` rồi `POST /orders` (COD), bậc `5, 10, 20, 40, 80, 120, 160` đơn/giây, mỗi bậc 60 giây, 98 VU đặt đơn + 1 VU nghe WebSocket admin, `DRAIN=60` giây |
| Cấu hình ứng dụng (`config.txt`) | WAF `Off`, `LOGIN_RATE=1000r/m`, `DATABASE_POOL_MAX=5`, `CACHE_ENABLED=true`; consumer Kafka chỉ bật ở `backend-1` |
| Giới hạn container | broker: heap 512 MB, `mem_limit` 1 GiB; backend: 512 MB mỗi cái; Postgres 512 MB; Redis 128 MB; web 384 MB |
| Thời điểm bắt đầu (giờ VN) | L1 13:15:49; L2 13:31:01; L3 13:46:19 |
| Không chạy | T1 (kế hoạch chỉ đo T2 cho `2G-1B`) |

**Định nghĩa dùng trong báo cáo**

- **Trễ thông báo** = lúc nhận `notification:new` qua WebSocket trừ lúc nhận phản hồi `POST /orders` (đồng hồ k6).
- **Bậc bền vững** = bậc cao nhất có p95 trễ thông báo < 1 giây.
- Bậc 120 và 160 có `dropped_iterations` (k6 hết VU) nên các số ở hai bậc này là **cận dưới** của độ trễ thực.

---

## 3. Kiểm tra tính hợp lệ của từng lượt

| Điều kiện | Ngưỡng / yêu cầu | L1 | L2 | L3 |
|---|---|---|---|---|
| `kafka-cluster.sh 1` | "ĐẠT" | ĐẠT | ĐẠT | ĐẠT |
| `config.txt` (WAF `Off`, `LOGIN_RATE` nới, pool 5, consumer đúng) | đúng | đúng | đúng | đúng |
| CPU máy chính lớn nhất | ≤ ~80% | 53% | 51% | 54% |
| RAM trống thấp nhất của máy chính | ≥ ~2 GB | 9292 MB | 8970 MB | 8958 MB |
| `OOMKilled` / `RestartCount` (6 container) | false / 0 | false / 0 | false / 0 | false / 0 |
| `dmesg` có dòng OOM | không | không | không | không |
| `ALERT` (`available` < 300 MB) trong `events.txt` | không | không | không | không |
| Số `processed_events` có sẵn trước khi đo | giống nhau giữa các lượt (DB khôi phục từ dump) | 5.829 | 5.829 | 5.829 |

Ghi chú: `after.txt` của L1 không đọc được `dmesg`; `post-check.txt` của L1 vẫn ghi "không có dòng OOM". Cả 3 lượt **hợp lệ**, không cần đo lại.

---

## 4. Kết quả khả năng tải

### 4.1 Bảng tổng hợp (mẫu mục 6 của kế hoạch)

Ô `2G-1B` là **trung vị 3 lượt (min–max)**.

| Thông số | Gốc `4G-1B` | `2G-1B` | Chênh lệch / nhận xét |
|---|---|---|---|
| `total` RAM đo được (MB) | 3350 | **1594** (1594–1594) | −52,4% |
| T1: msg/s, MB/s | 386.922 (377.501–392.619); 96 | n/a (không chạy) | — |
| T2: đơn/giây bền vững tối đa | ~80 | **80** (80–80) | 0%; 3/3 lượt cùng bậc |
| T2: p95 thông báo ở 20 đơn/giây | ≤ 40 đơn/giây: 20–30 ms | 23 ms (22–23) | trong dải bản gốc |
| T2: p95 thông báo ở 40 đơn/giây | ≤ 40 đơn/giây: 20–30 ms | 26 ms (25–27) | trong dải bản gốc |
| T2: p95 thông báo ở 80 đơn/giây | 116–822 ms | **674 ms** (217–991) | dải chồng lấp; L1 (991 ms) vượt mép trên 822 ms; không kết luận khác biệt |
| T2: p95 thông báo ở 120 đơn/giây (cận dưới) | 18,7–80 giây | 48,1 giây (46,2–61,6) | trong dải bản gốc |
| T2: p95 thông báo ở 160 đơn/giây (cận dưới) | 51–77 giây | 63,7 giây (62,0–67,7) | trong dải bản gốc |
| T2: p95 `POST /orders` ở ≤ 40 đơn/giây | 12–36 ms | 13,0–21,0 ms (mọi lượt, mọi bậc ≤ 40) | trong dải bản gốc |
| T2: p95 `POST /orders` ở bậc bền vững cao nhất (80) | 24–58 ms | 29,8 ms (25,5–40,6) | trong dải bản gốc |
| T2: p95 `POST /orders` ở 120 đơn/giây (cận dưới) | 44–353 ms | 333,2 ms (200,5–338,9) | trong dải bản gốc |
| T2: p95 `POST /orders` ở 160 đơn/giây (cận dưới) | 256–406 ms | 329,2 ms (326,8–337,8) | trong dải bản gốc |
| `dropped_iterations` | không có số | 1.044 (904–1.045) | — |
| Lỗi 409, 5xx / mất / trùng | 0 / 0 / 0 | **0 / 0 / 0** (3/3 lượt) | giống |
| CPU VM đỉnh (%) (mẫu cao nhất, bậc 0–6) | kế hoạch không có số | 98 (98–99) | không so được |
| `available` thấp nhất (MB) | 1364 (T2) | **381** (368–416) | **−72,1%** |
| Swap tối đa (MB) | kế hoạch không có số | 819 (803–821) | không so được |
| `OOMKilled` / `RestartCount` | false / 0 | false / 0 | giống |

### 4.2 Trễ thông báo (p95) theo bậc

| Bậc | Đơn/giây | Lượt 1 | Lượt 2 | Lượt 3 | Trung vị | Min–max |
|---|---|---|---|---|---|---|
| 0 | 5 | 30 ms | 27 ms | 33 ms | **30 ms** | 27 ms–33 ms |
| 1 | 10 | 23 ms | 24 ms | 23 ms | **23 ms** | 23 ms–24 ms |
| 2 | 20 | 22 ms | 23 ms | 23 ms | **23 ms** | 22 ms–23 ms |
| 3 | 40 | 27 ms | 26 ms | 25 ms | **26 ms** | 25 ms–27 ms |
| 4 | 80 | 991 ms | 674 ms | 217 ms | **674 ms** | 217 ms–991 ms |
| 5 | 120 | 61,6 s | 48,1 s | 46,2 s | **48,1 s** | 46,2 s–61,6 s |
| 6 | 160 | 67,7 s | 63,7 s | 62,0 s | **63,7 s** | 62,0 s–67,7 s |

Chi tiết tại bậc 80 đơn/giây, nơi hệ thống nằm đúng ở ngưỡng:

| Chỉ số (bậc 4, 80 đơn/giây) | Lượt 1 | Lượt 2 | Lượt 3 |
|---|---|---|---|
| p50 trễ thông báo | 25 ms | 22 ms | 21 ms |
| p95 | 991 ms | 674 ms | 217 ms |
| p99 | 1,4 s | 907 ms | 349 ms |
| max | 1,8 s | 1,2 s | 488 ms |

Từ bậc 120 (bậc 5) trễ tăng liên tục theo thời gian trong bậc (ví dụ L1: cửa sổ 10 giây đầu bậc 5 có p95 ~6,6 s, cuối bậc 5 ~62 s) rồi đứng ở 62–68 giây trong bậc 160. Đây là biểu hiện của hàng đợi đầy, không phải thông báo bị rơi.

### 4.3 Độ trễ `POST /orders` và `POST /cart/items`

| Bậc | Đơn/giây | p95 `POST /orders` L1 | L2 | L3 | Trung vị | p95 `POST /cart/items` (trung vị) |
|---|---|---|---|---|---|---|
| 0 | 5 | 21,0 ms | 15,6 ms | 19,9 ms | **19,9 ms** | 16,7 ms |
| 1 | 10 | 14,4 ms | 14,5 ms | 14,9 ms | **14,5 ms** | 12,6 ms |
| 2 | 20 | 13,0 ms | 14,1 ms | 13,9 ms | **13,9 ms** | 12,0 ms |
| 3 | 40 | 17,6 ms | 16,5 ms | 15,9 ms | **16,5 ms** | 14,7 ms |
| 4 | 80 | 40,6 ms | 29,8 ms | 25,5 ms | **29,8 ms** | 27,7 ms |
| 5 | 120 | 338,9 ms | 333,2 ms | 200,5 ms | **333,2 ms** | 643,2 ms |
| 6 | 160 | 337,8 ms | 326,8 ms | 329,2 ms | **329,2 ms** | 645,4 ms |

Độ trễ HTTP vẫn thấp (≤ 40,6 ms) đến hết bậc 80. Từ bậc 120, p95 `POST /orders` nhảy lên ~200–340 ms và p95 `POST /cart/items` lên ~410–675 ms (L3 thấp hơn L1, L2 ở bậc 120). Lưu ý: HTTP vẫn phản hồi nhanh hơn nhiều so với độ trễ thông báo, tức nút thắt nằm ở xử lý bất đồng bộ phía sau chứ không phải lúc nhận đơn.

### 4.4 Tải thực tế đạt được

| Bậc | Đơn/giây mục tiêu | Đơn mục tiêu | Đơn OK L1 / L2 / L3 | Đơn/giây đạt được (trung vị) | Đạt/mục tiêu (trung vị) |
|---|---|---|---|---|---|
| 0 | 5 | 300 | 299 / 299 / 299 | 5,0 | 99,7% |
| 1 | 10 | 600 | 588 / 588 / 588 | 9,8 | 98,0% |
| 2 | 20 | 1.200 | 1.175 / 1.175 / 1.175 | 19,6 | 97,9% |
| 3 | 40 | 2.400 | 2.350 / 2.350 / 2.350 | 39,2 | 97,9% |
| 4 | 80 | 4.800 | 4.700 / 4.700 / 4.700 | 78,3 | 97,9% |
| 5 | 120 | 7.200 | 6.885 / 6.913 / 7.055 | 115,2 | 96,0% |
| 6 | 160 | 9.600 | 8.671 / 8.642 / 8.641 | 144,0 | 90,0% |
| **Tổng** | | 26.100 | 24.668 / 24.667 / 24.808 | | 94,5% |

Tổng đơn đạt ~94,5% mục tiêu. Đến bậc 80, k6 đẩy đủ ~98% tải mục tiêu (thiếu ~2% do bậc có đoạn tăng tốc 5 giây). Ở bậc 120 và 160 k6 hết VU (`dropped_iterations` 904–1.045) và chỉ đạt khoảng 115 và 144 đơn/giây: **trần nhận đơn của hệ thống xấp xỉ 144 đơn/giây** (ba lượt cho 144,0–144,5).

### 4.5 Tính đúng đắn của dữ liệu

| Chỉ tiêu | L1 | L2 | L3 |
|---|---|---|---|
| `orders_ok` của k6 | 24.668 | 24.667 | 24.808 |
| Tổng đơn `k6-t2-%` trong DB (`db-totals.txt`) | 24.668 | 24.667 | 24.808 |
| `LOG-END-OFFSET` `order.created` / `notification` | 24.668 / 24.668 | 24.667 / 24.667 | 24.808 / 24.808 |
| `processed_events` tổng của builder = sender | 30.497 | 30.496 | 30.637 |
| ... trừ 5.829 sự kiện có sẵn | 24.668 | 24.667 | 24.808 |
| Offset DLT (`order.created.dlt`, `notification.dlt`) trước → sau | 0 → 0 | 0 → 0 | 0 → 0 |
| Lag cuối bài đo (builder, sender) | 0, 0 | 0, 0 | 0, 0 |
| Dòng log `bỏ qua trùng` / `thử lại` / `dlt` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| Lỗi 409 / 5xx / khác / giỏ hàng thất bại | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |
| Trạng thái HTTP ở Nginx (`web.log`) | 100% là 201 | 100% là 201 | 100% là 201 |
| Thông báo trùng; độ trễ âm | 0; 0 | 0; 0 | 0; 0 |
| WebSocket admin: số lần mở; đứt giữa chừng | 1; không | 1; không | 1; không |
| Đơn **chưa nhận thông báo** trong cửa sổ nghe | 1.141 | 526 | 354 |

Mọi đối chiếu đều khớp: số đơn trong DB, số message ghi vào hai topic, và số sự kiện hai consumer đã xử lý đều bằng `orders_ok`. Các đơn "chưa nhận" không phải mất (xem 6.3).

---

## 5. Tài nguyên

### 5.1 RAM VM theo bậc

| Bậc | Đơn/giây | `available` thấp nhất L1 / L2 / L3 (MB) | Trung vị | Swap lớn nhất L1 / L2 / L3 (MB) | Trung vị |
|---|---|---|---|---|---|
| 0 | 5 | 564 / 556 / 494 | 556 | 646 / 602 / 682 | 646 |
| 1 | 10 | 475 / 485 / 536 | 485 | 657 / 658 / 683 | 658 |
| 2 | 20 | 435 / 422 / 471 | 435 | 659 / 667 / 696 | 667 |
| 3 | 40 | 429 / 423 / 469 | 429 | 699 / 728 / 719 | 719 |
| 4 | 80 | 401 / 408 / 416 | 408 | 729 / 755 / 735 | 735 |
| 5 | 120 | 437 / 368 / 416 | 416 | 781 / 807 / 778 | 781 |
| 6 | 160 | 381 / 415 / 453 | 415 | 803 / 819 / 816 | 816 |
| drain | 0 (hết tải) | 464 / 443 / 494 | 464 | 802 / 819 / 821 | 819 |

Trước khi chạy tải (`config.txt`, sau khi dựng đủ 6 container): `used` 1034–1063 MB, `available` 530–560 MB, swap đã dùng 421–465 MB. Trong tải, `available` giảm thêm còn 368–416 MB và swap tăng thêm khoảng 350–380 MB, đến 803–821 MB (~40% dung lượng swap 2.047 MB). Sau tải (`after.txt`), `available` về ~531–551 MB còn swap giữ nguyên ~800 MB (trang bị đẩy sang swap không được nạp lại).

RAM đỉnh của từng container (`stats.csv`, lớn nhất trong 3 lượt):

| Container | Đỉnh RAM (MiB) | Giới hạn |
|---|---|---|
| `kafka` | 414 | 1 GiB (heap 512 MB) |
| `backend-1` | 215 | 512 MiB |
| `backend-2` | 206 | 512 MiB |
| `postgres` | 98 | 512 MiB |
| `redis` | 21 | 128 MiB |
| `web` | 13 | 384 MiB |

Tổng các đỉnh ≈ 0,97 GB (cận trên, vì các đỉnh không cùng thời điểm), nhỏ hơn 1594 MB của VM.

### 5.2 CPU VM theo bậc

Tính từ `vmstat.txt` bằng 100 − `id` (mẫu 5 giây, xem phụ lục).

| Bậc | Đơn/giây | CPU VM trung bình L1 / L2 / L3 (%) | Trung vị | Mẫu cao nhất L1 / L2 / L3 (%) |
|---|---|---|---|---|
| 0 | 5 | 19,5 / 18,9 / 20,8 | 19,5 | 34 / 32 / 48 |
| 1 | 10 | 21,0 / 21,8 / 20,5 | 21,0 | 32 / 36 / 43 |
| 2 | 20 | 28,2 / 29,9 / 29,8 | 29,8 | 37 / 38 / 43 |
| 3 | 40 | 44,2 / 44,8 / 43,0 | 44,2 | 67 / 64 / 59 |
| 4 | 80 | 66,7 / 66,2 / 65,2 | 66,2 | 88 / 92 / 79 |
| 5 | 120 | 81,5 / 81,3 / 82,0 | 81,5 | 99 / 98 / 98 |
| 6 | 160 | 89,5 / 88,6 / 88,5 | 88,6 | 97 / 98 / 98 |

Run queue trung bình ở bậc 120 và 160 vào khoảng 8–10 tiến trình trên 4 vCPU; `wa` (chờ I/O) trung bình dưới 1% ở mọi bậc.

### 5.3 CPU theo container (trung bình theo bậc, trung vị 3 lượt; 100% = 1 core)

| Bậc | Đơn/giây | `backend-1` | `backend-2` | `kafka` | `postgres` | `redis` | `web` |
|---|---|---|---|---|---|---|---|
| 0 | 5 | 9 | 6 | 13 | 5 | 0 | 1 |
| 1 | 10 | 12 | 9 | 34 | 8 | 0 | 2 |
| 2 | 20 | 23 | 15 | 16 | 14 | 1 | 3 |
| 3 | 40 | 42 | 27 | 35 | 24 | 1 | 6 |
| 4 | 80 | 71 | 51 | 35 | 47 | 1 | 12 |
| 5 | 120 | 86 | 72 | 31 | 65 | 1 | 16 |
| 6 | 160 | 93 | 84 | 28 | 75 | 1 | 18 |
| drain | 0 | 30 | 3 | 26 | 10 | 1 | 2 |

Nginx chia đơn tương đối đều giữa hai backend (ví dụ L1: 12.633 và 12.032 đơn; L2: 14.121 và 10.541; L3: 10.516 và 14.292). Riêng `backend-1` còn chạy hai consumer Kafka.

### 5.4 Consumer Kafka: tốc độ xử lý và lag

"Builder xử lý" là tốc độ ghi vào topic `notification` (`summary.txt`), bằng tốc độ consumer `order.created` đã xử lý xong.

| Bậc | Đơn đến (đơn/giây, trung vị) | Builder xử lý (msg/s) L1 / L2 / L3 | Lag builder lớn nhất L1 / L2 / L3 | Lag sender lớn nhất L1 / L2 / L3 |
|---|---|---|---|---|
| 0 | 5,0 | 5 / 5 / 5 | 15 / 19 / 22 | 25 / 18 / 21 |
| 1 | 9,8 | 10 / 10 / 10 | 44 / 34 / 39 | 42 / 32 / 39 |
| 2 | 19,6 | 20 / 20 / 20 | 70 / 70 / 66 | 67 / 67 / 64 |
| 3 | 39,2 | 39 / 40 / 40 | 169 / 192 / 172 | 163 / 185 / 168 |
| 4 | 78,3 | 79 / 81 / 81 | 366 / 133 / 247 | 326 / 110 / 231 |
| 5 | 115,2 | 69 / 69 / 75 | 2.484 / 2.548 / 2.053 | 53 / 67 / 48 |
| 6 | 144,0 | 40 / 49 / 50 | 8.326 / 8.030 / 7.356 | 40 / 50 / 65 |
| drain | 0 | 132 / 121 / 97 | 7.295 / 6.505 / 7.285 | 316 / 428 / 447 |

### 5.5 Kết nối Postgres

| Bậc | Kết nối Postgres trung bình L1 / L2 / L3 | `wait_Lock` L1 / L2 / L3 | `idle_in_tx` L1 / L2 / L3 |
|---|---|---|---|
| 0 (5/s) | 2,2 / 2,0 / 2,0 | 0,0 / 0,0 / 0,0 | 0,0 / 0,0 / 0,0 |
| 1 (10/s) | 2,3 / 2,2 / 2,4 | 0,0 / 0,0 / 0,0 | 0,0 / 0,0 / 0,1 |
| 2 (20/s) | 2,2 / 3,4 / 3,1 | 0,0 / 0,0 / 0,0 | 0,0 / 0,0 / 0,0 |
| 3 (40/s) | 5,4 / 5,2 / 4,6 | 0,0 / 0,0 / 0,0 | 0,4 / 0,6 / 0,2 |
| 4 (80/s) | 8,5 / 8,2 / 8,2 | 0,0 / 0,0 / 0,0 | 1,9 / 1,1 / 1,4 |
| 5 (120/s) | 10,0 / 10,0 / 9,9 | 0,5 / 0,3 / 0,4 | 2,9 / 2,5 / 3,2 |
| 6 (160/s) | 10,0 / 10,0 / 10,0 | 0,7 / 0,5 / 0,4 | 4,5 / 3,4 / 4,0 |

---

## 6. Giải thích nguyên nhân

### 6.1 Vì sao ngưỡng dừng ở ~80 đơn/giây

Bằng chứng cho thấy **CPU là nút thắt**:

- CPU VM (4 vCPU) trung bình 66% ở bậc 80, 81,5% ở bậc 120, 88,6% ở bậc 160, mẫu cao nhất 98–99% và run queue ~8–10.
- Ở bậc 160, hai tiến trình Node.js `backend-1` và `backend-2` dùng 93% và 84% của một core (mỗi tiến trình chủ yếu chạy trên một luồng), `postgres` 75%, `kafka` 28%, `web` 18%: tổng gần chạm trần VM.
- Cơ chế này **giống bản gốc**: kế hoạch ghi nhận nút thắt của `4G-1B` là CPU VM và tốc độ consumer (~133 thông báo/giây mỗi instance), không phải Kafka. Vì vậy việc giảm RAM xuống 2 GB không làm dịch ngưỡng.

Có thêm một dấu hiệu tương quan ở tầng cơ sở dữ liệu: từ bậc 120, số kết nối Postgres trung bình chạm 10, đúng bằng 2 backend × `DATABASE_POOL_MAX=5`, kèm `idle_in_tx` 2,5–4,5 và `wait_Lock` 0,3–0,7. Cùng lúc, p95 `POST /cart/items` nhảy từ 27,7 ms (bậc 80) lên ~643 ms. Số đo chỉ cho thấy hai hiện tượng xảy ra đồng thời; việc pool chạm trần góp phần vào độ trễ HTTP ở vùng quá tải là suy luận, chưa được kiểm chứng riêng.

### 6.2 Vì sao trễ thông báo tăng lên cả phút khi ≥ 120 đơn/giây

Chuỗi xử lý: `POST /orders` ghi DB và đẩy `order.created`; consumer `builder` đọc, ghi `processed_events` và đẩy `notification`; consumer `sender` gửi qua WebSocket. Số liệu cho thấy **`builder` là chỗ nghẽn**:

- Đến bậc 80, `builder` theo kịp (xử lý 79–81 msg/s so với 78,3 đơn/giây đến) và lag chỉ vài trăm.
- Ở bậc 120, đơn đến ~115/giây nhưng `builder` chỉ xử lý 69–75 msg/s: lag tăng khoảng 40–46 message mỗi giây, đạt 2.053–2.548 ở cuối bậc.
- Ở bậc 160, đơn đến ~144/giây nhưng `builder` chỉ còn 40–50 msg/s: lag tăng ~94–104 mỗi giây, đạt 7.356–8.326.
- `sender` không phải nút thắt: lag lớn nhất chỉ 40–67 ở các bậc quá tải (nó chỉ xử lý những gì `builder` đưa sang).
- Khi hết tải (drain, CPU VM ~30%), `builder` xử lý nhanh trở lại ở 97–132 msg/s và xả hết hàng đợi, lag cuối bằng 0.

`backend-1` chạy cả HTTP lẫn consumer trong cùng một tiến trình Node.js và cùng tranh CPU với phần còn lại của VM, nên khi CPU bão hòa, consumer bị chậm đi so với khi rảnh (40–75 so với ~100–130 msg/s). Độ trễ thông báo lớn nhất (62,9–68,8 giây) cùng bậc độ lớn với thời gian xả hàng đợi: lag cuối 7.356–8.326 chia cho tốc độ xả 97–132 msg/s cho ~56–86 giây.

### 6.3 Vì sao "đơn chưa nhận thông báo" không phải là mất

Cửa sổ nghe của k6 kết thúc ở 483 giây (3 giây khởi động + 420 giây của 7 bậc + `DRAIN` 60 giây). Cuối bậc 160 còn 7,3–8,3 nghìn message trong hàng đợi, xả ở ~100–130 msg/s thì cần ~60–80 giây, dài hơn `DRAIN`, nên phần đuôi (354–1.141 thông báo) đến sau khi k6 đã ngừng nghe. Phép tính cùng bậc độ lớn: ~8.300 message tồn − 60 giây × ~100–130 msg/s ≈ 500–2.300 message còn lại lúc k6 dừng, so với 354–1.141 đơn chưa nhận. Bằng chứng không mất:

- Các đơn "chưa nhận" là những đơn có **id lớn nhất** (L1: 29.311–30.497; L2: 29.949–30.496; L3: 30.280–30.637), tức phần đuôi của bài đo.
- Sau bài đo, lag cuối của cả hai consumer bằng 0, `processed_events` của builder và sender đều bằng số đơn, DLT không tăng, không có dòng `thử lại` hay `bỏ qua trùng`.

### 6.4 RAM 2 GB: tác động thực sự là gì

- **VM ở trạng thái sát giới hạn ngay cả lúc rảnh:** `used` ~1,05 GB, `available` ~540 MB, đã dùng swap ~420–470 MB trước khi bắt đầu.
- **Tải làm tăng áp lực thêm một mức nhỏ:** `available` xuống còn 368–416 MB (chỉ cao hơn ngưỡng cảnh báo 300 MB khoảng 70–120 MB), swap lên ~0,8 GB.
- **Nhưng không thấy suy giảm hiệu năng do RAM:** I/O swap (`si`+`so`) dao động 0,4–3,4 MB/s ở mọi bậc, **không tăng theo tải**; `wa` trung bình dưới 1%. Nghĩa là các trang nguội bị đẩy sang swap một lần rồi ổn định, hệ thống không rơi vào thrashing. Đường cong độ trễ theo bậc của `2G-1B` nằm trong dải của bản gốc, nên không có bằng chứng RAM 2 GB làm giảm khả năng tải trong thang đo này.
- Không OOM, không `OOMKilled`, không restart trong cả 3 lượt (mỗi lượt 500 giây).

### 6.5 Kafka có phải nút thắt không

Không. Một broker ở 2 GB RAM chịu tải ghi tới ~144 đơn/giây (cộng lượng message `notification` tương ứng) với CPU trung bình 28–35% (có vài mẫu đột biến tới ~180% rồi hạ xuống), RAM 334–414 MiB trên giới hạn 1 GiB, không có message vào DLT, không có lỗi producer trong log. Lag tích tụ nằm ở phía consumer (CPU của `backend-1`), không phải ở broker.

### 6.6 Dao động giữa các lượt ở bậc 80

p95 trễ thông báo ở bậc 80 là 991, 674 và 217 ms (lệch 4,6 lần giữa lượt xấu nhất và tốt nhất; bản gốc cũng dao động 116–822 ms, lệch 7 lần). Bậc 80 nằm đúng điểm gãy của đường cong nên chỉ một chút khác biệt về cạnh tranh CPU là đủ làm p95 đổi nhiều. Số liệu hiện có không đủ để quy dao động này cho một nguyên nhân cụ thể, và theo kế hoạch không điều tra thêm.

---

## 7. Kết luận

1. **Khả năng tải:** `2G-1B` giữ được **80 đơn/giây** (3/3 lượt), bằng bản gốc `4G-1B`. Không chỉ số độ trễ hay thông lượng nào lệch khỏi dải min–max của bản gốc theo cách đủ để kết luận khác biệt (riêng p95 thông báo ở bậc 80 của L1, 991 ms, vượt mép trên 822 ms của bản gốc, nhưng hai dải chồng lấp rộng và vẫn dưới 1 giây).
2. **Quá tải:** từ 120 đơn/giây, trễ thông báo vọt lên 46–68 giây do hàng đợi ở consumer `builder`; trần nhận đơn ~144 đơn/giây. Hành vi giống bản gốc.
3. **Đúng đắn:** 0 lỗi 409/5xx, 0 mất, 0 trùng, DLT rỗng, lag cuối 0 ở cả 3 lượt; mọi đối chiếu DB, topic và consumer khớp `orders_ok`.
4. **RAM:** đây là khác biệt duy nhất vượt dải: `total` 1594 MB (−52,4%), `available` thấp nhất 381 MB (−72,1% so với 1364 MB), swap lên ~0,8 GB. Hệ thống **chạy được nhưng biên an toàn mỏng**; không OOM, không restart, không chạm ngưỡng cảnh báo 300 MB trong 3 lượt.
5. **Nguyên nhân:** giới hạn tải do CPU 4 vCPU (backend Node.js và consumer dùng chung `backend-1`) và tốc độ consumer `builder`, không do RAM hay Kafka.
6. **Kết luận chung:** với kịch bản T2, giảm RAM VM từ 4 GB xuống 2 GB (1 broker) **không làm giảm khả năng chịu tải đo được** (~80 đơn/giây bền vững), đổi lại mức dự phòng RAM còn rất ít.

---

## 8. Hạn chế

- Mỗi ô chỉ 3 lượt, bậc dài 60 giây, mỗi lượt đo 500 giây; dải dao động ở bậc 80 rộng (217–991 ms) nên chỉ kết luận được khác biệt lớn, dứt khoát.
- Bản gốc `4G-1B` **không được đo lại**; số bản gốc chỉ có dải min–max hoặc một số (không có trung vị, không có CPU VM đỉnh, swap tối đa, `dropped_iterations`), nên một số chênh lệch % không tính được.
- Bản gốc không khôi phục Postgres giữa các lượt, còn đợt này có khôi phục (bằng chứng: 5.829 sự kiện có sẵn giống nhau mỗi lượt).
- 1 broker, 1 VM: Kafka, Postgres, backend và k6 listener dùng chung CPU và đĩa của một VM; k6 chạy ở máy chính nên có thể ảnh hưởng nhỏ qua mạng ảo (CPU máy chính ≤ 54%).
- Bậc 120 và 160 là cận dưới của độ trễ thực do k6 hết VU (`dropped_iterations`).
- Cửa sổ nghe WebSocket đóng sau 483 giây nên 354–1.141 thông báo cuối chưa được ghi nhận dù đã được xử lý (6.3).
- `db-check.txt` lọc theo mốc `START` nên lệch 1–5 đơn đầu so với `orders_ok`; dùng `db-totals.txt` và `LOG-END-OFFSET` để đối chiếu.
- `cpu-vm-by-step.txt` của cả 3 lượt bị ghi nhầm (chỉ chứa dòng `LOG-END order.created=... notification=...`, không có số CPU); CPU VM trong báo cáo được **tính lại từ `vmstat.txt`** (mẫu 5 giây, ranh giới bậc dịch +3 giây theo `START`).
- Giá trị tồn kho từng lượt (`stock-<nhãn>.txt`) không có trong gói gửi; không có đơn lỗi 409 nên tồn kho đủ.
- Phân tích T2 dùng `k6-norm.log` (đã chuẩn hóa định dạng log).
- Chưa đo T1 cho `2G-1B` (theo kế hoạch) và chưa đo chịu lỗi.

---

## 9. Phụ lục: nguồn số liệu và cách tính

| Số liệu | File nguồn (trong `2GB.zip`, từng thư mục lượt) | Ghi chú |
|---|---|---|
| p95 trễ thông báo, đơn chưa nhận, trùng, WebSocket | `analyze.txt` | Từ `analyze_e2e.py` |
| p95 `POST /orders`, `POST /cart/items`, 409/5xx, `dropped_iterations` | `k6-stdout.txt` | UTF-16; bảng "T2: per step" |
| `available` / swap theo bậc, CPU và RAM container, kết nối Postgres, lag consumer | `summary.txt` | Từ `summarize_t2_monitor.py`, không dịch mốc bậc |
| `available` / swap theo thời gian | `free.csv`, `config.txt`, `after.txt` | Mẫu 5 giây |
| CPU VM, swap I/O, `wa`, run queue | `vmstat.txt` | CPU VM = 100 − `id`; bậc k = [`START` + 3 + 60k, `START` + 3 + 60(k+1)) giây |
| Tốc độ xử lý của consumer | `lag.csv`, `summary.txt` | Dùng cột msg/s của topic `notification` trong `summary.txt` |
| Mất/trùng | `db-check.txt`, `db-totals.txt`, `log-check.txt`, `dlt.txt`, `lag-final.txt`, `cluster/*.txt` | |
| CPU và RAM máy chính | `host-summary.txt`, `host.csv` | `host-summary.txt` là UTF-16 |
| Trạng thái HTTP và phân phối backend | `web.log` | |
| OOM, restart | `after.txt`, `post-check.txt` | |

Trung vị của 3 lượt lấy theo giá trị giữa; "min–max" là giá trị nhỏ nhất và lớn nhất trong 3 lượt. Chênh lệch % = (`2G-1B` − gốc) / gốc, chỉ tính khi bản gốc có số đơn lẻ (`total` RAM, `available` thấp nhất).
