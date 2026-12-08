import type { EventEnvelope } from '../kafka/events';
import type { NotificationData } from './notification.events';

/** Một đích gửi thông báo. NotificationService chỉ biết giao diện này, không biết kênh cụ thể. */
export interface NotificationChannel {
  readonly name: string;
  /** Ném lỗi nếu gửi thất bại: nấc 2 sẽ retry rồi dead-letter. */
  send(event: EventEnvelope<NotificationData>): Promise<void>;
}

/** Token tiêm mảng các kênh. */
export const NOTIFICATION_CHANNELS = Symbol('NOTIFICATION_CHANNELS');

/** Phần duy nhất của ChatGateway mà SocketChannel cần, để không phụ thuộc cả gateway. */
export interface AdminEmitter {
  emitToAdmins(event: string, payload: unknown): void;
}
export const ADMIN_EMITTER = Symbol('ADMIN_EMITTER');
