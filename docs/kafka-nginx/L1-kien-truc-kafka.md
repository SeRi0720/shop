# L1. Kiến trúc Kafka theo đúng cấu hình của repo

Tuần 12, ngày 2 (18/11/2026). Phạm vi theo `ke-hoach-kafka-nginx.md`: broker, topic, partition, offset, replication, ISR, KRaft so với ZooKeeper, retention, key và thứ tự message.

Cách đọc tệp này: mỗi khái niệm gắn với một dòng cấu hình hoặc một tệp trong repo, và (khi có) một bằng chứng đo từ VM. Bằng chứng thô nằm ở `measure/kafka-t1/l1/` (ngoài Git): `topics-describe.txt`, `groups-describe.txt`, `broker1-configs.txt`, `topic-order-created-configs.txt`, `quorum.txt`. Mục nào chưa kiểm bằng thực nghiệm thì ghi rõ là "lý thuyết".

Phiên bản: broker và công cụ dùng image `apache/kafka:4.4.0`; client của ứng dụng là `@confluentinc/kafka-javascript` (lý do chọn ở L3).

---

## 1. Bức tranh tổng thể

```
backend-1 / backend-2 (NestJS)                 broker 1 (một node KRaft, vai trò broker + controller)
┌──────────────────────────┐                  ┌─────────────────────────────────────────────┐
│ OrderService             │  produce         │ order.created      3 partition, RF=1        │
│  └ publish order.created ├─────────────────►│ order.created.dlt  1 partition, RF=1        │
│                          │                  │ notification       3 partition, RF=1        │
│ NotificationService      │  consume/produce │ notification.dlt   1 partition, RF=1        │
│  ├ builder (group 1) ◄───┼──────────────────┤ __consumer_offsets 1 partition, RF=1        │
│  └ sender  (group 2) ◄───┼──────────────────┤                                             │
└──────────────────────────┘                  └─────────────────────────────────────────────┘
   listener INTERNAL kafka:29092 (trong mạng Docker)   listener HOST 127.0.0.1:9092 (chỉ máy chính)
   listener CONTROLLER :9093 (quorum nội bộ, không ra ngoài)
```

Luồng một đơn hàng (chi tiết xử lý lỗi và chống trùng ở L2):
`OrderService` publish `order.created` sau khi transaction commit, không `await` (`order/order.service.ts`, hàm `publishOrderCreated`) → group `shop.notification-builder` đọc, tạo `notification` → group `shop.notification-sender` đọc và đẩy ra Socket.IO và log.

Tải thật của hệ thống rất nhỏ: mỗi đơn tạo 2 message (một `order.created`, một `notification`), kịch bản `k6/failover.js` tạo 4 đơn/giây, nên khoảng 8 message/giây. Envelope `order.created` đo được khoảng 260 byte (JSON gọn, chưa tính header).

---

## 2. Bảng khái niệm gắn với cấu hình

