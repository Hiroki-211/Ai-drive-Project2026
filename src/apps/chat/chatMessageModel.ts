// 投稿の読み書き（doc/chat/03_design.md DES-CHAT-011・012）
// すべて固定の SQL で、値はパラメーター（$1 など）で渡す。
import { pool } from '../../../db'; // db.ts で作成した Neon への接続を利用する（db.ts は変更しない）
import { ChatMessage, DbChatMessageRow, NewChatMessage } from './types';

// M3 保存：同じ client_message_id が保存済みなら何もしない（0行が返る）
const SQL_INSERT = `
INSERT INTO chat_messages (room_id, client_message_id, user_name, comment)
VALUES ($1, $2, $3, $4)
ON CONFLICT (client_message_id) DO NOTHING
RETURNING id, user_name, comment, created_at;`;

// M1 最新N件：内側でルームの新しい順にN件を選び、外側で古い順に並べ替える
const SQL_LATEST = `
SELECT id, user_name, comment, created_at
FROM (
  SELECT id, user_name, comment, created_at
  FROM chat_messages
  WHERE room_id = $1
  ORDER BY id DESC
  LIMIT $2
) AS latest
ORDER BY id ASC;`;

// M2 同期：ルームで、指定した ID より後の投稿を古い順に最大N件
const SQL_AFTER = `
SELECT id, user_name, comment, created_at
FROM chat_messages
WHERE room_id = $1 AND id > $2
ORDER BY id ASC
LIMIT $3;`;

// M4 再送の確認：保存済みの投稿を読む
const SQL_FIND_BY_CLIENT_ID =
  'SELECT id, user_name, comment, created_at FROM chat_messages WHERE client_message_id = $1 AND room_id = $2;';

// DB の行（snake_case）を画面用の形（camelCase）に変換する
function toMessage(row: DbChatMessageRow): ChatMessage {
  return {
    id: row.id,
    userName: row.user_name,
    comment: row.comment,
    createdAt: row.created_at.toISOString(),
  };
}

// 保存できたら投稿を、同じ clientMessageId が保存済みなら null を返す
export async function insertMessage(roomId: string, input: NewChatMessage): Promise<ChatMessage | null> {
  const res = await pool.query<DbChatMessageRow>(SQL_INSERT, [
    roomId,
    input.clientMessageId,
    input.userName,
    input.comment,
  ]);
  return res.rows.length > 0 ? toMessage(res.rows[0]) : null;
}

// ルームの最新 limit 件を古い順に返す
export async function findLatest(roomId: string, limit: number): Promise<ChatMessage[]> {
  const res = await pool.query<DbChatMessageRow>(SQL_LATEST, [roomId, limit]);
  return res.rows.map(toMessage);
}

// ルームで afterId より後の投稿を、古い順に最大 limit 件返す
export async function findAfter(roomId: string, afterId: number, limit: number): Promise<ChatMessage[]> {
  const res = await pool.query<DbChatMessageRow>(SQL_AFTER, [roomId, afterId, limit]);
  return res.rows.map(toMessage);
}

// 保存済みの投稿を clientMessageId で探す（なければ null）
export async function findByClientId(roomId: string, clientMessageId: string): Promise<ChatMessage | null> {
  const res = await pool.query<DbChatMessageRow>(SQL_FIND_BY_CLIENT_ID, [clientMessageId, roomId]);
  return res.rows.length > 0 ? toMessage(res.rows[0]) : null;
}
