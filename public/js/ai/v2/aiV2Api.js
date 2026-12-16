// ------------------------------
// API クラス（/api/ai/v2/conversations を Fetch API で操作する）
// doc/ai/v2/02_design.md DES-V2-06〜12
// ------------------------------
const NETWORK_ERROR_MESSAGE = '通信に失敗しました。時間をおいてもう一度送信してください。';

// 失敗のときは、message だけでなく HTTP ステータスと code も持つ（停止中・404 の判定に使う。DES-V2-12）
export class AiV2ApiError extends Error {
  constructor(message, status = 0, code = '') {
    super(message);
    this.name = 'AiV2ApiError';
    this.status = status;
    this.code = code;
  }
}

export class AiV2Api {
  constructor(baseUrl = '/api/ai/v2/conversations') {
    this.baseUrl = baseUrl;
  }

  // 会話の一覧（DES-V2-07）
  async listConversations() {
    return this.handleResponse(await this.request(this.baseUrl));
  }

  // 会話の作成（DES-V2-08）
  async createConversation(title) {
    return this.handleResponse(await this.request(this.baseUrl, this.jsonOptions({ title })));
  }

  // 往復の取得（DES-V2-09）
  async getTurns(conversationId) {
    return this.handleResponse(await this.request(this.turnsUrl(conversationId)));
  }

  // 質問の送信（DES-V2-10）。送るのは今回の質問だけ（過去の往復は送らない。REQ-V2-14）
  async postQuestion(conversationId, question) {
    return this.handleResponse(await this.request(this.turnsUrl(conversationId), this.jsonOptions({ question })));
  }

  turnsUrl(conversationId) {
    return `${this.baseUrl}/${encodeURIComponent(String(conversationId))}/turns`;
  }

  jsonOptions(body) {
    return {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    };
  }

  // 通信自体ができなかった場合は、決まった文言のエラーにする
  async request(url, options) {
    try {
      return await fetch(url, options);
    } catch {
      throw new AiV2ApiError(NETWORK_ERROR_MESSAGE);
    }
  }

  // 成功時は data を返し、失敗時は AiV2ApiError を投げる
  async handleResponse(res) {
    let json = null;
    try {
      json = await res.json();
    } catch {
      // JSON 以外のレスポンス（Vercel のタイムアウトなど）はエラー扱いにする
    }

    if (!res.ok || !json || json.status !== 'success') {
      throw new AiV2ApiError(json?.message ?? NETWORK_ERROR_MESSAGE, res.status, json?.code ?? '');
    }
    return json.data;
  }
}


// ------------------------------
// 画面の処理（DES-V2-04・05）
// 文字はすべて textContent で表示する（innerHTML は使わない。REQ-V2-20）
// ------------------------------
const api = new AiV2Api();

const LIST_LIMIT = 20; // 会話の一覧の件数（U-05）
const DISPLAY_TURNS = 20; // 画面に表示する往復の数（C-06）

const el = (id) => document.getElementById(id);
const errorMessage = el('v2Error');
const disabledMessage = el('v2Disabled');
const newForm = el('v2NewForm');
const titleInput = el('v2Title');
const newSubmit = el('v2NewSubmit');
const listLoading = el('v2ListLoading');
const listEmpty = el('v2ListEmpty');
const listError = el('v2ListError');
const conversationList = el('v2ConversationList');
const currentTitle = el('v2CurrentTitle');
const noSelection = el('v2NoSelection');
const turnsLoading = el('v2TurnsLoading');
const turnsError = el('v2TurnsError');
const olderNotice = el('v2OlderNotice');
const turnsEmpty = el('v2TurnsEmpty');
const turnList = el('v2TurnList');
const questionForm = el('v2QuestionForm');
const questionInput = el('v2Question');
const questionCount = el('v2QuestionCount');
const questionSubmit = el('v2QuestionSubmit');
const loadingMessage = el('v2Loading');

const TITLE_MAX_LENGTH = Number(titleInput.dataset.maxLength);
const QUESTION_MAX_LENGTH = Number(questionInput.dataset.maxLength);

