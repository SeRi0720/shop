# L5. Đồng bộ giữa các instance

Câu hỏi cần trả lời: **hai backend chạy song song đã đồng bộ chưa, và chỗ nào chưa thì hậu quả là gì?**

Phạm vi: stateless, trạng thái dùng chung (Postgres, Redis, Kafka), khóa, idempotency, fail-open. Số liệu thực nghiệm lấy từ T4 (20/11/2026). Mọi tệp và dòng code được dẫn từ nhánh `waf`; nơi nào chưa đo thì ghi rõ "chưa đo".

## 1. Khái niệm dùng trong tài liệu

| Khái niệm | Nghĩa trong dự án này |
|---|---|
| Stateless | Backend không giữ trạng thái nghiệp vụ trong bộ nhớ mà request sau cần; request nào tới instance nào cũng được. Điều kiện để nginx chia tải (L4) mà không cần sticky session |
| Trạng thái dùng chung | Dữ liệu nằm ngoài tiến trình: Postgres (đơn, kho, refresh token, `processed_events`), Redis (cache, pub/sub Socket.IO), Kafka (event) |
| Khóa dòng (row lock) | `SELECT ... FOR UPDATE` trong transaction: hai instance cùng sửa một dòng thì xếp hàng, không ghi đè nhau |
| Idempotency | Xử lý cùng một event hai lần cho cùng kết quả một lần. Ở đây là bảng `processed_events` (khóa `consumer` + `eventId`) |
| At-least-once | Kafka có thể giao lại message (chết trước khi commit offset). Cộng idempotency thì được hiệu ứng "effectively-once", không phải exactly-once |
| Fail-open | Thành phần phụ (Redis cache) lỗi thì bỏ qua và chạy tiếp bằng đường chậm hơn, không làm hỏng request |

## 2. Bảng "Mức đồng bộ" (khung của L5)

### 2.1 Đã đồng bộ

| Hạng mục | Cơ chế | Dẫn chứng trong repo | Đã kiểm chứng bằng đo |
|---|---|---|---|
| Đặt hàng, tồn kho | Postgres dùng chung; khóa dòng sản phẩm theo `ORDER BY id` (tránh deadlock); `stock >= quantity` nằm trong `WHERE` nên kho không âm; khóa dòng giỏ hàng | `product.service.ts` (`lockForUpdate`, `decreaseStock`), `cart.service.ts` (khóa `carts`) | T3/T4: 720 và 721 đơn tạo qua 2 backend, 0 dòng đơn có `quantity > 1` (`order_items_quantity_gt_1=0`). Chưa có phép đo riêng cho tranh chấp tồn kho |
| Tự hủy đơn VNPay | Khóa dòng đơn `FOR UPDATE`, kiểm tra lại trạng thái sau khi khóa | `order.service.ts` (dòng ~648-664) | Chưa đo (đọc code) |
| Đăng nhập | JWT stateless; refresh token lưu DB, thu hồi bằng `revokeIfActive` | `auth/refresh-token.service.ts` | Chưa đo riêng |
| Chat realtime | Socket.IO qua Redis adapter (pub/sub); chỉ transport `websocket` nên không cần sticky session | `redis/redis-io.adapter.ts`, `chat.gateway.ts` (`transports: ['websocket']`) | Chưa đo chéo instance |
| Cache catalog | Redis, key có version (`INCR` làm vô hiệu mọi key cũ); lỗi Redis bị nuốt và ghi cảnh báo (fail-open) | `redis/cache.service.ts` (`safe`, `bump`) | Chưa đo khi Redis chết |
| Chia việc Kafka | Consumer group tự chia partition giữa hai backend; consumer rời nhóm hoặc chết thì partition chuyển sang instance còn lại | `kafka.service.ts`, `kafka.client.ts` (dòng 74), `kafka.constants.ts` (3 partition) | **T4, xem mục 4** |
| Chống xử lý trùng | `processed_events` (khóa `consumer` + `eventId`) | `kafka/idempotency.service.ts`, `message-processor.ts` | **T4, xem mục 5** |

