# L6. Phương pháp đo tải

Tuần 12, ngày 2 (18/11/2026). Phạm vi theo `ke-hoach-kafka-nginx.md`: throughput, latency theo percentile (p95, p99), consumer lag, điểm gãy, đo từng tầng (Kafka thuần, end-to-end).

Tệp có hai phần: mục 1 đến 6 là phương pháp (dùng lại cho T2, T4 và k6 tuần 13); mục 7 áp dụng vào kết quả T1 đã đo, kèm nhận xét "node 1 GiB RAM này chịu được bao nhiêu". Số liệu thô nằm ở `measure/kafka-t1/` (ngoài Git). Chỗ nào chưa có số thì ghi rõ là không có số.

---

## 1. Câu hỏi cần trả lời

Giảng viên hỏi: Kafka chịu tải tối đa bao nhiêu? Câu hỏi này gồm hai phần khác nhau:

1. **Bản thân Kafka (một broker, 1 GiB RAM) xử lý được bao nhiêu message mỗi giây?** Đo bằng công cụ có sẵn của Kafka, không qua ứng dụng (T1).
2. **Hệ thống của mình, từ lúc khách đặt đơn đến lúc thông báo hiện lên, chịu được bao nhiêu?** Đo qua ứng dụng (T2). Nhiều khả năng nút thắt nằm ở Postgres hoặc `DATABASE_POOL_MAX=5`, không phải Kafka; nếu đúng thì ghi rõ cùng số liệu chứng minh.

Tách hai tầng để khi hệ thống chậm, biết chậm ở đâu thay vì đoán.

---

## 2. Chỉ số và lý do chọn

| Chỉ số                      | Định nghĩa                                                                          | Vì sao chọn                                                                                                                                                                                                                         | Lấy ở đâu                                                    |
| --------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| **Throughput (msg/s)**      | Số message producer ghi (hoặc consumer đọc) mỗi giây.                               | Trả lời trực tiếp "chịu được bao nhiêu".                                                                                                                                                                                            | `kafka-producer-perf-test.sh`, `kafka-consumer-perf-test.sh` |
| **Throughput (MB/s)**       | Số byte payload mỗi giây.                                                           | msg/s thay đổi mạnh theo kích thước message; MB/s cho biết khi nào tài nguyên (đĩa, băng thông) mới là giới hạn. Công cụ Kafka tính MB bằng 1 048 576 byte (MiB) và chỉ đếm payload, không đếm key, header và phần phụ trội của lô. | Cùng công cụ                                                 |
| **Latency p50 / p95 / p99** | Thời gian từ lúc gửi đến lúc broker xác nhận, ở phân vị 50 / 95 / 99.               | Trung bình giấu đuôi chậm: ở cùng một cấu hình `base`, trung bình các lượt là 178 đến 271 ms nhưng p99 là 869 đến 1365 ms. Người dùng gặp đuôi chậm, không gặp trung bình.                                                          | Dòng kết quả cuối của công cụ                                |
| **Consumer lag**            | Số message đã ghi mà consumer chưa xử lý (`LOG-END-OFFSET` trừ `CURRENT-OFFSET`).   | Cho biết consumer có theo kịp producer không. Lag tăng đều nghĩa là hệ thống đang quá tải ở khâu đọc.                                                                                                                               | `kafka-consumer-groups.sh --describe` (T2, T4)               |
| **Điểm gãy (knee)**         | Mức tải thấp nhất mà một tiêu chí đặt trước bị vi phạm (mục 5).                     | Tải thật chỉ có ý nghĩa khi so với điểm gãy, không so với trần bão hòa.                                                                                                                                                             | Dãy tốc độ cố định (mục 3)                                   |
| **Tài nguyên**              | CPU và RAM của broker; CPU của client; CPU, iowait của toàn VM; `available` của VM. | Chỉ ra nút thắt (mục 4.3) và bảo đảm phép đo không làm VM cạn RAM.                                                                                                                                                                  | `docker stats`, `vmstat`, `free -m`                          |

---

## 3. Hai chế độ tải

**Chế độ bão hòa** (`--throughput -1`): producer gửi hết tốc độ có thể. Cho **trần** của hệ thống. Độ trễ ở chế độ này chủ yếu là thời gian xếp hàng trong bộ đệm của client, không phản ánh độ trễ thường ngày: ở T1 p99 của cùng một cấu hình dao động từ 96 đến 1470 ms giữa các lượt. Dùng để so sánh **thông lượng** giữa các cấu hình, không dùng p99 để so sánh.

**Chế độ tốc độ cố định** (`--throughput N`): producer cố gửi đúng N message mỗi giây. Cho **độ trễ ở một mức tải xác định** và là cách tìm điểm gãy: tăng N từng nấc, quan sát nấc nào tốc độ đạt được tụt khỏi mục tiêu hoặc p99 vượt ngưỡng.

Với k6 cũng có hai mô hình tương ứng (kiến thức chung về k6, khớp với các kịch bản trong `k6/`):

| Mô hình                          | Cách hoạt động                                                                 | Kịch bản trong repo | Khi dùng                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------ | ------------------- | ----------------------------------------------------------------------------------------- |
| **Mở** (`constant-arrival-rate`) | Mỗi giây phát đúng N request bất kể hệ thống trả lời nhanh hay chậm.           | `k6/failover.js`    | Tìm điểm gãy và đo độ trễ ở tải xác định; hệ thống chậm thì hàng đợi dài ra và lộ ngay.   |
| **Đóng** (`constant-vus`)        | Có N người dùng ảo, mỗi người gửi request kế tiếp sau khi nhận phản hồi trước. | `k6/read.js`        | Mô phỏng số người dùng cố định; khi hệ thống chậm, tải **tự giảm**, nên che mất điểm gãy. |

