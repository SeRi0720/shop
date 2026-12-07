# Tuần 9: Kafka (KRaft, một broker) cho thông báo bất đồng bộ sau khi tạo đơn

> **Trạng thái: đã hoàn thành.** File này là bản rút gọn: giữ mục tiêu, quyết định đã chốt, cấu hình thực tế, cách kiểm thử, lập luận để trả lời hội đồng và các phụ lục dùng lại được. Lịch ngày, danh sách "chưa xác minh" của bản nháp, bảng rủi ro và quy tắc cắt khi trễ đã bỏ.
>
> Đồ án: Web bán hàng công nghệ, giai đoạn 2, tuần 9/16. Kafka nằm trong **cùng monolith** (không tách service; `PROJECT_CONTEXT.md` mục 2, 5). Repo: `github.com/SeRi0720/shop` (`main`), máy dev `D:\code\shop`. Danh mục sự kiện: `docs/events.md`.

## 1. Mục tiêu và điều kiện xong

**Phạm vi:** thêm Kafka (KRaft, một broker) và Kafka UI vào `docker-compose.yml` (heap giới hạn cứng); topic `order.created` và `notification` kèm hai topic dead-letter; sau khi transaction tạo đơn commit thì publish `order.created`, consumer nội bộ gửi thông báo bất đồng bộ; retry, dead-letter, chống xử lý trùng bằng `event_id`; backend khởi động được khi Kafka chưa chạy và ngắt consumer sạch khi tắt; tài liệu sự kiện.

**Điều kiện xong (đã đạt):**

- Compose chạy Postgres và Kafka (heap 512 MB); profile `tools` thêm Kafka UI; backend trên máy host kết nối được.
- Bốn topic tự tạo khi backend khởi động, chạy lại không lỗi.
- Đặt đơn COD và VNPAY sinh đúng 1 message ở `order.created` và 1 ở `notification` (khóa `orderId`, đủ header), lag của hai group bằng 0.
- Admin thấy toast "đơn mới" gần như tức thì; log backend có dòng thông báo có cấu trúc.
- Tắt consumer (`KAFKA_CONSUMERS_ENABLED=false`), đặt 3 đơn: lag 3; bật lại thì xử lý đủ, không mất, không trùng.
- Tắt Kafka, đặt đơn: đơn vẫn tạo, phản hồi không chậm, log đủ để biết đơn nào mất sự kiện; bật lại thì phát bình thường.
- Cùng `event_id` hai lần thì hiệu ứng chạy một lần; lỗi tạm thời được retry; lỗi vĩnh viễn hoặc message sai định dạng vào dead-letter kèm header lý do, consumer không kẹt.
- Backend khởi động được khi Kafka tắt (chỉ cảnh báo); `Ctrl+C` ngắt sạch.
- Jest không cần broker xanh; `lint`, `test`, test tích hợp, `build` (cả hai phía) xanh.
- `docs/events.md`, `PROJECT_CONTEXT.md`, `docs/erd.dbml`, `docs/troubleshooting.md` đã cập nhật.

**Ngoài phạm vi:** consumer thống kê (đã cắt); Redis, cache, adapter Socket.IO; Nginx, máy ảo, `/health`; email/SMS thật; thông báo cho khách; sự kiện đổi trạng thái đơn hay thanh toán; trang lịch sử hoặc chuông thông báo; schema registry, Avro, Streams, Connect; SASL/SSL; nhiều broker; replay dead-letter tự động; Testcontainers; k6; tag phát hành mới.

## 2. Quyết định đã chốt

