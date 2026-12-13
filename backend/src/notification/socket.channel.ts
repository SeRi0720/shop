import { Inject, Injectable } from '@nestjs/common';
import type { EventEnvelope } from '../kafka/events';
import {
  ADMIN_EMITTER,
  type AdminEmitter,
  type NotificationChannel,
} from './notification-channel';
import type { NotificationData } from './notification.events';

// Phải khớp NEW_ORDER_EVENT ở frontend (features/notification/admin-new-order.ts).
export const SOCKET_EVENT = 'notification:new';

/** Kênh 1 (socket): Socket.IO tới phòng admins. Giao diện admin lắng nghe SOCKET_EVENT. */
@Injectable()
export class SocketChannel implements NotificationChannel {
  readonly name = 'socket';

  constructor(@Inject(ADMIN_EMITTER) private readonly admins: AdminEmitter) {}

  /**
   * Phát tới phòng admins. Nhiều instance: RedisIoAdapter chuyển lệnh phát qua Redis, nên admin
   * nối vào instance khác với instance đang consume vẫn nhận được.
   *
   * "Thành công" chỉ có nghĩa là đã phát đi: không chờ trình duyệt xác nhận. Admin không
   * online lúc đó sẽ không nhận lại thông báo này. Server socket chưa khởi tạo thì ném lỗi
   * (từ emitToAdmins) và được retry.
   */
  send(event: EventEnvelope<NotificationData>): Promise<void> {
    this.admins.emitToAdmins(SOCKET_EVENT, {
      eventId: event.eventId,
      kind: event.data.kind,
      orderId: event.data.orderId,
      totalAmount: event.data.totalAmount,
      paymentMethod: event.data.paymentMethod,
      occurredAt: event.occurredAt,
    });
    return Promise.resolve();
  }
}
