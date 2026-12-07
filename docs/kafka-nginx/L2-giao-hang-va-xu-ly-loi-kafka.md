# L2. Đảm bảo giao hàng và xử lý lỗi trong luồng thông báo đơn hàng

Tài liệu trả lời ba câu hỏi: thông báo đơn hàng tới admin được đảm bảo giao ở mức nào, lỗi được xử lý ra sao, và số đo nào chứng minh điều đó.

Mỗi khẳng định thuộc một trong ba loại:

- **Đọc từ mã nguồn**: có ghi tên tệp.
- **Đo được**: T2, ngày 19/11/2026, chín lượt đo (bảng ở mục 7), tổng cộng 219.020 đơn. Nguồn: `db-check.txt`, `dlt.txt`, `after.txt`, `e2e-analysis.txt`, `k6-stdout.txt` của mọi lượt; `lag-final.txt` của cả chín lượt; `monitor-summary.txt` của ba lượt đầu; `backend-1.log` của sáu lượt sau và `backend-2.log` của `off-2consumers`; `pg.csv` của `off-hot`; `vmstat.txt` và `stats.csv` của bốn lượt (`off-run1`, `off-run3`, `det-run1`, `det-run2`).
- **Chưa kiểm chứng**: chờ T4, liệt kê ở mục 9.

Không khẳng định nào thuộc loại thứ ba được trình bày như đã chứng minh.

## 1. Ba mức bảo đảm giao hàng và vị trí của hệ thống

| Mức           | Ý nghĩa                           | Rủi ro                  | Chặng tương ứng trong hệ thống                                                   |
| ------------- | --------------------------------- | ----------------------- | -------------------------------------------------------------------------------- |
| At-most-once  | Gửi tối đa một lần, không gửi lại | Có thể mất              | Chặng 1: Postgres → Kafka (`order.service.ts` publish sau commit, không `await`) |
| At-least-once | Gửi lại cho đến khi được xác nhận | Có thể trùng            | Chặng 2: Kafka → consumer (offset chỉ được lưu sau khi xử lý xong)               |
| Exactly-once  | Đúng một lần                      | Cần phối hợp cả hai đầu | Không dùng; thay bằng effectively-once (mục 4 và 6)                              |

Hệ thống có ba chặng với ba mức khác nhau:

- **Chặng 1 là at-most-once.** Kafka lỗi đúng lúc đặt đơn thì đơn vẫn tạo nhưng sự kiện mất. Đã chấp nhận ở mục 12.10, giải pháp là transactional outbox.
- **Chặng 2 là at-least-once cộng consumer idempotent**, nên cho kết quả effectively-once.
- **Chặng 3 (Socket.IO tới trình duyệt admin) là best-effort.** Không có ack, không phát lại cho admin nối sau. Dòng log JSON của kênh `log` mới là bản ghi bền.

## 2. Luồng xử lý

| Bước | Thành phần                            | Việc làm                                                                                                          | Mã nguồn                                          |
| ---- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| 1    | OrderService                          | Transaction tạo đơn commit (đơn, kho, payments, xóa giỏ)                                                          | `order.service.ts`                                |
| 2    | OrderService                          | Publish `order.created` sau commit, không `await`; khóa message là `orderId`; lỗi chỉ ghi log                     | `publishOrderCreated`                             |
| 3    | Producer                              | `idempotent: true`, `acks: -1`, ghi vào topic 3 partition                                                         | `kafka.client.ts`                                 |
| 4    | Builder (`shop.notification-builder`) | `MessageProcessor.process` gọi `buildFromOrderCreated`; sai hợp đồng thì `InvalidEventError` vào dead-letter ngay | `message-processor.ts`, `notification.service.ts` |
| 5    | Builder                               | `runOnce(builder, eventId)`: ghi dấu trước, chạy hiệu ứng sau                                                     | `idempotency.service.ts`                          |
| 6    | Builder                               | Hiệu ứng: `await bus.publish` lên `notification` với eventId xác định `<eventId>:admin-new-order`                 | `notification.events.ts`                          |
| 7    | Sender (`shop.notification-sender`)   | `parseNotification` rồi `runOnce(sender, eventId)`                                                                | `notification.service.ts`                         |
| 8    | Sender                                | Hiệu ứng: lần lượt các kênh, socket trước (`emitToAdmins` qua Redis adapter), log sau                             | `socket.channel.ts`, `log.channel.ts`             |
| 9    | Thư viện Kafka                        | Lưu offset khi hàm xử lý trả về; commit định kỳ (`autoCommit: true`)                                              | `kafka.client.ts`                                 |

```plantuml
@startuml
participant OrderService as OS
participant Postgres as PG
participant Kafka as K
participant Builder as B
participant Sender as S
participant Admin as A
OS -> PG: commit đơn hàng
OS -> K: order.created (không await)
K -> B: giao message
B -> PG: runOnce: INSERT processed_events
B -> K: notification (eventId xác định)
K -> S: giao message
S -> PG: runOnce: INSERT processed_events
S -> A: notification:new (qua Redis adapter)
S -> S: ghi log JSON
@enduml
```