Các kịch bản khác: `k6/orders-20.js` dùng `shared-iterations` (đúng 20 đơn, kiểm chức năng), `k6/ws-hold.js` dùng `per-vu-iterations` (giữ N WebSocket). Cho T2 nên dùng mô hình mở, tăng dần tốc độ đặt đơn.

---

## 4. Đo từng tầng

### 4.1 Tầng 1: Kafka thuần (T1)

Công cụ `kafka-producer-perf-test.sh` và `kafka-consumer-perf-test.sh` ghi vào **topic test riêng** (`perf-<nhãn>`, tạo trước và xóa sau mỗi lượt), không đụng `order.created`. Không qua ứng dụng, không qua WAF, không qua Postgres. Kết quả là giới hạn của broker cộng client công cụ trên VM này.

### 4.2 Tầng 2: end-to-end (T2)

Qua Nginx và WAF, `POST /orders`, transaction Postgres, publish, hai consumer group, Socket.IO. Đo song song: tốc độ đặt đơn thành công, p95 của `POST /orders`, consumer lag của hai group, độ trễ từ lúc tạo đơn đến sự kiện `notification:new`. Chạy với `MODSEC_RULE_ENGINE` ở `DetectionOnly` và `Off` để tách ảnh hưởng của WAF. Khi đo, chỉ bật consumer ở một instance (`KAFKA_CONSUMERS_ENABLED=false` ở instance còn lại) để phân phối partition không làm lệch kết quả.

### 4.3 Xác định nút thắt

So tài nguyên ở cùng thời điểm với mức tải: nút thắt là tài nguyên chạm trần trước khi tốc độ đạt được dừng tăng. Thứ tự kiểm: CPU broker (trần 400% với 4 vCPU), CPU client, CPU toàn VM, iowait và byte ghi đĩa (`vmstat`), RAM (`available`). Cả ba cùng thấp mà tốc độ không tăng thì nghi giới hạn ở phía client hoặc ở cấu hình (số in-flight request, bộ đệm).

---

## 5. Quy tắc phương pháp

1. **Điều kiện đo cố định và ghi lại**: VM 4 vCPU, 4 GB (`total` 3350 MB); đóng Brave, VS Code, DBeaver; `wsl --shutdown`; tắt tunnel; dừng `web`, hai backend, `postgres`, `redis` khi đo Kafka thuần. Ghi `nproc`, `free -m`, `df`, `docker stats` trước khi đo (`env.txt`), RAM trống Windows trước và sau (QĐ ở mục 12.2).
2. **Đổi từng biến một** so với cấu hình gốc (`base`: 260 B, 3 partition, `acks=all`, idempotent, `linger.ms=0`, `batch.size=16384`).
3. **Bỏ lượt khởi động** (JVM chưa nóng) và, ở tốc độ cố định, dùng `--warmup-records` để loại các record đầu khỏi thống kê.
4. **Lặp ít nhất 3 lần**, báo **trung vị và khoảng min–max**, không chỉ trung vị. Chênh lệch giữa các cấu hình nhỏ hơn biến động giữa các lượt thì coi là không phân biệt được.
5. **Lấy mẫu tài nguyên song song**, mỗi giây, ghi `available` của VM. Bộ lấy mẫu có chi phí: `docker stats --no-stream` mất khoảng một giây mỗi lần gọi, nên thêm bộ lấy mẫu có thể làm đổi kết quả (xem mục 7.5).
6. **Công cụ chạy trong container tạm**, cùng mạng với broker, không chạy trong container `kafka`, vì hai lý do: (a) JVM công cụ thừa hưởng `KAFKA_HEAP_OPTS=-Xmx512M -Xms512M` của container broker nên cộng với heap broker vượt `mem_limit` 1 GiB, có nguy cơ OOM; (b) `docker stats` của broker sẽ lẫn CPU và RAM của client. Container tạm: `-m 512m`, heap 256M, nhãn `perf-tool=1` để dừng đúng container khi cần.
7. **Ngưỡng dừng** (QĐ 17): dừng nếu `available` < 300 MB hoặc `dmesg` có dòng OOM mới. Sau mỗi phiên ghi `free -m`, `OOMKilled`, `RestartCount`.
8. **Kiểm tra đĩa** trước mỗi lượt: lượt tốc độ cao ghi hàng GB; script dừng khi đĩa trống dưới 2500 MB.
9. **Giữ số liệu thô ngoài Git** (`measure/`), kèm script và `env.txt`, để dựng lại bảng.

Hai điểm cấu hình dễ sai khi tự đo lại:

- `acks=1` đi cùng `enable.idempotence=false`: producer từ chối `acks=1` kèm idempotent (`ConfigException`). Vì vậy so sánh `acks` cần ba cấu hình: (`acks=1`, không idempotent), (`acks=all`, không idempotent), (`acks=all`, idempotent, là cấu hình của ứng dụng).
- Bản 4.4 của công cụ dùng `--bootstrap-server` và `--command-property` cho producer, `--num-records` cho consumer; các tên cũ (`--producer-props`, `--messages`) đã bị đánh dấu deprecated.

---

## 6. Định nghĩa "điểm gãy" và "chịu tải tối đa"

Đặt tiêu chí **trước khi đo**, không chọn sau khi thấy số:

- **Điểm gãy** của một nấc tốc độ cố định: tốc độ đạt được dưới 97% mục tiêu, **hoặc** p99 (trung vị các lượt) trên 50 ms, **hoặc** có lỗi.
- **Mức chịu tải bền vững** (sustained): mức cao nhất mà mọi nấc từ thấp đến đó đều chưa vi phạm tiêu chí.
- **Trần bão hòa**: thông lượng tối đa ở chế độ `--throughput -1`; ghi riêng, không gọi là "chịu tải" vì độ trễ lúc đó là thời gian xếp hàng.

Ngưỡng 97% và 50 ms do người thực hiện chọn; đổi ngưỡng thì phải nêu trong báo cáo và tính lại.

---

## 7. Áp dụng: kết quả T1 (Kafka thuần)

### 7.1 Điều kiện đo

