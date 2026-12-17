// チャット画面の入口（doc/chat/03_design.md DES-CHAT-005・013・014・017・022）
// この段階（TASK-CHAT-C3）では、接続 → 入室（仮）→ 履歴の表示 → 投稿・新着の表示を行う。
// 満席・利用不可・再試行・再接続時の席の引き継ぎは TASK-CHAT-D3 で足す。
import { request, socket } from './chatConnection.js';
import { addMessages, getMessages } from './chatMessageStore.js';
import { renderMessages, showError, showInstance, showRoom, showStatus } from './chatView.js';

const root = document.getElementById('chatRoot');
const form = document.getElementById('chatForm');
const nameInput = document.getElementById('chatUserName');
const commentInput = document.getElementById('chatComment');
const commentCount = document.getElementById('chatCommentCount');
const sendButton = document.getElementById('chatSend');

const USER_NAME_MAX = Number(root.dataset.userNameMax);
const COMMENT_MAX = Number(root.dataset.commentMax);
const USER_NAME_KEY = 'chatUserName';

let joined = false; // 入室中か
let sending = false; // 送信中か（二重送信を防ぐ）
let pendingId = null; // 応答がなかった投稿を、同じIDで再送するため

// ------------------------------
// 入力の確認（サーバーと同じ規則。サーバーの検証が正）
// ------------------------------
const countChars = (value) => [...value].length; // 絵文字などを1文字として数える

function normalizedComment() {
  return commentInput.value.replace(/\r\n?/g, '\n').trim();
}

function isValidInput() {
  const name = nameInput.value.trim();
  const nameLength = countChars(name);
  const commentLength = countChars(normalizedComment());
  return (
    nameLength >= 1 && nameLength <= USER_NAME_MAX && !/[\r\n]/.test(name) &&
    commentLength >= 1 && commentLength <= COMMENT_MAX
  );
}

function updateForm() {
  const length = countChars(normalizedComment());
  commentCount.textContent = `${length} / ${COMMENT_MAX}`;
  commentCount.classList.toggle('is-over', length > COMMENT_MAX);
  sendButton.disabled = !joined || sending || !isValidInput();
}

// ------------------------------
// 入室（仮）
// ------------------------------
async function join() {
  joined = false;
  updateForm();
  showStatus('入室しています…');
  const res = await request('chat:join', {});
  if (!res.ok) {
    showStatus('入室できませんでした');
    showError(res.message);
    return;
  }
  addMessages(res.messages); // 入室中に届いた新着と、投稿IDで1つにする
  renderMessages(getMessages());
  showInstance(res.instanceId);
  showRoom(true);
  showStatus('入室しました');
  showError('');
  joined = true;
  updateForm();
}

// ------------------------------
// 投稿
// ------------------------------
async function send() {
  if (!joined || sending || !isValidInput()) return;
  sending = true;
  updateForm();
  pendingId ??= crypto.randomUUID();

  const res = await request('chat:send', {
    clientMessageId: pendingId,
    userName: nameInput.value,
    comment: commentInput.value,
  });

  if (res.ok) {
    pendingId = null;
    commentInput.value = ''; // ユーザー名は残す
    addMessages([res.message]); // chat:message でも届くが、投稿IDで1つになる
    renderMessages(getMessages());
    showError('');
    try {
      localStorage.setItem(USER_NAME_KEY, nameInput.value.trim());
    } catch {
      // 保存できない設定のブラウザでは何もしない
    }
  } else {
    // 届いたか分からないとき（TIMEOUT）は同じIDのまま。次の送信で同じ投稿として再送する
    if (res.code !== 'TIMEOUT') pendingId = null;
    showError(res.message); // 入力は残す
    if (res.field === 'userName') nameInput.focus();
    if (res.field === 'comment') commentInput.focus();
  }
  sending = false;
  updateForm();
}

// ------------------------------
// イベントの登録（読み込み時に1回だけ。connect の中で登録しない。DES-CHAT-017）
// ------------------------------
socket.on('connect', join);

socket.on('disconnect', () => {
  joined = false;
  updateForm();
  showStatus('接続が切れました。再接続しています');
});

socket.on('connect_error', () => {
  showStatus('チャットサーバーに接続できません。再接続しています');
});

socket.on('chat:message', (message) => {
  addMessages([message]);
  renderMessages(getMessages());
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  send();
});

// Enter で送信、Shift+Enter で改行。日本語の変換を確定する Enter では送信しない
commentInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  send();
});

// 内容を変えたら、前回の投稿とは別の投稿として扱う
commentInput.addEventListener('input', () => {
  pendingId = null;
  updateForm();
});
nameInput.addEventListener('input', () => {
  pendingId = null;
  updateForm();
});

// 前回のユーザー名を入れておく
try {
  nameInput.value = localStorage.getItem(USER_NAME_KEY) ?? '';
} catch {
  // 読めない設定のブラウザでは空のまま
}
updateForm();
