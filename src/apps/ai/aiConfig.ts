// AI質問アプリの設定（doc/ai/spec.md 6.1 / DES-AI-010・013）
// 環境変数は起動時に1回だけ読み、値を検証して固定する。
// APIキーは設定オブジェクトに入れず、getGeminiApiKey() からだけ取り出す（誤ってログに出さないため）。
import 'dotenv/config';
import { AiDemoMode } from './types';
import { logAi } from './aiLogger';

// ------------------------------
// 定数
// ------------------------------

// 質問の上限文字数（コードポイント単位）【仮の値：U-02 未決。案の値 1000】
export const QUESTION_MAX_LENGTH = 1000;

// 履歴の取得件数N【仮の値：U-15 未決。案の値 20】
export const HISTORY_LIMIT = 20;

// リクエスト本文の上限（express.json の limit。spec.md 4.2）
export const BODY_LIMIT = '16kb';

// Gemini 呼び出しの待機期限（ミリ秒）【仮の値：U-04 未決。T011 の前に確定する】
export const AI_TIMEOUT_MS = 25_000;

// 保存（INSERT）の待機期限（ミリ秒）【仮の値：U-04 未決。T011 の前に確定する】
export const SAVE_TIMEOUT_MS = 5_000;

// Gemini の回答の最大トークン数【仮の値：U-03 未決】
export const MAX_OUTPUT_TOKENS = 2048;


// ------------------------------
// 環境変数の読み込み
// ------------------------------

const DEMO_MODES: readonly AiDemoMode[] = [
  'off',
  'fixed',
  'html',
  'upstream_error',
  'timeout',
  'internal_error',
  'save_fail',
];

function isDemoMode(value: string): value is AiDemoMode {
  return (DEMO_MODES as readonly string[]).includes(value);
}

// 未設定・空文字は 'off'。知らない値は null（設定の誤り）
function parseDemoMode(raw: string | undefined): AiDemoMode | null {
  const value = (raw ?? '').trim();
  if (value === '') return 'off';
  return isDemoMode(value) ? value : null;
}

function readNonEmpty(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  return value ? value : undefined;
}

const parsedDemoMode = parseDemoMode(process.env.AI_DEMO_MODE);
const geminiApiKey = readNonEmpty(process.env.GEMINI_API_KEY);
const geminiModel = readNonEmpty(process.env.GEMINI_MODEL);

export interface AiConfig {
  // AI機能のON/OFF。AI_ENABLED が 'true' のときだけON。知らない AI_DEMO_MODE のときはOFF
  readonly enabled: boolean;
  // 固定応答モード（OFFのときも値は保持する）
  readonly demoMode: AiDemoMode;
  // AI_DEMO_MODE に知らない値が設定されていたか
  readonly demoModeInvalid: boolean;
  // Gemini のモデルID（キーではないので保持してよい）
  readonly geminiModel: string | undefined;
  // APIキーとモデルIDの両方が設定されているか（キーの値そのものは持たない）
  readonly hasGeminiCredentials: boolean;
}

export const aiConfig: AiConfig = Object.freeze({
  enabled: process.env.AI_ENABLED === 'true' && parsedDemoMode !== null,
  demoMode: parsedDemoMode ?? 'off',
  demoModeInvalid: parsedDemoMode === null,
  geminiModel,
  hasGeminiCredentials: geminiApiKey !== undefined && geminiModel !== undefined,
});

// APIキーを取り出す（Gemini の呼び出し時だけ使う。ログやレスポンスに渡さない）
export function getGeminiApiKey(): string | undefined {
  return geminiApiKey;
}

// 知らない AI_DEMO_MODE は、起動時に1回だけログに出す（値そのものは出さない）
if (aiConfig.demoModeInvalid) {
  logAi({ event: 'ai_config', outcome: 'error', configIssue: 'invalid_demo_mode' });
}