| Mục        | Giá trị                                                                                                                                                                                                                                                                                       |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Thời điểm  | Phiên 1 (ma trận cấu hình và tốc độ cố định lần 1): 17/11/2026 từ 20:43. Phiên 2 (tốc độ cố định mở rộng): 18/11/2026 từ 09:12 (`extra-1118-0912`).                                                                                                                                           |
| VM         | VMware (`systemd-detect-virt`), 4 vCPU, `total` 3350 MB, swap 2 GB (dùng 16 KB), `available` 2223 MB trước khi đo, root 19 GB còn 4,6 GB (dùng 75%).                                                                                                                                          |
| Đĩa        | Máy chính dùng SSD. Ghi tuần tự trong VM: `dd bs=1M count=2048 oflag=direct` cho 216 MB/s (2 GiB trong 9,96 giây; 209 MB/s ở giữa lượt), tức khoảng 206 MiB/s.                                                                                                                                |
| Mạng       | Client và broker ở cùng VM, nối qua cầu Docker `shop-vm_default`, không đi qua card mạng của VMware. Card `ens33` 192.168.99.144/24, cổng mặc định 192.168.99.2 (địa chỉ thường gặp của chế độ NAT trong VMware; suy luận, chưa đối chiếu với cấu hình VMware). Kiểu mạng không ảnh hưởng T1. |
| Broker     | `apache/kafka:4.4.0`, một node KRaft, `mem_limit` 1 GiB, heap 512M. Lúc rảnh: 692 MiB, 0,91% CPU.                                                                                                                                                                                             |
| Client đo  | Container tạm `apache/kafka:4.4.0`, `-m 512m`, heap 256M, cùng mạng. Client Java của công cụ Kafka, khác client của ứng dụng (librdkafka).                                                                                                                                                    |
| Tải        | Payload ngẫu nhiên 260 B (đo từ envelope `order.created` thật), không nén, RF=1, `acks=all` + idempotent (trừ khi ghi khác).                                                                                                                                                                  |
| Sau khi đo | RAM trống Windows thấp nhất khoảng 6 GB trong lúc đo (không ghi riêng trước và sau). Không có OOM và không có container nào khởi động lại (người thực hiện báo). Dữ liệu `vmstat` (iowait, steal): mục 7.5.                                                                                   |

### 7.2 Chế độ bão hòa: trung vị và khoảng của 3 lượt

MB/s tính theo công cụ (MiB/s, chỉ payload). CPU là phần trăm của một core (`docker stats`; trần 400), trung bình ở đoạn ổn định, hiện khoảng của 3 lượt; RAM là giá trị lớn nhất trong 3 lượt.

| Cấu hình (chỉ đổi so với `base`)             | msg/s trung vị [min–max]  | MB/s (trung vị) | CPU broker tb | RAM broker max |
| -------------------------------------------- | ------------------------- | --------------- | ------------- | -------------- |
| `base` (3 partition, `acks=all`, idempotent) | 386 922 [377 501–392 619] | 95,9            | 36–71         | 783 MiB        |
| `acks=1`, không idempotent                   | 453 412 [437 924–539 374] | 112,4           | 30–62         | 926 MiB        |
| `acks=all`, không idempotent                 | 439 560 [340 078–484 614] | 109,0           | 38–83         | 645 MiB        |
| 1 partition                                  | 341 064 [278 552–360 685] | 84,6            | 47–82         | 755 MiB        |
| 6 partition                                  | 388 274 [354 673–534 188] | 96,3            | 74–100        | 874 MiB        |
| message 1 KiB                                | 127 065 [111 210–131 822] | 124,1           | 36–90         | 1020 MiB       |
| message 10 KiB                               | 10 963 [10 467–13 024]    | 107,1           | 45–52         | 1009 MiB       |
| `linger.ms=5`                                | 464 360 [383 509–469 263] | 115,1           | 33–38         | 535 MiB        |
| `linger.ms=20`                               | 475 624 [442 968–480 538] | 117,9           | 37–88         | 608 MiB        |
| `batch.size=64k`, `linger=0`                 | 556 328 [520 156–704 225] | 137,9           | 73–91         | 710 MiB        |
| `linger=20`, `batch=128k`                    | 561 325 [560 067–743 771] | 139,2           | 25–68         | 1016 MiB       |

Số lớn nhất ghi nhận: 743 771 msg/s và 184,4 MiB/s (`l20-b128k`, lượt 3).

**Đọc bảng (chỉ nêu điều số liệu ủng hộ):**

