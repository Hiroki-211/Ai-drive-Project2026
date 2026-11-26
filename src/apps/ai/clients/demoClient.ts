// 固定応答モード（doc/ai/spec.md 6.1 / DES-AI-010・REQ-AI-N009）
// Gemini を呼ばずに、AI_DEMO_MODE に応じた決められた応答を返す。外部への通信はしない。
import { aiErrors } from '../aiErrors';
import { AiDemoMode } from '../types';

export const DEMO_FIXED_ANSWER =
  'これは固定応答モードの回答です。実際のAIは呼び出していません。';

export async function generateDemoAnswer(mode: Exclude<AiDemoMode, 'off'>): Promise<string> {
  switch (mode) {
    case 'fixed':
      return DEMO_FIXED_ANSWER;
    default:
      // 【仮】html・upstream_error・timeout・internal_error・save_fail は T014・T015 で実装する
      throw aiErrors.internal();
  }
}
