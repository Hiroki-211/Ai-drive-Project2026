// 投稿の統合（doc/chat/03_design.md DES-CHAT-013・015）
// 投稿IDをキーにして、入室時の履歴・新着・再送の結果を1つにまとめる。通信も画面も扱わない。

const MAX_KEEP = 100; // 画面に残す最大の件数（それより古いものは画面から消す）
const byId = new Map();

// 投稿を加える。同じ投稿IDは1つになる。新しく加わった件数を返す（0 なら描画を省ける）
export function addMessages(list) {
  let added = 0;
  for (const message of list) {
    if (!message || !Number.isInteger(message.id)) continue;
    if (!byId.has(message.id)) added += 1;
    byId.set(message.id, message);
  }
  // 古いものから捨てる（Map は加えた順なので、ID の順に並べ直してから残す）
  if (byId.size > MAX_KEEP) {
    const keep = getMessages();
    byId.clear();
    for (const message of keep) byId.set(message.id, message);
  }
  return added;
}

// 投稿IDの昇順（古い順）で、最大 MAX_KEEP 件を返す
export function getMessages() {
  return [...byId.values()].sort((a, b) => a.id - b.id).slice(-MAX_KEEP);
}

// 手元の最大の投稿ID（同期で使う。なければ 0）
export function getMaxId() {
  let max = 0;
  for (const id of byId.keys()) if (id > max) max = id;
  return max;
}

export function clearMessages() {
  byId.clear();
}
