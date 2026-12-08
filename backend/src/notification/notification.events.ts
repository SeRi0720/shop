import { IsIn, IsInt, IsNotEmpty, IsString, Min } from 'class-validator';
import { parseEnvelope } from '../kafka/events';

// Hợp đồng của topic notification: nấc 1 gửi, nấc 2 đọc. Khuôn ngoài là EventEnvelope
// (../kafka/events.ts), phần data là NotificationData bên dưới.
export const NOTIFICATION = 'notification';
/** Loại thông báo. Hiện chỉ có một: báo admin có đơn mới. */
export const KIND_ADMIN_NEW_ORDER = 'ADMIN_NEW_ORDER';

export class NotificationData {
  @IsIn([KIND_ADMIN_NEW_ORDER]) kind!: typeof KIND_ADMIN_NEW_ORDER;
  /** eventId của sự kiện order.created gây ra thông báo này, để truy vết. */
  @IsString() @IsNotEmpty() causationId!: string;
  @IsInt() @Min(1) orderId!: number;
  @IsInt() @Min(0) totalAmount!: number;
  @IsIn(['COD', 'VNPAY']) paymentMethod!: 'COD' | 'VNPAY';
}

/** Có tính xác định (không sinh ngẫu nhiên): nấc 1 chạy lại thì nấc 2 vẫn nhận ra trùng. */
export const deriveAdminNewOrderEventId = (causationId: string): string =>
  `${causationId}:admin-new-order`;

/** Sai hợp đồng thì ném InvalidEventError: vào notification.dlt, không retry. */
export const parseNotification = (raw: string | null) =>
  parseEnvelope(raw, NOTIFICATION, NotificationData);
