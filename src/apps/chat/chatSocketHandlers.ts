// Socket.IO のイベント処理（doc/chat/03_design.md DES-CHAT-007・008・013・014・016・018・026）
// 入室・投稿・延長・同期・切断で、DB の席を使う。
import { Server, Socket } from 'socket.io';
import { CAPACITY, INSTANCE_ID, SEAT_TTL_SECONDS, SOCKET_ROOM } from './chatConfig';
import { ChatError, chatErrors, isDbUnavailable } from './chatErrors';
import { ChatLogEvent, logChat } from './chatLogger';
import * as chatService from './chatService';
import { parseResumeToken, validateAfterId, validateSend } from './chatValidation';

type Ack = (body: object) => void;
type Handler = (payload: unknown) => Promise<object>;

// 例外を ack で返すエラーに変える。内部の情報（メッセージ・SQL）は画面に出さない
function toChatError(error: unknown): ChatError {
  if (error instanceof ChatError) return error;
  if (isDbUnavailable(error)) return chatErrors.dbUnavailable();
  return chatErrors.internal();
}

// ack を呼ぶところでも例外を外に出さない（切断済みなど）
function safeAck(ack: Ack, body: object): void {
  try {
    ack(body);
  } catch {
    // 何もしない
  }
}

// すべてのイベントをこの関数で登録する（DES-CHAT-026）
// - 最後の引数が ack でなければ、ログだけ出して何もしない
// - handler の例外は捕まえてログに出し、ack で { ok: false, code, message } を返す
// - 成功のときは { ok: true, ...handler の結果 } を返す（成功のログは handler の中で必要なものだけ出す）
export function handleEvent(socket: Socket, event: string, logEvent: ChatLogEvent, handler: Handler): void {
  socket.on(event, async (...args: unknown[]) => {
    const ack = args[args.length - 1];
    if (typeof ack !== 'function') {
      logChat({ event: logEvent, outcome: 'error', code: 'BAD_REQUEST' });
      return;
    }

    const started = Date.now();
    try {
      const result = await handler(args.length > 1 ? args[0] : undefined);
      safeAck(ack as Ack, { ok: true, ...result });
    } catch (error) {
      const chatError = toChatError(error);
      const unexpected = !(error instanceof ChatError);
      const rawCode = (error as { code?: unknown })?.code;
      logChat({
        event: logEvent,
        outcome: chatError.code === 'ROOM_FULL' ? 'rejected' : 'error',
        code: chatError.code,
        durationMs: Date.now() - started,
        // 予期しないエラーのときだけ：エラーの名前と、pg などのエラーコード（メッセージは出さない）
        errorName: unexpected && error instanceof Error ? error.name : undefined,
        dbErrorCode: unexpected && typeof rawCode === 'string' ? rawCode : undefined,
      });
      safeAck(ack as Ack, { ok: false, code: chatError.code, message: chatError.message, field: chatError.field });
    }
  });
}

// この接続が持つ席のトークン（なければ NOT_JOINED）
function requireSeat(socket: Socket): string {
  const token = socket.data.seatToken as string | undefined;
  if (!token) throw chatErrors.notJoined();
  return token;
}

// 席を失った接続を、ルームから外す（新着も届かなくなる）
function dropSeat(socket: Socket): void {
  socket.data.seatToken = undefined;
  socket.leave(SOCKET_ROOM);
}

// SEAT_LOST のときは、例外を返す前にルームから外す
async function withSeat<T>(socket: Socket, run: (seatToken: string) => Promise<T>): Promise<T> {
  const token = requireSeat(socket);
  try {
    return await run(token);
  } catch (error) {
    if (error instanceof ChatError && error.code === 'SEAT_LOST') dropSeat(socket);
    throw error;
  }
}

const KNOWN_EVENTS = new Set(['chat:join', 'chat:send', 'chat:heartbeat', 'chat:sync']);

