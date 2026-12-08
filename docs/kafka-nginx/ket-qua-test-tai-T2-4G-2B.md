# Kết quả đo tải T2 — cấu hình `4G-2B`

VM **4 GB RAM** (`total` đo được 3350 MB), **2 broker Kafka** (KRaft, RF=2), 4 vCPU, 2 backend NestJS sau Nginx (WAF `Off`), Postgres, Redis. Đo ngày 03/12/2026, 3 lượt (`4G-2B_T2_L1` đến `L3`), kịch bản `k6/e2e-ramp.js` với tham số mặc định. Mốc so sánh: bản gốc `4G-1B` (số lấy từ `ke-hoach-test-tai-extra.md`, mục 6, 8, 9). Cấu hình này chỉ đổi **một biến** so với bản gốc: số broker từ 1 lên 2.

---

## 1. Tóm tắt

- **Khả năng tải giảm một bậc so với bản gốc:** cả 3 lượt chỉ giữ được **40 đơn/giây** (bậc 3) với p95 trễ thông báo dưới 1 giây, trong khi bản gốc `4G-1B` giữ được ~80 đơn/giây. Ở 80 đơn/giây, p95 trễ thông báo là **2,6–15,1 giây** (trung vị 7,9 giây), vượt xa dải 116–822 ms của bản gốc ở cả 3 lượt.
- **Quá tải nặng hơn bản gốc:** ở 120 và 160 đơn/giây, p95 trễ thông báo đạt 75,6–96,2 giây; hai trong ba lượt vượt mép trên của bản gốc ở bậc 120 (80 giây) và cả ba lượt vượt mép trên ở bậc 160 (77 giây).
- **Không lỗi HTTP:** 0 lỗi 409/5xx, 0 thông báo trùng, DLT không có message, không container nào bị `OOMKilled` hay restart.
- **Chưa xác nhận được "0 mất" từ gói số liệu này:** lúc ghi `lag-final`, consumer `builder` vẫn còn tồn 494–2.157 message (ở bản `2G-1B` lag cuối đã bằng 0). Số đã xử lý vẫn tăng giữa các lần ghi nên nhiều khả năng chỉ là chưa xả hết, nhưng thiếu số sau khi xả xong (mục 4.5).
- **RAM không phải nguyên nhân:** `available` thấp nhất 1041–1093 MB, swap tối đa 42–90 MB. Nguyên nhân phù hợp với số đo là **CPU VM bị broker thứ hai và việc sao chép RF=2 lấy bớt**: hai broker cộng lại dùng ~57–65% core ở bậc 40–80, CPU VM trung bình ở bậc 80 là 76,4% (so với 66% ở `2G-1B` cùng tải), và consumer `builder` rớt xuống 16–35 msg/s ở bậc 160 (mục 6).

---

## 2. Phạm vi và điều kiện đo

| Mục | Giá trị |
|---|---|
| Cấu hình | `4G-2B`: RAM VM 4 GB (`total` **3350 MB**), 2 broker Kafka (`kafka`, `kafka-2`), RF=2, `min.insync.replicas=1` |
| Topic | `order.created` và `notification` 3 partition, RF=2; 2 topic DLT 1 partition (`kafka-cluster.sh 2` báo "ĐẠT: RF=2, ISR đủ 2 broker" cả 3 lượt) |
| Kịch bản | T2: `POST /cart/items` rồi `POST /orders` (COD), bậc `5, 10, 20, 40, 80, 120, 160` đơn/giây, mỗi bậc 60 giây, 98 VU đặt đơn + 1 VU nghe WebSocket admin, `DRAIN=60` giây |
| Cấu hình ứng dụng (`config.txt`) | WAF `Off`, `LOGIN_RATE=1000r/m`, `DATABASE_POOL_MAX=5`, `CACHE_ENABLED=true`; consumer Kafka chỉ bật ở `backend-1` |
| Khôi phục DB | Có, trước mỗi lượt (`orders=5829 processed_events=11658`, giống nhau cả 3 lượt) |
| Thời điểm bắt đầu (giờ VN) | L1 14:59:58; L2 15:16:03; L3 15:30:55 |
| Không có trong gói | T1 của `4G-2B`; `k6-stdout.txt`, `post-check.txt`, `db-totals.txt`, `host-summary.txt` (xem hạn chế) |

**Định nghĩa dùng trong báo cáo**

- **Trễ thông báo** = lúc nhận `notification:new` qua WebSocket trừ lúc nhận phản hồi `POST /orders` (đồng hồ k6).
- **Bậc bền vững** = bậc cao nhất có p95 trễ thông báo < 1 giây.
- Bậc 120 và 160 có `dropped_iterations` (k6 hết VU) nên các số ở hai bậc này là **cận dưới** của độ trễ thực.

---

## 3. Kiểm tra tính hợp lệ của từng lượt