// 画面の状態
const state = {
  stopped: false, // V2 の停止中
  busy: false, // 作成中・送信中・往復の取得中（2回目の操作を無視する。REQ-V2-08）
  conversations: [], // 一覧に表示している会話（最終更新日時の新しい順）
  selectedId: null, // 選んでいる会話の ID
  turnsReady: false, // 選んでいる会話の往復を表示できているか（質問を送れるか）
};

// 前後の空白を除いて、コードポイント単位で数える（サーバーと同じ数え方。DES-V2-06）
function countChars(value) {
  return [...value.trim()].length;
}

function formatDate(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('ja-JP');
}

function showError(message) {
  errorMessage.textContent = message;
}

function clearError() {
  errorMessage.textContent = '';
}

// 状態に合わせて、入力欄とボタンの有効・無効を決める（DES-V2-05 の表）
function updateControls() {
  const locked = state.stopped || state.busy;
  titleInput.disabled = locked;
  newSubmit.disabled = locked;
  for (const button of conversationList.querySelectorAll('button')) {
    button.disabled = locked;
  }
  const canAsk = !locked && state.selectedId !== null && state.turnsReady;
  questionInput.disabled = !canAsk;
  questionSubmit.disabled = !canAsk;
}

function setBusy(busy) {
  state.busy = busy;
  updateControls();
}


// ------------------------------
// 会話の一覧（REQ-V2-04）
// ------------------------------

function renderConversations() {
  const items = state.conversations.map((conversation) => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'v2-conversation-button';
    if (conversation.id === state.selectedId) button.setAttribute('aria-current', 'true');

    const title = document.createElement('span');
    title.className = 'v2-conversation-title';
    title.textContent = conversation.title;

    const date = document.createElement('span');
    date.className = 'v2-conversation-date';
    date.textContent = formatDate(conversation.updatedAt);

    button.append(title, date);
    button.addEventListener('click', () => selectConversation(conversation.id));
    li.append(button);
    return li;
  });
  conversationList.replaceChildren(...items);
  listEmpty.hidden = state.conversations.length > 0;
  updateControls();
}

// 会話を一覧の先頭に置く（作成・送信の成功のとき）。最大20件にそろえる
function moveToTop(conversation) {
  state.conversations = [
    conversation,
    ...state.conversations.filter((item) => item.id !== conversation.id),
  ].slice(0, LIST_LIMIT);
  renderConversations();
}


// ------------------------------
// 選んだ会話の往復（REQ-V2-05・06）
// ------------------------------

// 右側の表示を、どれか1つの状態にする
function showTurnsArea(view) {
  noSelection.hidden = view !== 'none';
  turnsLoading.hidden = view !== 'loading';
  turnsError.hidden = view !== 'error';
  if (view !== 'ready') {
    turnsEmpty.hidden = true;
    olderNotice.hidden = true;
    turnList.replaceChildren();
  }
}

function createTurnItem(turn) {
  const li = document.createElement('li');
  li.className = 'v2-turn';

  const meta = document.createElement('div');
  meta.className = 'v2-turn-meta';
  meta.textContent = formatDate(turn.createdAt);
  if (turn.source === 'demo') {
    const badge = document.createElement('span');
    badge.className = 'v2-demo-badge';
    badge.textContent = 'デモ';
    meta.append(badge);
  }

  const question = document.createElement('p');
  question.className = 'v2-turn-question';
  question.textContent = turn.question;

  const answer = document.createElement('p');
  answer.className = 'v2-turn-answer';
  answer.textContent = turn.answer;

  li.append(meta, question, answer);
  return li;
}

function renderTurns(conversation, turns, hasOlder) {
  currentTitle.textContent = conversation.title;
  currentTitle.hidden = false;
  showTurnsArea('ready');
  turnList.replaceChildren(...turns.map(createTurnItem));
  turnsEmpty.hidden = turns.length > 0;
  olderNotice.hidden = !hasOlder;
  state.turnsReady = true;
}

// 末尾に1往復を足す。表示が21往復になったら、いちばん古い往復を画面から外す（REQ-V2-06）
function appendTurn(turn) {
  turnList.append(createTurnItem(turn));
  turnsEmpty.hidden = true;
  while (turnList.children.length > DISPLAY_TURNS) {
    turnList.firstElementChild.remove();
    olderNotice.hidden = false;
  }
}

