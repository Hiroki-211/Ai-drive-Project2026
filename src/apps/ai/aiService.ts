import { aiConfig, HISTORY_LIMIT } from './aiConfig';
import { aiErrors } from './aiErrors';
import { AiModel } from './aiModel';
import { AiHistoryData } from './types';

// DBに接続できないエラーかどうかを判定する（TODO の todoRouter.ts と同じ基準）
function isDbUnavailable(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code;
  if (typeof code !== 'string') return false;
  return (
    ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN'].includes(code) ||
    code.startsWith('08') || // PostgreSQL: connection_exception
    code === '57P01' // PostgreSQL: admin_shutdown
  );
}

// 業務の処理（doc/ai/spec.md 2.2）。HTTP（req・res）は扱わない
export class AiService {
  constructor(private readonly model: AiModel = new AiModel()) {}

  // 履歴の取得（DES-AI-005）。AI機能がOFFのときは、ここに来る前に aiRouter が応答する
  async getHistory(): Promise<AiHistoryData> {
    try {
      const items = await this.model.findRecent(HISTORY_LIMIT);
      return { aiEnabled: aiConfig.enabled, items };
    } catch (error) {
      if (isDbUnavailable(error)) throw aiErrors.dbUnavailable();
      throw error; // それ以外はエラーハンドラで500にする
    }
  }
}