| Điều kiện | Ngưỡng / yêu cầu | L1 | L2 | L3 |
|---|---|---|---|---|
| `kafka-cluster.sh 2` | "ĐẠT" | ĐẠT | ĐẠT | ĐẠT |
| `config.txt` (WAF `Off`, `LOGIN_RATE` nới, pool 5, consumer đúng) | đúng | đúng | đúng | đúng |
| CPU máy chính lớn nhất (`host.csv`) | ≤ ~80% | 70% | 62% | 44% |
| RAM trống thấp nhất của máy chính | ≥ ~2 GB | 5830 MB | 6105 MB | 5752 MB |
| `OOMKilled` / `RestartCount` (`kafka`, `kafka-2`, `postgres`, `redis`, 2 backend, `web`) | false / 0 | false / 0 | false / 0 | false / 0 |
| `ALERT` (`available` < 300 MB) trong `events.txt` | không | không | không | không |
| `dmesg` | không có dòng OOM | **không đọc được** | **không đọc được** | **không đọc được** |
| Số `processed_events` có sẵn trước khi đo | giống nhau giữa các lượt | 11.658 | 11.658 | 11.658 |

Ghi chú: cả 3 lượt không có bằng chứng `dmesg` (`after.txt` báo không đọc được và gói không có `post-check.txt`); kết luận không OOM dựa vào `OOMKilled=false`, `RestartCount=0` và `available` thấp nhất ≥ 1041 MB. CPU máy chính của L1 (70%) là cao nhất nhưng vẫn dưới ngưỡng 80% của kế hoạch. Cả 3 lượt đạt điều kiện **hợp lệ**.

---

## 4. Kết quả khả năng tải

### 4.1 Bảng tổng hợp (mẫu mục 6 của kế hoạch)

Ô `4G-2B` là **trung vị 3 lượt (min–max)**.

| Thông số | Gốc `4G-1B` | `4G-2B` | Chênh lệch / nhận xét |
|---|---|---|---|
| `total` RAM đo được (MB) | 3350 | 3350 (3350–3350) | 0% |
| T1: msg/s, MB/s | 386.922 (377.501–392.619); 96 | không có trong gói | — |
| T2: đơn/giây bền vững tối đa | ~80 | **40** (40–40) | **−50%** (giảm 1 bậc, 3/3 lượt) |
| T2: p95 thông báo ở 20 đơn/giây | ≤ 40 đơn/giây: 20–30 ms | 26 ms (25–33) | gần trong dải; L1 (33 ms) trên mép 30 ms |
| T2: p95 thông báo ở 40 đơn/giây | ≤ 40 đơn/giây: 20–30 ms | **57 ms** (30–142) | L1 (142 ms) và L2 (57 ms) vượt mép trên 30 ms |
| T2: p95 thông báo ở 80 đơn/giây | 116–822 ms | **7,9 giây** (2,6–15,1) | **vượt dải bản gốc ở cả 3 lượt** (thấp nhất 2,6 giây so với mép trên 822 ms) |
| T2: p95 thông báo ở 120 đơn/giây (cận dưới) | 18,7–80 giây | 82,8 giây (75,6–92,6) | L1, L2 vượt mép trên 80 giây |
| T2: p95 thông báo ở 160 đơn/giây (cận dưới) | 51–77 giây | 88,2 giây (81,9–96,2) | **vượt mép trên 77 giây ở cả 3 lượt** |
| T2: p95 `POST /orders` ở bậc bền vững cao nhất (40 đơn/giây) | ≤ 40 đơn/giây: 12–36 ms | 23,5 ms (16,4–35,6) | trong dải bản gốc |
| T2: p95 `POST /orders` ở 80 đơn/giây | 24–58 ms | **180,3 ms** (45,0–211,2) | L1, L2 vượt mép trên 58 ms; L3 trong dải |
| T2: p95 `POST /orders` ở 120 đơn/giây (cận dưới) | 44–353 ms | 379,1 ms (314,9–401,5) | L1, L2 vượt mép trên 353 ms |
| T2: p95 `POST /orders` ở 160 đơn/giây (cận dưới) | 256–406 ms | 366,5 ms (365,1–383,2) | trong dải bản gốc |
| `dropped_iterations` | không có số | 1.632 (1.343–1.826) | — |
| Lỗi 409, 5xx / trùng | 0 / 0 / 0 (409, 5xx, mất, trùng) | 0 / 0 / 0 (409, 5xx, trùng); **mất: chưa xác nhận** | xem 4.5 |
| CPU VM đỉnh (%) (mẫu cao nhất, bậc 0–6) | kế hoạch không có số | 99 (98–100) | không so được |
| `available` thấp nhất (MB) | 1364 (T2) | **1047** (1041–1093) | **−23,2%** |
| Swap tối đa (MB) | kế hoạch không có số | 78 (42–90) | không so được |
| `OOMKilled` / `RestartCount` | false / 0 | false / 0 | giống |

### 4.2 Trễ thông báo (p95) theo bậc