## 3. Những chỗ có thể xử lý trùng (at-least-once)

| Nguồn trùng                                                       | Điều kiện                                                              | Ai chặn                                                                        | Kiểm chứng |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------- |
| Commit offset định kỳ (khoảng 5 giây, theo PROJECT_CONTEXT 12.10) | Process chết sau khi xử lý nhưng trước khi commit                      | `runOnce` thấy eventId đã có và bỏ qua                                         | Chưa (T4)  |
| Retry trong tiến trình                                            | Hiệu ứng lỗi giữa chừng, ví dụ kênh socket đã gửi nhưng kênh log lỗi   | Dấu bị gỡ để chạy lại; kênh đã gửi có thể gửi lại, tức toast trùng (chấp nhận) | Chưa       |
| Rebalance                                                         | Partition chuyển sang consumer khác, message chưa commit được giao lại | `runOnce`; khóa duy nhất của Postgres là trọng tài giữa hai instance           | Chưa (T4)  |
| `send` báo lỗi nhưng broker đã ghi                                | Builder gỡ dấu, retry và gửi `notification` lần hai                    | eventId xác định: sender nhận ra trùng và bỏ qua                               | Chưa       |

Producer idempotent chỉ chặn trùng do retry nội bộ của một phiên producer (Kafka đánh số thứ tự theo từng partition). Nó không chặn hai lần gọi `send` riêng biệt của ứng dụng, nên không thay được cơ chế `processed_events`.

## 4. `processed_events`: effectively-once

`IdempotencyService.runOnce(consumer, eventId, effect)` chạy `INSERT ... ON CONFLICT DO NOTHING` vào `processed_events` (Prisma `createMany` với `skipDuplicates`).

- Số dòng được thêm bằng 1: lần xử lý này thắng và được chạy hiệu ứng.
- Số dòng bằng 0: đã có, trả `duplicate` và ghi log `Bỏ qua trùng: consumer=... eventId=...`.
- Ràng buộc duy nhất `(consumer, event_id)` do Postgres thực thi, nên đúng cả khi hai instance cùng nhận một message.
- Nếu hiệu ứng ném lỗi thì dấu bị xóa để lần giao lại chạy được.
- Một cron lúc 3 giờ sáng xóa dấu cũ hơn 14 ngày.

Cơ chế là ghi dấu trước, chạy hiệu ứng sau, nên có ba cửa sổ rủi ro đã chấp nhận:

- Process chết đúng giữa việc ghi dấu và chạy hiệu ứng: mất một thông báo. Ở builder là mất `notification`, ở sender là mất toast và dòng log.
- Hiệu ứng lỗi và việc xóa dấu cũng lỗi: log ghi `Không gỡ được dấu ...; sự kiện này có thể bị mất`.
- Chặng 1 (mục 1): đơn đã commit nhưng sự kiện không lên được Kafka.

Chấp nhận được vì đây là thông báo, không ảnh hưởng tiền hay kho. Mẫu này không được dùng cho thanh toán.

## 5. Retry và dead-letter

`MessageProcessor` xử lý lỗi theo quy tắc sau (`message-processor.ts`):

- `InvalidEventError` (sai hợp đồng, ví dụ thiếu trường) không retry, đi thẳng vào dead-letter vì thử lại vẫn lỗi.
- Lỗi khác được retry tối đa 3 lần sau lần đầu, chờ 1, 2, 4 giây (`KAFKA_RETRY_BASE_MS`, nhân đôi mỗi lần), mỗi lần ghi log `... lỗi ở <topic>[<partition>]@<offset> (lần n/4): ...; thử lại sau <n>ms`. Trong lúc chờ, partition đó dừng; đây là chi phí của việc giữ thứ tự.
- Hết lần thử thì `publishRaw` sang `<topic>.dlt` (`order.created.dlt`, `notification.dlt`, mỗi topic 1 partition), giữ nguyên khóa và giá trị, thêm header `x-original-topic`, `x-original-partition`, `x-original-offset`, `x-error` (tối đa 500 ký tự), `x-attempts`, `x-failed-at`, và ghi log `...: chuyển <topic>.dlt cho ... sau n lần thử`. Hàm trả về bình thường nên offset được lưu và hàng đợi không bị kẹt.
- Gửi dead-letter cũng lỗi thì ghi log `gửi ... cũng lỗi`, chờ tối thiểu 1 giây rồi ném lỗi: không lưu offset, message được giao lại.
- Khi ứng dụng đang tắt giữa lúc chờ retry, hàm ném lỗi để message được giao lại, không rơi vào dead-letter.
- Không có consumer cho `.dlt`: xem và phát lại thủ công bằng Kafka UI hoặc `kafka-console-*`.

Group mới đọc từ đầu (`fromBeginning: true`); an toàn nhờ `processed_events`.

## 6. Vì sao không dùng exactly-once của Kafka

Transaction của Kafka (producer transactional kèm consumer `read_committed`) chỉ bảo đảm exactly-once cho chuỗi đọc Kafka, xử lý, ghi Kafka. Hiệu ứng ở đây ghi ra Postgres và Socket.IO, nằm ngoài phạm vi transaction của Kafka. Vì vậy dự án chọn at-least-once cộng consumer idempotent để đạt effectively-once. Cờ `idempotent: true` của producer là việc khác: nó chỉ chặn trùng do retry nội bộ, không phải exactly-once đầu-cuối.

