import { AiError, aiErrors } from '../aiErrors';
import {
  aiV2Config,
  CONTEXT_TURNS,
  DISPLAY_TURNS,
  getGeminiSettings,
  LIST_LIMIT,
  SAVE_STATEMENT_TIMEOUT_MS,
  SAVE_WAIT_MS,
} from './aiV2Config';
import { aiV2Errors } from './aiV2Errors';
import { logAiV2 } from './aiV2Logger';
import { AiV2Model, SaveWaitTimeoutError } from './aiV2Model';
import { generateDemoV2Answer } from './clients/demoV2Client';
import { buildContents, generateGeminiV2Answer } from './clients/geminiV2Client';
import {
  AiSource,
  AiV2Trace,
  ConversationCreatedData,
  ConversationListData,
  ContextTurn,
  TurnCreatedData,
  TurnListData,
} from './types';

// 生成した回答と、保存に使う生成元・モデルID
interface GeneratedAnswer {
  answer: string;
  source: AiSource;
  model: string | null;
}

// DB に接続できないエラーかどうか（V1 の aiService.ts・TODO と同じ基準）
function isDbUnavailable(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code;
  if (typeof code !== 'string') return false;
  return (
    ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN'].includes(code) ||
    code.startsWith('08') || // PostgreSQL: connection_exception
    code === '57P01' // PostgreSQL: admin_shutdown
  );
}

// PostgreSQL が statement_timeout で文を取り消したときのエラーコード（DES-V2-16）
const PG_QUERY_CANCELED = '57014';

// DB のエラーを、エラーの種類に変換する（DES-V2-12・U-06）
// 接続できない・保存の待機期限切れ（DB 側・アプリ側）は 503 DB_UNAVAILABLE、それ以外はそのまま（エラーハンドラで 500）
function toDbError(error: unknown, trace: AiV2Trace): unknown {
  if (error instanceof AiError) return error;

  const code = (error as { code?: unknown })?.code;
  if (typeof code === 'string') trace.dbErrorCode = code;
  if (error instanceof Error) trace.errorName = error.name;

  if (error instanceof SaveWaitTimeoutError || code === PG_QUERY_CANCELED || isDbUnavailable(error)) {
    return aiErrors.dbUnavailable();
  }
  return error;
}

// 業務の処理（DES-V2-02 の Service）。HTTP（req・res）は扱わない
export class AiV2Service {
  constructor(private readonly model: AiV2Model = new AiV2Model()) {}

  // 会話の一覧（DES-V2-07）
  async listConversations(trace: AiV2Trace): Promise<ConversationListData> {
    try {
      trace.dbRead = true;
      const conversations = await this.model.listConversations(LIST_LIMIT);
      return { conversations };
    } catch (error) {
      throw toDbError(error, trace);
    }
  }

  // 会話の作成（DES-V2-08）。title は検証済み・前後の空白を除いたもの
  async createConversation(title: string, trace: AiV2Trace): Promise<ConversationCreatedData> {
    try {
      trace.dbRead = true;
      const conversation = await this.model.createConversation(title);
      trace.conversationId = conversation.id;
      return { conversation };
    } catch (error) {
      throw toDbError(error, trace);
    }
  }

  // 往復の取得（DES-V2-09）：最新20往復を古い順に返す
  async getTurns(conversationId: number, trace: AiV2Trace): Promise<TurnListData> {
    try {
      trace.dbRead = true;
      const conversation = await this.model.findConversation(conversationId);
      if (!conversation) throw aiV2Errors.conversationNotFound();

      // 21件目があれば、それより古い往復がある
      const recent = await this.model.findRecentTurns(conversationId, DISPLAY_TURNS + 1);
      const hasOlder = recent.length > DISPLAY_TURNS;
      const turns = recent.slice(0, DISPLAY_TURNS).reverse();
      return { conversation, turns, hasOlder };
    } catch (error) {
      throw toDbError(error, trace);
    }
  }

  // 質問への回答と1往復の保存（DES-V2-10 の手順4〜9）。question は検証済み・前後の空白を除いたもの
  async askQuestion(conversationId: number, question: string, trace: AiV2Trace): Promise<TurnCreatedData> {
    trace.geminiCalled = false;

    // 手順4・5：会話の存在確認と、同じ会話の保存済み最新5往復の取得（ここで失敗したら Gemini は呼ばない）
    let context: ContextTurn[];
    try {
      trace.dbRead = true;
      const conversation = await this.model.findConversation(conversationId);
      if (!conversation) throw aiV2Errors.conversationNotFound();
      const newestFirst = await this.model.findContextTurns(conversationId, CONTEXT_TURNS);
      context = newestFirst.reverse(); // 古い順に並べ直す
    } catch (error) {
      const converted = toDbError(error, trace);
      if (converted instanceof AiError) converted.geminiCalled = false;
      throw converted;
    }
    trace.contextTurns = context.length;

    // 手順6・7：contents の組み立てと回答の生成
    const generated = await this.generateAnswer(context, question, trace);
    trace.source = generated.source;

    // 固定応答モード save_fail：保存をせずに保存の失敗を再現する（V2 では部分成功にしない）
    if (aiV2Config.demoMode === 'save_fail') {
      trace.errorName = 'DemoSaveFail';
      const error = aiErrors.dbUnavailable();
      error.geminiCalled = false;
      throw error;
    }

    // 手順8：1往復の保存（失敗したら回答は返さない）
    try {
      const saved = await this.model.saveTurn(
        { conversationId, question, answer: generated.answer, source: generated.source, model: generated.model },
        { statementTimeoutMs: SAVE_STATEMENT_TIMEOUT_MS, waitMs: SAVE_WAIT_MS }
      );
      // 手順9：201 で返すデータ
      return {
        turn: saved.turn,
        conversation: { id: conversationId, updatedAt: saved.conversationUpdatedAt },
      };
    } catch (error) {
      const converted = toDbError(error, trace);
      if (converted instanceof AiError) converted.geminiCalled = trace.geminiCalled;
      throw converted;
    }
  }

  // 回答の生成：固定応答モードなら決められた応答、それ以外は Gemini
  private async generateAnswer(
    context: ContextTurn[],
    question: string,
    trace: AiV2Trace
  ): Promise<GeneratedAnswer> {
    if (aiV2Config.demoMode !== 'off') {
      // 固定応答モードでは APIキー・モデルIDを確認しない
      const answer = await generateDemoV2Answer(aiV2Config.demoMode, context);
      return { answer, source: 'demo', model: null };
    }

    // キーとモデルIDのどちらかが無ければ 503（Gemini は呼ばない）
    const settings = getGeminiSettings();
    if (!settings) {
      logAiV2({ event: 'ai_v2_config', outcome: 'error', configIssue: 'missing_gemini_credentials' });
      const error = aiErrors.unavailable();
      error.geminiCalled = false;
      throw error;
    }

    trace.geminiCalled = true;
    const answer = await generateGeminiV2Answer(buildContents(context, question), settings);
    return { answer, source: 'gemini', model: settings.model };
  }
}
