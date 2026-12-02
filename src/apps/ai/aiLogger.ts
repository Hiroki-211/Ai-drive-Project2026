// AI質問アプリの限定ログ（doc/ai/spec.md 7.4 / DES-AI-016）
// 決められた項目だけを1行のJSONで出力する。
// 質問・回答の本文、APIキー、DB接続文字列、エラーのメッセージ、スタックトレースは出さない。
import { AiSource } from './types';
import { AiErrorCode } from './aiErrors';

export type AiLogEvent = 'ai_question' | 'ai_history' | 'ai_config';
export type AiLogOutcome = 'success' | 'partial' | 'error';
export type AiConfigIssue = 'invalid_demo_mode' | 'missing_gemini_credentials';

export interface AiLogEntry {
  event: AiLogEvent;
  outcome?: AiLogOutcome;
  httpStatus?: number;
  errorCode?: AiErrorCode;
  source?: AiSource;
  geminiCalled?: boolean;
  upstreamStatus?: number;
  durationMs?: number;
  saved?: boolean;
  questionLength?: number;
  dbRead?: boolean;
  // 予期しないエラーのときだけ：エラーの名前と、pg などのエラーコード（メッセージは出さない）
  errorName?: string;
  dbErrorCode?: string;
  configIssue?: AiConfigIssue;
}

const NUMBER_KEYS = ['httpStatus', 'upstreamStatus', 'durationMs', 'questionLength'] as const;
const BOOLEAN_KEYS = ['geminiCalled', 'saved', 'dbRead'] as const;
const STRING_KEYS = ['outcome', 'errorCode', 'source', 'errorName', 'dbErrorCode', 'configIssue'] as const;
const MAX_STRING_LENGTH = 64; // errorName などが長い文字列にならないようにする

// 許可した項目だけを取り出す（型を無視して余計な項目が渡されても出力しない）
function pickAllowed(entry: AiLogEntry): Record<string, string | number | boolean> {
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

export function logAi(entry: AiLogEntry): void {
  const line = JSON.stringify(pickAllowed(entry));
  if (entry.outcome === 'error' || entry.event === 'ai_config') {
    console.error(line);
  } else {
    console.log(line);
  }
}
