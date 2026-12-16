// チャット画面の入口（doc/chat/03_design.md DES-CHAT-005・017）
// この段階（TASK-CHAT-A4）では、WebSocket で接続し、接続状態を表示するだけ。
// 表示は textContent だけを使う。

const root = document.getElementById('chatRoot');
const statusText = document.getElementById('chatStatus');

// io() はページを開いたときに1回だけ呼ぶ。再接続しても同じ socket を使う
const socket = io({
  path: root.dataset.socketPath,
  transports: ['websocket'], // long-polling は使わない
});

// イベントは読み込み時に1回だけ登録する（connect の中で登録しない）
socket.on('connect', () => {
  statusText.textContent = '接続しました';
});

socket.on('disconnect', () => {
  statusText.textContent = '接続が切れました。再接続しています';
});

socket.on('connect_error', () => {
  statusText.textContent = 'チャットサーバーに接続できません。再接続しています';
});
