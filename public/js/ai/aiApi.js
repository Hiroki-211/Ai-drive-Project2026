// ------------------------------
// APIクラス（/api/v1/ai/questions をFetch APIで操作する）
// ------------------------------
const NETWORK_ERROR_MESSAGE = '通信に失敗しました。時間をおいてもう一度送信してください。';

export class AiApi {
  constructor(baseUrl = '/api/v1/ai/questions') {
    this.baseUrl = baseUrl;
  }

  // 履歴の取得（doc/ai/spec.md 4.1）
  async getHistory() {
    const res = await this.request(this.baseUrl);
    return this.handleResponse(res);
  }

  // 質問の送信（doc/ai/spec.md 4.2）
  async postQuestion(question) {
    const res = await this.request(this.baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
    });
    return this.handleResponse(res);
  }

  // 通信自体ができなかった場合は、決まった文言のErrorにする（REQ-AI-F005）
  async request(url, options) {
    try {
      return await fetch(url, options);
    } catch {
      throw new Error(NETWORK_ERROR_MESSAGE);
    }
  }

  // 成功時はdataを返し、失敗時はエラーメッセージを持つErrorを投げる
  async handleResponse(res) {
    let json = null;
    try {
      json = await res.json();
    } catch {
      // JSON以外のレスポンス（Vercel のタイムアウトなど）はエラー扱いにする
    }

    if (!res.ok || !json || json.status !== 'success') {
      throw new Error(json?.message ?? NETWORK_ERROR_MESSAGE);
    }
    return json.data;
  }
}


// ------------------------------
// 画面の処理（doc/ai/spec.md 3章）
// 文字はすべて textContent で表示する（innerHTML は使わない。REQ-AI-N004）
// ------------------------------
const api = new AiApi();

const form = document.getElementById('aiForm');
const questionInput = document.getElementById('aiQuestion');
const submitButton = document.getElementById('aiSubmit');
const loadingMessage = document.getElementById('aiLoading');
const errorMessage = document.getElementById('aiError');
const answerText = document.getElementById('aiAnswer');
const saveNotice = document.getElementById('aiSaveNotice');
const disabledMessage = document.getElementById('aiDisabled');
const historyLoading = document.getElementById('aiHistoryLoading');
const historyEmpty = document.getElementById('aiHistoryEmpty');
const historyError = document.getElementById('aiHistoryError');
const historyList = document.getElementById('aiHistoryList');

function setFormEnabled(enabled) {
  questionInput.disabled = !enabled;
  submitButton.disabled = !enabled;
}

// 日時を表示用の文字列にする
function formatDate(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('ja-JP');
}

// 履歴の1件分の要素を作る（T013 で送信成功時にも使う）
export function createHistoryItem(item) {
  const li = document.createElement('li');
  li.className = 'ai-history-item';

  const meta = document.createElement('div');
  meta.className = 'ai-history-meta';
  meta.textContent = formatDate(item.createdAt);
  if (item.source === 'demo') {
    const badge = document.createElement('span');
    badge.className = 'ai-demo-badge';
    badge.textContent = 'デモ';
    meta.appendChild(badge);
  }

  const question = document.createElement('p');
  question.className = 'ai-history-question';
  question.textContent = item.question;

  const answer = document.createElement('p');
  answer.className = 'ai-history-answer';
  answer.textContent = item.answer;

  li.append(meta, question, answer);
  return li;
}

// 履歴の表示（状態は DES-AI-004 の表のとおり）
function renderHistory(data) {
  historyLoading.hidden = true;

  // AI機能がOFF：入力欄は無効のまま、履歴も0件の案内文も出さない（REQ-AI-F010）
  if (!data.aiEnabled) {
    disabledMessage.hidden = false;
    setFormEnabled(false);
    return;
  }

  setFormEnabled(true);
  historyList.replaceChildren(...data.items.map(createHistoryItem));
  historyEmpty.hidden = data.items.length > 0; // 0件なら案内文（REQ-AI-F007）
}

// 履歴の取得に失敗：履歴の位置にエラーを出し、送信は使えるようにする（REQ-AI-F009）
function renderHistoryError() {
  historyLoading.hidden = true;
  historyError.hidden = false;
  setFormEnabled(true);
}

async function init() {
  try {
    const data = await api.getHistory();
    renderHistory(data);
  } catch {
    renderHistoryError();
  }
}


// ------------------------------
// 質問の送信（DES-AI-004 の「送信中・成功・部分成功・失敗」）
// ------------------------------
let isSending = false; // 送信中の2回目の送信は無視する（REQ-AI-F004）

// 送信の前に空の質問をはじく（検証の基準はサーバー側。ここでは空かどうかだけを見る）
function validationMessage() {
  return `質問は1文字以上${questionInput.maxLength}文字以内で入力してください`;
}

// 成功（saved: true）：回答を表示し、履歴の先頭に追加する。部分成功（saved: false）：保存の注意を出し、履歴には追加しない
function renderAnswer(data) {
  answerText.textContent = data.answer;
  saveNotice.hidden = data.saved;
  if (data.saved) {
    historyList.prepend(createHistoryItem(data));
    historyEmpty.hidden = true;
  }
  questionInput.value = ''; // 成功後は入力欄を空にする（U-05）
}

async function handleSubmit(event) {
  event.preventDefault();
  if (isSending) return;

  const question = questionInput.value;
  if (question.trim() === '') {
    errorMessage.textContent = validationMessage();
    return;
  }

  isSending = true;
  setFormEnabled(false);
  loadingMessage.hidden = false;
  errorMessage.textContent = '';

  try {
    const data = await api.postQuestion(question);
    renderAnswer(data);
  } catch (error) {
    // 失敗：message を表示し、質問文は残す。自動では再送しない（REQ-AI-F005・F008）
    // 503 でも入力欄は無効にしない（利用制限など一時的な原因でも返るため）
    errorMessage.textContent = error.message;
  } finally {
    isSending = false;
    loadingMessage.hidden = true;
    setFormEnabled(true);
  }
}

form.addEventListener('submit', handleSubmit);

init();
