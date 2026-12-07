# Kế hoạch đo (ngày 2-5): RAM VM và số broker Kafka, so với bản gốc

Ngày 1 (chuẩn bị), 2 (`4G-2B`) và 3 (`6G-1B`, `6G-2B`, `6G-3B`) đã chạy xong. Các ngày sau **chỉ đo và lấy kết quả**. Đầu ra duy nhất: bảng so sánh (mục 6), 3 biểu đồ, thư mục số thô của từng lượt. **Số liệu ngày 2-3 chưa đưa vào file này**; số mới chỉ lấy từ file thô.

**Tài liệu gồm 2 file:** file này (kế hoạch: mục 0-9, vì sao và đo gì) và `lenh-thuc-hien-extra.md` (lệnh: mục 10-12 và C.1-C.5, đánh số tiếp theo). Chỗ nào ghi "C.x" hoặc "mục 10-12" là ở file lệnh.

**Bản cập nhật sau ngày 3:** thêm cấu hình `6G-2B` (đo bổ sung); gói lệnh T1/T2 thành hàm có tự lưu file (Phụ lục C); sửa cạm bẫy mới (mục 11); rút gọn toàn file.

**Nguồn (chỉ dùng hai nguồn này; thiếu thì hỏi người dùng, không suy đoán):** `ke-hoach-kafka-nginx.md` (đính kèm khi mở session mới) và code nhánh `measure-extra` của https://github.com/SeRi0720/shop (commit `cb4d673`).

## 0. Bối cảnh và quyết định

Đồ án web bán hàng: 2 backend NestJS sau Nginx + WAF, Postgres, Redis, Kafka KRaft (`apache/kafka:4.4.0`), Docker Compose (project `shop-vm`) trong VM VMware 4 vCPU; k6 chạy ở máy chính (Windows). Giảng viên yêu cầu test tải VM 2, 4, 6 GB RAM và 1, 2, 3 node (node = broker Kafka). Mục đích: so với **bản gốc `4G-1B`** (4 GB, 1 broker, 2 backend, WAF `Off`) đã đo ở tuần 12 bằng T1 (Phụ lục A) và T2 (Phụ lục B).

**Quyết định đã chốt:**

- **Không đo lại `4G-1B`**; dùng số T1/T2 bản gốc làm mốc.
- Mỗi cấu hình chỉ đổi một biến so với mốc: `2G-1B`, `4G-2B`, `6G-1B` so với bản gốc; `6G-2B` và `6G-3B` so với `6G-1B`. `6G-3B` đo ở 6 GB để tránh OOM (ước tính 3 broker ở 4 GB sát giới hạn RAM, chưa đo); không đo 3 broker ở 4 GB.
- **`6G-2B` là ô đo bổ sung ngoài kế hoạch gốc** (thêm ở ngày 3 để có đủ 1, 2, 3 broker ở cùng 6 GB, tách ảnh hưởng của số broker khỏi RAM; `4G-2B` và `6G-3B` khác nhau cả hai biến). Ghi rõ trong báo cáo. Nếu thiếu giờ, bỏ ô này đầu tiên.
- WAF `Off` toàn bộ lượt (mặc định trong `docker-compose.vm.yml` là `DetectionOnly`, phải đặt rõ).
- Heap 512 MB và `mem_limit` 1 GiB mỗi broker; replication factor = số broker; `min.insync.replicas` lần lượt 1, 1, 2 (1, 2, 3 broker). Cluster 2 node chỉ để đo tải, không nói về chịu lỗi.
- Không gỡ `kdump`; ghi `total` RAM thực tế ở từng mức.
- Khôi phục Postgres về dump chuẩn trước mỗi lượt T2. Bản gốc không làm bước này: ghi vào hạn chế của báo cáo.

**Công cụ từ ngày 1:** `docker-compose.kafka-cluster.yml`; `scripts/kafka-cluster.sh <1|2|3>` (xóa volume Kafka, dựng cluster, tạo 4 topic với RF = N, kiểm `--describe`, bật backend; tùy chọn `RESTORE_DB=1`, `SKIP_BACKEND=1`; kết quả có dòng `ĐẠT: RF=...` hoặc `KHÔNG ĐẠT`); `scripts/db-snapshot.sh dump|restore` (dump mặc định `~/measure/pg-clean.dump`).

