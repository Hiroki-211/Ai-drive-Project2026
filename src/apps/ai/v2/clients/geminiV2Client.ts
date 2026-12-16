// Gemini API の呼び出し（V2。doc/ai/v2/02_design.md DES-V2-11・22・24）
// - 保存済みの最新5往復と今回の質問を、user・model の順の contents として渡す
// - 待機期限・再試行なし・エラーの変換・キーの渡し方は V1 の geminiClient.ts と同じ
//   （V1 のファイルは変更しない。V1 の関数は質問1つだけを受け取り、エラーの変換を export していないため、V2 側に書く）
// - SDK のエラーオブジェクトはログに出さない（エラーの種類に変換して投げる）
import { ApiError, Content, GoogleGenAI } from '@google/genai';
import { AiError, aiErrors } from '../../aiErrors';
import { AI_TIMEOUT_MS, MAX_OUTPUT_TOKENS } from '../aiV2Config';
import { ContextTurn } from '../types';

// 回答の言語・口調（V1 と同じ指示。V1 REQ-AI-F002）
const SYSTEM_INSTRUCTION =
  '質問と同じ言語で回答してください。質問文の口調（敬語・くだけた口調など）に合わせて回答してください。';

// APIキーは明示的に渡す（SDK が環境変数の GOOGLE_API_KEY を優先して読むのを避けるため）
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

// 過去の質問を user、過去の回答を model として古い順に並べ、今回の質問を最後の user にする（DES-V2-11）
// context は古い順に並んでいること。0件なら今回の質問だけになる
export function buildContents(context: readonly ContextTurn[], question: string): Content[] {
  const contents: Content[] = [];
  for (const turn of context) {
    contents.push({ role: 'user', parts: [{ text: turn.question }] });
    contents.push({ role: 'model', parts: [{ text: turn.answer }] });
  }
  contents.push({ role: 'user', parts: [{ text: question }] });
  return contents;
}

// 無効なAPIキー（Gemini API は 400 と理由コード API_KEY_INVALID を返す。V1 の T016 で確認済み）
function isInvalidApiKey(error: InstanceType<typeof ApiError>): boolean {
  return error.status === 400 && /"reason"\s*:\s*"API_KEY_INVALID"/.test(error.message);
}

// SDK のエラーを、エラーの種類に変換する（V1 と同じ対応表）
function toAiError(error: unknown, timedOut: boolean): AiError {
  if (timedOut) return aiErrors.timeout(); // 504
  if (error instanceof ApiError) {
    const status = error.status;
    if (status === 429) return aiErrors.unavailable(status); // 利用制限
    if (status === 401 || status === 403) return aiErrors.unavailable(status); // 認証エラー
    if (isInvalidApiKey(error)) return aiErrors.unavailable(status); // 無効なキー
    return aiErrors.upstream(status); // それ以外の 400・404・5xx など
  }
  return aiErrors.unavailable(); // 名前解決・接続の失敗など
}

export async function generateGeminiV2Answer(
  contents: Content[],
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
      contents,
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