| Bậc | Đơn/giây | Lượt 1 | Lượt 2 | Lượt 3 | Trung vị | Min–max |
|---|---|---|---|---|---|---|
| 0 | 5 | 32 ms | 32 ms | 35 ms | **32 ms** | 32 ms–35 ms |
| 1 | 10 | 28 ms | 27 ms | 26 ms | **27 ms** | 26 ms–28 ms |
| 2 | 20 | 33 ms | 26 ms | 25 ms | **26 ms** | 25 ms–33 ms |
| 3 | 40 | 142 ms | 57 ms | 30 ms | **57 ms** | 30 ms–142 ms |
| 4 | 80 | 15,1 s | 7,9 s | 2,6 s | **7,9 s** | 2,6 s–15,1 s |
| 5 | 120 | 92,6 s | 82,8 s | 75,6 s | **82,8 s** | 75,6 s–92,6 s |
| 6 | 160 | 96,2 s | 88,2 s | 81,9 s | **88,2 s** | 81,9 s–96,2 s |

Chi tiết tại hai bậc quanh ngưỡng:

| Chỉ số | Lượt 1 | Lượt 2 | Lượt 3 |
|---|---|---|---|
| p50 trễ thông báo, bậc 3 (40 đơn/giây) | 20 ms | 20 ms | 20 ms |
| p95 trễ thông báo, bậc 3 (40 đơn/giây) | 142 ms | 57 ms | 30 ms |
| p99 trễ thông báo, bậc 3 (40 đơn/giây) | 387 ms | 110 ms | 39 ms |
| max trễ thông báo, bậc 3 (40 đơn/giây) | 531 ms | 168 ms | 61 ms |
| p50 trễ thông báo, bậc 4 (80 đơn/giây) | 8,5 s | 5,7 s | 1,0 s |
| p95 trễ thông báo, bậc 4 (80 đơn/giây) | 15,1 s | 7,9 s | 2,6 s |
| p99 trễ thông báo, bậc 4 (80 đơn/giây) | 19,3 s | 8,5 s | 2,9 s |
| max trễ thông báo, bậc 4 (80 đơn/giây) | 23,9 s | 9,3 s | 3,4 s |

Hệ thống ổn đến hết bậc 40 đơn/giây. Từ bậc 80, độ trễ vọt lên hàng giây rồi hàng chục giây vì hàng đợi ở consumer `builder` đầy (mục 6). Mức vọt khác nhau giữa các lượt (2,6 / 7,9 / 15,1 giây ở bậc 80) nhưng cả ba đều vượt ngưỡng 1 giây rất xa.

### 4.3 Độ trễ `POST /orders` và `POST /cart/items`

Lấy từ `e2e-summary.json`.

| Bậc | Đơn/giây | p95 `POST /orders` L1 | L2 | L3 | Trung vị | p95 `POST /cart/items` (trung vị) |
|---|---|---|---|---|---|---|
| 0 | 5 | 17,1 ms | 18,1 ms | 15,6 ms | **17,1 ms** | 15,8 ms |
| 1 | 10 | 17,2 ms | 13,7 ms | 15,9 ms | **15,9 ms** | 12,9 ms |
| 2 | 20 | 20,1 ms | 14,9 ms | 13,5 ms | **14,9 ms** | 12,9 ms |
| 3 | 40 | 35,6 ms | 23,5 ms | 16,4 ms | **23,5 ms** | 20,9 ms |
| 4 | 80 | 211,2 ms | 180,3 ms | 45,0 ms | **180,3 ms** | 333,8 ms |
| 5 | 120 | 379,1 ms | 401,5 ms | 314,9 ms | **379,1 ms** | 737,4 ms |
| 6 | 160 | 365,1 ms | 366,5 ms | 383,2 ms | **366,5 ms** | 709,0 ms |

Độ trễ HTTP còn thấp đến hết bậc 40. Từ bậc 80, p95 `POST /cart/items` tăng sớm hơn p95 `POST /orders` (trung vị ~334 ms so với ~180 ms) và vẫn thấp hơn nhiều so với độ trễ thông báo: nút thắt nằm ở xử lý bất đồng bộ phía sau, không phải lúc nhận đơn.

### 4.4 Tải thực tế đạt được

| Bậc | Đơn/giây mục tiêu | Đơn mục tiêu | Đơn OK L1 / L2 / L3 | Đơn/giây đạt được (trung vị) | Đạt/mục tiêu (trung vị) |
|---|---|---|---|---|---|
| 0 | 5 | 300 | 299 / 299 / 299 | 5,0 | 99,7% |
| 1 | 10 | 600 | 588 / 588 / 588 | 9,8 | 98,0% |
| 2 | 20 | 1.200 | 1.175 / 1.175 / 1.175 | 19,6 | 97,9% |
| 3 | 40 | 2.400 | 2.350 / 2.350 / 2.350 | 39,2 | 97,9% |
| 4 | 80 | 4.800 | 4.700 / 4.700 / 4.700 | 78,3 | 97,9% |
| 5 | 120 | 7.200 | 6.812 / 6.666 / 6.974 | 113,5 | 94,6% |
| 6 | 160 | 9.600 | 8.156 / 8.108 / 8.283 | 135,9 | 85,0% |
| **Tổng** | | 26.100 | 24.080 / 23.886 / 24.369 | | 92,3% |

