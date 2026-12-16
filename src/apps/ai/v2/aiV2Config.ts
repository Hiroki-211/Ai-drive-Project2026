// AI質問アプリ V2 の設定（doc/ai/v2/02_design.md DES-V2-17）
// 環境変数は起動時に1回だけ読み、値を検証して固定する。
// Gemini のキー・モデルID・待機期限・最大トークン数は V1 の aiConfig.ts から取り出す（V1 は変更しない）。
import 'dotenv/config';
import {
  AI_TIMEOUT_MS as V1_AI_TIMEOUT_MS,
  SAVE_TIMEOUT_MS as V1_SAVE_TIMEOUT_MS,
  MAX_OUTPUT_TOKENS as V1_MAX_OUTPUT_TOKENS,
  aiConfig,
  getGeminiApiKey,
} from '../aiConfig';
import { logAiV2 } from './aiV2Logger';
import { AiV2DemoMode } from './types';

// ------------------------------
// 定数（要件定義書 2章の共通条件・11章の決定事項）
// ------------------------------

// 会話名の上限（コードポイント単位。C-03）
export const TITLE_MAX_LENGTH = 50;

// 質問の上限（コードポイント単位。C-04。V1 の 1000 とは別の値）
export const QUESTION_MAX_LENGTH = 2000;

// リクエスト本文の上限（C-05。express.json の limit。16,384 バイト）
export const BODY_LIMIT = '16kb';

// 会話の一覧の件数（U-05）
export const LIST_LIMIT = 20;

// 画面に表示する往復の数（C-06）
export const DISPLAY_TURNS = 20;

// Gemini に渡す保存済みの往復の数（C-07）
export const CONTEXT_TURNS = 5;

// Gemini の待機期限・最大トークン数（V1 と同じ値。U-08・U-09 が決まるまで）
export const AI_TIMEOUT_MS = V1_AI_TIMEOUT_MS;
export const MAX_OUTPUT_TOKENS = V1_MAX_OUTPUT_TOKENS;

// 保存の待機期限（DES-V2-16）
// DB 側（statement_timeout）は V1 と同じ値。アプリ側はそれより2秒長くし、DB 側の結果を先に受け取る
export const SAVE_STATEMENT_TIMEOUT_MS = V1_SAVE_TIMEOUT_MS;
export const SAVE_WAIT_MS = V1_SAVE_TIMEOUT_MS + 2_000;


// ------------------------------
// 環境変数の読み込み
// ------------------------------

const DEMO_MODES: readonly AiV2DemoMode[] = [
  'off',
  'fixed',
  'html',
  'upstream_error',
  'timeout',
  'internal_error',
  'save_fail',
  'context',
];

function isDemoMode(value: string): value is AiV2DemoMode {
  return (DEMO_MODES as readonly string[]).includes(value);
}

// 未設定・空文字は 'off'。知らない値は null（設定の誤り）
function parseDemoMode(raw: string | undefined): AiV2DemoMode | null {
  const value = (raw ?? '').trim();
  if (value === '') return 'off';
  return isDemoMode(value) ? value : null;
}

// V2 は V1 の AI_DEMO_MODE を読まない。V2 専用の AI_V2_DEMO_MODE を読む（DES-V2-17）
const parsedDemoMode = parseDemoMode(process.env.AI_V2_DEMO_MODE);

export interface AiV2Config {
  // V2 が有効か。AI_ENABLED と AI_V2_ENABLED の両方が 'true' で、AI_V2_DEMO_MODE が正しいときだけ true
  readonly enabled: boolean;
  readonly demoMode: AiV2DemoMode;
  readonly demoModeInvalid: boolean;
}

export const aiV2Config: AiV2Config = Object.freeze({
  enabled:
    process.env.AI_ENABLED === 'true' &&
    process.env.AI_V2_ENABLED === 'true' &&
    parsedDemoMode !== null,
  demoMode: parsedDemoMode ?? 'off',
  demoModeInvalid: parsedDemoMode === null,
});

// Gemini のキーとモデルID（V1 の設定から取り出す。キーはログやレスポンスに渡さない）
export function getGeminiSettings(): { apiKey: string; model: string } | null {
  const apiKey = getGeminiApiKey();
  const model = aiConfig.geminiModel;
  if (!aiConfig.hasGeminiCredentials || !apiKey || !model) return null;
  return { apiKey, model };
}

// 知らない AI_V2_DEMO_MODE は、起動時に1回だけログに出す（値そのものは出さない）
if (aiV2Config.demoModeInvalid) {
  logAiV2({ event: 'ai_v2_config', outcome: 'error', configIssue: 'invalid_demo_mode' });
}
