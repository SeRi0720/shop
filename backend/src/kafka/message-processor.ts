/** Chính sách retry và dead-letter cho từng message */
import { InvalidEventError } from './events';
import type { IncomingMessage } from './kafka.client';

export interface ProcessorLogger {
  warn(message: string): void;
  error(message: string): void;
}

/** Những gì MessageProcessor cần từ bên ngoài; test truyền bản giả (sleep, đồng hồ, publish). */
export interface ProcessorDeps {
  /** Chờ đầu tiên; gấp đôi mỗi lần (1s, 2s, 4s với mặc định). */
  baseDelayMs: number;
  /** Số lần thử lại SAU lần đầu. */
  maxRetries: number;
  /** Chờ trước khi ném lỗi khi gửi dead-letter thất bại, để vòng giao lại không quay vòng tốc độ cao. */
  dltFailureDelayMs: number;
  sleep: (ms: number) => Promise<void>;
  isStopping: () => boolean;
  publishDlt: (
    topic: string,
    key: string | null,
    value: string | null,
    headers: Record<string, string>,
  ) => Promise<void>;
  now: () => Date;
  logger: ProcessorLogger;
}

/** Phần của ConsumerDefinition mà processor dùng đến. */
export interface Processable {
  groupId: string;
  dltTopic: string;
  handle(message: IncomingMessage): Promise<void>;
}

const MAX_ERROR_HEADER = 500;

/**
 * Chính sách xử lý lỗi cho MỘT message:
 *
 *   handle() thành công                  -> trả về (offset được tính là đã xử lý)
 *   InvalidEventError                    -> dead-letter ngay
 *   lỗi khác, còn lượt                   -> chờ gấp đôi rồi gọi lại handle()
 *   lỗi khác, hết lượt                   -> dead-letter, trả về
 *   ứng dụng tắt trong lúc chờ           -> ném lỗi, message được giao lại
 *   gửi dead-letter cũng lỗi             -> ném lỗi, message được giao lại
 *
 * Retry diễn ra ngay trong tiến trình. Consumer xử lý tuần tự (partitionsConsumedConcurrently = 1)
 * nên trong lúc chờ, MỌI partition consumer này đang giữ đều đứng lại (group khác không ảnh hưởng);
 * đổi lại giữ được thứ tự.
 */
export class MessageProcessor {
  constructor(private readonly deps: ProcessorDeps) {}

  async process(def: Processable, message: IncomingMessage): Promise<void> {
    const { maxRetries, baseDelayMs, logger } = this.deps;
    let attempts = 0;

    for (;;) {
      attempts++;
      try {
        await def.handle(message);
        return;
      } catch (error) {
        const retryable = !(error instanceof InvalidEventError);
        if (!retryable || attempts > maxRetries) {
          await this.deadLetter(def, message, error, attempts);
          return;
        }
        const delay = baseDelayMs * 2 ** (attempts - 1);
        logger.warn(
          `${def.groupId} lỗi ở ${where(message)} (lần ${attempts}/${maxRetries + 1}): ${errMsg(error)}; thử lại sau ${delay}ms`,
        );
        await this.deps.sleep(delay);
        if (this.deps.isStopping()) {
          throw new Error(
            'Ứng dụng đang tắt: hoãn xử lý, message sẽ được giao lại',
          );
        }
      }
    }
  }

  /**
   * Gửi nguyên key và value sang topic .dlt, thêm header x-* ghi nguồn gốc và lỗi.
   * Chỉ coi là xong khi gửi được: nếu không thì ném lỗi để không mất message.
   */
  private async deadLetter(
    def: Processable,
    message: IncomingMessage,
    error: unknown,
    attempts: number,
  ): Promise<void> {
    const headers: Record<string, string> = {
      ...message.headers,
      'x-original-topic': message.topic,
      'x-original-partition': String(message.partition),
      'x-original-offset': message.offset,
      'x-error': errMsg(error).slice(0, MAX_ERROR_HEADER),
      'x-attempts': String(attempts),
      'x-failed-at': this.deps.now().toISOString(),
    };
    try {
      await this.deps.publishDlt(
        def.dltTopic,
        message.key,
        message.value,
        headers,
      );
    } catch (dltError) {
      this.deps.logger.error(
        `${def.groupId}: gửi ${def.dltTopic} cũng lỗi cho ${where(message)} (${errMsg(dltError)}); không commit, message sẽ được giao lại`,
      );
      await this.deps.sleep(this.deps.dltFailureDelayMs);
      throw dltError;
    }
    this.deps.logger.error(
      `${def.groupId}: chuyển ${def.dltTopic} cho ${where(message)} sau ${attempts} lần thử: ${errMsg(error)}`,
    );
  }
}

const where = (m: IncomingMessage) => `${m.topic}[${m.partition}]@${m.offset}`;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
