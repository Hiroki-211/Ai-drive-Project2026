import { Request, Response } from 'express';
import { QUESTION_MAX_LENGTH } from './aiConfig';
import { aiErrors } from './aiErrors';
import { AiService } from './aiService';
import { logAi } from './aiLogger';
import { AiHistoryData, AiQuestionResult, ApiResponse } from './types';

const aiService = new AiService();

// 質問を検証し、前後の空白を除いた質問を返す（doc/ai/spec.md 4.2 の手順4・5）
// 文字数はコードポイント単位で数える（絵文字などを1文字として数える）
function validateQuestion(body: unknown): string {
  const question: unknown = (body as { question?: unknown } | undefined)?.question;
  if (typeof question !== 'string') {
    throw aiErrors.invalidQuestion(); // 400
  }

  const trimmed = question.trim();
  const length = [...trimmed].length;
  if (length < 1 || length > QUESTION_MAX_LENGTH) {
    throw aiErrors.validation(QUESTION_MAX_LENGTH); // 422
  }
  return trimmed;
}

// リクエストの取り出し・検証と、レスポンスの形を担う（doc/ai/spec.md 2.2）
// 例外は投げたままにし、レスポンスへの変換は aiRouter のエラーハンドラに任せる（Express 5 は async の例外を自動で渡す）
export const aiController = {
  // GET /api/v1/ai/questions（DES-AI-005）
  async getHistory(_req: Request, res: Response): Promise<void> {
    const startedAt = Date.now();
    const data = await aiService.getHistory();
    logAi({
      event: 'ai_history', outcome: 'success', httpStatus: 200,
      dbRead: true, durationMs: Date.now() - startedAt,
    });
    const body: ApiResponse<AiHistoryData> = { status: 'success', data };
    res.status(200).json(body);
  },

  // POST /api/v1/ai/questions（DES-AI-006）
  // 手順1〜3（ON/OFF・Content-Type・JSON解析）は aiRouter で済んでいる
  async postQuestion(req: Request, res: Response): Promise<void> {
    const startedAt = Date.now();
    const question = validateQuestion(req.body);
    const { data, saveFailure } = await aiService.answerQuestion(question);
    logAi({
      event: 'ai_question', outcome: data.saved ? 'success' : 'partial', httpStatus: 200,
      source: data.source, geminiCalled: data.source === 'gemini', saved: data.saved,
      questionLength: [...question].length, durationMs: Date.now() - startedAt,
      errorName: saveFailure?.errorName, dbErrorCode: saveFailure?.dbErrorCode, // 部分成功の理由（メッセージは出さない）
    });
    const body: ApiResponse<AiQuestionResult> = { status: 'success', data };
    res.status(200).json(body);
  },
};