Đến bậc 80, k6 đẩy đủ tải (4.700 đơn mỗi bậc, bằng 97,9% mục tiêu; phần thiếu là do đoạn tăng tốc 5 giây đầu bậc). Ở bậc 120 và 160 k6 hết VU (`dropped_iterations` 1.343–1.826) và chỉ đạt ~111–116 và ~135–138 đơn/giây: **trần nhận đơn khoảng 136 đơn/giây**.

### 4.5 Tính đúng đắn của dữ liệu

| Chỉ tiêu | L1 | L2 | L3 |
|---|---|---|---|
| `orders_ok` của k6 (= tổng đơn trong `analyze.txt`) | 24.080 | 23.886 | 24.369 |
| `LOG-END-OFFSET` `order.created` | 24.080 | 23.886 | 24.369 |
| `LOG-END-OFFSET` `notification` lúc ghi | 22.209 | 23.223 | 24.185 |
| Builder đã commit offset lúc ghi `lag-final` | 21.923 | 23.155 | 23.875 |
| **Lag cuối** builder / sender (`lag-final.txt`) | **2.157 / 272** | **731 / 51** | **494 / 296** |
| `processed_events` từ `START` (builder / sender), ghi sau `lag-final` | 22.311 / 22.310 | 23.325 / 23.324 | 24.293 / 24.292 |
| Đơn `k6-t2-%` từ `START` trong DB (`db-check.txt`) | 24.075 | 23.882 | 24.369 |
| Offset DLT (`order.created.dlt`, `notification.dlt`) trước → sau | 0 → 0 | 0 → 0 | 0 → 0 |
| Dòng log `bỏ qua trùng` / `thử lại` / `dlt` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| Lỗi 409 / 5xx / khác (k6) | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| Trạng thái HTTP ở Nginx (`web.log`) | 100% là 201 | 100% là 201 | 100% là 201 |
| Thông báo trùng; độ trễ âm | 0; 0 | 0; 0 | 0; 0 |
| WebSocket admin: số lần mở; đứt giữa chừng | 1; không | 1; không | 1; không |
| Đơn **chưa nhận thông báo** trong cửa sổ nghe | 5.023 | 3.829 | 3.343 |

**Điểm chưa đạt tiêu chí của kế hoạch:** kế hoạch mong đợi lag cuối bằng 0 và `LOG-END-OFFSET` của `notification` bằng `orders_ok`. Cả 3 lượt chưa đạt, vì lúc ghi số liệu consumer `builder` vẫn còn tồn 494–2.157 message.

**Vì sao nhiều khả năng đây là chưa xả hết chứ chưa phải mất** (suy luận từ số liệu, chưa được kiểm chứng sau khi xả xong):

- Số `processed_events` ghi sau `lag-final` luôn lớn hơn offset đã commit lúc `lag-final` (L1 +388, L2 +170, L3 +418): consumer vẫn đang tiến.
- DLT không tăng, không có dòng `thử lại`, `bỏ qua trùng`, không có thông báo trùng.
- Tốc độ xả đo được ở pha `drain` là 113–114 msg/s; lag còn lại lúc ghi chia cho tốc độ này cho ~4–19 giây để về 0.

Để khẳng định "0 mất" cần một lần đối chiếu sau khi consumer xả xong (lag bằng 0, `processed_events` và `LOG-END-OFFSET` `notification` bằng `orders_ok`); gói này không có số đó nên báo cáo không kết luận "0 mất".

Về 5.023 / 3.829 / 3.343 đơn "chưa nhận": đây là các đơn có id lớn nhất (L1 24.835–29.909; L2 25.886–29.715; L3 26.833–30.198), tức phần đuôi của bài đo, chưa tới khi k6 ngừng nghe (xem 6.3).

---

## 5. Tài nguyên

### 5.1 RAM VM theo bậc

| Bậc | Đơn/giây | `available` thấp nhất L1 / L2 / L3 (MB) | Trung vị | Swap lớn nhất L1 / L2 / L3 (MB) | Trung vị |
|---|---|---|---|---|---|
| 0 | 5 | 1297 / 1238 / 1288 | 1288 | 14 / 27 / 42 | 27 |
| 1 | 10 | 1264 / 1293 / 1278 | 1278 | 14 / 27 / 42 | 27 |
| 2 | 20 | 1214 / 1281 / 1264 | 1264 | 15 / 27 / 42 | 27 |
| 3 | 40 | 1112 / 1148 / 1184 | 1148 | 70 / 30 / 42 | 42 |
| 4 | 80 | 1127 / 1047 / 1166 | 1127 | 74 / 42 / 49 | 49 |
| 5 | 120 | 1093 / 1077 / 1108 | 1093 | 74 / 42 / 53 | 53 |
| 6 | 160 | 1120 / 1089 / 1041 | 1089 | 74 / 42 / 62 | 62 |
| drain | 0 (hết tải) | 1172 / 1130 / 1045 | 1130 | 78 / 42 / 90 | 78 |

