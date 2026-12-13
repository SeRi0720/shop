import type { EventEnvelope } from './events';

/**
 * Giao diện publish mà module nghiệp vụ dùng. Module nghiệp vụ phụ thuộc vào đây, không phụ thuộc thư viện Kafka.
 * KafkaService là bản cài đặt thật (xem kafka.module.ts).
 *
 * key quyết định partition: cùng key thì cùng partition, giữ thứ tự.
 * Promise reject khi không gửi được; bên gọi tự chọn: OrderService không await, chỉ ghi log;
 * NotificationService await để lỗi kích hoạt retry.
 */
export interface EventBus {
  publish<T>(
    topic: string,
    envelope: EventEnvelope<T>,
    key: string,
  ): Promise<void>;
}

/** Token tiêm phụ thuộc: interface TypeScript không tồn tại lúc chạy nên cần Symbol. */
export const EVENT_BUS = Symbol('EVENT_BUS');
