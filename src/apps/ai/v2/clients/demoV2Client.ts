// 固定応答モード（V2。doc/ai/v2/02_design.md DES-V2-21）
// Gemini を呼ばずに、AI_V2_DEMO_MODE に応じた決められた応答を返す。外部への通信はしない。
// モードは環境変数でだけ決まる（リクエストの内容では切り替わらない）
import { AiError, aiErrors } from '../../aiErrors';
import { DEMO_FIXED_ANSWER, DEMO_HTML_ANSWER } from '../../clients/demoClient';
import { AI_TIMEOUT_MS } from '../aiV2Config';
import { AiV2DemoMode, ContextTurn } from '../types';

// Gemini を呼んでいないエラーとして投げる（ログの geminiCalled を false にする）
function demoError(error: AiError): AiError {
  error.geminiCalled = false;
  return error;
}

// context モードの回答：渡すはずだった文脈を説明する（context は古い順に並んでいること）
export function describeContext(context: readonly ContextTurn[]): string {
  const lines = [`【固定応答モード context】文脈の往復数：${context.length}`];
  if (context.length > 0) {
    lines.push(`最も古い文脈の質問：${context[0].question}`);
    lines.push(`最も新しい文脈の質問：${context[context.length - 1].question}`);
  }
  return lines.join('\n');
}

export async function generateDemoV2Answer(
  mode: Exclude<AiV2DemoMode, 'off'>,
  context: readonly ContextTurn[]
): Promise<string> {
  switch (mode) {
    case 'fixed':
      return DEMO_FIXED_ANSWER;

    case 'html':
      return DEMO_HTML_ANSWER;

    case 'context':
      return describeContext(context);

    case 'upstream_error':
      throw demoError(aiErrors.upstream()); // 502

    case 'timeout':
      // 本物と同じ待機期限だけ待ってから 504 にする
      await new Promise((resolve) => setTimeout(resolve, AI_TIMEOUT_MS));
      throw demoError(aiErrors.timeout());

    case 'internal_error':
      // 予期しないエラーの経路を通す（エラーハンドラで 500 INTERNAL_ERROR になる）
      throw new Error('固定応答モード internal_error');

    case 'save_fail':
      // 回答は固定の回答を返す。保存の失敗は aiV2Service が再現する（V2 ではエラーにする）
      return DEMO_FIXED_ANSWER;
  }
}
