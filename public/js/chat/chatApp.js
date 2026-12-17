// チャット画面の入口（doc/chat/03_design.md DES-CHAT-005・013・014・016・017・022）
// 状態：connecting → joining → joined ／ full ／ unavailable ／ reconnecting ／ failed
// 新着は2つの道で届く：同じインスタンスからは chat:message（すぐ）、別のインスタンスからは chat:sync（約2秒ごと。DES-CHAT-015）
// どちらも投稿IDで1つにするので、二重には表示しない。
import { request, socket, startTimers, stopTimers } from './chatConnection.js';
import { addMessages, clearMessages, getMaxId, getMessages } from './chatMessageStore.js';
import { renderMessages, showError, showInstance, showNotice, showRoom, showStatus } from './chatView.js';

const root = document.getElementById('chatRoot');
const form = document.getElementById('chatForm');
const nameInput = document.getElementById('chatUserName');
const commentInput = document.getElementById('chatComment');
const commentCount = document.getElementById('chatCommentCount');
const sendButton = document.getElementById('chatSend');

const USER_NAME_MAX = Number(root.dataset.userNameMax);
const COMMENT_MAX = Number(root.dataset.commentMax);
const USER_NAME_KEY = 'chatUserName'; // localStorage：次回もユーザー名を入れておく
const SEAT_KEY = 'chatSeatToken'; // sessionStorage（タブごと）：再接続で席を引き継ぐ
const MAX_CHECK_FAILURES = 3; // 延長・同期が続けてこの回数失敗したら利用不可にする

let state = 'connecting';
let joining = false; // 入室の要求中（同時に2回送らない）
let sending = false; // 送信中（二重送信を防ぐ）
let syncing = false; // 同期の要求中（返事が遅くても重ねて送らない）
let pendingId = null; // 応答がなかった投稿を、同じIDで再送するため
const failures = { heartbeat: 0, sync: 0 }; // 延長・同期の、続けて失敗した回数
let connectionGeneration = 0; // 切断のたびに増やす。古い接続への返事を無視するため

const STATUS_TEXT = {
  connecting: '接続中…',
  joining: '入室しています…',
  joined: '入室しました',
  full: '満席です',
  unavailable: '利用できません',
  reconnecting: '接続が切れました。再接続しています',
  failed: '接続できませんでした',
};

// ------------------------------
// sessionStorage・localStorage（使えないブラウザでも止めない）
// ------------------------------
function readStorage(storage, key) {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}
function writeStorage(storage, key, value) {
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    // 何もしない
  }
}

// ------------------------------
// 状態の切り替え（DES-CHAT-005 の表）
// ------------------------------
function setState(next, message) {
  state = next;
  showStatus(STATUS_TEXT[next]);

  if (next === 'full' || next === 'unavailable') {
    // 満席・利用不可では、それまでの投稿も消す（古い表示を読み続けないため）
    stopTimers();
    clearMessages();
    renderMessages([]);
  }
  if (next !== 'joined') stopTimers();

  // 一覧は、入室中と、入室していた人の再接続中だけ表示する（読むだけ）
  const keepRoom = ['reconnecting', 'joining', 'connecting'].includes(next) && getMessages().length > 0;
  showRoom(next === 'joined' || keepRoom);
  showNotice(['full', 'unavailable', 'failed'].includes(next) ? next : null, message);
  if (next === 'joined') {
    showError('');
  }
  updateForm();
}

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
  // 入室中で、席を確かめられていて、送信中でなく、入力が正しいときだけ押せる
  sendButton.disabled = state !== 'joined' || hasCheckProblem() || sending || !isValidInput();
}

// ------------------------------
// 延長・同期の成否（席を確かめられないあいだは投稿を止める）
// ------------------------------
const hasCheckProblem = () => failures.heartbeat > 0 || failures.sync > 0;

function resetChecks() {
  failures.heartbeat = 0;
  failures.sync = 0;
}

function checkSucceeded(kind) {
  const hadProblem = hasCheckProblem();
  failures[kind] = 0;
  if (hadProblem && !hasCheckProblem()) showError('');
  updateForm();
}

function checkFailed(kind, res) {
  failures[kind] += 1;
  showError('接続状態を確認できません。しばらくお待ちください');
  updateForm();
  if (failures[kind] >= MAX_CHECK_FAILURES) setState('unavailable', res.message);
}

// ------------------------------
// 入室（初回・再接続・再試行・席を失ったとき）
// ------------------------------
async function join() {
  if (joining) return;
  if (!socket.connected) {
    setState('connecting');
    socket.connect(); // reconnect_failed の後でも、もう一度試す
    return; // connect で join が呼ばれる
  }
  joining = true;
  setState('joining');
  const generation = connectionGeneration;

  const res = await request('chat:join', { resumeToken: readStorage(sessionStorage, SEAT_KEY) });
  if (generation !== connectionGeneration) return; // 待っている間に切断した（古い接続の返事は使わない）
  joining = false;

  if (!res.ok) {
    if (res.code === 'DISCONNECTED') {
      setState('reconnecting'); // 接続できたら connect でもう一度入室する
      return;
    }
    if (res.code === 'ROOM_FULL') {
      writeStorage(sessionStorage, SEAT_KEY, null); // 席はない
      setState('full');
      return;
    }
    // DB 障害・応答なしなど。席が残っているかもしれないので、トークンは消さない（再試行で引き継ぐ）
    setState('unavailable', res.message);
    return;
  }

  writeStorage(sessionStorage, SEAT_KEY, res.seatToken);
  resetChecks();
  addMessages(res.messages); // 入室中に届いた新着・再接続前の投稿と、投稿IDで1つにする
  renderMessages(getMessages());
  showInstance(res.instanceId);
  setState('joined');
  startTimers(heartbeat, sync);
}