// どの会話も選んでいない状態に戻す
function clearSelection() {
  state.selectedId = null;
  state.turnsReady = false;
  currentTitle.hidden = true;
  currentTitle.textContent = '';
  showTurnsArea('none');
  renderConversations();
}

async function selectConversation(conversationId) {
  if (state.busy || state.stopped) return;
  clearError();
  state.selectedId = conversationId;
  state.turnsReady = false;
  currentTitle.hidden = true;
  showTurnsArea('loading');
  renderConversations();
  setBusy(true);

  try {
    const data = await api.getTurns(conversationId);
    renderTurns(data.conversation, data.turns, data.hasOlder);
  } catch (error) {
    if (error.status === 404) {
      // 会話が見つからない：未選択に戻す
      showError(error.message);
      clearSelection();
    } else {
      showTurnsArea('error');
    }
  } finally {
    setBusy(false);
  }
}


// ------------------------------
// 新しい会話（REQ-V2-02）
// ------------------------------
async function handleCreate(event) {
  event.preventDefault();
  if (state.busy || state.stopped) return;

  const length = countChars(titleInput.value);
  if (length < 1 || length > TITLE_MAX_LENGTH) {
    showError(`会話名は1文字以上${TITLE_MAX_LENGTH}文字以内で入力してください`);
    return;
  }

  clearError();
  setBusy(true);
  try {
    const { conversation } = await api.createConversation(titleInput.value);
    titleInput.value = ''; // 成功したら会話名の入力欄を空にする
    state.selectedId = conversation.id;
    listError.hidden = true;
    moveToTop(conversation);
    renderTurns(conversation, [], false); // 作ったばかりの会話は往復が0件
  } catch (error) {
    // 失敗：message を表示し、会話名は残す。自動では再送しない（REQ-V2-09）
    showError(error.message);
  } finally {
    setBusy(false);
  }
}


// ------------------------------
// 質問の送信（REQ-V2-03・08・09）
// ------------------------------
function updateQuestionCount() {
  questionCount.textContent = `${countChars(questionInput.value)} / ${QUESTION_MAX_LENGTH}`;
}

async function handleQuestion(event) {
  event.preventDefault();
  if (state.busy || state.stopped || state.selectedId === null || !state.turnsReady) return;

  const length = countChars(questionInput.value);
  if (length < 1 || length > QUESTION_MAX_LENGTH) {
    showError(`質問は1文字以上${QUESTION_MAX_LENGTH}文字以内で入力してください`);
    return;
  }

  const conversationId = state.selectedId; // 送信中は会話を切り替えられないので、結果はこの会話に反映する
  clearError();
  setBusy(true);
  loadingMessage.hidden = false;

  try {
    const data = await api.postQuestion(conversationId, questionInput.value);
    appendTurn(data.turn);
    questionInput.value = ''; // 成功したら質問の入力欄を空にする
    updateQuestionCount();
    const current = state.conversations.find((item) => item.id === conversationId);
    if (current) {
      moveToTop({ ...current, updatedAt: data.conversation.updatedAt });
    }
  } catch (error) {
    // 失敗：message を表示し、質問は入力欄に残す。自動では再送しない（REQ-V2-09）
    showError(error.message);
    if (error.status === 404) clearSelection();
  } finally {
    loadingMessage.hidden = true;
    setBusy(false);
  }
}


// ------------------------------
// 初期表示（REQ-V2-01・10・11）
// ------------------------------
async function init() {
  setBusy(true);
  try {
    const data = await api.listConversations();
    listLoading.hidden = true;
    state.conversations = data.conversations;
    renderConversations();
  } catch (error) {
    listLoading.hidden = true;
    if (error.status === 503 && error.code === 'AI_UNAVAILABLE') {
      // V2 の停止中：一覧も往復も表示せず、すべて無効のままにする
      state.stopped = true;
      disabledMessage.hidden = false;
      noSelection.hidden = true;
    } else {
      // 一覧の取得の失敗：一覧の位置にエラーを出す。新しい会話は作れる
      listError.hidden = false;
    }
  } finally {
    setBusy(false);
  }
}

newForm.addEventListener('submit', handleCreate);
questionForm.addEventListener('submit', handleQuestion);
questionInput.addEventListener('input', updateQuestionCount);

init();