### 2.2 Chưa đồng bộ (hậu quả và hướng xử lý ở mục 6)

1. `MessageRateLimiter`: Map trong bộ nhớ, mỗi instance đếm riêng. **Duy nhất cần sửa code** (T5).
2. `OrderExpiryScheduler` (mỗi phút) và `ProcessedEventsCleaner` (3 giờ sáng) chạy ở cả hai instance. **Giữ nguyên, có chủ ý.**
3. `queryBackoffUntil` trong `order.service.ts`: Map cục bộ. **Giữ nguyên, có chủ ý.**
4. Redis và Kafka chỉ một node (SPOF); Redis không bật persistence.
5. Thư mục `uploads` chỉ dùng chung nhờ một named volume.

## 3. Điều kiện đo T4

| Hạng mục | Giá trị |
|---|---|
| Hạ tầng | VM VMware 4 vCPU, RAM 3350 MB; 2 backend (`mem_limit` 512 MB), Kafka 1 node (RF=1), Redis 1 node, nginx |
| Cấu hình | `KAFKA_CONSUMERS_ENABLED=true` ở **cả hai** backend; hai group `shop.notification-builder` và `shop.notification-sender`, mỗi group 3 partition; WAF `Off`; `LOGIN_RATE=1000r/s` (khác L4/T3 chạy WAF `On`) |
| Tải | `k6/failover.js`, 72 tài khoản, ~3,9 đơn/giây (720 đơn trong ~186 giây), mỗi đơn sinh 2 message |
| Kịch bản | START; DOWN backend-1 ở +30 s; UP ở +130 s (lượt `stop`) hoặc +120 s (lượt `kill`); kết thúc ở ~+196 s (`stop`) và ~+186 s (`kill`) |
| Hai lượt | `stop` (SIGTERM, tắt êm) và `kill` (SIGKILL, chết đột ngột) |
| Cách quan sát | App không log sự kiện rebalance (`kafka.client.ts` tắt log `info`), nên dùng `kafka-consumer-groups.sh --describe` lấy mẫu; **mỗi vòng lấy mẫu mất ~8,5 giây** (chu kỳ 5 s cộng hai lần gọi JVM), nên độ phân giải của mốc lấy mẫu là ±9 giây. Mốc tin cậy hơn lấy từ log có dấu thời gian |

## 4. Kết quả T4

### 4.1 Không mất, không trùng

| Chỉ số (sau trừ trước) | `stop` | `kill` |
|---|---|---|
| Đơn mới trong DB | 720 | 721 |
| `orders_created_2xx` của k6 | 720 | 721 |
| `processed_events` builder | 720 | 721 |
| `processed_events` sender | 720 | 721 |
| Offset cuối `order.created` | 720 | 721 |
| Offset cuối `notification` | 720 | 721 |
| `order.created.dlt`, `notification.dlt` | 0, 0 | 0, 0 |
| Dòng `thử lại sau` hoặc chuyển DLT trong log | 0 | 0 |
| Thông báo gửi ra (log channel) khớp đơn theo `orderId`, 719 đơn từ mốc START | khớp 719/719, `comm` rỗng | khớp 719/719, `comm` rỗng |
| Số dòng log channel (so với 719 `orderId` duy nhất) | 719 | 719 |
| k6: `checks` | 10802 đạt, 0 lỗi | 10800 đạt, 0 lỗi |
| k6: p95 / max `http_req_duration` | 9,8 ms / 2002 ms | 9,6 ms / 2020 ms |
| RAM `available` sau lượt, `OOMKilled` | 1729 MB, `false` | 1788 MB, `false` |

Giải thích hai con số 719 và 720/721: mốc START là lúc script thấy `POST /api/orders` đầu tiên trong log nginx, trễ hơn đơn đầu tiên 1-2 đơn. Các đơn đó vẫn nằm trong bảng chênh lệch (đo bằng bộ đếm trước/sau), chỉ không nằm trong tập 719 đơn dùng để đối chiếu từng `orderId`.

