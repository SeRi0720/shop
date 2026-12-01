import type { EventEnvelope } from './events';

export interface EventBus {
  publish<T>(
    topic: string,
    envelope: EventEnvelope<T>,
    key: string,
  ): Promise<void>;
}

export const EVENT_BUS = Symbol('EVENT_BUS');
