import { Request, Response } from 'express';
import { AiService } from './aiService';
import { logAi } from './aiLogger';
import { AiHistoryData, ApiResponse } from './types';

const aiService = new AiService();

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
};