Trước khi chạy tải (`config.txt`): `used` 1877–1904 MB, `available` 1445–1473 MB, swap đã dùng 14–42 MB. Sau tải (`after.txt`): `available` 1254–1281 MB, swap 42–90 MB. RAM của VM chỉ bị dùng thêm khoảng 200 MB trong suốt bài đo.

RAM đỉnh của từng container (`stats.csv`, lớn nhất trong 3 lượt):

| Container | Đỉnh RAM (MiB) | Giới hạn |
|---|---|---|
| `kafka-2` | 754 | 1 GiB (heap 512 MB) |
| `kafka` | 700 | 1 GiB (heap 512 MB) |
| `backend-1` | 247 | 512 MiB |
| `backend-2` | 168 | 512 MiB |
| `postgres` | 103 | 512 MiB |
| `web` | 59 | 384 MiB |
| `redis` | 25 | 128 MiB |

Tổng các đỉnh ≈ 2,0 GB (cận trên, vì các đỉnh không cùng thời điểm), nhỏ hơn 3350 MB của VM. Hai broker cộng lại đạt đỉnh ~1,4 GiB, mỗi broker dưới giới hạn 1 GiB.

### 5.2 CPU VM theo bậc

Tính từ `vmstat.txt` bằng 100 − `id` (mẫu 5 giây, xem phụ lục).

| Bậc | Đơn/giây | CPU VM trung bình L1 / L2 / L3 (%) | Trung vị | Mẫu cao nhất L1 / L2 / L3 (%) | Run queue TB (trung vị) |
|---|---|---|---|---|---|
| 0 | 5 | 24,6 / 24,0 / 21,9 | 24,0 | 35 / 33 / 36 | 0,6 |
| 1 | 10 | 26,2 / 24,2 / 25,9 | 25,9 | 46 / 39 / 36 | 1,2 |
| 2 | 20 | 41,2 / 35,8 / 35,3 | 35,8 | 67 / 61 / 45 | 3,3 |
| 3 | 40 | 54,1 / 49,9 / 49,1 | 49,9 | 79 / 84 / 64 | 3,2 |
| 4 | 80 | 79,7 / 76,4 / 75,2 | 76,4 | 99 / 98 / 93 | 5,2 |
| 5 | 120 | 88,7 / 85,1 / 86,5 | 86,5 | 97 / 100 / 98 | 12,2 |
| 6 | 160 | 93,4 / 92,3 / 92,2 | 92,3 | 98 / 97 / 98 | 8,6 |

`wa` (chờ I/O) trung bình ≤ 0,4% ở mọi bậc 0–6 và swap I/O trung bình 0–1,0 MB/s (đỉnh chỉ ở vài bậc đầu); không có dấu hiệu thiếu RAM.

### 5.3 CPU theo container (trung bình theo bậc, trung vị 3 lượt; 100% = 1 core)

| Bậc | Đơn/giây | `backend-1` | `backend-2` | `kafka` | `kafka-2` | `postgres` | `redis` | `web` | `kafka` + `kafka-2` |
|---|---|---|---|---|---|---|---|---|---|
| 0 | 5 | 8 | 5 | 21 | 5 | 5 | 0 | 1 | 26 |
| 1 | 10 | 14 | 9 | 20 | 28 | 8 | 1 | 2 | 48 |
| 2 | 20 | 21 | 15 | 25 | 16 | 14 | 1 | 3 | 41 |
| 3 | 40 | 44 | 28 | 27 | 30 | 26 | 1 | 7 | 57 |
| 4 | 80 | 72 | 58 | 32 | 33 | 51 | 1 | 13 | 65 |
| 5 | 120 | 85 | 73 | 30 | 31 | 66 | 1 | 17 | 61 |
| 6 | 160 | 88 | 85 | 27 | 27 | 74 | 1 | 19 | 54 |
| drain | 0 | 37 | 2 | 23 | 28 | 12 | 2 | 2 | 51 |

Nginx chia đơn tương đối đều giữa hai backend (ví dụ L1: 13.224 và 10.851 đơn). Riêng `backend-1` còn chạy hai consumer Kafka.

### 5.4 Consumer Kafka: tốc độ xử lý và lag

"Builder xử lý" là tốc độ ghi vào topic `notification` (`summary.txt`), bằng tốc độ consumer `order.created` đã xử lý xong.