## 7. Bằng chứng đo được (T2, 19/11/2026)

**Điều kiện đo:**

- VM 4 vCPU, `total` 3350 MB, swap không dùng.
- k6 tăng dần 5, 10, 20, 40, 80, 120, 160 đơn/giây, mỗi bậc 60 giây, 10 sản phẩm (trừ `off-hot`), chờ thêm 60 giây sau bậc cuối.
- WAF `Off` hoặc `DetectionOnly`; chưa đo WAF `On`.
- Mặc định một instance consume (`backend-1`), 3 partition, `DATABASE_POOL_MAX=5`. Ba lượt đối chứng đổi đúng một yếu tố: `off-hot` (mọi VU mua cùng một sản phẩm), `off-pool10` (`DATABASE_POOL_MAX=10`), `off-2consumers` (cả hai instance consume).
- `off-2consumers` vẫn giữ `DATABASE_POOL_MAX=10` từ lượt trước, nên chỉ so sạch được với `off-pool10`, không so được với các lượt `DATABASE_POOL_MAX=5`.

### 7.1 Đếm đơn và thông báo

| Lượt           | WAF           | Consumer | Pool | Đơn k6 ghi nhận | Đơn trong DB (từ START) | `processed_events` builder / sender | Dòng log kênh `log`          | Offset DLT trước → sau |
| -------------- | ------------- | -------- | ---- | --------------- | ----------------------- | ----------------------------------- | ---------------------------- | ---------------------- |
| off-run1       | Off           | 1        | 5    | 25.140          | 25.139                  | 25.139 / 25.139                     | chưa có                      | 0 → 0                  |
| off-run2       | Off           | 1        | 5    | 25.121          | 25.121                  | 25.121 / 25.121                     | chưa có                      | 0 → 0                  |
| det-run1       | DetectionOnly | 1        | 5    | 21.891          | 21.888                  | 21.888 / 21.888                     | chưa có                      | 0 → 0                  |
| off-run3       | Off           | 1        | 5    | 25.387          | 25.385                  | 25.386 / 25.386                     | 25.386                       | 0 → 0                  |
| off-run4       | Off           | 1        | 5    | 25.463          | 25.463                  | 25.463 / 25.463                     | 25.463                       | 0 → 0                  |
| det-run2       | DetectionOnly | 1        | 5    | 22.023          | 22.018                  | 22.018 / 22.018                     | 22.018                       | 0 → 0                  |
| off-hot        | Off           | 1        | 5    | 23.736          | 23.733                  | 23.733 / 23.733                     | 23.733                       | 0 → 0                  |
| off-pool10     | Off           | 1        | 10   | 25.306          | 25.304                  | 25.304 / 25.304                     | 25.304                       | 0 → 0                  |
| off-2consumers | Off           | 2        | 10   | 24.953          | 24.949                  | 24.949 / 24.949                     | 16.545 + 8.404 (hai backend) | 0 → 0                  |

Số đơn k6 ghi nhận lấy từ số dòng `ORD` trong `e2e-analysis.txt`. Cả hai topic DLT (`order.created.dlt`, `notification.dlt`) đều ở offset 0 trước và sau mọi lượt. `lag-final.txt` của cả chín lượt cho thấy lag bằng 0 ở mọi partition của cả hai group (CURRENT-OFFSET bằng LOG-END-OFFSET), tức mọi message đã được đọc hết. Ở mọi lượt, `OOMKilled` là `false` và `RestartCount` bằng 0 (`after.txt`); `available` thấp nhất sau lượt đo là 1.364 MB. Chưa đọc được `dmesg` (cần `sudo`).

### 7.2 Bằng chứng từ log backend

Log của năm lượt một-consumer được lưu ngay sau từng lượt, nên không còn lo bị xoay vòng hay mất khi tạo lại container. Các chuỗi dùng để đếm đã được đối chiếu với mã nguồn (`idempotency.service.ts`, `message-processor.ts`, `log.channel.ts`), nên số 0 có nghĩa:

| Mẫu log               | Nghĩa nếu xuất hiện            | Số lần ở 6 lượt (`backend-1.log`) |
| --------------------- | ------------------------------ | --------------------------------- |
| `Bỏ qua trùng`        | Consumer nhận message đã xử lý | 0                                 |
| `thử lại sau`         | Một lần retry                  | 0                                 |
| `chuyển ... dlt`      | Message vào dead-letter        | 0                                 |
| `cũng lỗi`            | Gửi dead-letter cũng lỗi       | 0                                 |
| `Không gỡ được dấu`   | Mất khả năng chạy lại sau lỗi  | 0                                 |
| mức `WARN` và `ERROR` | Mọi cảnh báo và lỗi            | 0                                 |

Các lệnh `grep` chạy tay trên file log gộp (`~/measure/t2/backend-1.log`) cho `0`, `0`, `0` và `41.853` dòng kênh `log`, phù hợp với log từng lượt.

