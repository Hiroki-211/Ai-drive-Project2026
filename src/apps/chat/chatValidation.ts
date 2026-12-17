// 入力の検証（doc/chat/03_design.md DES-CHAT-022）
// サーバーの検証を正とする。ブラウザの確認は同じ規則の補助。
import { COMMENT_MAX_LENGTH, USER_NAME_MAX_LENGTH } from './chatConfig';
import { chatErrors } from './chatErrors';
import { NewChatMessage } from './types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL_IN_USER_NAME = /[\u0000-\u001f\u007f]/; // 改行（\n・\r）も含めて不可
const CONTROL_IN_COMMENT = /[\u0000-\u0009\u000b-\u001f\u007f]/; // 改行（\n）だけ可
const PG_INTEGER_MAX = 2147483647; // chat_messages.id（INTEGER）の上限

// 絵文字などを1文字として数える（TODO・AI と同じ数え方。DB の char_length と同じ）
function countChars(value: string): number {
  return [...value].length;
}

// 普通のオブジェクトか（配列・null は不可）
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// chat:send の payload を検証し、保存する値（前後の空白を除いた後）を返す
export function validateSend(payload: unknown): NewChatMessage {
  if (!isPlainObject(payload)) throw chatErrors.badRequest();
  const { clientMessageId, userName, comment } = payload;
  if (
    typeof clientMessageId !== 'string' ||
    !UUID_RE.test(clientMessageId) ||
    typeof userName !== 'string' ||
    typeof comment !== 'string'
  ) {
    throw chatErrors.badRequest();
  }

  // trim は半角・全角の空白と改行を前後から除く
  const trimmedName = userName.trim();
  const nameLength = countChars(trimmedName);
  if (nameLength < 1 || nameLength > USER_NAME_MAX_LENGTH || CONTROL_IN_USER_NAME.test(trimmedName)) {
    throw chatErrors.validation(
      'userName',
      `ユーザー名は1〜${USER_NAME_MAX_LENGTH}文字で入力してください（改行は使えません）`,
    );
  }

  // 改行を \n にそろえてから前後の空白を除く
  const trimmedComment = comment.replace(/\r\n?/g, '\n').trim();
  const commentLength = countChars(trimmedComment);
  if (commentLength < 1 || commentLength > COMMENT_MAX_LENGTH || CONTROL_IN_COMMENT.test(trimmedComment)) {
    throw chatErrors.validation('comment', `コメントは1〜${COMMENT_MAX_LENGTH}文字で入力してください`);
  }

  return { clientMessageId: clientMessageId.toLowerCase(), userName: trimmedName, comment: trimmedComment };
}

// chat:sync の afterId を検証する（0以上の整数で INTEGER の上限以下）
export function validateAfterId(payload: unknown): number {
  if (!isPlainObject(payload)) throw chatErrors.badRequest();
  const { afterId } = payload;
  if (typeof afterId !== 'number' || !Number.isInteger(afterId) || afterId < 0 || afterId > PG_INTEGER_MAX) {
    throw chatErrors.badRequest();
  }
  return afterId;
}

// chat:join の resumeToken を取り出す（UUID でなければ null とみなし、引き継がない）
export function parseResumeToken(payload: unknown): string | null {
  if (!isPlainObject(payload)) return null;
  const { resumeToken } = payload;
  return typeof resumeToken === 'string' && UUID_RE.test(resumeToken) ? resumeToken.toLowerCase() : null;
}