// ------------------------------
// 席の延長（20秒ごと）
// ------------------------------
async function heartbeat() {
  if (state !== 'joined') return;
  const generation = connectionGeneration;
  const res = await request('chat:heartbeat', {});
  if (state !== 'joined' || generation !== connectionGeneration) return; // 待っている間に状態が変わった

  if (res.ok) {
    checkSucceeded('heartbeat');
    return;
  }
  if (res.code === 'SEAT_LOST' || res.code === 'NOT_JOINED') {
    showError(res.message);
    join(); // 再入室（空きがなければ満席の表示）
    return;
  }
  if (res.code === 'DISCONNECTED') return; // disconnect の処理に任せる
  checkFailed('heartbeat', res); // DB 障害・応答なし：投稿を止め、続けて失敗したら利用不可にする
}

// ------------------------------
// 同期（約2秒ごと）：手元の最大の投稿IDより後を DB から受け取る
// ------------------------------
async function sync() {
  if (state !== 'joined' || syncing) return;
  syncing = true;
  const generation = connectionGeneration;
  const res = await request('chat:sync', { afterId: getMaxId() });
  syncing = false;
  if (state !== 'joined' || generation !== connectionGeneration) return; // 待っている間に状態が変わった

  if (res.ok) {
    checkSucceeded('sync');
    if (res.truncated) {
      // 長く止まっていて返しきれなかった：間が抜けた一覧にしないよう、入室し直して最新20件から表示する
      clearMessages();
      renderMessages([]);
      join();
      return;
    }
    if (addMessages(res.messages) > 0) renderMessages(getMessages()); // 新しい投稿があるときだけ描画する
    return;
  }
  if (res.code === 'SEAT_LOST' || res.code === 'NOT_JOINED') {
    showError(res.message);
    join();
    return;
  }
  if (res.code === 'DISCONNECTED') return;
  checkFailed('sync', res);
}

// ------------------------------
// 投稿
// ------------------------------
async function send() {
  if (state !== 'joined' || hasCheckProblem() || sending || !isValidInput()) return;
  sending = true;
  updateForm();
  pendingId ??= crypto.randomUUID();

  const res = await request('chat:send', {
    clientMessageId: pendingId,
    userName: nameInput.value,
    comment: commentInput.value,
  });
  sending = false;

  if (res.ok) {
    pendingId = null;
    commentInput.value = ''; // ユーザー名は残す
    addMessages([res.message]); // chat:message でも届くが、投稿IDで1つになる
    renderMessages(getMessages());
    showError('');
    writeStorage(localStorage, USER_NAME_KEY, nameInput.value.trim());
    updateForm();
    return;
  }

  // 届いたか分からないとき（TIMEOUT）は同じIDのまま。次の送信で同じ投稿として再送する
  if (res.code !== 'TIMEOUT') pendingId = null;
  showError(res.message); // 入力は残す
  if (res.field === 'userName') nameInput.focus();
  if (res.field === 'comment') commentInput.focus();
  if (res.code === 'SEAT_LOST' || res.code === 'NOT_JOINED') join(); // 入力を残したまま再入室
  updateForm();
}

// ------------------------------
// イベントの登録（読み込み時に1回だけ。connect の中で登録しない。DES-CHAT-017）
// ------------------------------
socket.on('connect', join); // 初回も再接続も、ここから入室する

socket.on('disconnect', () => {
  connectionGeneration += 1;
  joining = false;
  if (state !== 'failed') setState('reconnecting');
});

socket.on('connect_error', () => {
  if (state === 'connecting') showStatus('チャットサーバーに接続できません。再接続しています');
});

socket.io.on('reconnect_failed', () => setState('failed'));

socket.on('chat:message', (message) => {
  if (state !== 'joined') return; // 入室していないときの表示はしない
  addMessages([message]);
  renderMessages(getMessages());
});

for (const button of document.querySelectorAll('.chat-retry')) {
  button.addEventListener('click', () => join()); // 新しい接続は作らない
}
for (const button of document.querySelectorAll('.chat-reload')) {
  button.addEventListener('click', () => location.reload());
}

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

// タブが表に戻ったら、すぐに延長する（裏のタブではタイマーが遅れるため）
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state === 'joined') {
    heartbeat();
    sync();
  }
});

// 前回のユーザー名を入れておく
nameInput.value = readStorage(localStorage, USER_NAME_KEY) ?? '';
setState('connecting');
