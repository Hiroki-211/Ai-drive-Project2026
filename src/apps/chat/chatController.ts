// チャット画面の HTTP 処理（doc/chat/03_design.md DES-CHAT-004・006）
// EJS に渡すのは設定の定数だけ。投稿・参加者・インスタンスIDは渡さない（満席の人が HTML から読めないように）。
import { Request, Response } from 'express';
import {
  CAPACITY,
  COMMENT_MAX_LENGTH,
  HEARTBEAT_INTERVAL_MS,
  SOCKET_PATH,
  SYNC_INTERVAL_MS,
  USER_NAME_MAX_LENGTH,
} from './chatConfig';

// GET /chat: チャット画面を表示する
export function showChat(_req: Request, res: Response): void {
  res.render('chat/index', {
    userNameMaxLength: USER_NAME_MAX_LENGTH,
    commentMaxLength: COMMENT_MAX_LENGTH,
    capacity: CAPACITY,
    socketPath: SOCKET_PATH,
    syncIntervalMs: SYNC_INTERVAL_MS,
    heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
  });
}
