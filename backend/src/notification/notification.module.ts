/** Nối KafkaModule, ChatModule, danh sách kênh */
import { Module } from '@nestjs/common';
import { ChatGateway } from '../chat/chat.gateway';
import { ChatModule } from '../chat/chat.module';
import { KafkaModule } from '../kafka/kafka.module';
import { LogChannel } from './log.channel';
import { ADMIN_EMITTER, NOTIFICATION_CHANNELS } from './notification-channel';
import { NotificationService } from './notification.service';
import { SocketChannel } from './socket.channel';

/**
 * NotificationModule: biến sự kiện đơn hàng thành thông báo cho admin.
 *
 *   topic order.created
 *     -> nấc 1: NotificationService.buildFromOrderCreated()   (group shop.notification-builder)
 *   topic notification
 *     -> nấc 2: NotificationService.sendNotification()        (group shop.notification-sender)
 *          -> SocketChannel -> ChatGateway.emitToAdmins() -> trình duyệt admin
 *          -> LogChannel    -> một dòng log
 *
 * Tách hai nấc để "nội dung thông báo là gì" và "gửi đi đâu" lỗi, retry độc lập với nhau.
 *
 * CẤU TRÚC THƯ MỤC
 *   notification.service.ts  đăng ký và xử lý hai consumer
 *   notification.events.ts   hợp đồng dữ liệu của topic notification
 *   notification-channel.ts  giao diện kênh gửi và các token tiêm phụ thuộc
 *   socket.channel.ts        gửi qua Socket.IO
 *   log.channel.ts           ghi log
 *
 * Phần retry, dead-letter, chống trùng nằm ở ../kafka. Module này không bị OrderModule gọi
 * trực tiếp: hai bên chỉ liên hệ qua topic.
 */
@Module({
  imports: [KafkaModule, ChatModule],
  providers: [
    NotificationService,
    LogChannel,
    SocketChannel,
    // Dùng lại gateway của chat (cùng một đối tượng) để phát socket, không mở server mới.
    { provide: ADMIN_EMITTER, useExisting: ChatGateway },
    {
      // Danh sách kênh; THỨ TỰ trong mảng là thứ tự gửi. Thêm kênh mới: viết class cài
      // NotificationChannel, khai báo ở providers rồi thêm vào mảng này.
      provide: NOTIFICATION_CHANNELS,
      useFactory: (socket: SocketChannel, log: LogChannel) => [socket, log],
      inject: [SocketChannel, LogChannel],
    },
  ],
})
export class NotificationModule {}
