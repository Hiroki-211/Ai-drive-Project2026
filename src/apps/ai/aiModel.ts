import { pool } from '../../../db'; // db.tsで作成したNeonへの接続を利用する
import { AiQaLog, AiSource, DbAiQaLogRow } from './types';

// ai_qa_logs への保存に渡す値
export interface NewAiQaLog {
  question: string;
  answer: string;
  source: AiSource;
  model: string | null; // source が 'gemini' のときはモデルID、'demo' のときは null
}

// 保存した結果（INSERT ... RETURNING）
export interface SavedAiQaLog {
  id: number;
  createdAt: string;
}

// ai_qa_logs の操作（doc/ai/spec.md 5.3 / DES-AI-009・015）
// SQLは固定の文だけを使い、値はすべてパラメーター（$1 など）で渡す
export class AiModel {
  // DBの行（snake_case）をAPI用のオブジェクト（camelCase）に変換する
  private static mapToAiQaLog(row: DbAiQaLogRow): AiQaLog {
    return {
      id: row.id,
      question: row.question,
      answer: row.answer,
      source: row.source,
      createdAt: row.created_at.toISOString(),
    };
  }

  // 履歴の取得：新しい順に最大 limit 件
  async findRecent(limit: number): Promise<AiQaLog[]> {
    const res = await pool.query<DbAiQaLogRow>(
      'SELECT id, question, answer, source, created_at FROM ai_qa_logs ORDER BY id DESC LIMIT $1;',
      [limit]
    );
    return res.rows.map(AiModel.mapToAiQaLog);
  }

  // 保存：作成された行のIDと作成日時を返す
  async create(log: NewAiQaLog): Promise<SavedAiQaLog> {
    const res = await pool.query<{ id: number; created_at: Date }>(
      'INSERT INTO ai_qa_logs (question, answer, source, model) VALUES ($1, $2, $3, $4) RETURNING id, created_at;',
      [log.question, log.answer, log.source, log.model]
    );
    const row = res.rows[0];
    return { id: row.id, createdAt: row.created_at.toISOString() };
  }
}
