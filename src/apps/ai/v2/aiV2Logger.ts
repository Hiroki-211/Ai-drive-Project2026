// AI質問アプリ V2 の限定ログ（doc/ai/v2/02_design.md DES-V2-23）
// V1 の aiLogger.ts と同じ方式で、決められた項目だけを1行の JSON で出力する。
// 会話名・質問・回答の本文、文脈として渡した往復の本文、APIキー、接続文字列、
// エラーのメッセージ、スタックトレースは出さない。
import { AiErrorCode } from '../aiErrors';
import { AiSource } from './types';

export type AiV2LogEvent =
  | 'ai_v2_list'
  | 'ai_v2_create'
  | 'ai_v2_turns'
  | 'ai_v2_question'
  | 'ai_v2_config';
export type AiV2LogOutcome = 'success' | 'error';
export type AiV2ConfigIssue = 'invalid_demo_mode' | 'missing_gemini_credentials';

export interface AiV2LogEntry {
  event: AiV2LogEvent;
  outcome?: AiV2LogOutcome;
  httpStatus?: number;
  errorCode?: AiErrorCode;
  upstreamStatus?: number;
  durationMs?: number;
  conversationId?: number;
  contextTurns?: number;
  questionLength?: number;
  titleLength?: number;
  source?: AiSource;
  geminiCalled?: boolean;
  dbRead?: boolean;
  // 予期しないエラーと DB のエラーのときだけ：エラーの名前とコード（メッセージは出さない）
  errorName?: string;
  dbErrorCode?: string;
  configIssue?: AiV2ConfigIssue;
}

const NUMBER_KEYS = [
  'httpStatus', 'upstreamStatus', 'durationMs', 'conversationId',
  'contextTurns', 'questionLength', 'titleLength',
] as const;
const BOOLEAN_KEYS = ['geminiCalled', 'dbRead'] as const;
const STRING_KEYS = ['outcome', 'errorCode', 'source', 'errorName', 'dbErrorCode', 'configIssue'] as const;
const MAX_STRING_LENGTH = 64;

// 許可した項目だけを取り出す（型を無視して余計な項目が渡されても出力しない）
function pickAllowed(entry: AiV2LogEntry): Record<string, string | number | boolean> {
  const source = entry as unknown as Record<string, unknown>;
  const picked: Record<string, string | number | boolean> = { event: entry.event };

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
    if (typeof value === 'string') picked[key] = value.slice(0, MAX_STRING_LENGTH);
  }
  return picked;
}

export function logAiV2(entry: AiV2LogEntry): void {
  const line = JSON.stringify(pickAllowed(entry));
  if (entry.outcome === 'error' || entry.event === 'ai_v2_config') {
    console.error(line);
  } else {
    console.log(line);
  }
}