| #   | Quyết định              | Nội dung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2   | Hạ tầng Compose         | `kafka` (`apache/kafka:4.4.0`, KRaft một node đóng cả broker và controller) và `kafka-ui` (`ghcr.io/kafbat/kafka-ui:v1.5.0`, profile `tools`). Hai listener: `HOST` `127.0.0.1:9092` cho máy host, `INTERNAL` `kafka:29092` cho Kafka UI và backend trong container (tuần 10). Dùng `127.0.0.1` thay `localhost` vì Windows có thể phân giải sang `::1`. `KAFKA_HEAP_OPTS=-Xmx512M -Xms512M`; `restart: "no"` (Docker không tự bật lại Kafka khi khởi động máy); volume `kafka_data`; tắt tự tạo topic; replication factor 1; cổng bind `127.0.0.1`. Cấu hình đầy đủ: `docker-compose.yml`                                                                                                |
| 3   | Client Node             | Lớp mỏng tự viết `KafkaModule` (producer, runner consumer, khởi tạo topic) trên `@confluentinc/kafka-javascript` **ghim 1.11.0**, dùng qua lớp tương thích `KafkaJS`; **không dùng** `@nestjs/microservices` (vẫn phải tự viết retry, dead-letter, idempotency, lại kéo thêm chế độ hybrid app) và không dùng `kafkajs` (không còn bảo trì). Chỉ `kafka.client.ts` import thư viện; mọi chỗ khác phụ thuộc interface `EventBus`, nên đổi client chỉ sửa một file                                                                                                                                                                                                                          |
| 4   | Topic                   | `order.created` và `notification`: 3 partition (trần song song của consumer group, đủ cho 2-3 instance); `order.created.dlt` và `notification.dlt`: 1 partition. Retention 7 ngày. Khóa message là `orderId` (chuỗi). Tạo topic bằng admin client lúc `OnModuleInit`, idempotent; Kafka chưa sẵn sàng thì cảnh báo và thử lại ở nền, không chặn khởi động                                                                                                                                                                                                                                                                                                                                 |
| 5   | Hợp đồng sự kiện        | JSON envelope: `eventId` (UUID v4), `type`, `version` (=1), `occurredAt` (ISO 8601 UTC), `data`. **Không có thông tin cá nhân** (tên, SĐT, địa chỉ) vì sự kiện nằm 7 ngày trong Kafka và hiện trong Kafka UI. Kiểm bằng `class-validator` + `class-transformer` (`plainToInstance`); message sai định dạng là lỗi **không retry được**. Header: `event-id`, `event-type`, `event-version`, `produced-at`. Ví dụ ở Phụ lục B                                                                                                                                                                                                                                                               |
| 6   | Publish                 | **Sau commit, không `await`**, đúng chỗ ghi chú trong `OrderService.create`; `.catch` chỉ ghi log. Dữ liệu sự kiện dựng **bên trong** `try` của `publishOrderCreated` (dựng lỗi cũng không làm hỏng đơn). Producer idempotent (`acks=-1`). Ngữ nghĩa at-least-once. **Chấp nhận mất sự kiện** nếu Kafka chết đúng lúc đặt đơn hoặc process chết giữa commit và gửi (mất thông báo, không ảnh hưởng tiền và kho). Transactional outbox không làm (3-4 giờ, thêm bảng và tiến trình quét), ghi vào hướng phát triển. `EventBus` phải là tham số **cuối** của constructor `OrderService` (spec `order.service.publish.spec.ts` dựng theo thứ tự này)                                         |
| 7   | Đường ống hai nấc       | Nấc 1: consumer `order.created` (group `shop.notification-builder`) kiểm hợp đồng, chống trùng, dựng sự kiện `notification` (`kind: ADMIN_NEW_ORDER`) rồi publish. Nấc 2: consumer `notification` (group `shop.notification-sender`) chống trùng rồi gọi kênh log và kênh socket (token `NOTIFICATION_CHANNELS`). **`eventId` của sự kiện `notification` suy ra có tính xác định:** `<eventId gốc>:admin-new-order`, để nấc 1 chạy lại thì nấc 2 vẫn nhận ra trùng. Consumer chỉ đọc dữ liệu từ sự kiện, không truy vấn bảng module khác. `NotificationModule` là module nghiệp vụ; `KafkaModule` là hạ tầng dùng chung                                                                   |
| 8   | Chống trùng             | Bảng `processed_events` (Phụ lục C). (1) Ghi dấu `(consumer, event_id)` bằng `createMany` với `skipDuplicates` (tương đương `INSERT ... ON CONFLICT DO NOTHING`); không ghi được thì bỏ qua và log "bỏ qua trùng". (2) Ghi được thì chạy hiệu ứng. (3) Hiệu ứng lỗi thì **xóa dấu** rồi ném lỗi để retry. Ràng buộc duy nhất của Postgres là trọng tài nên đúng cả khi hai instance cùng xử lý. Cửa sổ rủi ro: process chết giữa (2) và (3) thì mất một thông báo (không dùng mẫu này cho thanh toán). Cron `EVERY_DAY_AT_3AM` xóa bản ghi cũ hơn 14 ngày. Hệ quả: 13 bảng thành 14                                                                                                       |
| 9   | Retry và dead-letter    | Retry **trong tiến trình**, tối đa 3 lần thử lại sau lần đầu (cố định trong code), chờ `KAFKA_RETRY_BASE_MS` nhân đôi (1, 2, 4 giây). Hợp đồng sai hoặc JSON hỏng: vào dead-letter ngay. Hết lượt: publish bản gốc sang `<topic>.dlt` kèm header `x-original-topic`, `x-original-partition`, `x-original-offset`, `x-error`, `x-attempts`, `x-failed-at`. **Commit offset chỉ sau khi** xử lý xong hoặc gửi dead-letter thành công; gửi dead-letter cũng lỗi thì ném lỗi (không commit, message được giao lại; chờ `max(KAFKA_RETRY_BASE_MS, 1000)` ms). Nối lại Kafka chờ tăng dần tới tối đa 30 giây. Không có topic `.retry` riêng. Dead-letter xem và phát lại thủ công qua Kafka UI  |
| 10  | Kênh thông báo          | (a) Log JSON có `eventId`, `orderId`; (b) Socket.IO: `SocketChannel` gọi `ChatGateway.emitToAdmins` (qua token `ADMIN_EMITTER`, `useExisting: ChatGateway`) phát `notification:new` tới phòng `admins`. Frontend (`ChatProvider`, chỉ gắn listener cho ADMIN): toast sonner "Đơn mới #123 (COD, 12.500.000 đ)" kèm nút "Xem" tới `/admin/orders/:id`; mã toast cố định theo `orderId` (giao lại thì thay, không chồng); đơn VNPAY ghi "Đang chờ thanh toán VNPay"; payload kiểm kỹ (`parseNewOrder`), sai hình dạng thì bỏ qua; làm mới query key `["admin-orders"]` và `["stats"]`. Logic ở `features/notification/admin-new-order.ts`. Không có danh sách thông báo, không đếm chưa đọc |
| 11  | Consumer thống kê       | **Cắt.** `StatsService` truy vấn thẳng `orders`, `payments`, `order_items`, không có bảng tổng hợp nên không có gì để consumer cập nhật. Chỉ mở lại khi k6 cho thấy cần cache thống kê                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 12  | Cờ cấu hình             | `KAFKA_ENABLED` (true; test đặt false để dùng `EventBus` giả), `KAFKA_BROKERS` (`127.0.0.1:9092`), `KAFKA_CLIENT_ID` (`shop-backend`), `KAFKA_CONSUMERS_ENABLED` (true; false thì chỉ publish), `KAFKA_RETRY_BASE_MS` (1000). Phụ lục E                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 13  | Khởi động và tắt        | Backend không sập hay chờ vô hạn khi Kafka chưa chạy (kết nối và tạo topic ở nền). Thêm `app.enableShutdownHooks()` ở `main.ts` và `OnApplicationShutdown` trong `KafkaModule` để ngắt producer và consumer, rời group đúng cách (không thì khởi động lại phải chờ hết session timeout). Log thư viện Kafka về `Logger` của Nest, chỉ từ mức cảnh báo, mỗi thông điệp giống nhau tối đa một dòng mỗi 30 giây                                                                                                                                                                                                                                                                              |
| 14  | Chuẩn bị nhiều instance | Chỉ làm phần rẻ và khó làm lại: group id cố định, 3 partition, `KAFKA_CONSUMERS_ENABLED`, listener nội bộ, chống trùng bằng ràng buộc DB. Ca hai instance (KF15) không chạy ở tuần này                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 15  | Kiểm thử                | Jest không cần broker: `EventBus` giả, bộ xử lý là lớp thuần, runner nhận hàm gửi dead-letter giả; các spec `jest.mock('../kafka/kafka.client')` để không nạp thư viện native. Chống trùng chạy trên `shop_test` thật. Không dùng Testcontainers                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 16  | An toàn                 | Cổng Kafka bind `127.0.0.1`; ở VM chỉ nằm trong mạng Compose. Một broker, không SASL, không SSL (ghi vào báo cáo). Sự kiện không chứa thông tin cá nhân                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 17  | Dữ liệu mẫu             | `seed:demo` ghi thẳng DB nên **không phát** `order.created`; muốn quan sát Kafka phải đặt đơn thật                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Các quyết định 1 (thứ tự làm), 18 (danh sách tài liệu cập nhật) là việc của kế hoạch, không cần giữ.

