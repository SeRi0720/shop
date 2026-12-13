/**
 * Tên topic và cấu hình topic. Mỗi topic chính có một topic dead-letter (.dlt) chứa message xử lý không được;
 * không có consumer cho .dlt, xem và phát lại thủ công.
 */
export const TOPICS = {
  ORDER_CREATED: 'order.created',
  NOTIFICATION: 'notification',
  ORDER_CREATED_DLT: 'order.created.dlt',
  NOTIFICATION_DLT: 'notification.dlt',
} as const;

export interface TopicSpec {
  topic: string;
  numPartitions: number;
  replicationFactor: number;
}

/**
 * Danh sách topic KafkaService tạo khi khởi động (broker tắt auto-create).
 * - 3 partition: trong một consumer group, mỗi partition chỉ do một consumer đọc, nên đây là
 *   mức song song tối đa. Message cùng key (orderId) vào cùng partition nên giữ được thứ tự.
 * - replicationFactor 1: chỉ có một broker, chưa chịu được lỗi broker.
 * - .dlt 1 partition: lượng rất ít, chỉ để tra cứu.
 */
export const TOPIC_SPECS: readonly TopicSpec[] = [
  { topic: TOPICS.ORDER_CREATED, numPartitions: 3, replicationFactor: 1 },
  { topic: TOPICS.NOTIFICATION, numPartitions: 3, replicationFactor: 1 },
  { topic: TOPICS.ORDER_CREATED_DLT, numPartitions: 1, replicationFactor: 1 },
  { topic: TOPICS.NOTIFICATION_DLT, numPartitions: 1, replicationFactor: 1 },
];