- **Chỉ `base` ổn định** giữa các lượt (chênh max–min khoảng 4% trên trung vị). Các cấu hình khác dao động 8 đến 46%, nên chênh lệch nhỏ giữa chúng nằm trong nhiễu.
- **Idempotent và `acks`:** `base` (idempotent) thấp hơn `acks=all` không idempotent khoảng 12% ở trung vị, nhưng khoảng của hai bên chồng lên nhau; không khẳng định được chi phí. `acks=1` so với `acks=all` (đều không idempotent) chênh khoảng 3%: nhất quán với RF=1, nơi hai mức này chỉ chờ leader.
- **Số partition:** 1 partition thấp hơn `base` khoảng 12% (341 064 so với 386 922; tính ngược lại thì 3 partition cao hơn 1 partition khoảng 13%) và khoảng không giao nhau (cao nhất của 1 partition là 360 685, thấp nhất của `base` là 377 501). 3 so với 6 partition không phân biệt được.
- **Gom lô:** `batch.size=64k` (ngay cả với `linger=0`) cao hơn `base` ở cả 3 lượt (thấp nhất 520 156 so với cao nhất 392 619 của `base`), khoảng +44% ở trung vị. `linger.ms=20` cho khoảng +23% và khoảng min-max không chồng lên `base` (thấp nhất 442 968 so với cao nhất 392 619 của `base`). `linger.ms=5` cho khoảng +20% nhưng thấp nhất 383 509 nằm trong khoảng của `base` (377 501 đến 392 619), nên theo quy tắc mục 5.4 chưa phân biệt được với `base`. Hiểu hợp lý: ở chế độ bão hòa client luôn bị dồn việc, nên lô được lấp đầy trong lúc chờ phản hồi của các request đang bay.
- **Kích thước message:** msg/s giảm mạnh khi message lớn lên (387 nghìn xuống 127 nghìn xuống 11 nghìn), còn MB/s ở 1 KiB và 10 KiB là 124 và 107 MiB/s. Chưa kết luận được giới hạn nằm ở số byte: hai ô này dùng `batch.size` mặc định 16 KiB, trong khi ô `l20-b128k` với message 260 B đạt 139 MiB/s (trung vị) và 184 MiB/s (lượt tốt nhất). Với message 10 KiB, một lô 16 KiB chứa đúng 1 message, nên mức 107 đến 124 MiB/s có thể do cấu hình lô. Muốn kết luận cần đo thêm 1 KiB và 10 KiB với `batch.size` lớn (chưa đo).
- **p99 ở chế độ bão hòa** dao động 96 đến 1470 ms giữa các lượt cùng cấu hình: không dùng để so sánh cấu hình.
- **Consumer** đọc 1,0 đến 1,4 triệu msg/s, nhưng mỗi lượt chỉ đọc vài giây dữ liệu còn nóng trong page cache; đây là cận trên, không phải năng lực đọc thực. Một số giá trị trùng y hệt giữa các cấu hình khác nhau (1 289 491 ở `acks=1` và `l20-b128k`; 1 044 932 ở `batch64k` và `rate50000`), có thể do độ phân giải thời gian của công cụ khi lượt ngắn; chưa kiểm các tệp `.cons`.

### 7.3 Tốc độ cố định: phiên 1 (một lượt mỗi mức, không khởi động)

20 giây mỗi mức; số record tương ứng tốc độ.

| Mục tiêu (msg/s) | Đạt (msg/s) | p50 | p95 | p99 | max (ms) | CPU broker tb      |
| ---------------- | ----------- | --- | --- | --- | -------- | ------------------ |
| 100              | 100         | 1   | 2   | 22  | 293      | 32 (không tin cậy) |
| 1 000            | 999         | 0   | 1   | 16  | 317      | 9                  |
| 10 000           | 9 995       | 0   | 1   | 6   | 283      | 25                 |
| 25 000           | 24 988      | 0   | 1   | 7   | 288      | 35                 |
| 50 000           | 49 973      | 0   | 1   | 11  | 318      | 31                 |
| 75 000           | 74 959      | 1   | 2   | 31  | 286      | 25                 |
| 100 000          | 99 880      | 1   | 2   | 34  | 287      | 47                 |

Độ trễ tính bằng ms. `max` gần như không đổi (283 đến 318 ms) ở mọi mức tải, nên nhiều khả năng là chi phí khởi động của một lượt (kết nối, metadata, JIT) chứ không phải trạng thái ổn định; với mức 100 msg/s chỉ có 2000 record nên p99 là trung bình của 20 record chậm nhất, bị các record đầu chi phối. CPU ở mức 100 msg/s (32%) không đáng tin vì mẫu ít và còn lẫn tạo, xóa topic.

### 7.4 Tốc độ cố định: phiên 2 (3 lượt mỗi mức, có `--warmup-records`)

Mỗi lượt tính theo số record ghi trong `summary.txt` (2 571 429 record đo sau khi bỏ 428 571 record khởi động; tức tổng 3 000 000 record mỗi lượt, `CAP` trong script), nên cửa sổ đo ngắn dần khi tốc độ tăng: khoảng 25,7 giây ở 100 nghìn, 20,6 giây ở 125 nghìn, 17,1 giây ở 150 nghìn, 12,9 giây ở 200 nghìn, 8,6 giây ở 300 nghìn msg/s (suy ra từ số record). Chưa chạy các mức 250 nghìn và 350 nghìn.

| Mục tiêu (msg/s) | Đạt / mục tiêu, 3 lượt | p50, 3 lượt (ms) | p99, 3 lượt (ms) | CPU broker tb | CPU client tb |
| ---------------- | ---------------------- | ---------------- | ---------------- | ------------- | ------------- |
| 100 000          | 99,9%, 99,9%, 99,9%    | 1, 1, 1          | 787, 156, 238    | 68            | không có số   |
| 125 000          | 99,8%, 99,9%, 99,9%    | 1, 1, 1          | 778, 32, 430     | 78            | 58            |
| 150 000          | 99,8%, 99,9%, 99,9%    | 1, 1, 1          | 409, 962, 215    | 49            | 67            |
| 200 000          | 108%, 99,8%, 99,7%     | 323, 1, 1        | 1528, 7, 482     | 51            | 100           |
| 300 000          | 109%, 99,4%, 99,5%     | 147, 3, 1        | 1412, 1103, 951  | 46            | 152           |

Các lượt đạt trên 100% mục tiêu (200 nghìn lượt 1, 300 nghìn lượt 1) là producer bị chậm lúc khởi động rồi chạy bù.

**Đọc bảng:**

- Tốc độ đạt được (trung vị) giữ ở 99,5% mục tiêu hoặc hơn ở mọi mức đến 300 000 msg/s; lượt thấp nhất là 99,4% (300 000, lần 2).
- p50 là 1 ms ở 12 trên 15 lượt.
- p99 của cùng một mức dao động rất rộng, từ 7 ms đến 1528 ms: lượt `200 000 / lần 2` gần hoàn hảo (p99 7 ms, max 18 ms) trong khi `100 000 / lần 1` có p99 787 ms. Độ trễ đuôi không tăng đều theo tải mà phụ thuộc vào việc lượt đó có gặp một cú treo vài trăm ms hay không; với cửa sổ đo ngắn, một cú treo 0,26 giây ở 100 nghìn msg/s đã chiếm 1% số record nên p99 bằng đúng độ dài cú treo.
- CPU broker không vượt 78% của một core (trần 400); CPU client tăng theo tải (58% lên 152% của một core), lớn hơn broker ở các mức cao.

