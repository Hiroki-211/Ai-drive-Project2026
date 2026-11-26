// 固定応答モード（doc/ai/spec.md 6.1 / DES-AI-010・REQ-AI-N009）
// Gemini を呼ばずに、AI_DEMO_MODE に応じた決められた応答を返す。外部への通信はしない。
// モードは環境変数でだけ決まる（リクエストの内容では切り替わらない）
import { AI_TIMEOUT_MS } from '../aiConfig';
import { AiError, aiErrors } from '../aiErrors';
import { AiDemoMode } from '../types';

export const DEMO_FIXED_ANSWER =
  'これは固定応答モードの回答です。実際のAIは呼び出していません。';

// XSS対策の確認用（REQ-AI-N004）。画面では文字のまま表示されなければならない
export const DEMO_HTML_ANSWER =
  '【HTML表示の確認】<script>alert("XSS確認")</script> と <b>太字にならない</b> がそのまま表示されれば正常です。';

// Gemini を呼んでいないエラーとして投げる（ログの geminiCalled を false にする）
function demoError(error: AiError): AiError {
  error.geminiCalled = false;
  return error;
}

export async function generateDemoAnswer(mode: Exclude<AiDemoMode, 'off'>): Promise<string> {
  switch (mode) {
    case 'fixed':
      return DEMO_FIXED_ANSWER;

    case 'html':
      return DEMO_HTML_ANSWER;

    case 'upstream_error':
      throw demoError(aiErrors.upstream()); // 502

    case 'timeout':
      // 本物と同じ待機期限だけ待ってから 504 にする（spec.md 6.1）
      await new Promise((resolve) => setTimeout(resolve, AI_TIMEOUT_MS));
      throw demoError(aiErrors.timeout());

    case 'internal_error':
      // 予期しないエラーの経路を通す（エラーハンドラで 500 INTERNAL_ERROR になる）
      throw new Error('固定応答モード internal_error');

    case 'save_fail':
      // 回答は固定の回答を返す。保存の失敗は aiService が再現する（REQ-AI-D007 の確認用）
      return DEMO_FIXED_ANSWER;
  }
}
