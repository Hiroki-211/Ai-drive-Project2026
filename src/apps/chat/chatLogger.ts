// リアルタイムチャットの限定ログ（doc/chat/03_design.md DES-CHAT-028）
// 決められた項目だけを1行のJSONで出力する。
// コメントの本文、ユーザー名、席のトークン、接続文字列、エラーのメッセージ、スタックトレースは出さない。
import { INSTANCE_ID } from './chatConfig';

export type ChatLogEvent =
  | 'chat_view'
  | 'chat_connect'
  | 'chat_join'
  | 'chat_send'
  | 'chat_sync'
  | 'chat_heartbeat'
  | 'chat_disconnect'
  | 'chat_connection_error'
  | 'chat_unknown_event';

export interface ChatLogEntry {
  event: ChatLogEvent;
  outcome?: 'success' | 'error' | 'rejected';
  code?: string;
  seatCount?: number;
  resumed?: boolean;
  commentLength?: number;
  durationMs?: number;
  disconnectReason?: string;
  errorName?: string;
  dbErrorCode?: string;
}

const NUMBER_KEYS = ['seatCount', 'commentLength', 'durationMs'] as const;
const BOOLEAN_KEYS = ['resumed'] as const;
const STRING_KEYS = ['outcome', 'code', 'disconnectReason', 'errorName', 'dbErrorCode'] as const;
const MAX_STRING_LENGTH = 64;

// 許可した項目だけを取り出す（型を無視して余計な項目が渡されても出力しない）
function pickAllowed(entry: ChatLogEntry): Record<string, string | number | boolean> {
  const source = entry as unknown as Record<string, unknown>;
  const picked: Record<string, string | number | boolean> = { event: entry.event, instanceId: INSTANCE_ID };

  for (const key of NUMBER_KEYS) {
    const value = source[key];
    if (typeof value === 'number' && Number.isFinite(value)) picked[key] = value;
  }
  for (const key of BOOLEAN_KEYS) {
    const value = source[key];
    if (typeof value === 'boolean') picked[key] = value;
  }
  for (const key of STRING_KEYS) {
    const value = source[key];
    if (typeof value === 'string' && value !== '') picked[key] = value.slice(0, MAX_STRING_LENGTH);
  }
  return picked;
}

export function logChat(entry: ChatLogEntry): void {
  try {
    console.log(JSON.stringify(pickAllowed(entry)));
  } catch {
    // ログの失敗で処理を止めない
  }
}
