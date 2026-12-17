// チャットの処理の手順（doc/chat/03_design.md DES-CHAT-013・014）
// Socket.IO の API は使わない（socket を受け取らない）。配信は chatSocketHandlers.ts が行う。
// この段階（TASK-CHAT-C2）では席を使わない。席の確認は TASK-CHAT-D2 で足す。
import { HISTORY_LIMIT, ROOM_ID } from './chatConfig';
import { chatErrors } from './chatErrors';
import { findByClientId, findLatest, insertMessage } from './chatMessageModel';
import { ChatMessage, NewChatMessage } from './types';

export interface SendResult {
  message: ChatMessage;
  duplicated: boolean; // true：同じ clientMessageId が保存済みだった（再送）。配信はしない
}

// 入室時の履歴：ルームの最新20件を古い順に返す
export async function loadHistory(): Promise<ChatMessage[]> {
  return findLatest(ROOM_ID, HISTORY_LIMIT);
}

// 投稿の保存。保存済みの clientMessageId なら、その投稿を返す（2回保存しない）
export async function sendMessage(input: NewChatMessage): Promise<SendResult> {
  const saved = await insertMessage(ROOM_ID, input);
  if (saved) return { message: saved, duplicated: false };

  const existing = await findByClientId(ROOM_ID, input.clientMessageId);
  if (!existing) throw chatErrors.internal(); // 別のルームに同じ ID がある場合など（通常は起きない）
  return { message: existing, duplicated: true };
}
