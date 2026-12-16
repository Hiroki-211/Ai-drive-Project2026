// リアルタイムチャットの設定（doc/chat/03_design.md DES-CHAT-001）
// 秘密情報は置かない。DB の CHECK 制約（sql/050_create_chat_tables.sql）の上限と同じ値にする。
import { randomBytes } from 'crypto';

export const ROOM_ID = 'main'; // ルームは固定の1つ（要件 Q-03）
export const SOCKET_ROOM = `chat:${ROOM_ID}`; // Socket.IO のルーム名
export const CAPACITY = 5; // 1ルームの定員（全インスタンス合計）
export const USER_NAME_MAX_LENGTH = 20;
export const COMMENT_MAX_LENGTH = 500;
export const HISTORY_LIMIT = 20; // 入室時に返す最新の件数
export const SEAT_TTL_SECONDS = 60; // 席の期限
export const HEARTBEAT_INTERVAL_MS = 20_000; // ブラウザが席を延長する間隔
export const SYNC_INTERVAL_MS = 2_000; // ブラウザが同期を問い合わせる間隔
export const SYNC_RECHECK = 10; // 同期で毎回読み直す直近の件数（取りこぼし防止）
export const SYNC_LIMIT = 100; // 同期1回で返す最大の件数
export const SOCKET_PATH = '/api/chat/socket.io';
export const MAX_EVENT_BYTES = 16 * 1024; // Socket.IO の1回のイベントの大きさの上限

// 起動ごとに変わるインスタンスの識別子（秘密ではない。2台の確認に使う。DES-CHAT-021）
export const INSTANCE_ID = randomBytes(4).toString('hex');
