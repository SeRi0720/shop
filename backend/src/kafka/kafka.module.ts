/** Đóng gói các thành phần thành module NestJS */
import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { EVENT_BUS } from './event-bus';
import { IdempotencyService } from './idempotency.service';
import { ProcessedEventsCleaner } from './processed-events-cleaner';
import { KafkaService } from './kafka.service';

/**
 * KafkaModule: hạ tầng dùng chung, không phải module nghiệp vụ. Sở hữu bảng processed_events.
 *
 * LUỒNG TỔNG THỂ (đặt đơn -> thông báo cho admin)
 *
 *   OrderService (sau khi transaction đã commit, không await)
 *     | publish, key = orderId
 *     v
 *   topic order.created (3 partition)
 *     | group shop.notification-builder     <- nấc 1, ở NotificationService
 *     v
 *   topic notification (3 partition)
 *     | group shop.notification-sender      <- nấc 2, ở NotificationService
 *     v
 *   kênh Socket.IO (tới admin), rồi kênh log
 *
 *   Mỗi consumer: MessageProcessor (retry, dead-letter) -> handle() của module nghiệp vụ,
 *   trong handle() dùng IdempotencyService (chống trùng). Hết đường cứu thì vào <topic>.dlt.
 *
 * CẤU TRÚC THƯ MỤC
 *   kafka.config.ts              đọc biến môi trường KAFKA_*
 *   kafka.constants.ts           tên topic, số partition
 *   events.ts                    khuôn sự kiện (envelope) và kiểm tra dữ liệu
 *   event-bus.ts                 giao diện publish mà module nghiệp vụ phụ thuộc vào
 *   kafka.client.ts              chỗ duy nhất gọi thư viện @confluentinc/kafka-javascript
 *   kafka.service.ts             vòng đời: kết nối, tạo topic, producer, consumer, tắt
 *   message-processor.ts         retry và dead-letter cho từng message
 *   idempotency.service.ts       mỗi consumer chỉ tạo hiệu ứng một lần cho mỗi eventId
 *   processed-events-cleaner.ts  dọn bản ghi chống trùng cũ
 *
 * BẢO ĐẢM GIAO HÀNG
 *   Postgres -> Kafka: at-most-once. Publish lỗi, hoặc process chết giữa commit và gửi, thì
 *   mất sự kiện; đơn hàng không bị ảnh hưởng (không dùng transactional outbox).
 *   Kafka -> consumer: at-least-once (offset commit định kỳ, có thể giao lại), kết hợp
 *   processed_events để không lặp hiệu ứng. Giới hạn: xem idempotency.service.ts.
 */
@Module({
  imports: [PrismaModule],
  providers: [
    KafkaService,
    IdempotencyService,
    ProcessedEventsCleaner,
    // Bên publish tiêm EVENT_BUS (giao diện) thay vì KafkaService, nên test thay được bằng bản giả.
    // useExisting: vẫn là CÙNG một đối tượng KafkaService, không mở thêm producer.
    { provide: EVENT_BUS, useExisting: KafkaService },
  ],
  exports: [KafkaService, IdempotencyService, EVENT_BUS],
})
export class KafkaModule {}