**Bảng topic**

| Topic               | Partition | Khóa         | Bên gửi                      | Bên nhận (group)            |
| ------------------- | --------- | ------------ | ---------------------------- | --------------------------- |
| `order.created`     | 3         | `orderId`    | `OrderService` (sau commit)  | `shop.notification-builder` |
| `notification`      | 3         | `orderId`    | `NotificationModule` (nấc 1) | `shop.notification-sender`  |
| `order.created.dlt` | 1         | giữ khóa gốc | runner nấc 1                 | không (xem tay)             |
| `notification.dlt`  | 1         | giữ khóa gốc | runner nấc 2                 | không (xem tay)             |

## 3. Phiên bản và cấu hình thực tế

| Thành phần    | Giá trị                                                                                                                                                                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kafka         | `apache/kafka:4.4.0`, healthcheck `kafka-broker-api-versions.sh` (interval 15 s, `start_period` 20 s); topic nội bộ: offsets 1 partition, replication 1; transaction log replication 1, min ISR 1; `GROUP_INITIAL_REBALANCE_DELAY_MS: 0` |
| Kafka UI      | `ghcr.io/kafbat/kafka-ui:v1.5.0` (không dùng `provectuslabs/kafka-ui`), `127.0.0.1:8081`, `depends_on: kafka` (`service_healthy`); `JAVA_OPTS=-Xmx256m` chưa đối chiếu README kafbat                                                     |
| Client        | `@confluentinc/kafka-javascript` 1.11.0 (librdkafka 2.16.0). Producer: `idempotent: true`, `acks: -1`, `allowAutoTopicCreation: false`. Consumer: `fromBeginning: true`, `autoCommit: true`                                              |
| Backend       | NestJS 12.0.3, `@nestjs/schedule` 12.0.2, Prisma 7.9.1, TypeScript ^6, Jest 30 + ts-jest 29 (`node --experimental-vm-modules`)                                                                                                           |
| Frontend      | sonner ^2.0.8, socket.io-client ^4.8.4                                                                                                                                                                                                   |
| Node          | 24 (dev v24.21.0, Docker `node:24.22.1-trixie-slim`)                                                                                                                                                                                     |
| Test tích hợp | `test/jest-e2e.json`, `--runInBand`; `shop_test` qua `DATABASE_URL_TEST` kèm chốt chặn ở `test/helpers/test-db.ts` (từ chối nếu không phải DB cục bộ có chữ `test`)                                                                      |
| Migration     | `20261026030050_add_processed_events` (áp dụng cho cả `shop` và `shop_test`)                                                                                                                                                             |
| WSL2          | Giới hạn 4 GB bằng `.wslconfig`                                                                                                                                                                                                          |

