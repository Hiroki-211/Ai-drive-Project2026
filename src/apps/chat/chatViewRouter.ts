// チャット画面の Router（index.ts で /chat にマウントされる。doc/chat/03_design.md DES-CHAT-002・025）
import { NextFunction, Request, Response, Router } from 'express';
import { showChat } from './chatController';
import { logChat } from './chatLogger';

const chatViewRouter = Router();

chatViewRouter.get('/', showChat);

// Router の中のエラーハンドラ（index.ts に全体のエラーハンドラは追加しない。要件 Q-09）
// 利用者には固定の文言だけを返し、ログにはエラーの名前だけを出す。
chatViewRouter.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  logChat({
    event: 'chat_view',
    outcome: 'error',
    errorName: error instanceof Error ? error.name : 'unknown',
  });
  res.status(500).type('text/plain').send('チャット画面を表示できませんでした');
});

export default chatViewRouter;
