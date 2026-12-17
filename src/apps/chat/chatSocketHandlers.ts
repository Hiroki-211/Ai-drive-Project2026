// Socket.IO のイベント処理（doc/chat/03_design.md DES-CHAT-007・008・013・014・026）
// この段階（TASK-CHAT-C2）では、仮の入室（席を使わない）と投稿を扱う。席は TASK-CHAT-D2 で入れる。
import { Server, Socket } from 'socket.io';
import { CAPACITY, INSTANCE_ID, SOCKET_ROOM } from './chatConfig';
import { ChatError, chatErrors, isDbUnavailable } from './chatErrors';
import { ChatLogEvent, logChat } from './chatLogger';
import * as chatService from './chatService';
import { validateSend } from './chatValidation';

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

export function registerChatSocket(io: Server): void {
  // 接続の失敗（long-polling の要求など）
  io.engine.on('connection_error', (err: { code?: unknown }) => {
    logChat({ event: 'chat_connection_error', outcome: 'error', code: String(err.code ?? '') });
  });

  // 接続ごとの登録は、その socket にだけ行う（接続より長く残るものには登録しない。DES-CHAT-017）
  io.on('connection', (socket: Socket) => {
    logChat({ event: 'chat_connect', outcome: 'success' });

    // 入室（仮）：先に Socket.IO のルームに入り、その後で最新20件を読む。
    // 履歴を読んでいる間に保存された投稿は chat:message で届き、ブラウザが投稿IDで1つにする（DES-CHAT-013）
    handleEvent(socket, 'chat:join', 'chat_join', async () => {
      socket.join(SOCKET_ROOM);
      socket.data.joined = true;
      try {
        const messages = await chatService.loadHistory();
        logChat({ event: 'chat_join', outcome: 'success' });
        return { messages, capacity: CAPACITY, instanceId: INSTANCE_ID };
      } catch (error) {
        socket.leave(SOCKET_ROOM); // 履歴を返せないときは、新着も届けない
        socket.data.joined = false;
        throw error;
      }
    });

    // 投稿：検証 → 保存 → 保存できたものだけを同じルームへ配信（DES-CHAT-014）
    handleEvent(socket, 'chat:send', 'chat_send', async (payload) => {
      if (!socket.data.joined) throw chatErrors.notJoined();
      const input = validateSend(payload); // 1. 検証（DB は使わない）
      const result = await chatService.sendMessage(input); // 2. 保存（失敗すると例外になり、3 に進まない）
      if (!result.duplicated) {
        io.to(SOCKET_ROOM).emit('chat:message', result.message); // 3. 同じルームへ配信（送信者を含む）
      }
      logChat({ event: 'chat_send', outcome: 'success', commentLength: [...input.comment].length });
      return { message: result.message, duplicated: result.duplicated };
    });

    socket.on('disconnect', (reason: string) => {
      logChat({ event: 'chat_disconnect', disconnectReason: reason });
    });
  });
}