| Khái niệm | Định nghĩa một câu | Repo / bằng chứng | Hệ quả với hệ thống này |
|---|---|---|---|
| **Broker** | Tiến trình Kafka nhận, lưu và phát message. | Một broker: `broker.id=1`, `node.id=1`, container `shop-vm-kafka-1`, `mem_limit` 1 GiB, heap `-Xmx512M -Xms512M` (`docker-compose.vm.yml`). | Một điểm hỏng duy nhất (SPOF). Chưa chịu lỗi broker. |
| **KRaft** | Cách Kafka tự quản lý metadata bằng giao thức Raft nội bộ, không cần ZooKeeper. | `KAFKA_PROCESS_ROLES: broker,controller`, `KAFKA_CONTROLLER_QUORUM_VOTERS: 1@kafka:9093` (compose). `quorum.txt`: `LeaderId: 1`, `CurrentVoters: [{"id": 1, ...}]`, `CurrentObservers: []`. | Kafka 4.x không còn ZooKeeper (kiến thức chung). Một node gánh cả hai vai trò là cấu hình gọn cho lab; quorum chỉ có 1 voter nên controller cũng là SPOF. |
| **Topic** | Kênh có tên, nơi message được ghi nối đuôi. | `TOPICS` và `TOPIC_SPECS` trong `backend/src/kafka/kafka.constants.ts` (4 topic của ứng dụng). `kafka.service.ts` gọi `admin.createTopics` lúc khởi động (`ensureTopics`, bỏ qua topic đã có). | `auto.create.topics.enable=false` (đặt tĩnh ở broker, mặc định là `true`): gõ sai tên topic thì lỗi, không tự sinh topic rác. |
| **Partition** | Một đoạn log có thứ tự của topic; đơn vị song song hóa. | `order.created` và `notification`: 3 partition; hai topic `.dlt`: 1 partition (`kafka.constants.ts`, QĐ 4). `topics-describe.txt` xác nhận. | Trần song song của consumer group là 3: tối đa 3 consumer cùng group đọc cùng lúc. |
| **Offset** | Số thứ tự của message trong một partition. | `groups-describe.txt`: `LOG-END-OFFSET` của `order.created` là 1518 / 1439 / 1436 (partition 0 / 1 / 2). | Consumer nhớ vị trí bằng offset, không bằng "đã đọc hay chưa". |
| **Consumer group** | Nhóm consumer chia nhau các partition của một topic; mỗi partition chỉ một thành viên trong nhóm đọc. | Hai group: `shop.notification-builder` (đọc `order.created`) và `shop.notification-sender` (đọc `notification`), hằng số ở `notification/notification.service.ts`. `groups-describe.txt`: backend-1 giữ partition 0 và 2, backend-2 giữ partition 1, ở cả hai group. | 3 partition chia cho 2 instance thành 2:1, không đều (đã ghi ở 12.10). Có instance thứ ba (profile `scale3`) thì chia 1:1:1; instance thứ tư sẽ ngồi không. |
| **Commit offset** | Consumer báo broker "đã xử lý đến offset này". | `autoCommit: true`, `fromBeginning: true` (`kafka.client.ts`). `LAG` bằng 0 ở cả 6 partition lúc chụp. | Commit tự động theo chu kỳ, nên sau sự cố có thể xử lý lại vài message (at-least-once, chi tiết L2). `fromBeginning` cho group mới đọc từ đầu, kết hợp chống trùng nên phát lại an toàn. |
| **Replication, RF** | Số bản sao của mỗi partition trên các broker khác nhau. | `replicationFactor: 1` ở mọi topic (`kafka.constants.ts`); `default.replication.factor=1`; `offsets.topic.replication.factor=1` (đặt tĩnh, mặc định 3). | Không có bản sao nào: mất broker là mất truy cập dữ liệu. |
| **ISR** | Tập bản sao đang theo kịp leader. | `topics-describe.txt`: mọi partition `Leader: 1`, `Replicas: 1`, `Isr: 1`. | ISR chỉ có leader. Không có follower nên không có "lệch" giữa các bản sao. |
| **min.insync.replicas** | Số bản sao tối thiểu trong ISR để chấp nhận ghi khi `acks=all`. | `min.insync.replicas=1` (`broker1-configs.txt`, `topic-order-created-configs.txt`). | Với RF=1, đặt 2 thì không ghi được nữa; vì vậy giữ 1. |
| **acks, idempotent producer** | `acks` quy định khi nào broker báo thành công; idempotent chống ghi trùng khi producer thử lại. | `kafka.producer({ kafkaJS: { idempotent: true, acks: -1, allowAutoTopicCreation: false } })` (`kafka.client.ts`). | `acks=-1` (all) với RF=1 thực chất chỉ chờ leader, không an toàn hơn `acks=1` về mất dữ liệu; khác biệt chỉ xuất hiện khi RF≥2. T1 đo thấy khác biệt thông lượng giữa hai mức này nằm trong nhiễu (L6, mục 7). |
| **Key và thứ tự** | Message cùng key vào cùng partition, nên được giữ thứ tự trong partition đó. | `publish(TOPICS.ORDER_CREATED, envelope, String(orderId))` (`order/order.service.ts`); `notification` cũng dùng `String(event.data.orderId)` (`notification/notification.service.ts`). | Thứ tự được đảm bảo theo từng đơn, không toàn cục. Bằng chứng: `LOG-END-OFFSET` của `notification` giống hệt `order.created` ở từng partition (1518 / 1439 / 1436): mỗi đơn có đúng một `notification`, cùng chỉ số partition. |
| **Retention** | Thời gian (hoặc dung lượng) Kafka giữ message trước khi xóa. | Repo không đặt, dùng mặc định broker: `log.retention.hours=168` (7 ngày), `log.retention.bytes=-1` (không giới hạn dung lượng), `log.segment.bytes=1073741824` (1 GiB), `cleanup.policy=delete`. Topic `order.created`: `retention.ms=604800000` (7 ngày). | Message được giữ 7 ngày dù đã đọc; đọc không làm mất message. Group mới (hoặc đặt lại offset) đọc lại được toàn bộ 7 ngày. Đĩa là giới hạn thực tế, vì không có giới hạn dung lượng. |
| **Ghi đĩa** | Cách Kafka đưa dữ liệu xuống đĩa. | `log.flush.interval.messages` và `flush.ms` ở giá trị vô hạn: Kafka không gọi `fsync` thường xuyên, để hệ điều hành ghi từ page cache. | Tiến trình broker chết thì dữ liệu trong page cache của hệ điều hành vẫn còn; VM mất điện đột ngột thì có thể mất phần chưa ghi. Với RF=1 không có bản sao để bù. **Lý thuyết, chưa kiểm** (T4 kiểm hành vi khi tắt broker). |
| **Kích thước message** | Giới hạn kích thước một message. | `message.max.bytes=1048588` (khoảng 1 MiB). | Envelope khoảng 260 byte, nhỏ hơn giới hạn rất nhiều. |
| **Nén** | Producer có thể nén theo lô. | Broker: `compression.type=producer` (giữ nguyên dạng producer gửi). Client không đặt nén trong `kafka.client.ts`. | Mặc định của client là không nén (kiểm lại ở tài liệu client trước khi ghi vào báo cáo). Phép đo T1 cũng không nén. |

