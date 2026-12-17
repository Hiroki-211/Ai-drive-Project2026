// チャットの処理の手順（doc/chat/03_design.md DES-CHAT-013・014・016・018）
// Socket.IO の API は使わない（socket を受け取らない）。ルームへの参加と配信は chatSocketHandlers.ts が行う。
import { HISTORY_LIMIT, INSTANCE_ID, ROOM_ID } from './chatConfig';
import { chatErrors } from './chatErrors';
import { findByClientId, findLatest, insertMessage } from './chatMessageModel';
import { AcquireResult, acquireSeat, extendSeat, isSeatValid, releaseSeat } from './chatSeatModel';
import { ChatMessage, NewChatMessage } from './types';

export interface SendResult {
  message: ChatMessage;
  duplicated: boolean; // true：同じ clientMessageId が保存済みだった（再送）。配信はしない
}

// 席の確保。満席なら { status: 'full' }（席・履歴・ルームのどれも与えない）
export async function acquire(socketId: string, resumeToken: string | null): Promise<AcquireResult> {
  return acquireSeat(ROOM_ID, socketId, INSTANCE_ID, resumeToken);
}

// 入室時の履歴：ルームの最新20件を古い順に返す
export async function loadHistory(): Promise<ChatMessage[]> {
  return findLatest(ROOM_ID, HISTORY_LIMIT);
}

// 投稿の保存。先に席が期限内かを DB で確かめる（期限切れなら SEAT_LOST）
// 保存済みの clientMessageId なら、その投稿を返す（2回保存しない）
export async function sendMessage(seatToken: string, input: NewChatMessage): Promise<SendResult> {
  if (!(await isSeatValid(seatToken, ROOM_ID))) throw chatErrors.seatLost();

  const saved = await insertMessage(ROOM_ID, input);
  if (saved) return { message: saved, duplicated: false };

  const existing = await findByClientId(ROOM_ID, input.clientMessageId);
  if (!existing) throw chatErrors.internal(); // 別のルームに同じ ID がある場合など（通常は起きない）
  return { message: existing, duplicated: true };
}

// 席の延長。期限切れ・存在しない席なら SEAT_LOST
export async function heartbeat(seatToken: string): Promise<void> {
  if (!(await extendSeat(seatToken, ROOM_ID))) throw chatErrors.seatLost();
}

// 席の解放（切断・入室の失敗のとき）
export async function leave(seatToken: string): Promise<void> {
  await releaseSeat(seatToken);
}
