import { Router } from 'express';

const aiViewRouter = Router();

// GET /ai: AI質問画面を表示する（利用者のデータは埋め込まない）
aiViewRouter.get('/', (_req, res) => {
  res.render('ai/index');
});

export default aiViewRouter;
