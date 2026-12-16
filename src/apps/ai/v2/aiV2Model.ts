import { pool } from '../../../../db'; // db.ts で作成した Neon への接続を利用する（db.ts は変更しない）
import {
  AiSource,
  ContextTurn,
  Conversation,
  DbConversationRow,
  DbTurnRow,
  Turn,
} from './types';

// 1往復の保存に渡す値
export interface NewTurn {
  conversationId: number;
  question: string;
  answer: string;
  source: AiSource;
  model: string | null; // source が 'gemini' のときはモデルID、'demo' のときは null
}

// 1往復の保存の結果
export interface SavedTurn {
  turn: Turn;
  conversationUpdatedAt: string;
}

// 保存のときの待機期限（DES-V2-16）
export interface SaveTimeouts {
  statementTimeoutMs: number; // DB 側（statement_timeout）
  waitMs: number; // アプリ側（接続を借りるところから COMMIT まで）
}

// アプリ側の保存の待機期限を超えた（DB 側で取り消されていない可能性があるときも含む）
export class SaveWaitTimeoutError extends Error {
  constructor() {
    super('save wait timeout');
    this.name = 'SaveWaitTimeout';
  }
}


// ------------------------------
// SQL（doc/ai/v2/02_design.md DES-V2-15・16）
// すべて固定の文で、値はパラメーター（$1 など）で渡す
// ------------------------------

// Q1 会話の一覧：最終更新日時の新しい順。同じ時刻なら会話IDの大きい順
const SQL_LIST_CONVERSATIONS =
  'SELECT id, title, created_at, updated_at FROM ai_v2_conversations ORDER BY updated_at DESC, id DESC LIMIT $1;';

// Q2 会話の作成
const SQL_CREATE_CONVERSATION =
  'INSERT INTO ai_v2_conversations (title) VALUES ($1) RETURNING id, title, created_at, updated_at;';

// Q3 会話の存在確認
const SQL_FIND_CONVERSATION =
  'SELECT id, title, created_at, updated_at FROM ai_v2_conversations WHERE id = $1;';

// Q4 表示用の往復：新しい順に読む（呼び出し側で古い順に並べ直す）
const SQL_RECENT_TURNS =
  'SELECT id, conversation_id, question, answer, source, created_at FROM ai_v2_turns WHERE conversation_id = $1 ORDER BY id DESC LIMIT $2;';

// Q5 文脈の往復：新しい順に読む（呼び出し側で古い順に並べ直す）
const SQL_CONTEXT_TURNS =
  'SELECT question, answer FROM ai_v2_turns WHERE conversation_id = $1 ORDER BY id DESC LIMIT $2;';

// Q6 1往復の保存と、会話の最終更新日時の更新を1つの文で行う（両方成功するか、両方行われないか）
const SQL_SAVE_TURN = `
WITH inserted AS (
  INSERT INTO ai_v2_turns (conversation_id, question, answer, source, model)
  VALUES ($1, $2, $3, $4, $5)
  RETURNING id, conversation_id, question, answer, source, created_at
), touched AS (
  UPDATE ai_v2_conversations c
  SET updated_at = inserted.created_at
  FROM inserted
  WHERE c.id = inserted.conversation_id
  RETURNING c.updated_at
)
SELECT inserted.*, touched.updated_at AS conversation_updated_at
FROM inserted, touched;`;

// このトランザクションの中だけ、1つの文の待機期限を設定する（第3引数 true = トランザクション内だけ）
const SQL_SET_STATEMENT_TIMEOUT = "SELECT set_config('statement_timeout', $1, true);";

type DbSavedTurnRow = DbTurnRow & { conversation_updated_at: Date };


// ai_v2_conversations・ai_v2_turns の操作（DES-V2-02 の Model）
export class AiV2Model {
  private static mapConversation(row: DbConversationRow): Conversation {
    return {
      id: row.id,
      title: row.title,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  }

  private static mapTurn(row: DbTurnRow): Turn {
    return {
      id: row.id,
      conversationId: row.conversation_id,
      question: row.question,
      answer: row.answer,
      source: row.source,
      createdAt: row.created_at.toISOString(),
    };
  }

  // Q1
  async listConversations(limit: number): Promise<Conversation[]> {
    const res = await pool.query<DbConversationRow>(SQL_LIST_CONVERSATIONS, [limit]);
    return res.rows.map(AiV2Model.mapConversation);
  }

  // Q2
  async createConversation(title: string): Promise<Conversation> {
    const res = await pool.query<DbConversationRow>(SQL_CREATE_CONVERSATION, [title]);
    return AiV2Model.mapConversation(res.rows[0]);
  }

  // Q3：見つからなければ null
  async findConversation(id: number): Promise<Conversation | null> {
    const res = await pool.query<DbConversationRow>(SQL_FIND_CONVERSATION, [id]);
    return res.rows[0] ? AiV2Model.mapConversation(res.rows[0]) : null;
  }

  // Q4：新しい順に最大 limit 件
  async findRecentTurns(conversationId: number, limit: number): Promise<Turn[]> {
    const res = await pool.query<DbTurnRow>(SQL_RECENT_TURNS, [conversationId, limit]);
    return res.rows.map(AiV2Model.mapTurn);
  }

  // Q5：新しい順に最大 limit 件
  async findContextTurns(conversationId: number, limit: number): Promise<ContextTurn[]> {
    const res = await pool.query<ContextTurn>(SQL_CONTEXT_TURNS, [conversationId, limit]);
    return res.rows.map((row) => ({ question: row.question, answer: row.answer }));
  }

  // Q6：1往復の保存（DES-V2-16）
  // BEGIN → statement_timeout の設定 → 保存の文 → COMMIT。失敗したら ROLLBACK。最後に必ず接続を返す。
  // アプリ側の待機期限を超えたら SaveWaitTimeoutError を投げ、まだ COMMIT していなければ取り消す。
  async saveTurn(newTurn: NewTurn, timeouts: SaveTimeouts): Promise<SavedTurn> {
    let gaveUp = false; // アプリ側で待つのをやめたか

    const work = (async (): Promise<SavedTurn> => {
      const client = await pool.connect();
      let broken = false;
      try {
        if (gaveUp) throw new SaveWaitTimeoutError(); // 待つのをやめた後に接続が借りられた：何もしない
        await client.query('BEGIN');
        await client.query(SQL_SET_STATEMENT_TIMEOUT, [String(timeouts.statementTimeoutMs)]);
        const res = await client.query<DbSavedTurnRow>(SQL_SAVE_TURN, [
          newTurn.conversationId,
          newTurn.question,
          newTurn.answer,
          newTurn.source,
          newTurn.model,
        ]);
        if (gaveUp) throw new SaveWaitTimeoutError(); // 応答を返せないので確定しない
        await client.query('COMMIT');

        const row = res.rows[0];
        return {
          turn: AiV2Model.mapTurn(row),
          conversationUpdatedAt: row.conversation_updated_at.toISOString(),
        };
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch {
          broken = true; // ROLLBACK もできない接続は、壊れた接続として返す
        }
        throw error;
      } finally {
        client.release(broken ? true : undefined);
      }
    })();
    // 待つのをやめた後に失敗しても、処理されていないエラーでプロセスが止まらないようにする
    work.catch(() => undefined);

    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        gaveUp = true;
        reject(new SaveWaitTimeoutError());
      }, timeouts.waitMs);
    });

    try {
      return await Promise.race([work, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}