Commit trên `main`: `aa0a6fd` (Kafka vào Compose), `bdb85d4` (KafkaModule, EventBus), `e946087` (nấc 1), `157f20a` (nấc 2, retry, dead-letter, kênh thông báo), `9896892` và `ee1a046` (toast, Jest, khóa refresh liên tab). Làm thêm ngoài kế hoạch: khóa Web Locks cho refresh token giữa các tab (`frontend/src/lib/api.ts`, rủi ro 12.1).

## 4. Kiểm thử

**Jest (không cần broker).** 6 spec đơn vị mới: `events.spec.ts`, `message-processor.spec.ts`, `processed-events-cleaner.spec.ts`, `kafka.service.spec.ts` (vòng đời), `notification.service.spec.ts` (hai nấc), `channels.spec.ts`, cùng `order.service.publish.spec.ts`. Chạy riêng `src/kafka`, `src/notification` và spec publish: 7 suite, 53 ca xanh. Các ca chính:

- Envelope đúng sáu trường của `data`, không có thông tin cá nhân; hợp đồng sai (thiếu hoặc sai kiểu `orderId`, `totalAmount` âm, `paymentMethod` lạ, `version` khác 1, JSON hỏng) bị từ chối và phân loại "không retry được".
- `OrderService.create`: publish đúng một lần **sau** khi transaction resolve; publish reject thì đơn vẫn trả bình thường và có log; publish treo thì `create` không chậm; transaction lỗi thì không publish.
- Runner: lỗi hai lần rồi thành công thì gọi 3 lần, không dead-letter; lỗi mãi thì 1 + 3 lần rồi đúng một dead-letter đủ header, sau đó commit; lỗi không retry được thì 1 lần rồi dead-letter ngay; gửi dead-letter lỗi thì runner ném lỗi (không commit); backoff tăng dần (đồng hồ giả).
- Chống trùng trên `shop_test` (`test/idempotency.e2e-spec.ts`): trùng một lần; hiệu ứng lỗi thì xóa dấu và retry chạy lại; 5 lời gọi song song cùng `eventId` chỉ một hiệu ứng; cùng `eventId` khác `consumer` thì cả hai chạy.
- `eventId` suy ra có tính xác định; nấc 1 publish đúng một `notification`; nấc 2 gọi kênh log và `emitToAdmins` đúng một lần.
- Cron dọn xóa bản ghi cũ hơn 14 ngày, giữ bản ghi 13 ngày 23 giờ.
- Vòng đời: shutdown ngắt producer và consumer không ném lỗi khi Kafka tắt; `KAFKA_ENABLED=false` không mở kết nối; `KAFKA_CONSUMERS_ENABLED=false` thì producer vẫn chạy, consumer không subscribe.
- Frontend: `eslint`, `tsc -b`, `prettier` sạch.