---

## 3. Bằng chứng đo từ VM (trích)

**`topics-describe.txt`** (5 topic ứng dụng và 1 topic nội bộ; trích):

```
Topic: order.created   PartitionCount: 3  ReplicationFactor: 1  Configs: min.insync.replicas=1
  Partition: 0  Leader: 1  Replicas: 1  Isr: 1
  Partition: 1  Leader: 1  Replicas: 1  Isr: 1
  Partition: 2  Leader: 1  Replicas: 1  Isr: 1
Topic: notification    PartitionCount: 3  ReplicationFactor: 1
Topic: order.created.dlt / notification.dlt   PartitionCount: 1  ReplicationFactor: 1
Topic: __consumer_offsets   PartitionCount: 1  ReplicationFactor: 1  (cleanup.policy=compact)
```

**`groups-describe.txt`** (lag 0 ở mọi partition):

| Group | Topic | Partition | CURRENT-OFFSET = LOG-END-OFFSET | Thành viên giữ partition |
|---|---|---|---|---|
| `shop.notification-builder` | `order.created` | 0 | 1518 | backend-1 |
| | | 1 | 1439 | backend-2 |
| | | 2 | 1436 | backend-1 |
| `shop.notification-sender` | `notification` | 0 | 1518 | backend-1 |
| | | 1 | 1439 | backend-2 |
| | | 2 | 1436 | backend-1 |

Tổng 4393 message đã ghi vào mỗi topic. Phân bố theo key `orderId` khá đều: 34,5% / 32,8% / 32,7%.

**`quorum.txt`:** `LeaderId: 1`, `LeaderEpoch: 37`, `CurrentVoters` có đúng một voter, `CurrentObservers` rỗng, `MaxFollowerLag: 0`. Epoch tăng mỗi lần có bầu cử; với một voter, mỗi lần khởi động lại broker thường tăng epoch (suy luận, không dùng làm số đo).

**`broker1-configs.txt`** (các giá trị đặt tĩnh trong compose, so với mặc định của Kafka):