Từ các dòng kênh `log` (mỗi dòng là một lần sender chạy xong hiệu ứng cho một thông báo) rút ra thêm:

- Ở mỗi lượt, số `eventId` khác nhau bằng số dòng và số `orderId` khác nhau bằng số dòng: không đơn nào được gửi thông báo hai lần.
- Số dòng log bằng đúng số dòng `processed_events` của sender ở cả năm lượt một-consumer.
- Ở mỗi lượt một-consumer, các `orderId` liền mạch từ nhỏ nhất tới lớn nhất, không hở số nào. Ví dụ `off-run3` từ 4.522 đến 29.907 (25.386 đơn), `off-run4` từ 29.908 đến 55.370, nối liền với lượt trước.
- Các khoảng hở giữa lượt này và lượt kế tiếp bằng đúng độ lệch "đơn k6 trừ đơn DB": 5 id (55.371 đến 55.375) trước `det-run2` (22.023 trừ 22.018), 3 id (77.394 đến 77.396) trước `off-hot` (23.736 trừ 23.733), 2 id (101.130, 101.131) trước `off-pool10`, 4 id (126.436 đến 126.439) trước `off-2consumers`. Đây là những đơn tạo ra trước mốc START của script giám sát (mốc đặt sau khi nginx thấy đơn đầu tiên), không phải sự kiện bị mất.
- Offset của `order.created` cho kết quả tương đương và áp dụng cho cả ba lượt chưa có log. Tổng LOG-END-OFFSET của ba partition cuối từng lượt, theo thứ tự chạy, là 29.929 (`off-run1`), 55.050 (`off-run2`), 76.941 (`det-run1`), 106.059 (`off-run3`), 131.522 (`off-run4`), 153.545 (`det-run2`), 177.281 (`off-hot`), 202.587 (`off-pool10`) và 227.540 (`off-2consumers`). Với bảy lượt có mốc ngay trước đó, mức tăng bằng đúng số đơn k6 ghi nhận: 25.121, 21.891, 25.463, 22.023, 23.736, 25.306 và 24.953 message. `off-run1` và `off-run3` không kiểm được theo cách này vì không có mốc ngay trước (giữa `det-run1` và `off-run3` có thêm các lần chạy khác không nằm trong bộ số liệu).
- Ở mọi partition của cả chín lượt, `notification` có cùng LOG-END-OFFSET với `order.created`: mỗi đơn sinh đúng một thông báo trên cùng chỉ số partition.

Ở `off-2consumers`, log của hai backend khớp hoàn toàn: `backend-1` ghi 16.545 dòng, `backend-2` ghi 8.404 dòng, tổng 24.949 bằng `processed_events`; hai tập `orderId` không giao nhau, mỗi `eventId` xuất hiện một lần, và hợp của chúng liền mạch từ 126.440 đến 151.388. `lag-final.txt` cho thấy `backend-1` giữ partition 0 và 2, `backend-2` giữ partition 1; mức tăng offset so với lượt trước là 8.268 + 8.279 và 8.406, chênh 2 và 2 so với số dòng log do các đơn tạo trước mốc START. Cả hai backend không có dòng `WARN` hay `ERROR` nào, và log của `backend-2` không có dòng nào ngoài kênh `log`.

**Các kết luận được bảng và log hỗ trợ:**

- Qua chín lượt, 219.020 đơn, không có thông báo nào bị mất ở phía backend, không có thông báo nào xử lý hai lần, và dead-letter không nhận message nào dù tải vượt xa mức bền vững (mục 8).
- Số dòng `processed_events` bằng số đơn cho thấy mỗi đơn được ghi nhận đúng một lần ở mỗi tầng.
- Ở các lượt này, nhánh bỏ qua trùng của `runOnce` (số dòng thêm bằng 0), nhánh retry và nhánh dead-letter chưa từng chạy. Chỉ có nhánh "thắng" (số dòng thêm bằng 1) được kiểm chứng. Ba nhánh còn lại cần ép lỗi hoặc dừng process (T4).

## 8. Hành vi khi quá tải

### 8.1 Đường đặt đơn (HTTP)

Nguồn: `k6-stdout.txt`. Ở cả chín lượt và mọi bậc, số lỗi 409, 5xx và `other` đều bằng 0. Chỉ có một yêu cầu thêm giỏ thất bại trong toàn bộ các lượt (ở `det-run2`, bậc 80, nguyên nhân chưa rõ). Không có đơn nào bị từ chối.

Độ trễ p95 của `POST /orders` (ms) ở ba bậc cao nhất. Ở các bậc 5 đến 40 đơn/giây, mọi lượt `Off` giữ p95 từ 12 đến 17 ms, và hai lượt `DetectionOnly` từ 20 đến 36 ms.