**Phá thử để kiểm test có tác dụng.** Đã thử 6 chỗ, cả 6 làm spec đỏ: nuốt lỗi gửi dead-letter; retry cả lỗi hợp đồng; backoff cố định; `eventId` suy ra thành ngẫu nhiên; đổi hạn giữ từ 14 xuống 7 ngày; payload socket thiếu `orderId`. Bốn phá thử trong kế hoạch gốc (publish lên trước commit; bỏ xóa dấu khi lỗi; bỏ `ON CONFLICT`; commit trước khi gửi dead-letter) **chưa ghi nhận kết quả**.

**Test tay (KF1-KF20).** 5 ca đại diện đã chạy và đạt:

- KF6: đặt COD sinh hai message (`order.created`, `notification` với hậu tố `:admin-new-order`), lag về 0, không có thông tin cá nhân.
- KF8: toast tới ADMIN, bảng đơn và dashboard tự làm mới, USER không nhận.
- KF10: tắt consumer, đặt 3 đơn (lag 3), bật lại thì đủ 3 toast, `processed_events` không trùng.
- KF11: tắt Kafka vẫn đặt được đơn, log có lỗi publish kèm `orderId`, bật lại thì luồng chạy lại.
- KF13: JSON hỏng và JSON thiếu `orderId` vào `order.created.dlt` với `x-attempts` = 1, hệ thống không kẹt.

Các ca còn lại không có ghi nhận trong bản gốc: KF1-KF5 (hạ tầng, cổng bind, backend lên khi Kafka tắt, 4 topic đúng partition), KF7 (đơn VNPAY), KF9 (log không có thông tin cá nhân), KF12 (gửi lại cùng `eventId`: log "bỏ qua trùng"), KF14 (lỗi tạm thời: đặt `KAFKA_RETRY_BASE_MS=5000`, tắt Postgres; bật lại trong ~25 giây thì thành công ở một lần retry, để lâu hơn 5 + 10 + 20 giây thì vào `.dlt` với `x-attempts` = 4), KF15 (hai instance cùng group), KF16 (`Ctrl+C` ngắt sạch), KF17 (hồi quy tuần 8: C3, C4, C5, D2, E1, I1), KF18 (thời gian tạo đơn trước/sau), KF19 (RAM), KF20 (bảo mật). Hồi quy tuần 8-9 (KF6, KF8, KF11 và nhóm C, D, E) đã chạy lại đúng trong VM ở HT20 của tuần 10.

## 5. Lập luận kỹ thuật (để trả lời hội đồng)