### 7.5 p99 không ổn định giữa các phiên: dữ liệu `vmstat` và thử nghiệm A/B

Ở cùng mức 100 000 msg/s có ba bộ số:

| Phiên              | Thời điểm                  | Số lượt | p99 từng lượt (ms)               |
| ------------------ | -------------------------- | ------- | -------------------------------- |
| 1                  | 17/11 tối, không khởi động | 1       | 34                               |
| 2                  | 18/11 sáng, từ 09:12       | 3       | 787, 156, 238                    |
| 3 (thử nghiệm A/B) | 18/11 tối, từ 18:29        | 12      | 3 đến 5 ở 11 lượt; 1824 ở 1 lượt |

Dữ liệu `vmstat` của 15 lượt phiên 2 (`vm-check.txt`) cho thấy:

- **Steal bằng 0** ở cả 15 lượt. Lưu ý: VMware thường không báo steal cho máy khách, nên số 0 không loại trừ hẳn khả năng CPU bị hypervisor lấy (kiến thức chung, chưa kiểm).
- **iowait đi cùng p99.** Hệ số Spearman giữa p99 và `wa` lớn nhất là +0,94; với `wa` trung bình +0,90; với số giây có `wa` từ 10% trở lên +0,81 (n = 15). Nhóm 10 lượt có p99 từ 400 ms trở lên có `wa` lớn nhất trung vị 22%; nhóm 5 lượt p99 dưới 400 ms có trung vị 4%. Lượt tốt nhất (`rate200000-r2`, p99 7 ms) có `wa` bằng 0 suốt lượt. **So trong cùng một mức tải** (để loại ảnh hưởng của tốc độ): 13 trên 15 cặp lượt có p99 và `wa` lớn nhất cùng chiều. Có ngoại lệ: `rate150000-r2` (p99 962 ms) chỉ có `wa` trung bình 1,6% (lớn nhất 19%).
- **Không phải băng thông đĩa bị bão hòa.** Ở 100 nghìn msg/s payload chỉ khoảng 26 MB/s, nhưng `wa` lớn nhất tới 28% và p99 tới 787 ms. Số ghi ra đĩa (`bo`) có đỉnh tới khoảng 247 MiB/s (`rate200000-r1`), vượt mức 206 MiB/s của `dd` (`dd` dùng hàng đợi một request nên chỉ là cận dưới, không phải trần). Hợp lý nhất: kernel ghi dữ liệu xuống đĩa theo từng đợt (writeback của page cache) và làm broker bị treo vài trăm mili giây. Đây là giả thuyết, chưa kiểm.
- **Ngưỡng writeback của VM** (đo ngày 18/11/2026): `vm.dirty_background_ratio=10`, `vm.dirty_ratio=20`, `vm.dirty_expire_centisecs=3000`, `vm.dirty_writeback_centisecs=500`; `Dirty` lúc rảnh 280 kB. Với `free` 808 MB và `buff/cache` 1701 MB, ngưỡng nền khoảng 230 MB và ngưỡng cứng khoảng 460 MB (ước tính; kernel tính phức tạp hơn). Ở 100 nghìn msg/s, tốc độ ghi khoảng 30 MB/s (ước tính, gồm phần phụ trội) nên ngưỡng nền đạt sau khoảng 7 giây; ở 300 nghìn msg/s sau khoảng 2 đến 3 giây. Chiều này phù hợp với giả thuyết writeback, nhưng `Dirty` chưa được ghi trong phiên 2.
- **Thứ tự lượt có ảnh hưởng.** Vòng `r1` (chạy đầu của mỗi mức) tệ nhất: p99 trung vị 787 ms so với 156 ms (vòng `r2`) và 430 ms (vòng `r3`); `wa` lớn nhất trung vị 28% so với 7% và 13%. CPU toàn VM (100 trừ phần trăm rảnh, gồm cả iowait) ở vòng `r1` cao nhất ở cả 5 mức (58, 59, 67, 85, 82% so với 26 đến 60% ở `r2`, `r3`); sau khi trừ `wa` trung bình, `r1` vẫn dùng CPU nhiều hơn ở 4 trên 5 mức (ví dụ 66% so với 29 đến 30% ở 150 nghìn msg/s). Nguyên nhân chưa rõ. Ma trận chưa ngẫu nhiên hóa thứ tự nên chưa tách được "mức tải" khỏi "thứ tự chạy".

**Kiểm tra thời gian lấy mẫu (18/11/2026):** khớp với thời gian tạo tải. Lượt `rate100000-r1` có 7 dòng báo cáo của producer (6 khoảng 5 giây, tức 30 giây), `stats` từ 09:13:22 đến 09:13:52 và 37 dòng `vmstat`; lượt `rate300000-r1` có 3 dòng báo cáo (khoảng 10 giây) và 15 dòng `vmstat`. Khởi động một container công cụ mất 1,7 giây. Cột `giây` của `vm-check.txt` là số mẫu còn lại sau khi bỏ 5 mẫu đầu và cuối (26 đến 27 mẫu ở 100 nghìn msg/s, 6 đến 7 mẫu ở 300 nghìn), nên ở các mức cao mỗi lượt chỉ có vài mẫu `vmstat` và các số trung bình nhạy với một cú treo. Tích `bo` trung bình nhân số giây khoảng 1,3 đến 1,6 GB ở 100 và 200 nghìn msg/s, hợp lý với dung lượng log của một lượt (ước tính khoảng 1 GB).

