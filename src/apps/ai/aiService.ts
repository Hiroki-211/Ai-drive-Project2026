import { aiConfig, getGeminiApiKey, HISTORY_LIMIT, SAVE_TIMEOUT_MS } from './aiConfig';
import { aiErrors } from './aiErrors';
import { logAi } from './aiLogger';
import { AiModel, NewAiQaLog, SavedAiQaLog } from './aiModel';
import { generateDemoAnswer } from './clients/demoClient';
import { generateGeminiAnswer } from './clients/geminiClient';
import { AiHistoryData, AiQuestionResult, AiSource } from './types';

// 生成した回答と、保存に使う生成元・モデルID
interface GeneratedAnswer {
  answer: string;
  source: AiSource;
  model: string | null;
}

// 保存に失敗した理由（ログ用。レスポンスには含めない）
export interface SaveFailure {
  errorName: 'SaveTimeout' | 'SaveError' | 'DemoSaveFail';
  dbErrorCode?: string;
}

// answerQuestion の結果：data はレスポンス、saveFailure は部分成功のときのログ用
export interface AnswerOutcome {
  data: AiQuestionResult;
  saveFailure?: SaveFailure;
}

type SaveResult = { ok: true; saved: SavedAiQaLog } | { ok: false; failure: SaveFailure };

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
  async answerQuestion(question: string): Promise<AnswerOutcome> {
    const generated = await this.generateAnswer(question);
    const answeredAt = new Date().toISOString();

    const result = await this.save({
      question,
      answer: generated.answer,
      source: generated.source,
      model: generated.model,
    });

    if (result.ok) {
      return {
        data: {
          id: result.saved.id, question, answer: generated.answer,
          createdAt: result.saved.createdAt, saved: true, source: generated.source,
        },
      };
    }

    // 部分成功：回答は返し、保存できなかったことを saved: false で伝える（REQ-AI-D007）
    return {
      data: { id: null, question, answer: generated.answer, createdAt: answeredAt, saved: false, source: generated.source },
      saveFailure: result.failure,
    };
  }

  // 保存（DES-AI-017・019）。失敗しても例外は投げず、結果として返す
  private async save(log: NewAiQaLog): Promise<SaveResult> {
    // 固定応答モード save_fail：DBに書き込まずに保存の失敗を再現する
    if (aiConfig.demoMode === 'save_fail') {
      return { ok: false, failure: { errorName: 'DemoSaveFail' } };
    }

    const insert = this.model.create(log);
    // 待機期限の後に INSERT が失敗しても、処理されていないエラーでプロセスが止まらないようにする
    insert.catch(() => undefined);

    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), SAVE_TIMEOUT_MS);
    });

    try {
      const winner = await Promise.race([insert, timeout]);
      if (winner === 'timeout') {
        // 期限の後に INSERT が完了した場合、履歴には残る（spec.md 8.3。V1では許容する）
        return { ok: false, failure: { errorName: 'SaveTimeout' } };
      }
      return { ok: true, saved: winner };
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      return { ok: false, failure: { errorName: 'SaveError', dbErrorCode: typeof code === 'string' ? code : undefined } };
    } finally {
      clearTimeout(timer);
    }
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