- **Kafka chỉ ở sau commit, không ở trong luồng trừ kho.** Trừ kho cần nhất quán mạnh (`SELECT ... FOR UPDATE`), đó là việc của transaction Postgres. Kafka hợp với việc "nên xảy ra nhưng không bắt buộc xảy ra trước khi trả lời khách" (thông báo, log). Đặt đúng ranh giới nên không cần Saga hay giao dịch phân tán.
- **Không `await` publish.** `await` biến Kafka thành điểm lỗi của việc đặt hàng; Kafka tắt thì producer thử lại nhiều giây và khách chờ theo. Cái giá là mất sự kiện khi Kafka chết (quyết định 6).
- **At-least-once + consumer idempotent** cho kết quả như hiệu ứng xảy ra đúng một lần. Ràng buộc duy nhất `(consumer, event_id)` nằm ở Postgres nên đúng cả khi hai instance cùng xử lý; lưu DB vì bộ nhớ không sống qua khởi động lại.
- **Ghi dấu trước, bù trừ khi lỗi.** Làm "hiệu ứng rồi mới ghi dấu" thì hai instance cùng nhận một message đều chạy hiệu ứng. "Ghi dấu trước" thì chỉ một bên thắng; đổi lại process chết giữa hai bước thì mất một thông báo. Chấp nhận với thông báo, không chấp nhận với tiền.
- **`eventId` thông báo được suy ra.** Nấc 1 có thể chạy lại cùng sự kiện gốc; sinh UUID mới thì nấc 2 không nhận ra trùng và gửi hai thông báo.
- **Khóa `orderId`:** cùng khóa thì cùng partition, Kafka chỉ bảo đảm thứ tự trong một partition. Chọn đúng từ đầu để thêm loại sự kiện (đổi trạng thái đơn) không phải đổi hợp đồng.
- **3 partition cho một broker:** là trần song song của consumer group; thêm partition sau làm đổi ánh xạ khóa nên chọn đủ từ đầu.
- **`fromBeginning: true`:** group mới chưa có offset mà sự kiện đã gửi lúc consumer tắt thì đọc từ "mới nhất" sẽ bỏ sót. Đọc từ đầu kết hợp chống trùng thì an toàn.
- **Dead-letter thay vì retry mãi:** message độc mà retry vô hạn sẽ chặn cả partition. Dead-letter đưa nó ra khỏi đường chạy, giữ bản gốc cùng lý do để xem và phát lại.
- **Commit offset sau khi xử lý** (hoặc sau khi gửi dead-letter thành công): commit trước thì consumer chết giữa chừng làm mất message; commit sau chỉ có thể trùng, và trùng đã được xử lý.
- **KRaft:** không cần ZooKeeper, một process đóng cả broker và controller, ít RAM hơn. Hai listener là chỗ dễ cấu hình sai nhất vì địa chỉ broker quảng bá phải truy cập được từ **phía client**.
- **Heap giới hạn cứng:** JVM mặc định có thể lấy nhiều RAM; cùng Kafka UI (JVM), Postgres và baseline Chrome, VS Code trên máy 15,8 GB khả dụng thì dễ chạm trần (rủi ro 12.2). Kafka UI chạy theo profile, chỉ bật khi cần.
- **Tự viết lớp mỏng thay `@nestjs/microservices`:** phần khó của consumer đáng tin cậy (retry, dead-letter, idempotency) nằm ở lớp ứng dụng chứ không ở lớp vận chuyển.
- **Kafka không thay Socket.IO:** Kafka là đường ống bất đồng bộ phía server, Socket.IO đưa kết quả tới trình duyệt. Nhiều instance thì toast phụ thuộc Redis adapter.
- **Outbox** là cách khắc phục việc mất sự kiện; chưa làm vì tốn 3-4 giờ, thêm bảng và tiến trình quét.

## 6. Hạn chế còn lại và việc còn nợ

**Hạn chế đã chấp nhận (đã ghi ở `PROJECT_CONTEXT.md` mục 12.10):** mất sự kiện khi Kafka chết lúc đặt đơn (log có `orderId`); mất một thông báo nếu process chết giữa hai bước chống trùng; một broker, replication 1, không SASL/SSL; dead-letter phát lại thủ công; retry giữ partition khi chờ backoff và một kênh có thể gửi lại khi retry; `seed:demo` không phát sự kiện; toast chỉ tới admin nối đúng instance đã xử lý cho tới khi có Redis adapter (đã thêm ở tuần 10, HT11 đã kiểm bằng hai instance).

