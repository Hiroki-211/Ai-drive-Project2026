// 画面の描画（doc/chat/03_design.md DES-CHAT-004・005・023）
// 利用者の値は textContent だけで表示する。innerHTML などは使わない。

const list = document.getElementById('chatMessages');
const emptyText = document.getElementById('chatEmpty');
const statusText = document.getElementById('chatStatus');
const instanceText = document.getElementById('chatInstance');
const errorText = document.getElementById('chatError');
const form = document.getElementById('chatForm');
const notices = {
  full: document.getElementById('chatFull'),
  unavailable: document.getElementById('chatUnavailable'),
  failed: document.getElementById('chatFailed'),
};
const unavailableText = document.getElementById('chatUnavailableText');

const timeFormat = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

// 投稿1件分の <li> を作る
function createItem(message) {
  const item = document.createElement('li');
  item.className = 'chat-message';

  const name = document.createElement('span');
  name.className = 'chat-message-name';
  name.textContent = message.userName; // タグとして解釈されない

  const time = document.createElement('time');
  time.className = 'chat-message-time';
  time.dateTime = message.createdAt;
  const date = new Date(message.createdAt);
  time.textContent = Number.isNaN(date.getTime()) ? '' : timeFormat.format(date);

  const comment = document.createElement('p');
  comment.className = 'chat-message-comment';
  comment.textContent = message.comment; // 改行は CSS の pre-wrap で表示する

  item.append(name, time, comment);
  return item;
}

// 一覧を描き直す（最大100件なので毎回作り直す）
export function renderMessages(messages) {
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  list.replaceChildren(...messages.map(createItem));
  emptyText.hidden = list.hidden || messages.length > 0;
  // 一番下を見ていたときだけ、新しい投稿まで送る（上の投稿を読んでいる人の邪魔をしない）
  if (atBottom) list.scrollTop = list.scrollHeight;
}

// 一覧とフォームの表示・非表示
export function showRoom(visible) {
  const wasHidden = list.hidden;
  list.hidden = !visible;
  form.hidden = !visible;
  emptyText.hidden = !visible || list.children.length > 0;
  if (visible && wasHidden) list.scrollTop = list.scrollHeight;
}

// 案内（'full'・'unavailable'・'failed'・null）。1つだけ表示する
export function showNotice(kind, message) {
  for (const [name, element] of Object.entries(notices)) element.hidden = name !== kind;
  if (kind === 'unavailable') {
    unavailableText.textContent = message || '現在チャットを利用できません。時間をおいて再度お試しください。';
  }
}

export function showStatus(message) {
  statusText.textContent = message;
}

export function showError(message) {
  errorText.textContent = message ?? '';
}

// 接続先のインスタンス（確認用。URL に ?debug=1 があるときだけ）
export function showInstance(instanceId) {
  const debug = new URLSearchParams(location.search).get('debug') === '1';
  instanceText.hidden = !debug || !instanceId;
  instanceText.textContent = debug && instanceId ? `接続先: ${instanceId}` : '';
}