| Bậc | off-run1 | off-run2 | off-run3 | off-run4 | det-run1 | det-run2 | off-hot | off-pool10 | off-2consumers |
| --- | -------- | -------- | -------- | -------- | -------- | -------- | ------- | ---------- | -------------- |
| 80  | 25,3     | 24,3     | 25,0     | 31,2     | 190,0    | 143,2    | 28,0    | 34,9       | 58,0           |
| 120 | 265,2    | 132,4    | 44,3     | 124,5    | 595,6    | 588,2    | 353,0   | 214,1      | 250,0          |
| 160 | 290,7    | 315,7    | 266,0    | 255,8    | 609,3    | 638,7    | 405,8   | 293,3      | 322,2          |

Tỷ lệ đạt so với mục tiêu của bậc (mục tiêu đã trừ 5 giây chuyển tốc độ đầu bậc, tức 7.100 đơn ở bậc 120 và 9.500 đơn ở bậc 160):

| Bậc                  | off-run1 | off-run2 | off-run3 | off-run4 | det-run1 | det-run2 | off-hot | off-pool10 | off-2consumers |
| -------------------- | -------- | -------- | -------- | -------- | -------- | -------- | ------- | ---------- | -------------- |
| 120                  | 99,4%    | 100%     | 100%     | 100%     | 89,8%    | 90,0%    | 96,8%   | 100%       | 99,7%          |
| 160                  | 94,5%    | 93,8%    | 96,6%    | 97,4%    | 67,4%    | 68,7%    | 81,6%   | 95,7%      | 92,2%          |
| `dropped_iterations` | 572      | 591      | 325      | 249      | 3.821    | 3.688    | 1.976   | 406        | 759            |

- Số `dropped_iterations` bằng đúng số đơn mục tiêu trừ số đơn đạt (ví dụ `off-run1`: 25.140 + 572 = 25.712). Toàn bộ phần thiếu là do k6 hết VU: cả chín lượt đều có cảnh báo `Insufficient VUs, reached 98 active VUs`, vì mỗi vòng lặp kéo dài khi hệ thống chậm. Bậc 120 và 160 vì vậy không đạt đúng tốc độ danh định; số ở hai bậc đó là cận dưới của năng lực hệ thống.
- p95 ở bậc 120 dao động mạnh giữa các lượt `Off` giống hệt nhau (44 đến 265 ms), nên khoảng dao động này phải được ghi cùng mọi so sánh.
- p95 của đường HTTP cao nhất cũng chỉ vài trăm ms, trong khi thông báo trễ hàng chục giây (8.2): hàng đợi đã tách việc nhận đơn khỏi việc gửi thông báo.

### 8.2 Độ trễ thông báo (đơn → admin nhận `notification:new`)

p50 / p95, cùng đồng hồ k6, ở ba bậc cao nhất. Từ 5 đến 40 đơn/giây, mọi lượt có p50 từ 16 đến 19 ms và p95 từ 20 đến 30 ms.

| Lượt           | 80 đơn/giây | 120 đơn/giây  | 160 đơn/giây  | Đơn "chưa nhận" ở bậc cuối |
| -------------- | ----------- | ------------- | ------------- | -------------------------- |
| off-run1       | 20 / 241 ms | 18,4 / 43,5 s | 58,8 / 63,8 s | 663                        |
| off-run2       | 20 / 260 ms | 16,7 / 39,3 s | 55,2 / 59,1 s | 0                          |
| off-run3       | 20 / 262 ms | 10,0 / 29,2 s | 55,5 / 59,9 s | 75                         |
| off-run4       | 20 / 713 ms | 13,5 / 34,7 s | 57,0 / 61,1 s | 291                        |
| det-run1       | 1,4 / 2,9 s | 62,9 / 80,4 s | 72,8 / 76,7 s | 935                        |
| det-run2       | 0,4 / 1,4 s | 60,6 / 79,8 s | 71,7 / 76,1 s | 772                        |
| off-hot        | 20 / 116 ms | 18,4 / 72,1 s | 69,7 / 71,0 s | 1.166                      |
| off-pool10     | 20 / 822 ms | 17,2 / 53,7 s | 62,9 / 66,9 s | 1.122                      |
| off-2consumers | 19 / 495 ms | 4,1 / 18,7 s  | 41,5 / 51,5 s | 0                          |

Cột "trùng" trong phân tích k6 bằng 0 ở cả chín lượt.

Với tiêu chí p95 thông báo dưới 1 giây (mỗi bậc chỉ chạy 60 giây):

- WAF `Off`: mức bền vững là 80 đơn/giây ở mọi lượt (p95 từ 116 đến 822 ms), và độ trễ tăng không giới hạn từ 120 đơn/giây.
- WAF `DetectionOnly`: mức bền vững chỉ là 40 đơn/giây (p95 ở 80 đơn/giây là 1,4 và 2,9 giây).
- Hai lượt `DetectionOnly` cho kết quả rất gần nhau ở bậc 120 và 160 (p95 từ 76 đến 80 giây). Bốn lượt `Off` giống hệt nhau thì khác nhau nhiều hơn ở bậc 120 (p95 từ 29 đến 44 giây), tức là ở sát điểm gãy kết quả nhạy với từng lượt.
- Đơn "chưa nhận" ở bậc cuối không phải sự kiện bị mất (8.5).

### 8.3 Thông lượng thực tế của sender (từ log)