**Còn nợ (theo bản gốc; đối chiếu lại với repo trước khi coi là xong):**

- Các ca KF chưa ghi nhận (mục 4) và bốn phá thử chưa ghi kết quả.
- `.env.example` bị `.gitignore` chặn (có cả `.env.*` và `.env.example`): xóa dòng `.env.example`, thêm `!.env.example` sau `.env.*`.
- `docs/` và các script phụ trợ (`kafka-smoke.ts`, `kafka-service-check`, `socket-listen`) chưa có trên `main` tại thời điểm viết bản gốc.
- `JAVA_OPTS` của Kafka UI chưa đối chiếu README kafbat.

**Ảnh hưởng tới các tuần sau:** khi đo k6 đặt `KAFKA_CONSUMERS_ENABLED=false` (hoặc tắt kênh socket) để toast không làm nhiễu số liệu, và đo thêm độ trễ tạo đơn khi Kafka bật và tắt; backend trong container dùng `kafka:29092`, không publish cổng Kafka ra host; CI không có broker nên test dùng `EventBus` giả và `KAFKA_ENABLED=false`. Thứ tự giai đoạn 2 đã đổi (hạ tầng, ModSecurity, chatbot, k6): các tham chiếu "tuần 11, 12" ở các file cũ cần đối chiếu với `PROJECT_CONTEXT.md` mục 8.

**Bằng chứng nên giữ cho báo cáo:** ảnh Kafka UI (danh sách topic và partition; một message `order.created` và `notification` tương ứng; hai group lag 0; lag 3 rồi 0 ở KF10); ảnh `processed_events` trong DBeaver; ảnh message trong `.dlt` kèm `x-error`, `x-attempts`; log "bỏ qua trùng", lỗi publish khi Kafka tắt, ngắt consumer; ảnh toast admin; sơ đồ Phụ lục A, bảng topic, hợp đồng sự kiện; số RAM.

## Phụ lục A. Sơ đồ luồng

```
Khách đặt đơn  →  OrderService.create
                    │  (transaction: tạo đơn, trừ kho, ghi payments, xóa giỏ)
                    │  commit
                    ├──→ trả kết quả cho khách (không chờ Kafka)
                    └──→ EventBus.publish("order.created", key=orderId)      [không await, có .catch + log]
                                    ▼
                           Kafka: order.created (3 partition)
                                    │  group shop.notification-builder
                                    ▼
          nấc 1: kiểm hợp đồng ─ chống trùng (processed_events) ─ dựng sự kiện thông báo
                                    │  eventId = <eventId gốc>:admin-new-order
                                    ▼
                           Kafka: notification (3 partition)
                                    │  group shop.notification-sender
                                    ▼
          nấc 2: kiểm hợp đồng ─ chống trùng ─ kênh log + emitToAdmins("notification:new")
                                                           ▼
                                           Socket.IO, phòng "admins" → toast ở giao diện admin

Lỗi ở nấc 1 hoặc nấc 2:
  không retry được (hợp đồng sai, JSON hỏng) ──→ <topic>.dlt ngay
  retry được (DB, mạng) ──→ thử lại tối đa 3 lần ──→ hết lượt ──→ <topic>.dlt (kèm header lý do)
  gửi .dlt cũng lỗi ──→ không commit offset, message được giao lại
```

## Phụ lục B. Hợp đồng sự kiện (khớp `events.ts`)

`order.created` (khóa `"123"`):

```json
{
  "eventId": "8f14e45f-ceea-467a-9575-1f2d3c4b5a69",
  "type": "order.created",
  "version": 1,
  "occurredAt": "2026-11-02T08:15:30.123Z",
  "data": {
    "orderId": 123,
    "userId": 7,
    "totalAmount": 12500000,
    "paymentMethod": "COD",
    "itemCount": 2,
    "createdAt": "2026-11-02T08:15:29.870Z"
  }
}
```

`notification` (nấc 1 tạo, khóa `"123"`):

