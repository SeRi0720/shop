import { KafkaJS } from '@confluentinc/kafka-javascript';
import type { KafkaConfig } from './kafka.config';

// Lớp bọc mỏng quanh @confluentinc/kafka-javascript (API kiểu KafkaJS, lõi librdkafka).
// Đây là file duy nhất import thư viện, nên đổi thư viện chỉ ảnh hưởng chủ yếu ở đây.
export type KafkaProducer = KafkaJS.Producer;
export type KafkaConsumer = KafkaJS.Consumer;
export type KafkaAdmin = KafkaJS.Admin;

export interface LogSink {
  warn(message: string): void;
  error(message: string): void;
}

export interface KafkaClient {
  producer(): KafkaProducer;
  consumer(groupId: string): KafkaConsumer;
  admin(): KafkaAdmin;
}

const fmt = (message: string, extra?: object) =>
  extra ? `${message} ${JSON.stringify(extra)}` : message;

// Khi broker chết, thư viện log lặp liên tục: mỗi loại thông báo chỉ ghi 1 lần/30 giây.
// "Cùng loại" = giống nhau sau khi thay mọi chữ số bằng '#'.
const THROTTLE_MS = 30_000;
const lastLogged = new Map<string, number>();
function shouldLog(message: string): boolean {
  const key = message.replace(/\d+/g, '#').slice(0, 200);
  const now = Date.now();
  const last = lastLogged.get(key);
  if (last !== undefined && now - last < THROTTLE_MS) return false;
  if (lastLogged.size > 200) lastLogged.clear();
  lastLogged.set(key, now);
  return true;
}

/** Chuyển log của thư viện sang logger của ứng dụng; bỏ info/debug (nên không thấy log rebalance). */
function makeLogger(sink: LogSink): KafkaJS.Logger {
  const logger: KafkaJS.Logger = {
    info: () => undefined,
    debug: () => undefined,
    warn: (message, extra) => {
      const text = fmt(message, extra);
      if (shouldLog(text)) sink.warn(text);
    },
    error: (message, extra) => {
      const text = fmt(message, extra);
      if (shouldLog(text)) sink.error(text);
    },
    namespace: () => logger,
    setLogLevel: () => undefined,
  };
  return logger;
}

export function createKafkaClient(
  cfg: KafkaConfig,
  sink: LogSink,
): KafkaClient {
  const kafka = new KafkaJS.Kafka({
    kafkaJS: {
      clientId: cfg.clientId,
      brokers: cfg.brokers,
      logLevel: KafkaJS.logLevel.WARN,
      logger: makeLogger(sink),
    },
  });
  return {
    // idempotent: producer gửi lại do lỗi mạng thì broker không ghi trùng.
    // acks=-1 (all): chờ mọi bản sao đang đồng bộ xác nhận (hiện một broker nên chỉ có một).
    // Broker đã tắt auto-create topic nên cũng tắt phía producer.
    producer: () =>
      kafka.producer({
        kafkaJS: { idempotent: true, acks: -1, allowAutoTopicCreation: false },
      }),
    // groupId: các instance cùng group chia nhau partition; khác group thì mỗi group nhận đủ.
    // fromBeginning: group mới (chưa có offset) đọc từ đầu; chống trùng giúp phát lại an toàn.
    // autoCommit: thư viện tự commit offset định kỳ, nên sau sự cố có thể giao lại vài message.
    consumer: (groupId) =>
      kafka.consumer({
        kafkaJS: { groupId, fromBeginning: true, autoCommit: true },
      }),
    admin: () => kafka.admin(),
  };
}

/** Message đã đổi sang kiểu chuỗi, để phần xử lý không phụ thuộc kiểu của thư viện. */
export interface IncomingMessage {
  topic: string;
  partition: number;
  offset: string;
  key: string | null;
  value: string | null;
  headers: Record<string, string>;
}

export function toIncoming(
  topic: string,
  partition: number,
  message: KafkaJS.Message & { offset: string },
): IncomingMessage {
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(message.headers ?? {})) {
    if (v === undefined) continue;
    headers[k] = Array.isArray(v) ? v.map(String).join(',') : String(v);
  }
  return {
    topic,
    partition,
    offset: message.offset,
    key: message.key == null ? null : String(message.key),
    value: message.value == null ? null : String(message.value),
    headers,
  };
}
