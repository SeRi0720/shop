import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { setTimeout as delay } from 'node:timers/promises';
import type { EventBus } from './event-bus';
import { envelopeHeaders, type EventEnvelope } from './events';
import {
  createKafkaClient,
  toIncoming,
  type IncomingMessage,
  type KafkaClient,
  type KafkaConsumer,
  type KafkaProducer,
} from './kafka.client';
import { readKafkaConfig, type KafkaConfig } from './kafka.config';
import { TOPIC_SPECS } from './kafka.constants';
import { MessageProcessor } from './message-processor';

/** Mô tả một consumer do module nghiệp vụ đăng ký. */
export interface ConsumerDefinition {
  groupId: string;
  topic: string;
  /** Topic dead-letter của consumer này (quyết định 9). */
  dltTopic: string;
  /** Xử lý nghiệp vụ. Ném lỗi để được thử lại (InvalidEventError thì vào dead-letter luôn). */
  handle(message: IncomingMessage): Promise<void>;
}

const MAX_BACKOFF_MS = 30_000;

/**
 * Quản lý vòng đời kết nối Kafka của một instance backend.
 *
 * Khởi động:
 *   1. onModuleInit của module nghiệp vụ gọi registerConsumer() (mới chỉ ghi vào danh sách).
 *   2. onApplicationBootstrap chạy connectLoop() ở nền.
 *   3. connectOnce(): nối producer -> tạo topic -> chạy consumer.
 *
 * Chạy: publish() gửi sự kiện; mỗi message nhận về đi qua MessageProcessor.
 * Tắt: onApplicationShutdown ngắt consumer rồi producer.
 */