**Quy tắc cho AI:**

1. Chỉ hỗ trợ chạy lượt, kiểm điều kiện, phân tích số thô, điền bảng. Không đề xuất đo thêm, tối ưu hay sửa code (mục 7).
2. Không bịa số; số mới lấy từ file thô người dùng đưa.
3. File ngoài repo, hỏi người dùng khi cần: `~/measure/kafka-t1/run.sh` và `env.sh` (T1 bản gốc), bản sao `~/measure/ram-kafka-t1/` (C.1), sổ đo `~/measure/ram-kafka/so-do.txt`, `L6-phuong-phap-do-tai.md`, số thô bản gốc (`measure\kafka-t1\`, `measure\t2\`; VM: `~/measure/kafka-t1/`, `~/measure/t2/`).
4. Trả lời tiếng Việt, ngắn gọn.

## 1. Danh sách lượt

**Tên:** cấu hình = `<RAM>G-<số broker>B` (ví dụ `4G-2B`). Nhãn lượt = `<cấu hình>_<kịch bản>_L<số lượt>` (ví dụ `4G-2B_T2_L1`), dùng làm tên thư mục số thô, đối số `t2-monitor-vm.sh` và tên file. Lượt đo lại thêm `-redo` (ví dụ `6G-2B_T2_L2-redo`), không xóa thư mục lượt bị loại.

| Cấu hình | RAM VM | Broker | Kịch bản | Lượt  | Mốc     | Ngày | Trạng thái     |
| -------- | ------ | ------ | -------- | ----- | ------- | ---- | -------------- |
| `4G-2B`  | 4 GB   | 2      | T1, T2   | 3 + 3 | Bản gốc | 2    | xong           |
| `6G-1B`  | 6 GB   | 1      | T1, T2   | 3 + 3 | Bản gốc | 3    | xong           |
| `6G-2B`  | 6 GB   | 2      | T1, T2   | 3 + 3 | `6G-1B` | 3    | xong (bổ sung) |
| `6G-3B`  | 6 GB   | 3      | T1, T2   | 3 + 3 | `6G-1B` | 3    | xong           |
| `2G-1B`  | 2 GB   | 1      | T2       | 3     | Bản gốc | 4    | chưa           |

Tổng 27 lượt (15 T2, 12 T1). **T2:** `k6/e2e-ramp.js` với tham số mặc định, không truyền đè. **T1:** chỉ cấu hình `base`, 3 lượt lấy trung vị; `6G-1B` làm mốc cùng RAM cho `6G-2B` và `6G-3B`; `2G-1B` không chạy T1.

## 2. Điều kiện (kiểm đầu mỗi phiên)

- **Phải có:** `kafka-cluster.sh 1|2|3` đều "ĐẠT"; `~/measure/pg-clean.dump` kèm số đếm lúc `dump` trong sổ đo; `<IP VM>`; 10 id sản phẩm (`STOCK_IDS`, trùng `-Ids` của k6); `ADMIN_EMAIL`, `ADMIN_PASSWORD` (`grep -E '^(ADMIN_EMAIL|ADMIN_PASSWORD)=' ~/shop/.env`); bản sao T1 `~/measure/ram-kafka-t1/` (C.1).
- **Tồn kho nằm trong dump (làm một lần; ngày 3 đã làm).** Mỗi lượt T2 cần mỗi sản phẩm ≥ ~2.900 (26.100 đơn / 10 sản phẩm + 10%); `restore` đưa DB về dump nên phải đặt tồn kho **trong dump**. Dấu hiệu chưa đặt: `stock-<nhãn>.txt` ra số nhỏ (ngày 3: id 1 = 6000, id 2-10 = 0-79). Lệnh ở file lệnh, C.5. Số đếm mới của `dump` thay số cũ; ghi giá trị tồn kho và 10 id vào sổ đo.
- **Tham số k6:** `HOST` = địa chỉ VM, Nginx HTTPS cổng 443 (khớp mkcert); cổng khác thì `BASE_URL=https://<địa chỉ>:<cổng>/api` và `WS_URL=wss://<địa chỉ>:<cổng>/api/socket.io/`. Báo `x509: certificate signed by unknown authority` thì thêm `--insecure-skip-tls-verify` (dùng cùng cờ cho mọi lượt). Kiểm một lần (không tính lượt): `curl.exe -k https://<địa chỉ>/api/products/<id>` đúng `stock`, rồi k6 với `-e RATES=2 -e STEP=10 -e DRAIN=10`.
- **Giống bản gốc** (đối chiếu `cat ~/measure/t2/off-run1/config.txt`): `MODSEC_RULE_ENGINE=Off`; `LOGIN_RATE` nới (mặc định `5r/m` làm `setup()` bị 429); `DATABASE_POOL_MAX=5`; `CACHE_ENABLED` như gốc; consumer chỉ ở `backend-1` (`docker-compose.measure.yml`); Kafka UI tắt.
- **Đĩa VM:** `df -h /` dưới ~1 GB trống thì dừng và giải phóng chỗ. **Máy chính:** đóng trình duyệt, `wsl --shutdown`, cắm điện.

## 3. Quy trình

**Đổi RAM VM:** tắt hẳn (không suspend), đổi Memory, bật, chờ 3 phút, ghi `free -m` (`total`).

**T1 một cấu hình** (trước T2): `t1_run` (C.2) dựng cluster (`SKIP_BACKEND=1`, phải "ĐẠT"), dừng mọi container không phải broker (phải còn đúng `NB`), ghi `<cfg>_T1_env.txt`, chạy bản sao `run.sh` (C.1), tổng hợp (`t1_post`), rồi bật lại `postgres`, `redis`, `web` (T2 cần Postgres cho `restore`). Bản gốc đo T1 khi chỉ container `kafka` chạy (suy ra từ `env.txt` gốc: `docker stats` chỉ có `shop-vm-kafka-1`; `used` 1126 MB, `available` 2223 MB). Bản sao giữ tham số gốc (`N=2000000`, `B=16384`, `REPS=3`, 260 B, 3 partition, `acks=all`, idempotent, `warmup` rồi `base`), chỉ đổi: (a) `BS`, `DC`, `COMPOSE_PROFILES` theo số broker; (b) tạo topic có `--replication-factor "$NB"` và `--config min.insync.replicas="$MIN_ISR"`; (c) `sample()` lấy `docker stats` mọi broker kèm `available`. Số broker là `NB` (không dùng `N`: `N=2000000` là số bản ghi).

**T2 một lượt** (lặp `L=1,2,3`), đúng thứ tự:

1. **[VM]** `t2_prep`: `RESTORE_DB=1 kafka-cluster.sh <N>`, kiểm "ĐẠT", số đếm sau `restore` trùng số đếm lúc `dump`, in 10 dòng tồn kho (`stock-<nhãn>.txt`), chờ 45 giây, kiểm `/api/health`. Sai điều nào thì không đo.
2. **[VM]** `t2_monitor`: chờ `POST /api/orders` ở Nginx (tối đa 600 giây), rồi ghi `DUR`=500 giây. Đọc `config.txt` ngay (WAF `Off`, `LOGIN_RATE` đã nới, pool 5, consumer đúng); sai thì Ctrl-C, làm lại từ bước 1.
3. **[MÁY CHÍNH]** `T2-Run` (C.3): ghi CPU/RAM máy chính, chạy k6, chuẩn hóa log.
4. **[VM]** Khi monitor báo `Xong. Thư mục: ...`: `t2_post` (broker phụ, DLT, lag, OOM, CPU VM theo bậc, tổng `LOG-END-OFFSET`, tổng đơn và `processed_events`).
5. **[MÁY CHÍNH]** `T2-Pull` (C.3): copy về, `analyze_e2e.py`, `summarize_t2_monitor.py` (không truyền `--offset`: mốc `START` của monitor trùng đầu bậc 0 vì k6 bắt đầu bậc 0 sau `START_DELAY`=3 giây; sai lệch vài giây chỉ ảnh hưởng ranh giới bậc của CPU, RAM, lag).
6. **Ghi 8 số vào sổ đo** (mẫu lệnh ở C.2): bậc bền vững cao nhất; p95 thông báo ở 20, 40, 80 đơn/giây (`analyze.txt`); p95 `POST /orders` ở bậc bền vững cao nhất, lỗi 409/5xx, `dropped_iterations` (`e2e-summary.json`, `k6-stdout.txt`); mất/trùng (`analyze.txt`, `db-check.txt`, `log-check.txt`, `dlt.txt`, `lag-final.txt`, `db-totals.txt`); CPU VM đỉnh (`cpu-vm-by-step.txt`, max lớn nhất ở bậc 0-6); `available` thấp nhất và swap tối đa (`post-check.txt`); `OOMKilled`/`RestartCount` (`after.txt`, `post-check.txt`); CPU/RAM máy chính (`host-summary.txt`).

Căn cứ mất/trùng: tổng đơn `k6-t2-%` trong DB và tổng `LOG-END-OFFSET` của `order.created` và `notification` đều bằng `orders_ok` của k6 (`db-check.txt` lọc theo mốc `START` nên có thể thiếu vài đơn đầu do đồng hồ lệch 1-2 giây). Số thô: `~/measure/ram-kafka/<nhãn>/` (VM), `measure\ram-kafka\<nhãn>\` (máy chính). Copy ngay sau mỗi lượt T2 vì lượt sau `restore` xóa DB.

## 4. Lịch

| Ngày | Việc                                                                                                                              | Xong khi                        |
| ---- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| 2    | `4G-2B`: 3 T1, 3 T2                                                                                                               | xong                            |
| 3    | Đổi sang **6 GB:** `6G-1B`, `6G-2B` (bổ sung), `6G-3B`, mỗi cấu hình 3 T1 + 3 T2                                                  | xong                            |
| 4    | Snapshot VMware, đổi sang **2 GB:** `2G-1B`: 3 T2. Đo lại lượt nghi ngờ (mỗi lượt tối đa 1 lần)                                   | Mọi ô có số hoặc "không hợp lệ" |
| 5    | Điền bảng, vẽ biểu đồ, viết kết luận; trả VM về cấu hình chuẩn (`scripts/kafka-cluster.sh 1`, 4 GB, `.env` như bản gốc), snapshot | Bảng và biểu đồ xong            |

Ngày 3 ước tính khoảng 4 giờ với 3 cấu hình 6 GB (chưa đo thực tế).

## 5. Quy tắc dừng và đo lại

- **Đo lại 1 lần** nếu: CPU máy chính > ~80% hoặc RAM trống Windows < ~2 GB trong lượt (`host-summary.txt`); `kafka-cluster.sh` không "ĐẠT"; `config.txt` sai; container restart ngoài dự kiến. Lần hai vẫn lỗi thì ghi "không hợp lệ".
- **Không điều tra nguyên nhân trong ngày đo**; ghi nghi vấn vào sổ đo, chỉ xử lý ở ngày 5 nếu ảnh hưởng bảng.
- **Nếu thiếu giờ:** giữ T1 đủ 3 lượt (rẻ). T2 chỉ 1 lượt chạy được nhưng mất trung vị và dải min-max (bản gốc dao động rộng: p95 thông báo bậc 80 là 116-822 ms, bậc 120 là 18,7-80 giây), nên chỉ kết luận được khác biệt lớn, dứt khoát (OOM, mất/trùng, `OOMKilled`, bậc bền vững lệch ≥ 1 bậc, `available` lệch hàng trăm MB). Ưu tiên `L=1` mọi cấu hình, rồi `L=2`, `L=3` theo `6G-1B`, `6G-3B`, `6G-2B`; ghi rõ ô chỉ có 1 lượt.
- **2 GB:** OOM, swap nặng hoặc hệ thống không đạt là **kết quả**; ghi bằng chứng (`free.csv`, `after.txt`, `dmesg`), không tinh chỉnh. `t2-monitor-vm.sh` chỉ ghi `ALERT` vào `events.txt` khi `available` < 300 MB (không dừng k6). k6 tự dừng khi tỷ lệ lỗi đơn ≥ 30% (sau 20 giây đầu): ghi bậc bị dừng. Mọi đơn thất bại thì `analyze_e2e.py` báo `Không có dòng ORD`: dùng bảng k6 và `e2e-summary.json`. Chạy trong `tmux`.
- **6 GB:** sau khi bật VM cần RAM trống Windows ≥ ~3 GB (ngưỡng đề xuất, chưa kiểm chứng); thiếu thì dừng phiên 6 GB, bỏ `6G-1B`, `6G-2B`, `6G-3B`, ghi rõ trong báo cáo.

## 6. Kết quả cần có

Một bảng; mỗi ô là trung vị 3 lượt kèm min-max và chênh lệch % so với mốc (cột `4G-1B` cho `2G-1B`, `6G-1B`, `4G-2B`; cột `6G-1B` cho `6G-2B` và `6G-3B`).

| Thông số                                       | Gốc `4G-1B`                   | `2G-1B` | `6G-1B` | `4G-2B` | `6G-2B` | `6G-3B` |
| ---------------------------------------------- | ----------------------------- | ------- | ------- | ------- | ------- | ------- |
| `total` RAM đo được (MB)                       | 3350                          |         |         |         |         |         |
| T1: msg/s, MB/s                                | 386.922 (377.501-392.619); 96 | n/a     |         |         |         |         |
| T2: đơn/giây bền vững tối đa                   | ~80                           |         |         |         |         |         |
| T2: p95 thông báo ở 20, 40, 80 đơn/giây        | Phụ lục B                     |         |         |         |         |         |
| T2: p95 `POST /orders` ở bậc bền vững cao nhất | Phụ lục B                     |         |         |         |         |         |
| Lỗi 409, 5xx / mất / trùng                     | 0 / 0 / 0                     |         |         |         |         |         |
| CPU VM đỉnh (%)                                |                               |         |         |         |         |         |
| `available` thấp nhất (MB)                     | 1262 (T1), 1364 (T2)          |         |         |         |         |         |
| Swap tối đa (MB)                               |                               |         |         |         |         |         |
| `OOMKilled` / `RestartCount`                   | false / 0                     |         |         |         |         |         |

**Biểu đồ (3):** p95 thông báo theo đơn/giây cho từng cấu hình; msg/s T1 theo số broker kèm vạch bản gốc; `available` thấp nhất theo cấu hình.

**Kết luận:** mỗi cột một câu, chỉ nêu khác biệt vượt dải min-max của cả hai bên. **Hạn chế cần ghi:** 3 lượt mỗi ô (hoặc ít hơn nếu có ô chỉ 1 lượt); bậc 60 giây; các broker dùng chung CPU và đĩa của một VM; bản gốc không được đo lại; bản gốc không khôi phục DB giữa lượt còn đợt này có khôi phục; `6G-2B` là ô bổ sung ngoài kế hoạch gốc; giá trị tồn kho thực tế từng cấu hình (`4G-2B`: 100.000, đặt thủ công sau `restore`; ngày 3: 1.000.000 đặt trong dump, xác nhận ở `stock-<nhãn>.txt`); phân tích T2 qua `k6-norm.log` (đã chuẩn hóa định dạng log); `db-check.txt` thiếu vài đơn đầu do mốc `START`; T1 các cấu hình mới đo khi chỉ có broker chạy, theo `env.txt` bản gốc (suy ra, không có tài liệu xác nhận).

## 7. Không làm trong đợt đo

Đo lại `4G-1B`; đo 3 broker ở 4 GB; các cấu hình T1 khác ngoài `base`; WAF `DetectionOnly`/`On`; cache tắt/bật; `DATABASE_POOL_MAX=10`; hai consumer; Kafka UI; đo chịu lỗi; tinh chỉnh heap hoặc cấu hình 2 GB; sửa code; viết thêm script hay tài liệu (trừ bản sao `run.sh`/`env.sh` ở C.1; các hàm ở C.2-C.3 chỉ dán vào dòng lệnh, không lưu thành file). Giảng viên yêu cầu thêm thì đo riêng sau.

## 8. Phụ lục A: T1 (Kafka thuần)

Đo giới hạn riêng của Kafka (không qua ứng dụng); nguồn: mục T1, L6 của `ke-hoach-kafka-nginx.md` (repo không có script T1).

- `kafka-*-perf-test.sh` chạy trong **container tạm** cùng mạng `shop-vm_default`, `-m 512m`, heap 256M; **không** chạy trong container `kafka` (JVM công cụ thừa hưởng `-Xmx512M`, cộng heap broker vượt `mem_limit` 1 GiB, và làm lẫn `docker stats`). Bản 4.4: `--command-property` (producer), `--num-records` (consumer).
- `base`: 3 partition, `acks=all`, idempotent, 260 B, không nén, bão hòa (`--throughput -1`); `N=2000000` bản ghi/lượt (≈5 giây ở ~387 nghìn msg/s), `batch.size=16384`; `warmup` 500.000 bản ghi không tính; 3 lượt lấy trung vị. msg/s lấy từ dòng cuối `.prod`.
- **Bản gốc:** **386.922 msg/s (96 MiB/s)** (3 lượt: 386.922, 392.619, 377.501); `available` thấp nhất 1262 MB; không OOM.
- p99 bão hòa dao động 96-1470 ms giữa các lượt cùng cấu hình: **không dùng để so sánh**. Cú treo 1-2 giây kèm iowait cao thỉnh thoảng có: ghi nhận, không điều tra.

## 9. Phụ lục B: T2 (đầu-cuối qua ứng dụng)

Đo mức đơn/giây mà luồng `POST /orders` → Postgres → Kafka `order.created` → `notification` → admin nhận `notification:new` (WebSocket) giữ được. Nguồn: mục T2 của `ke-hoach-kafka-nginx.md`, `k6/e2e-ramp.js`, `scripts/t2-monitor-vm.sh`, `analyze_e2e.py`, `summarize_t2_monitor.py`. Bản gốc đo 19/11/2026: 9 lượt, 219.020 đơn.

- **k6 (hai scenario):** `orders` = `ramping-arrival-rate`, `RATES` mặc định `5,10,20,40,80,120,160` đơn/giây, mỗi bậc `STEP=60` giây (bậc 0-6), `MAX_VUS = USERS - 2 = 98` VU (`USERS=100`, tài khoản `k6-t2-<i>@example.com`); mỗi iteration `POST /cart/items` rồi `POST /orders` (COD). VU rảnh nhận đơn kế; hết VU thì k6 bỏ iteration và đếm vào `dropped_iterations` (tín hiệu quá tải, cố ý đo). `listener` = `per-vu-iterations`, **1 VU** chạy cả bài đo, giữ một WebSocket admin (tự nối lại sau 1 giây) và ghi `NTF <orderId> <thời điểm>`. Một VU là đủ vì `notification:new` chỉ gửi cho admin; nhiều listener sẽ đếm trùng, làm sai độ trễ và phép kiểm mất/trùng. Tổng 99 VU, không phụ thuộc cấu hình.
- **Biến:** `HOST`, `PRODUCT_IDS`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SUMMARY_FILE`, `--console-output` (bắt buộc cho `analyze_e2e.py`); `USERS`, `RATES`, `STEP`, `DRAIN`, `HOT` giữ mặc định. `setup()` tự dừng nếu một sản phẩm có tồn kho < ~2.900.
- **Độ trễ thông báo** = lúc nhận `notification:new` trừ lúc nhận phản hồi `POST /orders` (đồng hồ k6). Bậc 120 và 160 có thể `Insufficient VUs` nên là **cận dưới**. **Mức bền vững** = bậc cao nhất có p95 trễ thông báo < 1 giây; quá mức đó không mất thông báo, chỉ trễ.
- **Kiểm đúng đắn mỗi lượt (gốc đạt 9/9):** `processed_events` của builder và sender bằng số đơn; 0 dòng `Bỏ qua trùng`, `thử lại sau`, `chuyển ... dlt`; offset DLT không tăng; lag cuối 0; `OOMKilled` false, `RestartCount` 0.

**Bản gốc, WAF `Off` (4 lượt `off-run1`-`off-run4`):**

| Bậc (đơn/giây) | p95 `POST /orders`    | p95 trễ thông báo |
| -------------- | --------------------- | ----------------- |
| ≤ 40           | 12-36 ms              | 20-30 ms          |
| 80             | 24-58 ms              | 116-822 ms        |
| 120            | 44-353 ms (cận dưới)  | 18,7-80 giây      |
| 160            | 256-406 ms (cận dưới) | 51-77 giây        |

Bền vững ~**80 đơn/giây**; 0 lỗi 409/5xx; 0 mất/trùng; `available` thấp nhất 1364 MB. Nút thắt bản gốc: CPU VM và tốc độ consumer (~133 thông báo/giây mỗi instance), không phải Kafka.
