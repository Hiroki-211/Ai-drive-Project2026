// Socket.IO の接続（doc/chat/03_design.md DES-CHAT-008・016・017）
// io() はページを開いたときに1回だけ呼ぶ。再接続しても同じ socket を使う。

const root = document.getElementById('chatRoot');
const ACK_TIMEOUT_MS = 5000;

export const socket = io({
  path: root.dataset.socketPath,
  transports: ['websocket'], // long-polling は使わない
});

// イベントを送り、ack を待つ。待機期限を過ぎたら TIMEOUT として返す（例外にしない）
export async function request(event, payload) {
  if (!socket.connected) {
    return { ok: false, code: 'DISCONNECTED', message: '接続していません。再接続を待っています' };
  }
  try {
    return await socket.timeout(ACK_TIMEOUT_MS).emitWithAck(event, payload);
  } catch {
    return { ok: false, code: 'TIMEOUT', message: 'サーバーから応答がありませんでした。もう一度送信してください' };
  }
}
