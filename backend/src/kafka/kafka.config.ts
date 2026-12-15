/**
 * Cấu hình Kafka (đọc từ biến môi trường). Giá trị trống dùng mặc định; giá trị lạ của biến boolean được coi là true,
 * không ném lỗi: cấu hình Kafka không được làm backend không khởi động được.
 */
export interface KafkaConfig {
  /** KAFKA_ENABLED (mặc định true). false: không kết nối, publish() bỏ qua im lặng. */
  enabled: boolean;
  /** KAFKA_BROKERS, cách nhau bằng dấu phẩy (mặc định 127.0.0.1:9092). */
  brokers: string[];
  /** KAFKA_CLIENT_ID: tên instance phía broker, để phân biệt khi xem log và Kafka UI. */
  clientId: string;
  /** KAFKA_CONSUMERS_ENABLED (mặc định true). false: instance này chỉ publish. */
  consumersEnabled: boolean;
  /** KAFKA_RETRY_BASE_MS (mặc định 1000): thời gian chờ trước lần thử lại đầu tiên. */
  retryBaseMs: number;
}

type Env = Record<string, string | undefined>;

const bool = (v: string | undefined, fallback: boolean): boolean => {
  if (v === undefined || v.trim() === '') return fallback;
  return !['false', '0', 'no', 'off'].includes(v.trim().toLowerCase());
};

const positiveInt = (v: string | undefined, fallback: number): number => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

export function readKafkaConfig(env: Env): KafkaConfig {
  const brokers = (env.KAFKA_BROKERS ?? '127.0.0.1:9092')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    enabled: bool(env.KAFKA_ENABLED, true),
    brokers: brokers.length > 0 ? brokers : ['127.0.0.1:9092'],
    clientId: env.KAFKA_CLIENT_ID?.trim() || 'shop-backend',
    consumersEnabled: bool(env.KAFKA_CONSUMERS_ENABLED, true),
    retryBaseMs: positiveInt(env.KAFKA_RETRY_BASE_MS, 1000),
  };
}
