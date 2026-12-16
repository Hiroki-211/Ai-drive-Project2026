import { Router } from 'express';
import { QUESTION_MAX_LENGTH, TITLE_MAX_LENGTH } from './aiV2Config';

const aiV2ViewRouter = Router();

// GET /ai/v2/（/ai/v2 も同じ）：AI会話画面を表示する（doc/ai/v2/02_design.md DES-V2-03・04）
// 利用者のデータは埋め込まない。渡すのは上限の定数だけ。停止中も画面は返す（停止の表示は画面の JS が行う）
aiV2ViewRouter.get('/', (_req, res) => {
  res.render('ai/v2/index', {
    titleMaxLength: TITLE_MAX_LENGTH,
    questionMaxLength: QUESTION_MAX_LENGTH,
  });
});

export default aiV2ViewRouter;