**Phiên 3: thử nghiệm A/B** (18/11/2026, từ 18:29, thư mục `ab-1118-1829`; 12 lượt ở 100 000 msg/s, 3 vòng xen kẽ 4 điều kiện). Điều kiện: bộ lấy mẫu `docker stats` (tắt, bật) và `sync` cộng nghỉ 10 giây trước lượt (không, có); `vmstat` và bộ đọc `/proc/meminfo` (rất nhẹ) luôn bật. A = lấy mẫu tắt, không `sync`; B = tắt, có `sync`; C = bật, không `sync`; D = bật, có `sync`.

| Lượt     | p99 (ms) | max (ms) | `wa` lớn nhất (%) | `Dirty` lớn nhất (MB) |
| -------- | -------- | -------- | ----------------- | --------------------- |
| A vòng 1 | 5        | 19       | 5                 | 100                   |
| A vòng 2 | 3        | 15       | 0                 | 89                    |
| A vòng 3 | 3        | 15       | 1                 | 97                    |
| B vòng 1 | **1824** | **2045** | **23**            | 101                   |
| B vòng 2 | 3        | 10       | 0                 | 76                    |
| B vòng 3 | 3        | 14       | 0                 | 103                   |
| C vòng 1 | 3        | 13       | 0                 | 101                   |
| C vòng 2 | 3        | 17       | 0                 | 102                   |
| C vòng 3 | 5        | **1354** | **22**            | 98                    |
| D vòng 1 | 3        | 11       | 0                 | 99                    |
| D vòng 2 | 4        | 15       | 0                 | 113                   |
| D vòng 3 | 3        | 18       | 0                 | 82                    |

- **Khi không có cú treo** (10 trên 12 lượt): p50 1 ms, p95 1 đến 2 ms, p99 3 đến 5 ms, max 10 đến 19 ms, đạt 99,9% mục tiêu.
- **Bộ lấy mẫu không phải nguyên nhân:** nhóm tắt (A, B) và nhóm bật (C, D) đều có đúng một lượt bị treo (B vòng 1 và C vòng 3).
- **`sync` không phải nguyên nhân:** lượt bị treo B vòng 1 chạy ngay sau `sync`; cả ba lượt D (có `sync`, bộ lấy mẫu bật) đều không bị treo.
- **Thứ tự không tái hiện:** lượt chạy đầu tiên (A vòng 1) có p99 5 ms.
- **Lượng dữ liệu chưa ghi không phải nguyên nhân:** `Dirty` chỉ 76 đến 113 MB ở mọi lượt, kể cả hai lượt bị treo (101 và 98 MB), thấp hơn nhiều so với ngưỡng nền ước tính khoảng 230 MB. Giả thuyết "vượt ngưỡng dirty" không được ủng hộ.
- **iowait lại đi cùng cú treo:** hai lượt bị treo là hai lượt duy nhất có `wa` lớn nhất từ 22% (23% và 22%); 10 lượt còn lại không quá 5%. Nhất quán với phiên 2.
- **Hai kiểu treo.** B vòng 1 (p99 1824 ms, max 2045 ms, vẫn đạt 99,9% mục tiêu): broker ngừng nhận trong khoảng 2 giây trong khi producer vẫn nhận record vào bộ đệm nên nhiều record bị trễ. C vòng 3 (p99 5 ms, p99.9 1331 ms, max 1354 ms, chỉ đạt 95,3% mục tiêu): ít record bị trễ nhưng tốc độ tụt, khoảng 1 giây (ước tính từ 4,6% nhân 25,7 giây), phù hợp với việc producer bị chặn không gửi được. Cách giải thích này suy từ hình dạng số, chưa kiểm. Hệ quả: p99 của công cụ có thể bỏ sót một cú treo, nên báo cáo kèm max, p99.9 và tỷ lệ đạt mục tiêu.

**Kết luận mục này.** Ở 100 nghìn msg/s, khi không có cú treo, độ trễ thấp (p99 3 đến 5 ms). Cú treo 1 đến 2 giây xảy ra thỉnh thoảng (2 trên 12 lượt ở phiên 3; cả 3 lượt phiên 2 có p99 từ 156 ms) và đi cùng iowait cao ở cả hai phiên; tần suất khác nhau giữa các phiên dù tải và cách đo giống nhau. Không phải do bộ lấy mẫu, `sync`, thứ tự lượt hay lượng dữ liệu chưa ghi. Nguyên nhân gốc của iowait chưa xác định; nghi hoạt động đĩa ở phía máy chủ Windows hoặc đĩa ảo của VMware (chưa có số đo phía Windows).

Tình trạng các giả thuyết:

1. Bộ lấy mẫu `docker stats` làm tăng p99: không được ủng hộ (phiên 3).
2. Dữ liệu chưa ghi xuống đĩa (dirty page) từ lượt trước, hoặc vượt ngưỡng nền trong lượt: không được ủng hộ (`Dirty` thấp, `sync` không giúp).
3. Phiên 1 chỉ có một lượt nên không gặp cú treo: phù hợp (phiên 3 có p99 thấp ở 11 trên 12 lượt).
4. Cú treo do I/O đĩa phía ngoài tiến trình đo (đĩa ảo hoặc máy chủ): phù hợp, chưa kiểm. Cách kiểm tiếp ở Phụ lục A của `T1-lenh-ngay-2.md` (mục A7): ghi bộ đếm đĩa của Windows song song với lượt đo.

**Cách báo cáo p99 ở các mức từ 100 000 msg/s:** không dùng một con số duy nhất; ghi tỷ lệ lượt bị treo, p99 của các lượt không bị treo, độ dài cú treo, kèm max, p99.9 và tỷ lệ đạt mục tiêu.

### 7.6 Tài nguyên