**Kết luận:** trong hai lượt, mỗi đơn có đúng một bản ghi cho mỗi consumer, đúng một thông báo gửi ra, không message nào vào DLT, dù backend-1 bị tắt êm hoặc bị giết giữa lúc đang tạo đơn.

### 4.2 Chuyển partition (rebalance)

Trước khi tắt: partition 0 và 2 thuộc backend-1, partition 1 thuộc backend-2 (cả hai group).

| Mốc | `stop` (SIGTERM) | `kill` (SIGKILL) |
|---|---|---|
| Tín hiệu từ log | backend-1 log `Đã ngắt consumer (SIGTERM)` hai lần và `Đã ngắt producer` ở 20:34:14.19-.20, **0,13 giây sau mốc DOWN** | Không có dòng ngắt nào (không kịp chạy shutdown hook) |
| Backend-2 nhận đủ 3 partition | Mẫu đầu tiên sau DOWN đã thấy đủ: **≤ 1,5 giây** (builder), ≤ 3,3 giây (sender) | **≈ 29 giây** sau DOWN. Mẫu cuối còn chủ cũ ở +27 s (builder) và mẫu đầu thấy chủ mới ở +29 s (sender); các dòng `Bỏ qua trùng` đầu tiên xuất hiện ở 20:47:52.56, tức +29,5 s |
| Lag trong lúc đứng xử lý | Không tăng (dao động 0-19, xem lưu ý dưới) | Lag builder tăng 16, 38, 62, 86 (khoảng **2,7 message/giây**, bằng 2/3 của ~4 đơn/giây, đúng với 2 trong 3 partition bị đứng); sender đạt 92 ở mẫu +59 s |
| Hết tồn đọng | Không có tồn đọng | Về dải bình thường ở mẫu kế tiếp (builder lag 15 ở +66 s, sender lag 2 ở +68 s): **≤ ~9 giây** sau khi đổi chủ |
| Backend-1 quay lại, nhận lại partition | Log "đang nghe" ở 20:35:56.6; mẫu 20:35:58.5 đã chia lại (≤ 2 giây sau) | Log "đang nghe" ở 20:48:55.5; mẫu 20:49:00.5 đã chia lại (≤ 5 giây sau) |
| Ảnh hưởng tới k6 | Không | Không (publish không chờ consumer) |

Hai lưu ý khi đọc bảng:

- **Dải lag 0-19 là bình thường, không phải tồn đọng.** Offset commit định kỳ 5 giây (`autoCommit`), tải ~4 đơn/giây nên lag tính từ offset đã commit dao động theo hình răng cưa tới ~20. Chỉ giá trị vượt hẳn dải này (86, 92) mới là tồn đọng thật.
- **29 giây khớp với `session.timeout.ms` mặc định ~30 giây của thư viện, nhưng repo không cấu hình giá trị này** (`kafka.client.ts` chỉ đặt `groupId`, `fromBeginning`, `autoCommit`). Con số 29 giây là kết quả đo; giá trị mặc định cụ thể của thư viện chưa được đối chiếu với tài liệu chính thức.

### 4.3 Xử lý trùng (idempotency)

| | `stop` | `kill` |
|---|---|---|
| `Bỏ qua trùng` | **0** | **7** (builder 4, sender 3) |
| Thời điểm | không có | cả 7 dòng trong 20:47:52.56 đến 20:47:53.07, ngay sau khi backend-2 nhận partition, tức 29,5-30,0 giây sau DOWN |

Cơ chế (đọc `message-processor.ts`, `idempotency.service.ts`): consumer chết ngay sau khi xử lý và đánh dấu event nhưng **trước khi commit offset** (commit 5 giây một lần). Chủ mới của partition đọc lại từ offset đã commit, gặp event đã có dấu trong `processed_events`, ghi `Bỏ qua trùng` và bỏ qua. Số 7 phù hợp với mức tối đa kỳ vọng (tối đa vài giây chưa commit × ~2,7 message/giây). Ở lượt `stop`, `consumer.disconnect()` commit nốt offset trước khi rời nhóm nên không có message nào bị giao lại.

