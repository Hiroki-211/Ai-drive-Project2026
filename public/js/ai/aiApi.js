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
    const res = await fetch(this.baseUrl);
    return this.handleResponse(res);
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

const questionInput = document.getElementById('aiQuestion');
const submitButton = document.getElementById('aiSubmit');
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

init();
