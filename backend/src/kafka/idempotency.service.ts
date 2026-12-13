import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type OnceResult = 'processed' | 'duplicate';

/**
 * Chống xử lý trùng bằng ràng buộc duy nhất (consumer, event_id) của bảng processed_events.
 * Khóa có cả consumer vì hai group cùng xử lý một eventId vẫn là hai việc khác nhau.
 */
@Injectable()
export class IdempotencyService {
  private readonly logger = new Logger(IdempotencyService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Ghi dấu TRƯỚC, chạy effect SAU:
   *   1. INSERT dấu (bỏ qua nếu đã có). Không chèn được -> 'duplicate', không chạy effect.
   *      Hai instance cùng chạy thì chỉ một bên chèn được.
   *   2. Chạy effect. Lỗi thì gỡ dấu rồi ném lại, để lần retry chạy lại được.
   *
   * Giới hạn đã chấp nhận: process chết giữa bước 1 và 2 thì dấu còn mà effect chưa chạy,
   * message giao lại bị coi là trùng, nên mất hiệu ứng. Chấp nhận với thông báo;
   * KHÔNG dùng mẫu này cho thanh toán.
   */
  async runOnce(
    consumer: string,
    eventId: string,
    effect: () => Promise<void>,
  ): Promise<OnceResult> {
    const { count } = await this.prisma.processedEvent.createMany({
      data: [{ consumer, eventId }],
      skipDuplicates: true,
    });
    if (count === 0) {
      this.logger.log(`Bỏ qua trùng: consumer=${consumer} eventId=${eventId}`);
      return 'duplicate';
    }

    try {
      await effect(); // effect: Nấc 1: gửi thông báo sang topic notification; Nấc 2: gửi thông báo qua Socket và Log.
      return 'processed';
    } catch (error) {
      await this.prisma.processedEvent
        .deleteMany({ where: { consumer, eventId } })
        .catch((e: unknown) =>
          this.logger.error(
            `Không gỡ được dấu ${consumer}/${eventId}: ${e instanceof Error ? e.message : String(e)}; sự kiện này có thể bị mất`,
          ),
        );
      throw error;
    }
  }
}
