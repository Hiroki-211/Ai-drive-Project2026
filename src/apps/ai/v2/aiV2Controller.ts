import { Request, Response } from 'express';
import { aiErrors } from '../aiErrors';
import { QUESTION_MAX_LENGTH, TITLE_MAX_LENGTH } from './aiV2Config';
import { aiV2Errors } from './aiV2Errors';
import { logAiV2 } from './aiV2Logger';
import { AiV2Service } from './aiV2Service';
import {
  AiV2Trace,
  ApiResponse,
  ConversationCreatedData,
  ConversationListData,
  TurnCreatedData,
  TurnListData,
} from './types';

const aiV2Service = new AiV2Service();

const PG_INTEGER_MAX = 2147483647; // ai_v2_conversations.id（INTEGER）の上限

// ------------------------------
// 入力の取り出しと検証（doc/ai/v2/02_design.md DES-V2-06）
// 文字数は、前後の空白を除いた後にコードポイント単位で数える（絵文字などを1文字として数える）
// ------------------------------

// 会話ID：1以上の整数で INTEGER の上限以下。それ以外は 404（DB は読まない）
function parseConversationId(value: unknown): number {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    throw aiV2Errors.conversationNotFound();
  }
  const id = Number(value);
  if (id > PG_INTEGER_MAX) throw aiV2Errors.conversationNotFound();
  return id;
}

function validateTitle(body: unknown): string {
  const title: unknown = (body as { title?: unknown } | undefined)?.title;
  if (typeof title !== 'string') throw aiV2Errors.invalidTitle(); // 400
  const trimmed = title.trim();
  const length = [...trimmed].length;
  if (length < 1 || length > TITLE_MAX_LENGTH) throw aiV2Errors.titleValidation(); // 422
  return trimmed;
}

function validateQuestion(body: unknown): string {
  const question: unknown = (body as { question?: unknown } | undefined)?.question;
  if (typeof question !== 'string') throw aiErrors.invalidQuestion(); // 400
  const trimmed = question.trim();
  const length = [...trimmed].length;
  if (length < 1 || length > QUESTION_MAX_LENGTH) throw aiV2Errors.questionValidation(); // 422
  return trimmed;
}

// ログ用の途中経過を res.locals に置く（失敗時は Router のエラーハンドラが読む）
function startTrace(res: Response): AiV2Trace {
  const trace: AiV2Trace = { dbRead: false };
  res.locals.aiV2Trace = trace;
  return trace;
}


// リクエストの取り出し・検証と、レスポンスの形を担う（DES-V2-02 の Controller）
// 例外は投げたままにし、レスポンスへの変換は aiV2Router のエラーハンドラに任せる（Express 5 は async の例外を自動で渡す）
export const aiV2Controller = {
  // GET /api/ai/v2/conversations（DES-V2-07）
  async listConversations(_req: Request, res: Response): Promise<void> {
    const startedAt = Date.now();
    const trace = startTrace(res);
    const data = await aiV2Service.listConversations(trace);
    logAiV2({
      event: 'ai_v2_list', outcome: 'success', httpStatus: 200,
      dbRead: trace.dbRead, durationMs: Date.now() - startedAt,
    });
    const body: ApiResponse<ConversationListData> = { status: 'success', data };
    res.status(200).json(body);
  },

  // POST /api/ai/v2/conversations（DES-V2-08）
  async createConversation(req: Request, res: Response): Promise<void> {
    const startedAt = Date.now();
    const trace = startTrace(res);
    const title = validateTitle(req.body);
    trace.titleLength = [...title].length;
    const data = await aiV2Service.createConversation(title, trace);
    logAiV2({
      event: 'ai_v2_create', outcome: 'success', httpStatus: 201,
      conversationId: trace.conversationId, titleLength: trace.titleLength,
      dbRead: trace.dbRead, durationMs: Date.now() - startedAt,
    });
    const body: ApiResponse<ConversationCreatedData> = { status: 'success', data };
    res.status(201).json(body);
  },

  // GET /api/ai/v2/conversations/:id/turns（DES-V2-09）
  async getTurns(req: Request, res: Response): Promise<void> {
    const startedAt = Date.now();
    const trace = startTrace(res);
    const conversationId = parseConversationId(req.params.id);
    trace.conversationId = conversationId;
    const data = await aiV2Service.getTurns(conversationId, trace);
    logAiV2({
      event: 'ai_v2_turns', outcome: 'success', httpStatus: 200,
      conversationId, dbRead: trace.dbRead, durationMs: Date.now() - startedAt,
    });
    const body: ApiResponse<TurnListData> = { status: 'success', data };
    res.status(200).json(body);
  },

  // POST /api/ai/v2/conversations/:id/turns（DES-V2-10）
  // 手順1〜2（停止の判定・Content-Type・JSON の解析）は aiV2Router で済んでいる
  // 手順3：会話IDの形式 → question の型 → 文字数（ここまで DB も Gemini も使わない）
  async postQuestion(req: Request, res: Response): Promise<void> {
    const startedAt = Date.now();
    const trace = startTrace(res);
    trace.geminiCalled = false;
    const conversationId = parseConversationId(req.params.id);
    trace.conversationId = conversationId;
    const question = validateQuestion(req.body);
    trace.questionLength = [...question].length;

    const data = await aiV2Service.askQuestion(conversationId, question, trace);
    logAiV2({
      event: 'ai_v2_question', outcome: 'success', httpStatus: 201,
      conversationId, contextTurns: trace.contextTurns, questionLength: trace.questionLength,
      source: trace.source, geminiCalled: trace.geminiCalled, dbRead: trace.dbRead,
      durationMs: Date.now() - startedAt,
    });
    const body: ApiResponse<TurnCreatedData> = { status: 'success', data };
    res.status(201).json(body);
  },
};
