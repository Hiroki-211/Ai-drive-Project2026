// Socket.IO のイベント処理（doc/chat/03_design.md DES-CHAT-007・008・026）
// この段階（TASK-CHAT-A3）では、接続と切断のログだけを出す。
import { Server, Socket } from 'socket.io';
import { logChat } from './chatLogger';

export function registerChatSocket(io: Server): void {
  // 接続の失敗（long-polling の要求など）
  io.engine.on('connection_error', (err: { code?: unknown }) => {
    logChat({ event: 'chat_connection_error', outcome: 'error', code: String(err.code ?? '') });
  });

  // 接続ごとの登録は、その socket にだけ行う（接続より長く残るものには登録しない。DES-CHAT-017）
  io.on('connection', (socket: Socket) => {
    logChat({ event: 'chat_connect', outcome: 'success' });

    socket.on('disconnect', (reason: string) => {
      logChat({ event: 'chat_disconnect', disconnectReason: reason });
    });
  });
}
