import { Router } from 'express';
import { QUESTION_MAX_LENGTH } from './aiConfig';

const aiViewRouter = Router();

// GET /ai: AI質問画面を表示する（利用者のデータは埋め込まない。渡すのは設定の定数だけ）
aiViewRouter.get('/', (_req, res) => {
  res.render('ai/index', { questionMaxLength: QUESTION_MAX_LENGTH });
});

export default aiViewRouter;