| Bậc | Đơn đến (đơn/giây, trung vị) | Builder xử lý (msg/s) L1 / L2 / L3 | Lag builder lớn nhất L1 / L2 / L3 | Lag sender lớn nhất L1 / L2 / L3 |
|---|---|---|---|---|
| 0 | 5,0 | 5 / 5 / 5 | 21 / 22 / 25 | 20 / 21 / 24 |
| 1 | 9,8 | 10 / 10 / 10 | 33 / 37 / 34 | 31 / 35 / 32 |
| 2 | 19,6 | 20 / 20 / 20 | 83 / 99 / 101 | 80 / 96 / 98 |
| 3 | 39,2 | 40 / 41 / 40 | 89 / 162 / 119 | 84 / 158 / 113 |
| 4 | 78,3 | 66 / 73 / 81 | 1.098 / 714 / 172 | 61 / 90 / 359 |
| 5 | 113,5 | 45 / 55 / 54 | 5.419 / 3.713 / 2.794 | 58 / 52 / 290 |
| 6 | 135,9 | 16 / 21 / 35 | 10.106 / 10.586 / 8.382 | 66 / 38 / 25 |
| drain | 0 | 114 / 114 / 113 | 11.746 / 9.187 / 9.434 | 550 / 523 / 341 |

### 5.5 Kết nối Postgres

| Bậc | Kết nối Postgres TB L1 / L2 / L3 | `wait_Lock` L1 / L2 / L3 | `idle_in_tx` L1 / L2 / L3 |
|---|---|---|---|
| 0 (5/s) | 2,2 / 2,2 / 2,0 | 0,0 / 0,0 / 0,0 | 0,0 / 0,0 / 0,0 |
| 1 (10/s) | 2,1 / 2,0 / 2,4 | 0,0 / 0,0 / 0,0 | 0,1 / 0,0 / 0,0 |
| 2 (20/s) | 3,3 / 2,9 / 3,1 | 0,0 / 0,0 / 0,0 | 0,1 / 0,1 / 0,3 |
| 3 (40/s) | 6,5 / 5,1 / 4,5 | 0,0 / 0,0 / 0,0 | 0,7 / 0,6 / 0,1 |
| 4 (80/s) | 9,5 / 9,1 / 9,2 | 0,2 / 0,3 / 0,1 | 1,8 / 1,9 / 1,5 |
| 5 (120/s) | 10,0 / 10,1 / 10,0 | 0,4 / 0,1 / 0,3 | 3,2 / 3,0 / 2,7 |
| 6 (160/s) | 10,0 / 10,0 / 10,0 | 0,5 / 0,5 / 1,1 | 3,5 / 3,8 / 4,0 |

---

## 6. Giải thích nguyên nhân

### 6.1 Vì sao ngưỡng rơi từ 80 xuống 40 đơn/giây

Cấu hình `4G-2B` chỉ khác bản gốc ở số broker (và RF=2 đi kèm), nên chênh lệch có thể quy cho biến này. Bằng chứng chỉ ra **CPU VM**, không phải RAM:

- **Hai broker tiêu tốn CPU.** Ở bậc 40–80, `kafka` và `kafka-2` cộng lại dùng ~57–65% core (mỗi broker ~27–33%). Cùng kịch bản trên `2G-1B` (1 broker), broker duy nhất dùng ~35% core ở bậc 80 (số tham khảo từ báo cáo `2G-1B`, khác RAM).
- **CPU VM chạm trần sớm hơn.** CPU VM trung bình ở bậc 80 là 76,4% (75,2–79,7%) và ở bậc 120 là 86,5% (85,1–88,7%), cao hơn `2G-1B` cùng bậc (66,2% và 81,5%). Bậc 160 đạt 92,3%, mẫu cao nhất 98–100%.
- **Cả hai backend và Postgres cũng sát trần.** Ở bậc 160: `backend-1` 88%, `backend-2` 85%, `postgres` 74% của một core, cộng thêm hai broker (~54%) và `web` 19%.
- **RAM dư dả:** `available` thấp nhất 1041–1093 MB, swap ≤ 90 MB, `wa` < 0,5%, không `OOMKilled`.

Cơ chế đằng sau chưa được đo trực tiếp. Suy luận hợp lý: với RF=2 và `acks=all`, mỗi message ghi vào `order.created` và `notification` phải được broker thứ hai sao chép trước khi xác nhận, nên mỗi đơn tốn thêm CPU và làm producer đợi lâu hơn; hai JVM broker cùng tranh 4 vCPU với backend và Postgres. Điều này phù hợp với số CPU hai broker ở trên nhưng chưa được kiểm chứng riêng.

### 6.2 Vì sao trễ thông báo vọt lên hàng chục giây khi ≥ 80 đơn/giây

Chỗ nghẽn là consumer `builder` (chạy chung tiến trình với HTTP ở `backend-1`):

- Đến bậc 40, `builder` theo kịp (40 msg/s), lag chỉ ~100–120.
- Ở bậc 80, `builder` chỉ xử lý 66–81 msg/s trong khi đơn đến 78,3/giây; lag lớn nhất 172–1.098.
- Ở bậc 120, `builder` xử lý 45–55 msg/s so với ~111–116 đơn/giây đến: lag tăng ~58–68 message mỗi giây.
- Ở bậc 160, `builder` rớt xuống **16–35 msg/s** so với ~135–138 đơn/giây đến: lag lớn nhất 8.382–10.586.
- `sender` không phải nút thắt (lag lớn nhất ≤ 359 ở các bậc 0–6, ≤ 550 ở pha drain); nó chỉ xử lý những gì `builder` đưa sang.
- Khi hết tải (pha drain), `builder` xử lý ổn định 113–114 msg/s và xả dần hàng đợi 9,2–11,7 nghìn message, cần ~80–100 giây, dài hơn `DRAIN`=60 giây.