Số dòng kênh `log` theo giây cho biết trực tiếp tốc độ sender hoàn tất thông báo. Trung bình mỗi bậc (thông báo/giây):

| Lượt                                       | 80 đơn/giây  | 120 đơn/giây  | 160 đơn/giây | Sau khi k6 dừng | Kết thúc sau                       |
| ------------------------------------------ | ------------ | ------------- | ------------ | --------------- | ---------------------------------- |
| off-run3                                   | 78           | 88            | 49           | 133             | 480 s                              |
| off-run4                                   | 78           | 84            | 51           | 134             | 482 s                              |
| det-run2                                   | 79           | 35            | 36           | 133             | 484 s                              |
| off-hot                                    | 79           | 68            | 24           | 133             | 487 s                              |
| off-pool10                                 | 79           | 78            | 41           | 133             | 487 s                              |
| off-2consumers (`backend-1` + `backend-2`) | 79 (53 + 26) | 106 (67 + 40) | 47 (23 + 24) | 130 + 36        | 459 s (`backend-2` xong lúc 432 s) |

- Khi tải HTTP dừng, sender của một instance xử lý ổn định khoảng 133 thông báo/giây (đỉnh 140 đến 141), tức khoảng 7,5 ms mỗi thông báo. Con số này gần như không đổi giữa các lượt: không phụ thuộc WAF, pool, hay sản phẩm nóng.
- Khi tải HTTP còn chạy ở 120 đến 160 đơn/giây, sender chỉ đạt 23 đến 88 thông báo/giây: consumer bị tranh CPU với đường HTTP trên cùng VM và cùng instance. `DetectionOnly` cắt còn 35 và 36 thông báo/giây ngay từ bậc 120.
- Với hai consumer, tổng thông lượng ở bậc 120 là 106 thông báo/giây (so với 68 đến 88 của một consumer), nhưng ở bậc 160 chỉ 47 (một consumer đạt 24 đến 51): CPU của VM đã cạn nên thêm consumer không thêm được thông lượng. Mỗi instance vẫn đạt đỉnh 132 đến 141 thông báo/giây, bằng một consumer đơn lẻ.
- Tốc độ 133 thông báo/giây không đổi khi CPU `backend-1` chỉ còn 29 đến 31% (mục 8.4), và không đổi khi tăng pool lên 10. Phù hợp với việc xử lý tuần tự từng message (ghi dấu vào Postgres rồi chạy hiệu ứng). Đây là suy luận từ số đo, chưa xác nhận từ cấu hình của thư viện (mục 9).
- Với ba lượt đầu (không có log), số của chúng khớp xu hướng: lag của builder đạt 2.002 đến 8.284 message ở bậc 120 và 160 trong khi lag của sender chỉ 45 đến 101, nên builder là chặng chậm hơn.

### 8.4 CPU của VM và của container

Nguồn: `vmstat.txt` (mẫu 5 giây) và `stats.csv`. `st` (steal) bằng 0 ở mọi mẫu và `wa` (chờ I/O) không quá 2%, nên VM không bị host lấy CPU và không nghẽn đĩa.

| Bậc | off-run1: CPU rảnh tb / nhỏ nhất (%), `r` tb | off-run3     | det-run1    | det-run2    |
| --- | -------------------------------------------- | ------------ | ----------- | ----------- |
| 80  | 38 / 12, 3,0                                 | 39 / 12, 3,0 | 18 / 1, 6,8 | 18 / 8, 7,6 |
| 120 | 21 / 2, 8,1                                  | 21 / 14, 7,0 | 2 / 0, 10,4 | 2 / 0, 12,2 |
| 160 | 12 / 2, 8,8                                  | 11 / 6, 8,7  | 1 / 0, 10,5 | 0 / 0, 10,5 |

`r` là số tiến trình chờ CPU, so với 4 vCPU. Với WAF `Off`, CPU của VM cạn dần từ bậc 120; với `DetectionOnly`, CPU đã cạn từ bậc 80.

CPU của container (`stats.csv`, 100% = 1 core, trung bình theo bậc):

| Bậc             | off-run3: backend-1 / backend-2 / postgres / web / tổng | det-run2: backend-1 / backend-2 / postgres / web / tổng |
| --------------- | ------------------------------------------------------- | ------------------------------------------------------- |
| 80              | 71 / 49 / 46 / 12 / 213                                 | 69 / 51 / 49 / 105 / 302                                |
| 120             | 87 / 70 / 66 / 17 / 273                                 | 73 / 68 / 60 / 132 / 359                                |
| 160             | 97 / 93 / 83 / 20 / 323                                 | 69 / 66 / 57 / 127 / 344                                |
| sau khi k6 dừng | 29 / 2 / 11 / 2 / 68                                    | 31 / 3 / 9 / 2 / 68                                     |