Điều này cho thấy at-least-once xảy ra thật (7 lần giao lại ở lượt `kill`), và `processed_events` biến nó thành effectively-once (719/719 thông báo, không lần nào gửi lặp trên log channel).

## 5. Cửa sổ rủi ro còn lại (không bị T4 phát hiện, nhưng không loại trừ được)

- **Dấu có, hiệu ứng chưa chạy.** Nếu process chết giữa lúc ghi dấu vào `processed_events` và lúc thực hiện hiệu ứng (publish `notification`, gửi thông báo), event bị bỏ qua khi giao lại và thông báo mất. Code đã ghi chú cửa sổ này. T4 kiểm tra bằng ba phép đối chiếu độc lập (bộ đếm `processed_events`, offset topic `notification`, log channel theo `orderId`) và cả ba khớp, nhưng **một lượt `kill` mỗi chế độ không đủ để nói cửa sổ này không bao giờ xảy ra**; thời điểm kill trong lượt đo là ngẫu nhiên so với vị trí xử lý.
- **Publish không chờ.** `order.created` được publish không `await`: nếu Kafka sập đúng lúc, đơn đã tạo nhưng event có thể mất. T4 không đánh sập Kafka (xem mục 7).

## 6. Các điểm "chưa đồng bộ": hậu quả và hướng xử lý

### 6.1 `MessageRateLimiter` (chat): sửa ở T5

- **Hiện trạng:** `chat/message-rate-limiter.ts` giữ `Map<userId, timestamps[]>`, cửa sổ trượt 10 tin/10 giây, đếm gộp mọi socket của người dùng trong **một** instance (`chat.module.ts:25`).
- **Hậu quả:** nginx chia kết nối WebSocket giữa hai backend. Một người dùng mở hai tab có thể có hai socket ở hai instance, mỗi instance đếm riêng nên giới hạn thật là **tối đa 2× (20 tin/10 giây)** thay vì 10. Bộ đếm cũng reset khi instance khởi động lại. Không làm sai dữ liệu, chỉ làm lỏng giới hạn chống spam.
- **Hướng xử lý (T5):** chuyển sang Redis (`INCR` + `EXPIRE`) và giữ fail-open như `cache.service.ts` (Redis lỗi thì cho gửi, không chặn chat). Đánh đổi cần ghi rõ: `INCR` + `EXPIRE` là cửa sổ cố định, khác cửa sổ trượt hiện tại (có thể lọt tối đa 2× giới hạn quanh ranh giới cửa sổ); nếu cần giữ đúng cửa sổ trượt thì dùng sorted set hoặc script Lua, đổi lại phức tạp hơn.

### 6.2 Hai cron chạy ở cả hai instance: giữ nguyên, có chủ ý

| Cron | Làm gì | Vì sao chạy hai lần vẫn an toàn | Hậu quả còn lại |
|---|---|---|---|
| `OrderExpiryScheduler` (mỗi phút) | Hỏi VNPay các đơn `PENDING` quá hạn (tối đa 20 đơn/lượt, sắp theo `id`), hủy đơn chưa thanh toán | Hủy diễn ra dưới `FOR UPDATE` và kiểm tra lại trạng thái; chỉ hủy khi VNPay trả lời rõ là chưa thanh toán, trạng thái `ERROR` thì bỏ qua (`order.service.ts:553-598`). Cờ `running` chỉ chặn chồng lượt trong **một** instance | Hai instance cùng chọn một lô đơn trong cùng phút nên **có thể gọi VNPay trùng**. Theo chú thích trong code, VNPay từ chối truy vấn trùng; khi đó đơn bị bỏ qua lượt đó (không hủy) và thử lại phút sau. Suy ra từ code, **chưa đo** |
| `ProcessedEventsCleaner` (3 giờ sáng) | Xóa `processed_events` cũ hơn 14 ngày | `deleteMany` theo điều kiện thời gian là idempotent; chạy hai lần chỉ lặp việc | Không có |