- **CPU broker:** trung bình đoạn ổn định từ 25% đến 100% của một core ở tải bão hòa (p95 cao nhất 143%), trần 400%. Broker không nghẽn CPU.
- **CPU client:** ở 300 nghìn msg/s cao hơn broker (152% so với 46%). Chưa đủ cơ sở để kết luận client là nút thắt.
- **RAM broker:** giá trị lớn nhất 1009 đến 1020 MiB trên giới hạn 1 GiB ở 4 lượt (`size1k` lần 1, `l20-b128k` lần 2 và 3, `size10k` lần 2). Heap cố định 512M, nên phần còn lại nhiều khả năng là page cache, nhưng số `docker stats` chưa tách bộ nhớ đệm khỏi bộ nhớ thật nên chưa khẳng định. Quan trọng cho quyết định cluster 3 broker: nếu làm, kiểm lại RAM từng broker. Không có OOM và không có container khởi động lại sau các phiên đo (người thực hiện báo).
- **`available` của VM:** thấp nhất 1262 MB trong phiên 2 (và 1651 MB trong phiên 1 khi chạy ma trận), xa ngưỡng dừng 300 MB.
- **Đĩa:** ghi tuần tự bằng `dd` (`oflag=direct`, hàng đợi một request) cho 216 MB/s, tức khoảng 206 MiB/s, là cận dưới chứ không phải trần: `vmstat` ghi nhận đỉnh ghi ra đĩa tới khoảng 247 MiB/s. Lượt tốt nhất của Kafka đạt 184,4 MiB/s (công cụ chỉ đếm payload nên số byte ghi thật cao hơn). Ở tốc độ cố định 100 đến 300 nghìn msg/s, iowait lớn nhất đi cùng p99 (mục 7.5): nghi các đợt ghi đĩa chứ không phải băng thông bão hòa; chưa chứng minh nhân quả.
- **RAM trống của Windows:** thấp nhất khoảng 6 GB trong lúc đo (không ghi riêng trước và sau).

### 7.7 Kết luận T1

Với VM 4 vCPU, 4 GB, broker 1 GiB RAM và một producer Java chạy cùng VM:

1. **Trần bão hòa:** khoảng 387 nghìn msg/s (96 MiB/s) ở cấu hình của ứng dụng (260 B, 3 partition, `acks=all`, idempotent); khoảng 560 nghìn msg/s (139 MiB/s) khi gom lô lớn hơn, tối đa ghi nhận 744 nghìn msg/s (184 MiB/s).
2. **Tốc độ cố định:** producer giữ được tốc độ mục tiêu (trung vị ≥ 99,5% ở mọi mức, lượt thấp nhất 99,4%) đến 300 nghìn msg/s, p50 khoảng 1 ms. Ở 100 nghìn msg/s, khi không có cú treo: p99 3 đến 5 ms, max 10 đến 19 ms (10 trên 12 lượt phiên 3). Thỉnh thoảng có cú treo 1 đến 2 giây đi cùng iowait cao (2 trên 12 lượt phiên 3; cả 3 lượt phiên 2 có p99 từ 156 ms); tần suất khác nhau giữa các phiên (mục 7.5). Ở 125 đến 300 nghìn msg/s chỉ có dữ liệu phiên 2, bị cú treo chi phối. **Điểm gãy do tải chưa xác định được:** ở 100 nghìn msg/s chưa thấy gãy khi không có cú treo; từ 125 nghìn trở lên chưa tách được ảnh hưởng của tải khỏi ảnh hưởng của cú treo. Không ghi một con số cố định "chịu được X msg/s ở p99 dưới 50 ms" (bảng áp dụng tiêu chí mục 6 ở cuối mục này).
3. **So với tải thật:** khoảng 8 msg/s (4 đơn/giây, mỗi đơn 2 message). Mức 100 nghìn msg/s cho dự trữ khoảng 12 500 lần, nhưng đây là ước lượng thận trọng chứ không phải mức bền vững đã chứng minh: ở mức này cả 3 lượt phiên 2 và 2 trên 12 lượt phiên 3 vi phạm tiêu chí (bảng cuối mục). Lấy mức 10 000 msg/s (phiên 1, một lượt, p99 6 ms) thì dự trữ khoảng 1 250 lần; so với trần bão hòa 387 nghìn thì khoảng 48 000 lần, là cận trên vì độ trễ ở chế độ đó là thời gian xếp hàng. Ở cả ba mức, tải thật thấp hơn ít nhất ba bậc độ lớn. Dự kiến Kafka không phải nút thắt của hệ thống; T2 xác nhận.
4. **Nút thắt của phép đo:** broker không nghẽn CPU; `st` bằng 0 (VMware có thể không báo steal). Cú treo đi cùng iowait ở cả hai phiên (phiên 2: Spearman +0,94, 13 trên 15 cặp lượt cùng chiều; phiên 3: hai lượt bị treo có `wa` từ 22%, 10 lượt còn lại không quá 5%), và không do bộ lấy mẫu, `sync` hay lượng dữ liệu chưa ghi (`Dirty` không quá 113 MB). Nghi I/O đĩa phía ngoài tiến trình đo (đĩa ảo hoặc máy chủ); chưa chứng minh.
5. **Phạm vi của số đo:** số T1 là giới hạn của phép đo (client Java của công cụ Kafka, chạy cùng VM với broker), không phải giới hạn của ứng dụng. Client của ứng dụng là librdkafka (`@confluentinc/kafka-javascript`) và còn đi qua Nginx, WAF, Postgres, nên không quy đổi số T1 sang số của ứng dụng. T1 dùng để so sánh cấu hình Kafka và ước lượng dự trữ; số của ứng dụng lấy từ T2. Ở các mức cao CPU client (152% của một core ở 300 nghìn msg/s) lớn hơn CPU broker (46%), nên trần đo được có thể thấp hơn năng lực thật của broker.

**Áp dụng tiêu chí điểm gãy (mục 6).** Tiêu chí: tốc độ đạt dưới 97% mục tiêu, hoặc p99 (trung vị các lượt) trên 50 ms, hoặc có lỗi.

