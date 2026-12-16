// ローカルでの起動（doc/chat/03_design.md DES-CHAT-003）
// 待ち受け（listen）はこのファイルだけで行う。index.ts は server を作って export するだけ。
// Vercel は index.ts の export default server を使うので、このファイルは使わない。
import server from './index';
import { INSTANCE_ID } from './src/apps/chat/chatConfig';

const port: number = Number(process.env.PORT ?? 3000); // ローカルで使用するポート番号（秘密ではない）

server.listen(port, (): void => {
  console.log(`Server started: http://localhost:${port} (instance ${INSTANCE_ID})`);
});
