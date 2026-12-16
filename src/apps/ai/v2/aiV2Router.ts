import express, { NextFunction, Request, Response, Router } from 'express';
import { AiError, aiErrors, toErrorBody } from '../aiErrors';
import { aiV2Config, BODY_LIMIT } from './aiV2Config';
import { aiV2Controller } from './aiV2Controller';
import { aiV2Errors } from './aiV2Errors';
import { AiV2LogEvent, logAiV2 } from './aiV2Logger';
import { AiV2Trace } from './types';

// API（index.ts で /api/ai/v2 にマウントされる）
// 登録の順番は doc/ai/v2/02_design.md DES-V2-18 のとおり
const aiV2Router = Router();


// ------------------------------
// 共通処理
// ------------------------------

function sendAiError(res: Response, error: AiError): void {
  res.status(error.status).json(toErrorBody(error));
}

// 4つの API のどれに当たるか（ログの event）。それ以外のパスはログに出さない
function logEventFor(req: Request): AiV2LogEvent | undefined {
  if (/^\/conversations\/?$/.test(req.path)) {
    if (req.method === 'GET') return 'ai_v2_list';
    if (req.method === 'POST') return 'ai_v2_create';
  }
  if (/^\/conversations\/[^/]+\/turns\/?$/.test(req.path)) {
    if (req.method === 'GET') return 'ai_v2_turns';
    if (req.method === 'POST') return 'ai_v2_question';
  }
  return undefined;
}


// ------------------------------
// 1. 停止の判定（すべてのメソッド・パス。DES-V2-17・20）
//    停止中は、JSON の解析・DB・Gemini より前に 503 を返す
// ------------------------------
aiV2Router.use((req: Request, res: Response, next: NextFunction) => {
  if (aiV2Config.enabled) {
    next();
    return;
  }

  const error = aiV2Errors.stopped();
  const event = logEventFor(req);
  if (event) {
    logAiV2({
      event, outcome: 'error', httpStatus: error.status, errorCode: error.code,
      dbRead: false, geminiCalled: false,
    });
  }
  sendAiError(res, error);
});


// ------------------------------
// 2. POST の Content-Type の確認
//    全体の express.urlencoded がフォーム形式を解析済みでも、ここで拒否する
// ------------------------------
aiV2Router.use((req: Request, _res: Response, next: NextFunction) => {
  if (req.method === 'POST' && !req.is('application/json')) {
    next(aiErrors.unsupportedContentType());
    return;
  }
  next();
});


// ------------------------------
// 3. JSON の解析（V2 の Router の中だけ。16 KiB まで）
// ------------------------------
aiV2Router.use(express.json({ limit: BODY_LIMIT }));


// ------------------------------
// 4. ルート
// ------------------------------
aiV2Router.get('/conversations', aiV2Controller.listConversations); // 会話の一覧
aiV2Router.post('/conversations', aiV2Controller.createConversation); // 会話の作成
aiV2Router.get('/conversations/:id/turns', aiV2Controller.getTurns); // 往復の取得
aiV2Router.post('/conversations/:id/turns', aiV2Controller.postQuestion); // 質問の送信


// ------------------------------
// 5. Router 内の 404（/api/ai/v2 配下だけ）
// ------------------------------
aiV2Router.use((_req: Request, res: Response) => {
  sendAiError(res, aiErrors.notFound());
});


// ------------------------------
// 6. Router 内のエラーハンドラ
// ------------------------------
aiV2Router.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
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
  const trace = (res.locals.aiV2Trace ?? {}) as AiV2Trace;
  const isUnexpected = !(error instanceof AiError) && aiError.code === 'INTERNAL_ERROR';
  const rawCode = (error as { code?: unknown })?.code;
  const event = logEventFor(req);
  if (event) {
    // 400・404・422 は Gemini を呼ぶ前のエラーなので、geminiCalled は必ず false
    const geminiCalled = aiError.status < 500 ? false : (aiError.geminiCalled ?? trace.geminiCalled ?? false);
    logAiV2({
      event,
      outcome: 'error',
      httpStatus: aiError.status,
      errorCode: aiError.code,
      upstreamStatus: aiError.upstreamStatus,
      conversationId: trace.conversationId,
      contextTurns: trace.contextTurns,
      questionLength: trace.questionLength,
      titleLength: trace.titleLength,
      source: trace.source,
      geminiCalled,
      dbRead: trace.dbRead ?? false,
      errorName: trace.errorName ?? (isUnexpected && error instanceof Error ? error.name : undefined),
      dbErrorCode: trace.dbErrorCode ?? (isUnexpected && typeof rawCode === 'string' ? rawCode : undefined),
    });
  }

  sendAiError(res, aiError);
});

export default aiV2Router;
