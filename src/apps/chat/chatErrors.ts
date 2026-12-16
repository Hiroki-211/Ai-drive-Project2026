// リアルタイムチャットのエラー（doc/chat/03_design.md DES-CHAT-009・026）
// message は利用者向けの文言で、そのまま画面に表示してよい（内部の情報を含めない）。
import { CAPACITY } from './chatConfig';

export type ChatErrorCode =
  | 'BAD_REQUEST'
  | 'VALIDATION_ERROR'
  | 'NOT_JOINED'
  | 'ROOM_FULL'
  | 'SEAT_LOST'
  | 'DB_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export class ChatError extends Error {
  readonly code: ChatErrorCode;
  readonly field?: 'userName' | 'comment';

  constructor(code: ChatErrorCode, message: string, field?: 'userName' | 'comment') {
    super(message);
    this.name = 'ChatError';
    this.code = code;
    this.field = field;
  }
}

export const chatErrors = {
  badRequest: () => new ChatError('BAD_REQUEST', '送信内容が正しくありません'),
  validation: (field: 'userName' | 'comment', message: string) => new ChatError('VALIDATION_ERROR', message, field),
  notJoined: () => new ChatError('NOT_JOINED', '入室していません。再入室しています'),
  roomFull: () => new ChatError('ROOM_FULL', `このルームは満席です（定員${CAPACITY}名）`),
  seatLost: () => new ChatError('SEAT_LOST', '接続が確認できなくなりました。再入室しています'),
  dbUnavailable: () => new ChatError('DB_UNAVAILABLE', '現在チャットを利用できません。時間をおいて再度お試しください'),
  internal: () => new ChatError('INTERNAL_ERROR', 'エラーが発生しました。時間をおいて再度お試しください'),
};

// DB に接続できない・時間切れのエラーかどうかを判定する
// TODO の todoRouter.ts の isDbUnavailable と同じ判定に、時間切れ（57014）とロック待ち（55P03）を足したもの
export function isDbUnavailable(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code;
  if (typeof code !== 'string') return false;
  return (
    ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN'].includes(code) ||
    code.startsWith('08') || // PostgreSQL: connection_exception
    code === '57P01' || // PostgreSQL: admin_shutdown
    code === '57014' || // PostgreSQL: query_canceled（statement_timeout）
    code === '55P03' // PostgreSQL: lock_not_available（lock_timeout）
  );
}