@Injectable()
export class KafkaService
  implements EventBus, OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(KafkaService.name);
  readonly cfg: KafkaConfig;

  private client?: KafkaClient;
  private producer?: KafkaProducer;
  // Cờ ghi nhớ bước đã xong, để connectLoop thử lại không làm lại từ đầu.
  private topicsReady = false;
  private producerReady = false;
  private stopping = false;
  // Đánh thức các lần sleep đang chờ khi ứng dụng tắt.
  private readonly abort = new AbortController();
  private readonly processor: MessageProcessor;

  // definitions: đã đăng ký; started: đã chạy; consumers: đối tượng cần ngắt khi tắt.
  private readonly definitions: ConsumerDefinition[] = [];
  private readonly started = new Set<ConsumerDefinition>();
  private readonly consumers: KafkaConsumer[] = [];

  constructor(config: ConfigService) {
    this.cfg = readKafkaConfig({
      KAFKA_ENABLED: config.get<string>('KAFKA_ENABLED'),
      KAFKA_BROKERS: config.get<string>('KAFKA_BROKERS'),
      KAFKA_CLIENT_ID: config.get<string>('KAFKA_CLIENT_ID'),
      KAFKA_CONSUMERS_ENABLED: config.get<string>('KAFKA_CONSUMERS_ENABLED'),
      KAFKA_RETRY_BASE_MS: config.get<string>('KAFKA_RETRY_BASE_MS'),
    });
    // Một processor dùng chung cho mọi consumer. Mặc định: 1 lần đầu + 3 lần thử lại
    // (chờ 1s, 2s, 4s). Phụ thuộc được truyền vào để test không cần Kafka thật.
    this.processor = new MessageProcessor({
      baseDelayMs: this.cfg.retryBaseMs,
      maxRetries: 3,
      dltFailureDelayMs: Math.max(this.cfg.retryBaseMs, 1_000),
      sleep: (ms) => this.sleepOrStop(ms),
      isStopping: () => this.stopping,
      publishDlt: (topic, key, value, headers) =>
        this.publishRaw(topic, key, value, headers),
      now: () => new Date(),
      logger: {
        warn: (m) => this.logger.warn(m),
        error: (m) => this.logger.error(m),
      },
    });
  }

  /**
   * Dùng cho /api/health. Đây là cờ nội bộ: bật sau khi nối xong, chỉ hạ khi ứng dụng tắt,
   * nên không phản ánh việc broker chết sau đó.
   */
  get isReady(): boolean {
    return this.producerReady;
  }

  /** Module nghiệp vụ gọi trong onModuleInit; mọi consumer được chạy sau khi ứng dụng khởi động xong. */
  registerConsumer(def: ConsumerDefinition): void {
    this.definitions.push(def);
  }

  onApplicationBootstrap(): void {
    if (!this.cfg.enabled) {
      this.logger.log('KAFKA_ENABLED=false: không mở kết nối Kafka');
      return;
    }
    // KHÔNG await: backend không được chờ hay sập vì Kafka (quyết định 13).
    void this.connectLoop();
  }

  /**
   * Gửi một sự kiện. value = JSON của envelope, header chép từ envelope.
   * KAFKA_ENABLED=false: bỏ qua im lặng. Chưa nối xong: ném lỗi, không xếp hàng chờ.
   */
  async publish<T>(
    topic: string,
    envelope: EventEnvelope<T>,
    key: string,
  ): Promise<void> {
    if (!this.cfg.enabled) return;
    if (!this.producerReady || !this.producer) {
      throw new Error('Kafka producer chưa sẵn sàng');
    }
    await this.producer.send({
      topic,
      messages: [
        {
          key,
          value: JSON.stringify(envelope),
          headers: envelopeHeaders(envelope),
        },
      ],
    });
  }

  /** Gửi nguyên văn (dead-letter): giữ khóa, giá trị và header gốc, không bọc envelope mới. */
  async publishRaw(
    topic: string,
    key: string | null,
    value: string | null,
    headers: Record<string, string>,
  ): Promise<void> {
    if (!this.cfg.enabled) return;
    if (!this.producerReady || !this.producer) {
      throw new Error('Kafka producer chưa sẵn sàng');
    }
    await this.producer.send({ topic, messages: [{ key, value, headers }] });
  }

  // ---- kết nối ở nền ----

  /**
   * Thử connectOnce() đến khi thành công, chờ 2s, 4s, 8s... tối đa 30s.
   * Thành công thì thoát vòng; việc nối lại về sau do thư viện lo.
   */
  private async connectLoop(): Promise<void> {
    let backoff = 2_000;
    while (!this.stopping) {
      try {
        await this.connectOnce();
        return;
      } catch (error) {
        this.logger.warn(
          `Kafka chưa sẵn sàng (${errMsg(error)}); thử lại sau ${backoff / 1000}s`,
        );
        await this.sleepOrStop(backoff);
        backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
      }
    }
  }

  /** Mỗi bước idempotent: lần thử lại chỉ làm phần còn thiếu. */
  private async connectOnce(): Promise<void> {
    // Bước 1: tạo client (một lần) và nối producer.
    const client = (this.client ??= createKafkaClient(this.cfg, {
      warn: (m) => this.logger.warn(m),
      error: (m) => this.logger.error(m),
    }));

    if (!this.producer) {
      const producer = client.producer();
      try {
        await producer.connect();
      } catch (error) {
        await producer.disconnect().catch(() => undefined);
        throw error;
      }
      this.producer = producer;
    }

    // Bước 2: tạo topic. Phải xong trước khi publish hay subscribe.
    if (!this.topicsReady) {
      await this.ensureTopics(client);
      this.topicsReady = true;
    }
    if (!this.producerReady) {
      this.producerReady = true;
      this.logger.log('Kafka producer sẵn sàng');
    }

    // Bước 3: chạy consumer, sau cùng. Publish đã dùng được dù bước này còn lỗi.
    if (this.cfg.consumersEnabled) {
      await this.startPendingConsumers(client);
    } else if (this.definitions.length > 0) {
      this.logger.warn(
        'KAFKA_CONSUMERS_ENABLED=false: chỉ publish, không tiêu thụ',
      );
    }
  }

  private async ensureTopics(client: KafkaClient): Promise<void> {
    const admin = client.admin();
    await admin.connect();
    try {
      // createTopics bỏ qua topic đã tồn tại nên chạy lại không lỗi.
      await admin.createTopics({ topics: TOPIC_SPECS.map((t) => ({ ...t })) });
      this.logger.log(`Đã bảo đảm ${TOPIC_SPECS.length} topic`);
    } finally {
      await admin.disconnect().catch(() => undefined);
    }
  }

  /**
   * Mỗi định nghĩa có một đối tượng consumer riêng, thuộc group riêng. Chạy nhiều instance thì
   * Kafka chia partition giữa các consumer cùng group và chia lại (rebalance) khi một bên rời đi.
   */
  private async startPendingConsumers(client: KafkaClient): Promise<void> {
    for (const def of this.definitions) {
      if (this.started.has(def)) continue;
      const consumer = client.consumer(def.groupId);
      try {
        await consumer.connect();
        await consumer.subscribe({ topics: [def.topic] });
        await consumer.run({
          eachMessage: async ({ topic, partition, message }) => {
            // Resolve = xong hoặc đã vào dead-letter (thư viện lưu offset); ném lỗi = không commit, và thư viện giao lại message này
            await this.processor.process(
              def,
              toIncoming(topic, partition, message),
            );
          },
        });
      } catch (error) {
        await consumer.disconnect().catch(() => undefined);
        throw error;
      }
      this.consumers.push(consumer);
      this.started.add(def);
      this.logger.log(`Consumer ${def.groupId} đang nghe ${def.topic}`);
    }
  }

  // ---- tắt an toàn (cần app.enableShutdownHooks()) ----

  // Thứ tự: đặt cờ dừng và đánh thức sleep, ngắt consumer, rồi ngắt producer.
  // producerReady = false ngay từ đầu: handler nấc 1 đang dở mà cần publish sẽ lỗi, MessageProcessor
  // thấy đang tắt thì ném ra để message không bị coi là xong và được giao lại sau.
  async onApplicationShutdown(signal?: string): Promise<void> {
    this.stopping = true;
    this.producerReady = false;
    this.abort.abort();
    for (const consumer of this.consumers) {
      try {
        await consumer.disconnect();
        this.logger.log(`Đã ngắt consumer (${signal ?? 'shutdown'})`);
      } catch (error) {
        this.logger.warn(`Ngắt consumer lỗi: ${errMsg(error)}`);
      }
    }
    if (this.producer) {
      try {
        await this.producer.disconnect();
        this.logger.log('Đã ngắt producer');
      } catch (error) {
        this.logger.warn(`Ngắt producer lỗi: ${errMsg(error)}`);
      }
    }
  }

  /** Ngủ nhưng thức ngay khi ứng dụng tắt (không giữ tiến trình lại). */
  private async sleepOrStop(ms: number): Promise<void> {
    try {
      await delay(ms, undefined, { signal: this.abort.signal });
    } catch {
      /* bị hủy khi tắt: bỏ qua */
    }
  }
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