**Vì sao không dùng khóa phân tán (Redis lock) cho hai cron?** Mỗi lượt đã an toàn nhờ khóa dòng và kiểm tra lại; khóa phân tán chỉ tiết kiệm việc lặp nhưng thêm một phụ thuộc, và Redis ở đây là một node không persistence (mục 6.4), nên khóa không đáng tin hơn khóa dòng của Postgres.

### 6.3 `queryBackoffUntil`: giữ nguyên, có chủ ý

- **Hiện trạng:** `order.service.ts` giữ `Map<orderId, thời điểm>` (dòng 95; hằng `QUERY_BACKOFF_MS` = 5 phút, dòng 51). Khi VNPay từ chối truy vấn vì trùng, instance này không hỏi lại đơn đó trong 5 phút (dòng ~489-510).
- **Hậu quả:** instance kia không biết và có thể hỏi VNPay sớm hơn 5 phút. Kết quả xấu nhất là thêm một lần bị từ chối và trạng thái `ERROR` (đơn không bị hủy). Đây chỉ là tối ưu cục bộ, không ảnh hưởng tính đúng.
- **Vì sao không đưa lên Redis:** thêm trạng thái dùng chung cho một tối ưu không ảnh hưởng tính đúng, đổi lấy thêm một chỗ có thể lỗi.

### 6.4 Redis và Kafka một node

| Thành phần | Cấu hình | Khi chết thì sao | Đã đo? |
|---|---|---|---|
| Redis | 1 node, `--save ""`, `--appendonly no`, `maxmemory 64mb` (`allkeys-lru`) | Theo code: cache bỏ qua (fail-open); chat không chuyển tiếp giữa hai instance qua pub/sub trong lúc Redis chết; sau khi restart mất toàn bộ cache (không persistence) nhưng **không mất dữ liệu nghiệp vụ** vì Redis chỉ chứa cache và pub/sub | Chưa đo |
| Kafka | 1 node, RF=1, topic offsets RF=1 | Consumer dừng; `order.created` publish không chờ nên đơn vẫn tạo được nhưng thông báo có thể mất | Chưa đo (L1 cũng ghi "chưa kiểm" hành vi khi broker chết) |

Hướng xử lý (ngoài phạm vi đồ án này): nhiều node Redis (Sentinel/Cluster) và Kafka RF=3 với ≥3 broker; với một VM 3,3 GB RAM không khả thi, nên ghi nhận là giới hạn đã biết.

### 6.5 Thư mục `uploads`

Hai backend dùng chung một named volume (`docker-compose.vm.yml`: `uploads:/app/uploads`). Chỉ đúng khi cả hai chạy **cùng một host**. Chạy nhiều host thì cần NFS hoặc object storage (S3/MinIO). Chưa đo.

## 7. Hạn chế của phép đo T4

1. **Một lượt mỗi chế độ**, không lặp. Số liệu thời gian (29 giây, 7 lần trùng) là một mẫu, không phải phân phối.
2. Tải thấp (~3,9 đơn/giây, ~8 message/giây), nên số message bị đứng khi kill (~86) nhỏ; tải cao hơn sẽ làm tồn đọng và số lần giao lại lớn hơn tương ứng.
3. Độ phân giải mốc lấy mẫu ±9 giây (mục 3); các mốc dùng log (0,13 giây; 29,5 giây) chính xác hơn.
4. Kafka và Redis không bị làm chết trong lúc đo; WAF tắt; chỉ có hai instance.
5. Lượt `kill` chưa cố ý nhắm vào cửa sổ "dấu có, hiệu ứng chưa chạy" (mục 5).
6. **Số `http_req_failed` giống hệt nhau ở hai lượt** (72/12387, 0,58%) trong khi `checks` không có lỗi nào. Khả năng cao là 72 lần `register` của tài khoản đã tồn tại (`failover.js` dòng 60), không liên quan failover; chưa mở script để xác nhận mã trả về.
7. **Phát hiện phụ, chưa xác định nguyên nhân:** khoảng DOWN→UP của lượt `stop` là 100,1 giây còn của `kill` là 90,2 giây, trong khi script `sleep` 90 giây sau lệnh dừng ở cả hai. Chênh ~10 giây này khớp với việc `docker compose stop` chạy hết thời gian chờ mặc định 10 giây rồi docker gửi SIGKILL, nghĩa là **sau khi ngắt Kafka (0,13 giây), tiến trình không tự thoát trong 10 giây**. Không ghi `ExitCode` nên chưa kết luận được. Ảnh hưởng tới L5: rebalance ở lượt `stop` vẫn nhanh (consumer đã rời nhóm), nhưng khi triển khai cuốn chiếu, việc tắt backend sẽ chậm. Nên kiểm bằng `docker inspect -f '{{.State.ExitCode}}'` sau một lần `stop` khác.