Độ trễ thông báo lớn nhất (83,6–97,3 giây) cùng bậc độ lớn với thời gian xả hàng đợi (lag đầu pha drain 9,2–11,7 nghìn chia cho 113–114 msg/s ≈ 81–103 giây). So với `2G-1B` (builder 40–50 msg/s ở bậc 160, lag lớn nhất 7,4–8,3 nghìn, độ trễ lớn nhất 63–69 giây), `4G-2B` có consumer yếu hơn khi bão hòa và hàng đợi dài hơn.

Năng lực xử lý của consumer khi rảnh (~113 msg/s) gần như không đổi so với `2G-1B` (97–132 msg/s); thứ giảm là phần CPU nó giành được khi VM bão hòa.

### 6.3 Vì sao "đơn chưa nhận thông báo" không phải bằng chứng mất

Cửa sổ nghe của k6 kết thúc ở 483 giây (3 giây khởi động + 420 giây của 7 bậc + `DRAIN` 60 giây). Lúc bắt đầu `DRAIN`, hàng đợi còn 9,2–11,7 nghìn message; xả ở ~113 msg/s thì cần ~80–100 giây, nên phần đuôi 3.343–5.023 thông báo đến sau khi k6 đã ngừng nghe. Các đơn "chưa nhận" đều là đơn có id lớn nhất. Đây là cùng cơ chế như `2G-1B`, nhưng ở đó hàng đợi xả xong trước khi ghi số liệu cuối. Như đã nêu ở 4.5, gói này không có số sau khi xả xong nên chưa chứng minh được "0 mất".

### 6.4 RAM 4 GB có vai trò gì

Không đáng kể trong kết quả này: RAM VM chỉ giảm thêm ~200 MB trong bài đo, `available` không xuống dưới 1041 MB (gấp ~3,5 lần ngưỡng cảnh báo 300 MB), swap tối đa 90 MB, `wa` dưới 0,5%. Mỗi broker dùng 640–750 MiB (dưới giới hạn 1 GiB). Chênh lệch `available` so với bản gốc (1047 MB so với 1364 MB, −23,2%) tương ứng với việc thêm một JVM broker (~0,6–0,75 GiB).

### 6.5 Dao động giữa các lượt ở bậc 80

p95 trễ thông báo ở bậc 80 là 15,1 / 7,9 / 2,6 giây (lệch 5,8 lần). Builder xử lý 66 / 73 / 81 msg/s ở bậc này, tức lượt có builder nhanh hơn có hàng đợi ngắn hơn. Số liệu hiện có không đủ để giải thích vì sao builder nhanh chậm khác nhau giữa các lượt, và theo kế hoạch không điều tra thêm.

---

## 7. Kết luận

1. **Khả năng tải:** `4G-2B` chỉ giữ được **40 đơn/giây** (3/3 lượt), thấp hơn bản gốc `4G-1B` (~80) một bậc. Ở 80 đơn/giây, p95 trễ thông báo (2,6–15,1 giây) vượt xa dải bản gốc (116–822 ms) ở cả 3 lượt, nên đây là khác biệt vượt dải min–max của cả hai bên.
2. **Quá tải:** ở 120 và 160 đơn/giây độ trễ thông báo đạt 75,6–96,2 giây, tệ hơn bản gốc (mép trên 80 và 77 giây); trần nhận đơn ~136 đơn/giây.
3. **Đúng đắn:** 0 lỗi 409/5xx, 0 trùng, DLT rỗng. **Chưa xác nhận được "0 mất"** vì lag cuối chưa về 0 lúc ghi số liệu (494–2.157 message); số đã xử lý vẫn tăng nên nhiều khả năng chỉ là chưa xả hết.
4. **RAM:** `available` thấp nhất 1047 MB (−23,2% so với bản gốc), swap tối đa 78 MB, không OOM, không restart. RAM không phải yếu tố giới hạn.
5. **Nguyên nhân:** thêm broker thứ hai (RF=2) trên cùng VM 4 vCPU làm CPU bão hòa sớm hơn; consumer `builder` bị chậm khi VM bão hòa nên hàng đợi và độ trễ thông báo tăng. Cơ chế chi tiết (chi phí sao chép RF=2) là suy luận từ số CPU, chưa được đo riêng.
6. **Kết luận chung:** với kịch bản T2 trên 1 VM 4 vCPU, chạy 2 broker thay vì 1 **làm giảm khả năng chịu tải** từ ~80 xuống ~40 đơn/giây; cụm 2 node ở đây chỉ để đo tải, không nói về chịu lỗi.

