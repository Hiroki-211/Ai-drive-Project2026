import { aiConfig, getGeminiApiKey, HISTORY_LIMIT } from './aiConfig';
import { aiErrors } from './aiErrors';
import { logAi } from './aiLogger';
import { AiModel } from './aiModel';
import { generateDemoAnswer } from './clients/demoClient';
import { generateGeminiAnswer } from './clients/geminiClient';
import { AiHistoryData, AiQuestionResult, AiSource } from './types';

// 生成した回答と、保存に使う生成元・モデルID
interface GeneratedAnswer {
  answer: string;
  source: AiSource;
  model: string | null;
}

// DBに接続できないエラーかどうかを判定する（TODO の todoRouter.ts と同じ基準）
function isDbUnavailable(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code;
  if (typeof code !== 'string') return false;
  return (
    ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN'].includes(code) ||
    code.startsWith('08') || // PostgreSQL: connection_exception
    code === '57P01' // PostgreSQL: admin_shutdown
  );
}

// 業務の処理（doc/ai/spec.md 2.2）。HTTP（req・res）は扱わない
export class AiService {
  constructor(private readonly model: AiModel = new AiModel()) {}

  // 履歴の取得（DES-AI-005）。AI機能がOFFのときは、ここに来る前に aiRouter が応答する
  async getHistory(): Promise<AiHistoryData> {
    try {
      const items = await this.model.findRecent(HISTORY_LIMIT);
      return { aiEnabled: aiConfig.enabled, items };
    } catch (error) {
      if (isDbUnavailable(error)) throw aiErrors.dbUnavailable();
      throw error; // それ以外はエラーハンドラで500にする
    }
  }

  // 質問への回答と保存（DES-AI-006 の手順6〜8）。question は検証済み・前後の空白を除いたもの
  async answerQuestion(question: string): Promise<AiQuestionResult> {
    const generated = await this.generateAnswer(question);

    // 【仮】保存の待機期限と部分成功（saved: false）は T015 で実装する。それまでは保存の失敗は500になる
    const saved = await this.model.create({
      question,
      answer: generated.answer,
      source: generated.source,
      model: generated.model,
    });

    return {
      id: saved.id,
      question,
      answer: generated.answer,
      createdAt: saved.createdAt,
      saved: true,
      source: generated.source,
    };
  }

  // 回答の生成：固定応答モードなら決められた応答、それ以外は Gemini
  private async generateAnswer(question: string): Promise<GeneratedAnswer> {
    if (aiConfig.demoMode !== 'off') {
      // 固定応答モードでは APIキー・モデルIDを確認しない（spec.md 6.1）
      const answer = await generateDemoAnswer(aiConfig.demoMode);
      return { answer, source: 'demo', model: null };
    }

    // 手順6：APIキーとモデルIDのどちらかが無ければ503（Gemini は呼ばない）
    const apiKey = getGeminiApiKey();
    const model = aiConfig.geminiModel;
    if (!aiConfig.hasGeminiCredentials || !apiKey || !model) {
      logAi({ event: 'ai_config', outcome: 'error', configIssue: 'missing_gemini_credentials' });
      const error = aiErrors.unavailable();
      error.geminiCalled = false;
      throw error;
    }

    const answer = await generateGeminiAnswer(question, { apiKey, model });
    return { answer, source: 'gemini', model };
  }
}