```json
{
  "eventId": "8f14e45f-ceea-467a-9575-1f2d3c4b5a69:admin-new-order",
  "type": "notification",
  "version": 1,
  "occurredAt": "2026-11-02T08:15:30.410Z",
  "data": {
    "kind": "ADMIN_NEW_ORDER",
    "causationId": "8f14e45f-ceea-467a-9575-1f2d3c4b5a69",
    "orderId": 123,
    "totalAmount": 12500000,
    "paymentMethod": "COD"
  }
}
```

Header message thường: `event-id`, `event-type`, `event-version`, `produced-at`. Header thêm ở dead-letter: `x-original-topic`, `x-original-partition`, `x-original-offset`, `x-error`, `x-attempts`, `x-failed-at`. `paymentMethod` lấy từ enum hiện có (`COD`, `VNPAY`). Ngày giờ trong ví dụ chỉ minh họa.

## Phụ lục C. Bảng `processed_events`

```prisma
model ProcessedEvent {
  id          Int      @id @default(autoincrement())
  consumer    String
  eventId     String   @map("event_id")
  processedAt DateTime @default(now()) @map("processed_at")

  @@unique([consumer, eventId])
  @@index([processedAt])
  @@map("processed_events")
}
```

`eventId` là chuỗi (không phải UUID) vì sự kiện `notification` có hậu tố `:admin-new-order`. Cột `processed_at` là `timestamp(3)` mặc định `CURRENT_TIMESTAMP` (UTC, thống nhất với các bảng khác). Migration: `backend/prisma/migrations/20261026030050_add_processed_events/migration.sql`.

Ngữ nghĩa chống trùng ở mức SQL (code dùng `createMany` với `skipDuplicates`, tương đương):

```sql
INSERT INTO processed_events (consumer, event_id)
VALUES ($1, $2)
ON CONFLICT (consumer, event_id) DO NOTHING;
-- số dòng ảnh hưởng = 1: chưa xử lý, chạy hiệu ứng; = 0: đã xử lý, bỏ qua
```

Kiểm tra sau KF10 (kỳ vọng 3 dòng cho mỗi consumer):

```sql
SELECT consumer, COUNT(*) FROM processed_events GROUP BY consumer;
```

## Phụ lục D. Hai listener của Kafka (cấu hình đầy đủ ở `docker-compose.yml`)

```
KAFKA_LISTENERS: CONTROLLER://:9093,INTERNAL://:29092,HOST://:9092
KAFKA_ADVERTISED_LISTENERS: INTERNAL://kafka:29092,HOST://127.0.0.1:9092
KAFKA_INTER_BROKER_LISTENER_NAME: INTERNAL
```

Backend chạy trên Windows dùng `127.0.0.1:9092` (`HOST`); Kafka UI và backend trong container (VM) dùng `kafka:29092` (`INTERNAL`). Mỗi bên chỉ nối được vào listener mà địa chỉ quảng bá của nó tới được. Đổi cấu hình listener hoặc cluster thì xóa riêng volume Kafka (`docs/troubleshooting.md`), không đụng `postgres_data`.

## Phụ lục E. Biến môi trường và cách dùng khi demo

Thêm vào `.env.example` và `.env` (không commit `.env`):

```
KAFKA_ENABLED=true
KAFKA_BROKERS=127.0.0.1:9092
KAFKA_CLIENT_ID=shop-backend
KAFKA_CONSUMERS_ENABLED=true
KAFKA_RETRY_BASE_MS=1000
```

PowerShell, trong `D:\code\shop\backend`:

```powershell
# Tắt consumer (KF10): chỉ publish, không tiêu thụ
$env:KAFKA_CONSUMERS_ENABLED = "false"; npm run start:dev

# Làm retry đủ chậm để thao tác tay (KF14)
$env:KAFKA_RETRY_BASE_MS = "5000"; npm run start:dev

# Instance thứ hai cùng group (KF15)
$env:PORT = "3001"; npm run start:dev
```

Biến đặt trong shell chỉ có hiệu lực cho cửa sổ PowerShell đó và được ưu tiên hơn `.env` (kiểm tài liệu `@nestjs/config`); dùng `Remove-Item Env:KAFKA_CONSUMERS_ENABLED` để quay lại giá trị trong `.env`. Lệnh hay dùng: `docker compose up -d`, `docker compose --profile tools up -d`, `docker compose stop kafka`, `docker compose logs -f kafka`, `docker stats --no-stream`.