- Với WAF `Off`, ở 160 đơn/giây cả hai backend đều gần một core (97% và 93%) trong khi `backend-2` chỉ phục vụ HTTP. mỗi Node đơn luồng gần dùng hết một core ở cả hai instance, và Postgres dùng 83%.
- Container `web` dùng 12 đến 20% một core khi `Off` nhưng 105 đến 132% khi `DetectionOnly`; chênh lệch này là chi phí CPU của WAF.
- Dù `backend-1` chỉ dùng 69 đến 73% một core ở `det-run2`, sender chỉ đạt 35 và 36 thông báo/giây: vì `r` lớn hơn nhiều số vCPU, một container chưa chạm 100% vẫn có thể phải chờ lượt chạy.

### 8.5 Đơn "chưa nhận" ở bậc cuối

`chưa nhận` (từ 75 đến 1.166 đơn ở các lượt có backlog) không phải sự kiện bị mất. Kênh admin của k6 đóng sau cửa sổ chờ 60 giây, trong khi backlog cần hơn thế để xử lý hết (độ trễ lớn nhất từ 52 đến 82 giây). Log cho thấy các đơn đó vẫn được xử lý: ở năm lượt một-consumer, mọi `orderId` thuộc khoảng id "chưa nhận" đều có đúng một dòng kênh `log` (ví dụ `off-run3`: 175 id trong khoảng, 175 id có trong log). Vì kênh socket chạy trước kênh log trong cùng hiệu ứng, thông báo đó đã được phát lên Socket.IO, nhưng không có admin nào nghe vì kết nối của k6 đã đóng, và Socket.IO không phát lại cho kết nối đã đóng. Đây là minh họa cho chặng 3 ở mục 1: giao hàng tới trình duyệt chỉ là best-effort.

### 8.6 Ba lượt đối chứng

- **Pool 10 không cải thiện.** `off-pool10` so với bốn lượt `Off` cùng cấu hình: p95 thông báo ở bậc 120 là 53,7 giây (bốn lượt `Off` pool 5 là 29 đến 44 giây, tức cao hơn chứ không thấp hơn), sender ở bậc 160 đạt 41 thông báo/giây (khoảng 49 đến 51), tốc độ sau tải vẫn 133 thông báo/giây. Pool 5 kết nối không phải nút thắt chính.
- **Một sản phẩm nóng làm chậm nhiều nhất ở bậc cao.** `off-hot` chỉ đạt 81,6% mục tiêu ở bậc 160 (so với 92 đến 97%), p50 của `POST /orders` ở bậc 160 là 232 ms, và sender chỉ đạt 24 thông báo/giây (so với 41 đến 51). Không có lỗi hay 409 nào. Phù hợp với tranh chấp khóa dòng (`FOR UPDATE`) làm các giao dịch giữ kết nối lâu hơn, và `pg.csv` xác nhận điều đó: trung bình 3,9 kết nối (bậc 120) và 5,5 kết nối (bậc 160) trong khoảng 10 kết nối đang chờ khóa (`wait_Lock`), so với 0,0 đến 0,1 ở bậc 120 và 0,5 đến 0,7 ở bậc 160 của `off-run1` và `off-run2` (cùng cấu hình, mười sản phẩm, đo ở phiên khác). Trung bình `idle_in_tx` ở bậc 160 thấp hơn (1,7 so với 3,8 và 4,5), phù hợp với việc thời gian giữ kết nối nay nằm ở chờ khóa chứ không ở phía ứng dụng. Việc sender chậm đi trong lượt này là suy luận: các giao dịch HTTP giữ kết nối lâu hơn khiến consumer của `backend-1` phải chờ kết nối trong pool chung 5 kết nối.
- **Hai consumer rút ngắn phần đuôi nhưng không nhân đôi.** So với `off-pool10` (cùng `DATABASE_POOL_MAX=10`, một consumer): p95 thông báo ở bậc 120 giảm từ 53,7 xuống 18,7 giây, ở bậc 160 giảm từ 66,9 xuống 51,5 giây, độ trễ lớn nhất giảm từ 68 xuống 52,5 giây, và không còn đơn nào "chưa nhận" trong cửa sổ chờ. Cải thiện chỉ ở mức 23 đến 65% vì (a) CPU của VM đã cạn, (b) 3 partition chia 2:1: `backend-1` giữ partition 0 và 2 (nhận 66,3% thông báo, xong lúc 459 giây), `backend-2` giữ partition 1 (nhận 8.404 thông báo, xong lúc 432 giây). Instance giữ 2 partition vẫn là điểm nghẽn, còn `backend-2` đã rảnh từ 27 giây trước đó.

### 8.7 Ý nghĩa cho L2

Hệ thống hành xử đúng ở điểm khó nhất. Khi consumer chậm hơn tốc độ đặt đơn, Kafka giữ lại toàn bộ message và không mất sự kiện nào: sau tải, dead-letter không tăng, số dòng `processed_events` và số dòng log bằng số đơn, mỗi đơn xuất hiện đúng một lần. Cái giá phải trả là độ trễ thông báo, tăng tới 50 đến 80 giây ở 160 đơn/giây. Đây là tính chất mong muốn của hàng đợi: tách rời việc nhận đơn khỏi việc gửi thông báo, ưu tiên không mất hơn là kịp thời.

## 9. Điều chưa kiểm chứng

