// チャットの処理の手順（doc/chat/03_design.md DES-CHAT-013・014・016・018）
// Socket.IO の API は使わない（socket を受け取らない）。ルームへの参加と配信は chatSocketHandlers.ts が行う。
import { HISTORY_LIMIT, INSTANCE_ID, ROOM_ID, SYNC_LIMIT, SYNC_RECHECK } from './chatConfig';
import { chatErrors } from './chatErrors';
import { findAfter, findByClientId, findLatest, insertMessage } from './chatMessageModel';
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

export interface SyncResult {
  messages: ChatMessage[];
  truncated: boolean; // true：返しきれなかった（長く止まっていた）。ブラウザは入室し直して最新20件から表示する
}

// 同期：ブラウザが持つ最大の投稿IDより後の投稿を返す（DES-CHAT-015）
// 別のインスタンスで保存された投稿も DB から読むので届く。
// ID は保存の開始時に決まり、COMMIT の順とは前後することがある（小さい ID が後から見えるようになる）。
// 取りこぼさないように、直近の SYNC_RECHECK 件ぶんは毎回読み直す（重複はブラウザが投稿IDで1つにする）
export async function syncMessages(seatToken: string, afterId: number): Promise<SyncResult> {
  if (!(await isSeatValid(seatToken, ROOM_ID))) throw chatErrors.seatLost();
  const from = Math.max(0, afterId - SYNC_RECHECK);
  const messages = await findAfter(ROOM_ID, from, SYNC_LIMIT);
  return { messages, truncated: messages.length >= SYNC_LIMIT };
}

// 席の延長。期限切れ・存在しない席なら SEAT_LOST
export async function heartbeat(seatToken: string): Promise<void> {
  if (!(await extendSeat(seatToken, ROOM_ID))) throw chatErrors.seatLost();
}

// 席の解放（切断・入室の失敗のとき）
export async function leave(seatToken: string): Promise<void> {
  await releaseSeat(seatToken);
}
