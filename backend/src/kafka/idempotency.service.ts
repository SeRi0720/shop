import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type OnceResult = 'processed' | 'duplicate';

@Injectable()
export class IdempotencyService {
  private readonly logger = new Logger(IdempotencyService.name);

  constructor(private readonly prisma: PrismaService) {}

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
      await effect();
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
