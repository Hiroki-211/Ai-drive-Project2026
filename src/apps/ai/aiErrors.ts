// AI質問アプリのエラーの種類（doc/ai/spec.md 4.3 / DES-AI-007）
// message は画面にそのまま表示する文言なので、内部情報を含めない
import { ApiResponse } from './types';

export type AiErrorCode =
  | 'BAD_REQUEST'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'AI_UPSTREAM_ERROR'
  | 'AI_UNAVAILABLE'
  | 'DB_UNAVAILABLE'
  | 'AI_TIMEOUT'
  | 'INTERNAL_ERROR';

export class AiError extends Error {
  readonly status: number;
  readonly code: AiErrorCode;
  // Gemini側のHTTPステータス（ログ用。レスポンスには含めない）
  readonly upstreamStatus?: number;
  // Gemini を呼び出した後のエラーかどうか（ログ用。REQ-AI-N002）
  geminiCalled?: boolean;

  constructor(status: number, code: AiErrorCode, message: string, upstreamStatus?: number) {
    super(message);
    this.name = 'AiError';
    this.status = status;
    this.code = code;
    this.upstreamStatus = upstreamStatus;
  }
}

// エラーの種類ごとの生成関数（spec.md 4.3 の表と同じ並び）
export const aiErrors = {
  invalidJson: () =>
    new AiError(400, 'BAD_REQUEST', 'リクエスト本文のJSONが不正です'),
  unsupportedContentType: () =>
    new AiError(400, 'BAD_REQUEST', 'Content-Typeにはapplication/jsonを指定してください'),
  payloadTooLarge: () =>
    new AiError(400, 'BAD_REQUEST', 'リクエスト本文が大きすぎます'),
  invalidQuestion: () =>
    new AiError(400, 'BAD_REQUEST', 'questionを文字列で指定してください'),
  notFound: () =>
    new AiError(404, 'NOT_FOUND', '指定されたURLは見つかりません'),
  validation: (maxLength: number) =>
    new AiError(422, 'VALIDATION_ERROR', `質問は1文字以上${maxLength}文字以内で入力してください`),
  upstream: (upstreamStatus?: number) =>
    new AiError(
      502,
      'AI_UPSTREAM_ERROR',
      'AIから正しい回答を得られませんでした。時間をおいてもう一度送信してください',
      upstreamStatus
    ),
  unavailable: (upstreamStatus?: number) =>
    new AiError(
      503,
      'AI_UNAVAILABLE',
      '現在、AIへの質問を受け付けていません。時間をおいてもう一度送信してください',
      upstreamStatus
    ),
  dbUnavailable: () =>
    new AiError(503, 'DB_UNAVAILABLE', 'データベースに接続できませんでした'),
  timeout: () =>
    new AiError(
      504,
      'AI_TIMEOUT',
      'AIの応答に時間がかかりすぎました。時間をおいてもう一度送信してください'
    ),
  internal: () =>
    new AiError(500, 'INTERNAL_ERROR', 'サーバー内部でエラーが発生しました'),
};

// 標準エラーフォーマットの本文を作る（TODO APIと同じ形式）
export function toErrorBody(error: AiError): ApiResponse {
  return { status: 'error', code: error.code, message: error.message, details: [] };
}
