// Socket.IO の接続とタイマー（doc/chat/03_design.md DES-CHAT-008・016・017）
// io() はページを開いたときに1回だけ呼ぶ。再接続しても同じ socket を使う。

const root = document.getElementById('chatRoot');
const ACK_TIMEOUT_MS = 5000;
const HEARTBEAT_INTERVAL_MS = Number(root.dataset.heartbeatIntervalMs);

export const socket = io({
  path: root.dataset.socketPath,
  transports: ['websocket'], // long-polling は使わない
  reconnection: true,
  reconnectionAttempts: 10, // 10回失敗したら reconnect_failed
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  randomizationFactor: 0.5, // 全員が同時に再接続しないように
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

// ------------------------------
// タイマー（変数1つずつで持ち、開始の前に必ず止める。二重に動かさない）
// ------------------------------
const SYNC_INTERVAL_MS = Number(root.dataset.syncIntervalMs);
let heartbeatTimer = null;
let syncTimer = null;

export function startTimers(onHeartbeat, onSync) {
  stopTimers();
  heartbeatTimer = setInterval(onHeartbeat, HEARTBEAT_INTERVAL_MS);
  syncTimer = setInterval(onSync, SYNC_INTERVAL_MS);
}

export function stopTimers() {
  clearInterval(heartbeatTimer);
  clearInterval(syncTimer);
  heartbeatTimer = null;
  syncTimer = null;
}