| Cấu hình | Giá trị đang dùng | Mặc định | Lý do |
|---|---|---|---|
| `auto.create.topics.enable` | `false` | `true` | Topic tạo có chủ đích bởi `ensureTopics` |
| `offsets.topic.replication.factor` | `1` | `3` | Chỉ có một broker |
| `offsets.topic.num.partitions` | `1` | `50` | Một broker, tải nhỏ |
| `transaction.state.log.replication.factor` / `min.isr` | `1` / `1` | `3` / `2` | Chỉ có một broker |
| `group.initial.rebalance.delay.ms` | `0` | `3000` | Group bắt đầu ngay, không chờ gom thành viên |
| `log.dirs` | `/var/lib/kafka/data` | `/tmp/kafka-logs` | Volume Docker của VM |

---

## 4. Vì sao chọn các thông số này (3 partition, RF=1, `acks=-1`)

- **3 partition cho hai topic chính:** là trần song song của consumer group (QĐ 4); đủ cho 2 instance hiện tại và 3 instance khi thử `scale3`. Hai topic `.dlt` chỉ cần 1 partition vì được xem thủ công. T1 cho thấy trên một broker, tăng từ 1 lên 3 partition tăng thông lượng khoảng 13% (3 lượt, khoảng không giao nhau), còn từ 3 lên 6 không phân biệt được với nhiễu. Nên 3 partition được chọn vì lý do song song hóa consumer, không phải để tăng tốc broker.
- **RF=1:** chỉ có một broker. Đây là hạn chế đã chấp nhận (12.10); hướng phát triển là cluster 3 broker với RF=3 và `min.insync.replicas=2`, cần kiểm RAM trước (VM `total` 3350 MB; T1 thấy RAM broker chạm 1009–1020 MiB trên giới hạn 1 GiB ở 4 lượt tải bão hòa; heap cố định 512M nên phần còn lại nhiều khả năng là page cache nhưng chưa tách, xem L6, mục 7).
- **`acks=-1` và `idempotent: true`:** chọn mức an toàn cao nhất mà client cho phép; với RF=1 chi phí gần như không đổi so với `acks=1`, nên không có lý do hạ xuống.

---

## 5. Câu hỏi hội đồng dự kiến

1. **Vì sao 3 partition mà không 1 hay 6?** Một partition thì chỉ một consumer mỗi group đọc được; 6 partition thì có 6 slot song song nhưng hệ thống chỉ có 2 đến 3 instance. 3 khớp với số instance tối đa dự kiến. T1: 1 → 3 partition tăng khoảng 13% thông lượng producer, 3 → 6 không có khác biệt phân biệt được.
2. **RF=1 thì `acks=all` có ý nghĩa gì?** Gần như không hơn `acks=1`: chỉ chờ leader. Giá trị của cấu hình này nằm ở khả năng nâng lên RF=3 mà không đổi code. T1 đo thấy `acks=1` và `acks=all` (đều không idempotent) cách nhau 3% ở trung vị, trong nhiễu.
3. **Broker chết thì mất gì, giữ gì?** Dữ liệu đã ghi nằm trên volume nên còn khi broker khởi động lại; trong lúc chết, producer không gửi được, ứng dụng vẫn tạo đơn (publish sau commit, không `await`) nhưng sự kiện của các đơn đó mất. (Phần này cần số liệu T4 và quyết định về outbox; chưa kiểm.)
4. **Vì sao không dùng ZooKeeper?** Kafka 4.x đã bỏ ZooKeeper; metadata nằm trong quorum Raft của chính broker (kiến thức chung).
5. **Hai instance backend đọc cùng topic có bị xử lý trùng không?** Không: cùng group thì mỗi partition chỉ một thành viên đọc (bằng chứng ở `groups-describe.txt`); xử lý lại sau sự cố (at-least-once) được chống bởi `processed_events` (L2).

---

## 6. Những gì chưa kiểm hoặc cần lưu ý

- Hành vi khi broker chết hoặc VM mất điện (mục "Ghi đĩa"): lý thuyết, chưa đo (T4).
- Mặc định "không nén" của client: cần đối chiếu tài liệu client trước khi đưa vào báo cáo.
- Giá trị `LeaderEpoch` và mối liên hệ với số lần khởi động lại: suy luận.
- Bằng chứng ở mục 3 chụp một lần (18/11/2026), lúc cả hai backend đang chạy; số offset sẽ khác ở lần chụp sau.
- Đây là mô tả cấu hình một broker; không áp dụng nguyên cho cluster.
