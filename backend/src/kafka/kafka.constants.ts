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

export const TOPIC_SPECS: readonly TopicSpec[] = [
  { topic: TOPICS.ORDER_CREATED, numPartitions: 3, replicationFactor: 1 },
  { topic: TOPICS.NOTIFICATION, numPartitions: 3, replicationFactor: 1 },
  { topic: TOPICS.ORDER_CREATED_DLT, numPartitions: 1, replicationFactor: 1 },
  { topic: TOPICS.NOTIFICATION_DLT, numPartitions: 1, replicationFactor: 1 },
];
