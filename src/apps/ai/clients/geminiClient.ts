// Gemini API の呼び出し（doc/ai/spec.md 8章・4.3 / DES-AI-017・018・020）
// - 送るのはシステム指示と今回の質問だけ（過去の履歴は送らない）
// - 待機期限は自前のタイマーで管理し、abortSignal でSDKの通信を打ち切る
// - SDKの再試行は使わない（attempts: 1）。呼び出しは1回の質問につき1回だけ
// - SDKのエラーオブジェクトはログに出さない（エラーの種類に変換して投げる）
import { ApiError, GoogleGenAI } from '@google/genai';
import { AI_TIMEOUT_MS, MAX_OUTPUT_TOKENS } from '../aiConfig';
import { AiError, aiErrors } from '../aiErrors';

// 回答の言語・口調（REQ-AI-F002 で確定）
const SYSTEM_INSTRUCTION =
  '質問と同じ言語で回答してください。質問文の口調（敬語・くだけた口調など）に合わせて回答してください。';

// APIキーは明示的に渡す（SDKが環境変数の GOOGLE_API_KEY を優先して読むのを避けるため。spec.md 8.4）
let cachedClient: { apiKey: string; ai: GoogleGenAI } | null = null;
function getClient(apiKey: string): GoogleGenAI {
  if (!cachedClient || cachedClient.apiKey !== apiKey) {
    cachedClient = {
      apiKey,
      ai: new GoogleGenAI({ apiKey, httpOptions: { retryOptions: { attempts: 1 } } }),
    };
  }
  return cachedClient.ai;
}

// 無効なAPIキーかどうか。Gemini API は無効なキーに 401・403 ではなく 400（理由コード API_KEY_INVALID）を返す
// （T016 で実際に確認）。理由コードは SDK のエラーメッセージに含まれるエラー本文から取り出す
function isInvalidApiKey(error: InstanceType<typeof ApiError>): boolean {
  return error.status === 400 && /"reason"\s*:\s*"API_KEY_INVALID"/.test(error.message);
}

// SDKのエラーを、エラーの種類に変換する（spec.md 4.3 の対応表）
function toAiError(error: unknown, timedOut: boolean): AiError {
  if (timedOut) return aiErrors.timeout(); // 504
  if (error instanceof ApiError) {
    const status = error.status;
    if (status === 429) return aiErrors.unavailable(status); // 利用制限
    if (status === 401 || status === 403) return aiErrors.unavailable(status); // 認証エラー（設定の問題）
    if (isInvalidApiKey(error)) return aiErrors.unavailable(status); // 無効なキー（設定の問題）
    return aiErrors.upstream(status); // それ以外の 400・404・5xx など
  }
  return aiErrors.unavailable(); // 名前解決・接続の失敗など
}

export async function generateGeminiAnswer(
  question: string,
  options: { apiKey: string; model: string }
): Promise<string> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, AI_TIMEOUT_MS);

  let text: string | undefined;
  try {
    const response = await getClient(options.apiKey).models.generateContent({
      model: options.model,
      contents: question,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        abortSignal: controller.signal,
      },
    });
    text = response.text;
  } catch (error) {
    const aiError = toAiError(error, timedOut);
    aiError.geminiCalled = true;
    throw aiError;
  } finally {
    clearTimeout(timer);
  }

  // 回答のテキストが空（安全フィルターなどで回答が得られない）なら 502
  if (typeof text !== 'string' || text.trim() === '') {
    const aiError = aiErrors.upstream();
    aiError.geminiCalled = true;
    throw aiError;
  }
  return text;
}