| Phiên | Mức (msg/s)     | Số lượt mỗi mức | Đạt / mục tiêu (trung vị) | p99 trung vị (ms) | Theo tiêu chí                                                |
| ----- | --------------- | --------------- | ------------------------- | ----------------- | ------------------------------------------------------------ |
| 1     | 100 đến 100 000 | 1               | ≥ 99,88%                  | 6 đến 34          | Không vi phạm ở mọi mức (một lượt, không khởi động)          |
| 2     | 100 000         | 3               | 99,9%                     | 238               | Vi phạm (p99)                                                |
| 2     | 125 000         | 3               | 99,9%                     | 430               | Vi phạm (p99)                                                |
| 2     | 150 000         | 3               | 99,9%                     | 409               | Vi phạm (p99)                                                |
| 2     | 200 000         | 3               | 99,8%                     | 482               | Vi phạm (p99)                                                |
| 2     | 300 000         | 3               | 99,5%                     | 1103              | Vi phạm (p99)                                                |
| 3     | 100 000         | 12              | 99,9% (một lượt 95,3%)    | 3                 | Không vi phạm theo trung vị; 2 trên 12 lượt vi phạm riêng lẻ |

Ở cùng mức 100 000 msg/s, phiên 1 và phiên 3 không vi phạm còn phiên 2 vi phạm, nên không xác định được điểm gãy. Nếu chỉ lấy phiên 1 thì mức bền vững (mọi nấc từ thấp đến đó đều chưa vi phạm) là ít nhất 100 000 msg/s; nếu chỉ lấy phiên 2 thì không mức nào từ 100 000 đến 300 000 đạt. Báo cáo ghi cả hai kết quả kèm tỷ lệ lượt bị treo (mục 7.5), không chọn một phiên.

---

## 8. Hạn chế của phép đo (ghi vào báo cáo)

- Client đo (Java, công cụ Kafka) khác client ứng dụng (`@confluentinc/kafka-javascript`, dựa trên librdkafka), nên số tuyệt đối không chuyển nguyên sang ứng dụng. Ở 300 nghìn msg/s CPU client (152% của một core) cao hơn CPU broker (46%), nên trần đo được có thể do client giới hạn.
- Hai ô message 1 KiB và 10 KiB chỉ đo với `batch.size` mặc định 16 KiB, nên chưa tách được ảnh hưởng của kích thước message khỏi ảnh hưởng của cấu hình lô (mục 7.2).
- Payload ngẫu nhiên, không nén; một broker, RF=1, một đĩa ảo; client và broker tranh nhau 4 vCPU của cùng một VM.
- Độ trễ đo ở phía client (từ lúc gửi đến lúc nhận xác nhận).
- Dữ liệu còn trong page cache khi consumer đọc ngay sau khi ghi; số consumer chỉ là cận trên.
- Ngoài `base`, biến động giữa các lượt lớn (8 đến 46%), mỗi ô chỉ 3 lượt.
- Ba phiên tốc độ cố định cho p99 khác nhau ở 100 000 msg/s (34 ms; 156 đến 787 ms; 3 đến 5 ms kèm một lượt treo 1824 ms); cú treo đi cùng iowait nhưng nguyên nhân gốc chưa xác định (mục 7.5).
- Phiên 2 chạy theo thứ tự cố định (vòng `r1` luôn đầu và tệ hơn); phiên 3 xen kẽ các điều kiện và không tái hiện hiệu ứng này.
- Ở các mức từ 200 nghìn msg/s, mỗi lượt chỉ có 6 đến 11 mẫu `vmstat` sau khi bỏ mẫu đầu và cuối, nên các số trung bình nhạy với một cú treo (mục 7.5).
- Cửa sổ đo ngắn ở các mức từ 200 nghìn msg/s trở lên (dưới 13 giây).
- Chưa đo ở mức 250 nghìn và 350 nghìn msg/s; `steal` luôn bằng 0 nhưng VMware thường không báo steal cho máy khách; chưa đối chiếu cấu hình mạng của VMware.
- Chỉ một cấu hình phần cứng (VM trên máy chính có SSD); không suy ra cho cluster hay phần cứng khác.

---

## 9. Dùng cho T2 và T4

- **T2 (end-to-end):** dùng mô hình mở (tốc độ đặt đơn tăng dần), tiêu chí điểm gãy như mục 6 (thay "mục tiêu" bằng tốc độ đơn thành công), kèm consumer lag của hai group và độ trễ đến `notification:new`. Ghi `DATABASE_POOL_MAX` và số kết nối Postgres đang dùng để kiểm giả thuyết nút thắt. T2 đi qua client của ứng dụng (librdkafka) nên cho số sát ứng dụng hơn T1; không quy đổi số T1 sang T2.
- **T4 (tắt broker, tắt instance):** theo dõi lag và số đơn trong DB trước và sau để đếm thông báo mất và trùng; dùng cùng quy tắc ghi môi trường và ngưỡng dừng ở mục 5.

## 10. Tệp và công cụ liên quan

| Tệp                                        | Nội dung                                                                                                                                             |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `~/measure/kafka-t1/env.sh`                | Biến và hàm `tool` dùng chung (VM, ngoài Git)                                                                                                        |
| `~/measure/kafka-t1/run.sh`                | Ma trận cấu hình T1 (3 lượt mỗi ô, kèm dãy tốc độ cố định phiên 1)                                                                                   |
| `~/measure/kafka-t1/run-extra.sh`          | Dãy tốc độ cố định phiên 2 (có `--warmup-records`, lấy mẫu client và `vmstat`)                                                                       |
| `T1-lenh-ngay-2.md`                        | Hướng dẫn từng bước và cách chạy lại                                                                                                                 |
| `measure/kafka-t1/<ngày-giờ>/`, `extra-*/` | Số liệu thô: `.prod`, `.cons`, `.stats`, `.client`, `.vmstat`, `summary.txt`, `bang-t1.txt`, `bang-extra.txt`, `cpu-ram-on-dinh.txt`, `vm-check.txt` |
| `measure/kafka-t1/l1/`                     | Bằng chứng cấu hình cho L1                                                                                                                           |