- **Nhánh bỏ qua trùng, retry và dead-letter chưa từng chạy.** Cả chín lượt không có dòng log nào cho ba nhánh này và offset DLT luôn bằng 0. Cần ép lỗi kênh để thấy retry 1, 2, 4 giây và một message vào `.dlt` kèm header, và cần dừng process giữa chừng để thấy `Bỏ qua trùng` (T4 hoặc bài kiểm riêng).
- **Rebalance dưới tải chưa kiểm.** Ở `off-2consumers`, `backend-2` bật khoảng một phút trước khi đo nên rebalance (kết quả: partition 0 và 2 cho `backend-1`, partition 1 cho `backend-2`) diễn ra lúc rảnh; chưa có lượt dừng một instance giữa lúc tải.
- **`monitor-summary.txt` (lag theo bậc) của sáu lượt sau chưa có.** Lag cuối bằng 0 đã xác nhận ở cả chín lượt, nhưng lag theo từng bậc chỉ có ở ba lượt đầu. `pg.csv` chỉ có ở `off-hot`; so sánh `wait_Lock` dùng `off-run1` và `off-run2` ở phiên đo khác làm mốc.
- **Cửa sổ mất sự kiện ở chặng 1** (Kafka chết lúc đặt đơn) chưa đo; chờ quyết định về outbox.
- **Tốc độ tuần tự của consumer.** Thông lượng ổn định 133 thông báo/giây ở mọi cấu hình phù hợp với xử lý tuần tự, nhưng cần xác nhận cấu hình đồng thời của `@confluentinc/kafka-javascript` 1.11.0 (số message mỗi consumer xử lý song song) từ tài liệu thư viện.
- **Chu kỳ commit offset thực tế** của thư viện (con số 5 giây lấy từ PROJECT_CONTEXT, chưa kiểm cấu hình thực).
- **Chi phí của WAF ở chế độ `On` (chặn)** chưa đo; chỉ có `Off` và `DetectionOnly`.
- **Giới hạn của phép đo.** k6 bị chặn ở 98 VU ở bậc 120 và 160, và chưa đo CPU của máy chính. Mỗi cấu hình chỉ 1 đến 4 lượt, mỗi bậc 60 giây. `vmstat` và `stats.csv` chỉ có bốn lượt. Chưa đọc được `dmesg`.

## 10. Câu hỏi hội đồng dự kiến

**Một thông báo có thể bị mất không?**
Có, ở hai chỗ đã biết: sự kiện không lên Kafka vì publish sau commit không `await` (khắc phục bằng outbox), và process chết giữa lúc ghi dấu `processed_events` và lúc chạy hiệu ứng. Cả hai chỉ ảnh hưởng thông báo, không ảnh hưởng tiền hay kho. Ở T2 không mất thông báo nào qua chín lượt, tổng 219.020 đơn: log cho thấy mỗi đơn có đúng một lần xử lý, id liền mạch không hở.

**Một thông báo có thể gửi hai lần không?**
Có thể ở mức Kafka (at-least-once), nhưng `processed_events` chặn nên không chạy hiệu ứng hai lần. Ngoại lệ đã biết là toast trùng khi một kênh đã gửi rồi kênh sau lỗi và phải retry. Ở T2 không có thông báo nào xử lý hai lần, nhưng nhánh chặn trùng chưa từng được thử vì không có message nào bị giao lại; sẽ kiểm ở T4.

**Vì sao không dùng exactly-once của Kafka?**
Nó chỉ phủ chuỗi Kafka tới Kafka; hiệu ứng ở đây ra Postgres và Socket.IO, nên dùng at-least-once cộng consumer idempotent.

**Điều gì xảy ra khi consumer chậm hơn tốc độ đặt đơn?**
Message nằm lại trong Kafka và lag tăng; không mất gì, đơn vẫn tạo bình thường (không lỗi, p95 vài trăm ms), thông báo đến muộn (đo được 50 đến 80 giây ở 160 đơn/giây) và được xử lý hết sau khi tải dừng.

**Hệ thống chịu tải tối đa bao nhiêu?**
Trong cấu hình đo (VM 4 vCPU, một instance consume), luồng thông báo giữ p95 dưới 1 giây tới 80 đơn/giây khi WAF `Off` và 40 đơn/giây khi `DetectionOnly`. Giới hạn do CPU của VM chứ không do Kafka (T1 cho thấy Kafka chịu được hàng trăm nghìn message/giây) và không do pool 5 kết nối (tăng lên 10 không đổi kết quả). Khi tải HTTP dừng, một consumer xử lý ổn định khoảng 133 thông báo/giây. Con số chỉ có giá trị với bậc tải 60 giây.

**Thêm consumer có giúp không?**
Có, nhưng không tuyến tính: hai consumer giảm độ trễ đuôi 23 đến 65% ở bậc 120 và 160, vì CPU của VM đã cạn và 3 partition chia 2:1.

**Message lỗi vĩnh viễn thì sao?**
Retry 3 lần (1, 2, 4 giây) rồi chuyển sang `.dlt` kèm lý do và vị trí gốc; không chặn hàng đợi. Chưa có consumer cho `.dlt`, phát lại thủ công. Đường này chưa được chạy trong T2.
