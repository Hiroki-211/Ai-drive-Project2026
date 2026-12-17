// 席（参加状態）の読み書き（doc/chat/03_design.md DES-CHAT-011・018・019）
// 席は DB にだけ置き、プロセス内のメモリで数えない（全インスタンスの合計で定員を守るため）。
// 期限は DB の時刻（NOW()）だけで判定する。すべて固定の SQL で、値はパラメーターで渡す。
import { randomUUID } from 'crypto';
import { PoolClient } from 'pg';
import { pool } from '../../../db'; // db.ts で作成した Neon への接続を利用する（db.ts は変更しない）
import { CAPACITY, SEAT_TTL_SECONDS } from './chatConfig';

export type AcquireResult =
  | { status: 'ok'; seatToken: string; resumed: boolean; seatCount: number }
  | { status: 'full'; seatCount: number };

// S1 の中で使う SQL
const SQL_LOCK_ROOM = 'SELECT id FROM chat_rooms WHERE id = $1 FOR UPDATE;';
const SQL_DELETE_EXPIRED = 'DELETE FROM chat_seats WHERE room_id = $1 AND expires_at <= NOW();';
const SQL_RESUME = `
UPDATE chat_seats
SET seat_token = $1, socket_id = $2, instance_id = $3,
    expires_at = NOW() + make_interval(secs => $4), updated_at = NOW()
WHERE seat_token = $5 AND room_id = $6;`;
const SQL_COUNT = 'SELECT count(*) AS count FROM chat_seats WHERE room_id = $1;';
const SQL_INSERT = `
INSERT INTO chat_seats (room_id, seat_token, socket_id, instance_id, expires_at)
VALUES ($1, $2, $3, $4, NOW() + make_interval(secs => $5));`;

// S2〜S4
const SQL_IS_VALID = 'SELECT 1 FROM chat_seats WHERE seat_token = $1 AND room_id = $2 AND expires_at > NOW();';
const SQL_EXTEND = `
UPDATE chat_seats
SET expires_at = NOW() + make_interval(secs => $3), updated_at = NOW()
WHERE seat_token = $1 AND room_id = $2 AND expires_at > NOW();`;
const SQL_RELEASE = 'DELETE FROM chat_seats WHERE seat_token = $1;';

async function countSeats(client: PoolClient, roomId: string): Promise<number> {
  const res = await client.query<{ count: string }>(SQL_COUNT, [roomId]);
  return Number(res.rows[0].count); // count(*) は文字列で返る
}

// S1 席の確保（1つのトランザクション）
// 1. ルームの行をロックし、同じルームの入室を1つずつ処理する（同時に来ても定員を超えない）
// 2. 期限切れの席を回収する
// 3. resumeToken があれば、その席を引き継ぐ（同じタブの再接続。トークンは新しくする）
// 4〜5. 数えて、定員未満なら新しい席を作る。定員なら何もせずに 'full'
export async function acquireSeat(
  roomId: string,
  socketId: string,
  instanceId: string,
  resumeToken: string | null,
): Promise<AcquireResult> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL statement_timeout = '3s'");
    await client.query("SET LOCAL lock_timeout = '2s'");

    const room = await client.query(SQL_LOCK_ROOM, [roomId]);
    if (room.rowCount === 0) throw new Error('chat room not found'); // SQL の適用漏れ（INTERNAL_ERROR になる）

    await client.query(SQL_DELETE_EXPIRED, [roomId]);

    const newToken = randomUUID();
    if (resumeToken) {
      const resumed = await client.query(SQL_RESUME, [newToken, socketId, instanceId, SEAT_TTL_SECONDS, resumeToken, roomId]);
      if (resumed.rowCount === 1) {
        const count = await countSeats(client, roomId);
        await client.query('COMMIT');
        return { status: 'ok', seatToken: newToken, resumed: true, seatCount: count };
      }
    }

    const count = await countSeats(client, roomId); // 2 の後なので、すべて期限内の席
    if (count >= CAPACITY) {
      await client.query('ROLLBACK');
      return { status: 'full', seatCount: count };
    }

    await client.query(SQL_INSERT, [roomId, newToken, socketId, instanceId, SEAT_TTL_SECONDS]);
    await client.query('COMMIT');
    return { status: 'ok', seatToken: newToken, resumed: false, seatCount: count + 1 };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined); // ROLLBACK の失敗で元のエラーを隠さない
    throw error;
  } finally {
    client.release(); // pool は max 2 なので、必ず返す
  }
}

// S2 席が期限内か
export async function isSeatValid(seatToken: string, roomId: string): Promise<boolean> {
  const res = await pool.query(SQL_IS_VALID, [seatToken, roomId]);
  return res.rows.length > 0;
}

// S3 席の期限を「今から60秒後」に延ばす。期限切れ・存在しない席なら false
export async function extendSeat(seatToken: string, roomId: string): Promise<boolean> {
  const res = await pool.query(SQL_EXTEND, [seatToken, roomId, SEAT_TTL_SECONDS]);
  return res.rowCount === 1;
}

// S4 席の解放
export async function releaseSeat(seatToken: string): Promise<void> {
  await pool.query(SQL_RELEASE, [seatToken]);
}
