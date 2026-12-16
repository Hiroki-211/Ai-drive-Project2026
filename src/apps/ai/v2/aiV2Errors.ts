// AI質問アプリ V2 のエラーの種類（doc/ai/v2/02_design.md DES-V2-12）
// V1 の AiError と同じクラス・同じ形式で返す。V1 にない種類だけをここで定義する。
// message は画面にそのまま表示する文言なので、内部情報を含めない。
import { AiError } from '../aiErrors';
import { QUESTION_MAX_LENGTH, TITLE_MAX_LENGTH } from './aiV2Config';

export const aiV2Errors = {
  invalidTitle: () =>
    new AiError(400, 'BAD_REQUEST', 'titleを文字列で指定してください'),
  titleValidation: () =>
    new AiError(422, 'VALIDATION_ERROR', `会話名は1文字以上${TITLE_MAX_LENGTH}文字以内で入力してください`),
  questionValidation: () =>
    new AiError(422, 'VALIDATION_ERROR', `質問は1文字以上${QUESTION_MAX_LENGTH}文字以内で入力してください`),
  conversationNotFound: () =>
    new AiError(404, 'NOT_FOUND', '指定された会話が見つかりません'),
  // V2 の停止中（公開環境など）。4つの API すべてで返す（DES-V2-17・20）
  stopped: () =>
    new AiError(503, 'AI_UNAVAILABLE', '現在、AI会話機能（V2）は停止しています'),
};
