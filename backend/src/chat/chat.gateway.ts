import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { ChatAuthService } from './chat-auth.service';
import { ChatError } from './chat-error';
import {
  CHAT_PATH,
  MAX_HTTP_BUFFER_SIZE,
  ROOM_ADMINS,
  customerRoom,
} from './chat.constants';
import { ChatService } from './chat.service';
import type { SendAck } from './chat.types';
import { MessageRateLimiter } from './message-rate-limiter';
import { parseSendPayload } from './parse-send-payload';

export interface SocketUser {
  id: number;
  role: 'USER' | 'ADMIN';
}

@WebSocketGateway({
  path: CHAT_PATH,
  transports: ['websocket'],
  maxHttpBufferSize: MAX_HTTP_BUFFER_SIZE,
})
export class ChatGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(ChatGateway.name);

  @WebSocketServer() server!: Server;

  constructor(
    private readonly auth: ChatAuthService,
    private readonly chat: ChatService,
    private readonly limiter: MessageRateLimiter,
  ) {}

  afterInit(server: Server) {
    // Chạy trước khi kết nối được chấp nhận.
    server.use((socket, next) => {
      void this.handshake(socket).then((err) => next(err));
    });
  }

  private async handshake(socket: Socket): Promise<Error | undefined> {
    const token: unknown = socket.handshake.auth?.token;
    try {
      const user = await this.auth.authenticate(token);
      if (!user) {
        this.logger.warn(`Từ chối kết nối ${socket.id} (UNAUTHORIZED)`);
        return new Error('UNAUTHORIZED');
      }
      socket.data.user = { id: user.id, role: user.role } satisfies SocketUser;
      socket.data.exp = user.exp;
      return undefined;
    } catch (error) {
      this.logger.error(`Lỗi khi xác thực kết nối: ${String(error)}`);
      // Khác UNAUTHORIZED để client không đi làm mới token vô ích.
      return new Error('SERVER_ERROR');
    }
  }

  // Admin vào chung phòng ROOM_ADMINS; đây cũng là phòng nhận thông báo đơn mới.
  async handleConnection(socket: Socket) {
    const { id, role } = socket.data.user as SocketUser;
    await socket.join(role === 'ADMIN' ? ROOM_ADMINS : customerRoom(id));
    this.logger.log(`Kết nối user=${id} role=${role} socket=${socket.id}`);
  }

  handleDisconnect(socket: Socket) {
    const user = socket.data.user as SocketUser | undefined;
    this.logger.log(`Ngắt kết nối user=${user?.id ?? '?'} socket=${socket.id}`);
  }

  @SubscribeMessage('ping')
  ping() {
    return { ok: true };
  }

  @SubscribeMessage('message:send')
  async handleSend(
    @ConnectedSocket() socket: Socket,
    @MessageBody() raw: unknown,
  ): Promise<SendAck> {
    const user = socket.data.user as SocketUser;
    try {
      const exp = socket.data.exp as unknown;
      if (typeof exp !== 'number' || Date.now() / 1000 >= exp) {
        throw new ChatError('TOKEN_EXPIRED');
      }
      if (!(await this.limiter.tryConsume(user.id)))
        throw new ChatError('RATE_LIMITED');
      if (!(await this.auth.isActive(user.id))) {
        throw new ChatError('ACCOUNT_DISABLED');
      }
      const payload = parseSendPayload(raw);
      const message = await this.chat.sendMessage({
        senderId: user.id,
        role: user.role,
        ...payload,
      });
      try {
        this.server
          .to(customerRoom(message.customerId))
          .to(ROOM_ADMINS)
          .emit('message:new', message);
      } catch (error) {
        this.logger.error(
          `Phát message:new lỗi (tin ${message.id} đã lưu): ${String(error)}`,
        );
      }
      return { ok: true, message };
    } catch (error) {
      return this.failure(error, user.id);
    }
  }

  /**
   * ĐIỂM CUỐI LUỒNG KAFKA phía backend: SocketChannel (../notification/socket.channel.ts) gọi
   * hàm này qua giao diện AdminEmitter. Phát tới mọi socket trong phòng admins; có
   * RedisIoAdapter thì tới cả admin đang nối vào instance khác. Không chờ trình duyệt xác nhận.
   * Ném lỗi khi server chưa khởi tạo để consumer retry thay vì coi như đã gửi.
   */
  emitToAdmins(event: string, payload: unknown): void {
    if (!this.server) throw new Error('Socket server chưa khởi tạo');
    this.server.to(ROOM_ADMINS).emit(event, payload);
  }

  private failure(error: unknown, userId: number): SendAck {
    if (error instanceof ChatError) {
      return { ok: false, code: error.code, message: error.message };
    }
    // Không lộ chi tiết cho client; log đầy đủ ở server
    this.logger.error(
      `message:send lỗi user=${userId}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
    );
    const internal = new ChatError('INTERNAL');
    return { ok: false, code: internal.code, message: internal.message };
  }
}