Tham khảo (báo cáo `2G-1B`, khác 2 biến so với `4G-2B`): `2G-1B` giữ được 80 đơn/giây với 2 GB RAM. Điều này khớp với việc số broker, không phải RAM, là biến quyết định ngưỡng tải ở hai cấu hình này.

---

## 8. Hạn chế

- Mỗi ô chỉ 3 lượt, bậc dài 60 giây, mỗi lượt đo 500 giây; dao động ở bậc 80 rất rộng (2,6–15,1 giây) nên chỉ kết luận được khác biệt lớn, dứt khoát.
- Bản gốc `4G-1B` **không được đo lại**; số bản gốc chỉ có dải min–max hoặc một số, không có trung vị, CPU VM đỉnh, swap tối đa, `dropped_iterations`, nên một số chênh lệch % không tính được. Bản gốc không khôi phục DB giữa các lượt, còn đợt này có khôi phục.
- **Không có số sau khi xả xong:** lag cuối, `processed_events` và `LOG-END-OFFSET` `notification` chỉ ghi lúc consumer còn tồn; không kết luận được "0 mất" (mục 4.5).
- **Không có bằng chứng `dmesg`** cho cả 3 lượt (không đọc được); gói cũng không có `post-check.txt`, `db-totals.txt`, `k6-stdout.txt`, `host-summary.txt`. Số p95 của `POST /orders`, `POST /cart/items`, 409/5xx và `dropped_iterations` lấy từ `e2e-summary.json`; CPU và RAM trống của máy chính lấy từ `host.csv`.
- Không có T1 của `4G-2B` trong gói.
- 2 broker cùng 1 VM dùng chung CPU và đĩa; cụm này chỉ để đo tải. `min.insync.replicas=1` nên không phản ánh cấu hình chịu lỗi.
- Bậc 120 và 160 là cận dưới của độ trễ thực do k6 hết VU.
- Cửa sổ nghe WebSocket đóng sau 483 giây nên 3.343–5.023 thông báo cuối chưa được ghi nhận (6.3).
- `db-check.txt` lọc theo mốc `START` nên lệch 0–5 đơn đầu so với `orders_ok`.
- `cpu-vm-by-step.txt` của cả 3 lượt bị ghi nhầm (chỉ chứa dòng `LOG-END order.created=... notification=...`, không có số CPU); số `LOG-END` trong đó được dùng ở 4.5, còn CPU VM được **tính lại từ `vmstat.txt`** (mẫu 5 giây, ranh giới bậc dịch +3 giây theo `START`).
- L1 có 2 dòng `101` (nâng cấp WebSocket) trong `web.log` của Nginx trong khi `analyze.txt` ghi 1 lần mở; chưa rõ nguyên nhân, không ảnh hưởng số liệu đơn.
- Giá trị tồn kho (`stock-<nhãn>.txt`) không có trong gói; theo kế hoạch tồn kho `4G-2B` là 100.000, đặt thủ công sau `restore`; không có đơn lỗi 409 nên tồn kho đủ.
- Phân tích T2 dùng `k6-norm.log` (đã chuẩn hóa định dạng log).
- Chưa đo chịu lỗi.

---

## 9. Phụ lục: nguồn số liệu và cách tính

| Số liệu | File nguồn (trong `4GB.zip`, từng thư mục lượt) | Ghi chú |
|---|---|---|
| p95 trễ thông báo, đơn chưa nhận, trùng, WebSocket | `analyze.txt` | Từ `analyze_e2e.py` |
| p95 `POST /orders`, `POST /cart/items`, 409/5xx, `dropped_iterations`, `orders_ok` theo bậc | `e2e-summary.json` | Metric `http_req_duration{kind:order,step:N}`, `orders_ok{step:N}` |
| `available` / swap theo bậc, CPU và RAM container, kết nối Postgres, lag consumer | `summary.txt` | Từ `summarize_t2_monitor.py`, không dịch mốc bậc |
| `available` / swap tổng thể | `free.csv`, `config.txt`, `after.txt` | Mẫu 5 giây |
| CPU VM, swap I/O, `wa`, run queue | `vmstat.txt` | CPU VM = 100 − `id`; bậc k = [`START` + 3 + 60k, `START` + 3 + 60(k+1)) giây |
| RAM đỉnh container | `stats.csv` | Lớn nhất trong 3 lượt |
| Đúng đắn | `db-check.txt`, `log-check.txt`, `dlt.txt`, `lag-final.txt`, `cpu-vm-by-step.txt` (chỉ dòng `LOG-END`), `brokers-check.txt`, `cluster/*.txt` | |
| CPU và RAM máy chính | `host.csv` | |
| Trạng thái HTTP và phân phối backend | `web.log` | |

Trung vị của 3 lượt lấy theo giá trị giữa; "min–max" là giá trị nhỏ nhất và lớn nhất trong 3 lượt. Chênh lệch % = (`4G-2B` − gốc) / gốc, chỉ tính khi bản gốc có số đơn lẻ (`total` RAM, `available` thấp nhất, bậc bền vững).