## 8. Câu hỏi hội đồng dự kiến

1. **"Hai backend đã đồng bộ chưa?"** Phần nghiệp vụ có trạng thái đều nằm ngoài tiến trình (Postgres, Redis, Kafka) nên request nào tới instance nào cũng đúng; riêng giới hạn tin nhắn chat đếm riêng từng instance, đã lên kế hoạch chuyển sang Redis (T5); các điểm còn lại là quyết định có chủ ý vì không ảnh hưởng tính đúng (mục 6).
2. **"Một backend chết giữa chừng thì mất thông báo không?"** Trong hai lượt đo (tắt êm và giết đột ngột) không mất (720/720 và 721/721 theo ba phép đối chiếu) và không gửi lặp. Nhưng đó là một mẫu mỗi chế độ, và còn cửa sổ giữa ghi dấu và chạy hiệu ứng mà code đã ghi chú (mục 5).
3. **"Hệ thống có exactly-once không?"** Không. Là at-least-once (đo được 7 lần giao lại ở lượt kill) kết hợp consumer idempotent để có hiệu ứng effectively-once.
4. **"Vì sao lượt kill dừng ~29 giây?"** Broker chỉ loại member khỏi nhóm sau `session.timeout.ms` vì SIGKILL không gửi LeaveGroup; thời gian đo được khớp với mặc định ~30 giây của thư viện (repo không đặt giá trị này). Tắt êm (SIGTERM) thì consumer rời nhóm chủ động nên chuyển partition trong vài giây.
5. **"Sao không dùng khóa phân tán cho cron?"** Mục 6.2: khóa dòng và kiểm tra lại đã đủ; Redis một node không persistence không đáng tin hơn Postgres.
6. **"Redis chết thì sao?"** Cache chạy tiếp bằng DB (fail-open); chat giữa các instance sẽ không được chuyển tiếp trong lúc đó; không mất dữ liệu nghiệp vụ. Chưa đo (mục 6.4).

## 9. Việc còn lại

- Lặp mỗi chế độ thêm ít nhất một lượt nếu còn giờ (đặc biệt `kill`, để có phân phối của thời gian đứng và số lần trùng).
- Xác nhận `ExitCode` của backend-1 sau `stop` (mục 7, điểm 7) và mặc định `session.timeout.ms` của thư viện.
- T5: chuyển `MessageRateLimiter` sang Redis (fail-open) kèm test unit; cập nhật mục 6.1 sau khi xong.
- Đo hành vi khi Redis chết (chat chéo instance, cache) nếu thời gian cho phép (mục 6.4).

## Phụ lục: tệp số liệu T4

| Nội dung | Tệp |
|---|---|
| Số liệu trước/sau mỗi lượt | `t4-stop/before.txt`, `after.txt`; `t4-kill/before.txt`, `after.txt` |
| Chủ partition và lag theo thời gian | `t4-*/summary.txt`, `raw.txt` |
| Log hai backend từ mốc START | `t4-*/backend-logs.txt` |
| Tập `orderId` đối chiếu | `t4-*/orders.txt`, `delivered.txt` |
| Mốc START/DOWN/UP/END, kiểm tra DB | `failover-t4-*/events.txt`, `db-check.txt`, `after.txt` |
| Cấu hình trước khi đo | `pre/config-before.txt` |
| k6 | `t4-stop-summary.json`, `t4-kill-summary.json` |
