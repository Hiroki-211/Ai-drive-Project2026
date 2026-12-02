import express, { NextFunction, Request, Response, Router } from 'express';
import { aiConfig, BODY_LIMIT } from './aiConfig';
import { aiController } from './aiController';
import { AiError, aiErrors, toErrorBody } from './aiErrors';
import { logAi } from './aiLogger';
import { AiHistoryData, ApiResponse } from './types';

// API（index.tsで /api/v1/ai にマウントされる）
// 登録の順番は doc/ai/spec.md 6.2（DES-AI-011）のとおり
const aiRouter = Router();


// ------------------------------
// 共通処理
// ------------------------------

function sendAiError(res: Response, error: AiError): void {
  res.status(error.status).json(toErrorBody(error));
}

// GET はログの event を ai_history、それ以外は ai_question にする
function logEventFor(req: Request): 'ai_history' | 'ai_question' {
  return req.method === 'GET' ? 'ai_history' : 'ai_question';
}


// ------------------------------
// 1. ON/OFFの確認（GET・POST /questions）
//    OFFのとき、GET はDBを読まずに空の一覧を返し、POST はJSON解析とAI呼び出しの前に503を返す
// ------------------------------
aiRouter.use('/questions', (req: Request, res: Response, next: NextFunction) => {
  if (aiConfig.enabled) {
    next();
    return;
  }

  if (req.method === 'GET') {
    const body: ApiResponse<AiHistoryData> = { status: 'success', data: { aiEnabled: false, items: [] } };
    logAi({ event: 'ai_history', outcome: 'success', httpStatus: 200, dbRead: false });
    res.status(200).json(body);
    return;
  }

  if (req.method === 'POST') {
    const error = aiErrors.unavailable();
    logAi({
      event: 'ai_question', outcome: 'error', httpStatus: error.status,
      errorCode: error.code, geminiCalled: false,
    });
    sendAiError(res, error);
    return;
  }

  next(); // それ以外のメソッドは404へ
});


// ------------------------------
// 2. POST の Content-Type の確認
//    全体の express.urlencoded がフォーム形式を解析済みでも、ここで拒否する
// ------------------------------
aiRouter.post('/questions', (req: Request, _res: Response, next: NextFunction) => {
  if (!req.is('application/json')) {
    next(aiErrors.unsupportedContentType());
    return;
  }
  next();
});


// ------------------------------
// 3. JSON解析（AI Router の中だけ）
// ------------------------------
aiRouter.use(express.json({ limit: BODY_LIMIT }));


// ------------------------------
// 4. ルート
// ------------------------------
aiRouter.get('/questions', aiController.getHistory); // 履歴の取得
aiRouter.post('/questions', aiController.postQuestion); // 質問の送信


// ------------------------------
// 5. Router 内の404（/api/v1/ai 配下だけ）
// ------------------------------
aiRouter.use((_req: Request, res: Response) => {
  sendAiError(res, aiErrors.notFound());
});


// ------------------------------
// 6. Router 内のエラーハンドラ
// ------------------------------
aiRouter.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const type = (error as { type?: unknown })?.type;
  let aiError: AiError;
  if (error instanceof AiError) {
    aiError = error;
  } else if (type === 'entity.parse.failed') {
    aiError = aiErrors.invalidJson();
  } else if (type === 'entity.too.large') {
    aiError = aiErrors.payloadTooLarge();
  } else {
    aiError = aiErrors.internal();
  }

  // ログはエラーの名前とコードだけ（メッセージやスタックトレースは出さない）
  const isUnexpected = !(error instanceof AiError) && aiError.code === 'INTERNAL_ERROR';
  const rawCode = (error as { code?: unknown })?.code;
  const event = logEventFor(req);
  // 400・404・422 は Gemini を呼ぶ前のエラーなので、geminiCalled は必ず false（REQ-AI-F003）
  const beforeAi = event === 'ai_question' && aiError.status < 500;
  logAi({
    event,
    outcome: 'error',
    httpStatus: aiError.status,
    errorCode: aiError.code,
    upstreamStatus: aiError.upstreamStatus,
    geminiCalled: beforeAi ? false : aiError.geminiCalled, // 5xx は Service・geminiClient が設定した値
    errorName: isUnexpected && error instanceof Error ? error.name : undefined,
    dbErrorCode: isUnexpected && typeof rawCode === 'string' ? rawCode : undefined, // pg のエラーコードなど
  });

  sendAiError(res, aiError);
});

export default aiRouter;