export function registerChatSocket(io: Server): void {
  // 接続の失敗（long-polling の要求など）
  io.engine.on('connection_error', (err: { code?: unknown }) => {
    logChat({ event: 'chat_connection_error', outcome: 'error', code: String(err.code ?? '') });
  });

  // 接続ごとの登録は、その socket にだけ行う（接続より長く残るものには登録しない。DES-CHAT-017）
  // 接続しただけでは席もルームもない。入室（chat:join）が成功して初めて、投稿・新着の受信ができる（DES-CHAT-007）
  io.on('connection', (socket: Socket) => {
    logChat({ event: 'chat_connect', outcome: 'success' });

    // 知らないイベントはログだけ（処理しない）
    socket.onAny((event: string) => {
      if (!KNOWN_EVENTS.has(event)) logChat({ event: 'chat_unknown_event', outcome: 'error', code: 'BAD_REQUEST' });
    });

    // 入室：席の確保 → ルームに参加 → 最新20件（DES-CHAT-013）
    // ルームに先に入るので、履歴を読んでいる間に保存された投稿も chat:message で届く（ブラウザが投稿IDで1つにする）
    handleEvent(socket, 'chat:join', 'chat_join', async (payload) => {
      // すでに席を持つ接続の再入室（再試行など）は、自分の席を引き継ぐ（2席使わない）
      const resumeToken = (socket.data.seatToken as string | undefined) ?? parseResumeToken(payload);
      const seat = await chatService.acquire(socket.id, resumeToken);
      if (seat.status === 'full') {
        dropSeat(socket); // 席・履歴・ルームのどれも与えない
        throw chatErrors.roomFull(); // ログ（outcome: rejected）は handleEvent が出す
      }

      socket.data.seatToken = seat.seatToken;
      socket.join(SOCKET_ROOM);
      try {
        const messages = await chatService.loadHistory();
        logChat({ event: 'chat_join', outcome: 'success', seatCount: seat.seatCount, resumed: seat.resumed });
        return { seatToken: seat.seatToken, resumed: seat.resumed, messages, capacity: CAPACITY, instanceId: INSTANCE_ID };
      } catch (error) {
        // 履歴を返せないときは、席だけを残さない（新着も届けない）
        dropSeat(socket);
        await chatService.leave(seat.seatToken).catch(() => undefined);
        throw error;
      }
    });

    // 投稿：席の確認 → 検証 → 席が期限内か（DB）→ 保存 → 保存できたものだけを同じルームへ配信（DES-CHAT-014）
    handleEvent(socket, 'chat:send', 'chat_send', async (payload) => {
      requireSeat(socket); // 入室していない接続は、検証もせずに拒否
      const input = validateSend(payload); // DB は使わない
      const result = await withSeat(socket, (token) => chatService.sendMessage(token, input)); // 失敗すると配信に進まない
      if (!result.duplicated) {
        io.to(SOCKET_ROOM).emit('chat:message', result.message); // 同じルームへ配信（送信者を含む）
      }
      logChat({ event: 'chat_send', outcome: 'success', commentLength: [...input.comment].length });
      return { message: result.message, duplicated: result.duplicated };
    });

    // 席の延長（ブラウザが20秒ごとに送る）。成功のログは出さない（多すぎるため）
    handleEvent(socket, 'chat:heartbeat', 'chat_heartbeat', async () => {
      await withSeat(socket, (token) => chatService.heartbeat(token));
      return { expiresInMs: SEAT_TTL_SECONDS * 1000 };
    });

    // 同期（ブラウザが2秒ごとに送る）：別のインスタンスで保存された投稿も DB から返す（DES-CHAT-015）
    // 成功のログは出さない（2秒ごとで多すぎるため。DES-CHAT-028）。失敗は handleEvent がログに出す
    handleEvent(socket, 'chat:sync', 'chat_sync', async (payload) => {
      requireSeat(socket); // 入室していない接続は、検証もせずに拒否
      const afterId = validateAfterId(payload);
      return withSeat(socket, (token) => chatService.syncMessages(token, afterId));
    });

    // 切断：席を解放する。失敗してもログだけ（期限切れで回収される。DES-CHAT-019）
    socket.on('disconnect', async (reason: string) => {
      const token = socket.data.seatToken as string | undefined;
      socket.data.seatToken = undefined;
      logChat({ event: 'chat_disconnect', disconnectReason: reason });
      if (!token) return;
      try {
        await chatService.leave(token);
      } catch (error) {
        const rawCode = (error as { code?: unknown })?.code;
        logChat({
          event: 'chat_disconnect',
          outcome: 'error',
          errorName: error instanceof Error ? error.name : 'unknown',
          dbErrorCode: typeof rawCode === 'string' ? rawCode : undefined,
        });
      }
    });
  });
}
