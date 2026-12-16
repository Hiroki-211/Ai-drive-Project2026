# リアルタイムチャット 設計書（v0.2）

- 作成日：2026-12-16（v0.2 改訂：2026-12-16）
- 状態：依頼者の承認済み（2026-12-16）。11章の U-01〜U-04 は早期デプロイ（DES-CHAT-030）と実装中の確認で確定する。
- 根拠となる文書：
  - [01_request.md](./01_request.md)（機能要望書。WISH-CHAT-001〜006）
  - [02_requirements.md](./02_requirements.md)（要件定義書 v0.3。REQ-CHAT-001〜024、決定事項 Q-01〜Q-13）
  - 既存のコード（2026-12-16 時点の `feature/chat`。`main` と同じ）
  - Vercel・Socket.IO の公式ドキュメント（10章。R-01 の確認結果）
- 根拠の表記：【現状】はコードで確認した事実、【R-01】は公式ドキュメントで確認した事実、【決定 Q-xx】は要件定義書の決定事項。

---

## 0. 設計の要点
1. **起動**：`index.ts` で `http.createServer(app)` を作り、Socket.IO を組み込んで `export default server` する。ローカルの待ち受けは新しい `local.ts` に分ける（DES-CHAT-003）。
2. **通信**：Socket.IO は WebSocket のみ、パスは `/api/chat/socket.io`。チャットの読み書きはすべて Socket.IO のイベントで行い、**履歴を返す HTTP API は作らない**（DES-CHAT-006）。
3. **共有状態**：投稿と席（参加状態）はどちらも Neon に置く。プロセス内のメモリで人数を数えない（DES-CHAT-018）。
4. **複数台の同期**：要件の決定どおり DB 同期とする。ただし、Vercel でサーバー側のタイマーが動き続ける保証がない【R-01】ため、**同期の問い合わせはブラウザが2秒ごとに WebSocket で送り、サーバーがそのつど DB を読む**方式にする（DES-CHAT-015）。
5. **席**：DB のトランザクションの中でルームの行を `FOR UPDATE` でロックし、期限切れの席を消してから数え、5未満なら確保する。期限は60秒、ブラウザが20秒ごとに延長する（DES-CHAT-018・019）。

---

## 1. 構成と責務

### DES-CHAT-001 ファイル構成と責務
対応：REQ-CHAT-001〜024 全体（要望書 3.2 アーキテクチャの踏襲）

既存の TODO は Router と Service の2層で、Router の中に入力検証とエラー応答を持つ【現状】。AI・AI V2 は Router／Controller／Service／Model を分けている【現状】。チャットは要望書のとおり4層に分け、Socket.IO のイベント処理は HTTP の Controller と別ファイルにする。

| 区分 | ファイル | 責務 | 持たないもの |
|---|---|---|---|
| 起動（共通） | `index.ts`（変更） | Express の作成、既存の Router のマウント、チャットの画面 Router のマウント、`http.Server` の作成、Socket.IO の作成と `registerChatSocket(io)` の呼び出し、`export default server` | `listen`（`local.ts` へ移す） |
| 起動（ローカル） | `local.ts`（新規） | `index.ts` の `server` を `PORT`（既定3000）で `listen` する | アプリの設定 |
| 設定 | `src/apps/chat/chatConfig.ts` | 定数：ルームID `main`、定員5、ユーザー名20・コメント500、履歴20件、席の期限60秒・延長20秒、同期2秒、再確認幅10、Socket.IO のパス、インスタンスID（起動時に乱数で作る） | 秘密情報 |
| Router（画面） | `src/apps/chat/chatViewRouter.ts` | `GET /chat` → Controller。Router の中のエラーハンドラ | DB への接続 |
| Controller（HTTP） | `src/apps/chat/chatController.ts` | 画面の表示（設定の定数だけを EJS に渡す） | 履歴・参加者のデータ |
| Controller（Socket） | `src/apps/chat/chatSocketHandlers.ts` | 接続ごとにイベントを登録する。payload の形の確認、検証の呼び出し、Service の呼び出し、ack、例外の捕捉とログ（DES-CHAT-026） | SQL |
| 入力検証 | `src/apps/chat/chatValidation.ts` | ユーザー名・コメント・クライアント投稿ID・`afterId`・再開トークンの検証（DES-CHAT-022） | 入出力 |
| Service | `src/apps/chat/chatService.ts` | 入室（席の確保と履歴）、投稿（席の確認・保存）、同期、延長、退出の手順 | Socket.IO の API（`socket` を受け取らない） |
| Model（投稿） | `src/apps/chat/chatMessageModel.ts` | 投稿の保存・最新20件・同期の SQL | 席 |
| Model（席） | `src/apps/chat/chatSeatModel.ts` | 席の確保（トランザクション）・確認・延長・解放の SQL | 投稿 |
| エラー | `src/apps/chat/chatErrors.ts` | エラーコードと利用者向けの文言、DB 障害の判定（TODO の `isDbUnavailable` と同じ判定） | — |
| ログ | `src/apps/chat/chatLogger.ts` | 許可した項目だけを1行の JSON で出す（AI の `aiLogger.ts` と同じ方式【現状】） | 本文・ユーザー名・トークン |
| 型 | `src/apps/chat/types.ts` | `ChatMessage`、DB の行、ack の型 | — |
| View | `views/chat/index.ejs` | 画面の骨組み。設定の定数だけを埋め込む | 投稿・履歴 |
| View（TOP） | `views/index.ejs`（変更） | `/chat` へのリンクを1つ追加【決定 Q-11】 | — |
| ブラウザ JS | `public/js/chat/chatApp.js` | 入口。状態（DES-CHAT-005）の管理、ボタン・入力のイベント | DOM の組み立ての詳細 |
| ブラウザ JS | `public/js/chat/chatConnection.js` | Socket.IO の接続を1つだけ作り、イベントを1回だけ登録する。ack の待機期限、同期・延長のタイマー（DES-CHAT-017） | 画面の表示 |
| ブラウザ JS | `public/js/chat/chatMessageStore.js` | 投稿IDで統合・重複排除・並べ替え・件数の上限 | 通信 |
| ブラウザ JS | `public/js/chat/chatView.js` | `textContent` での描画、状態ごとの表示、エラー表示、文字数の表示 | 通信 |
| SQL | `sql/050_create_chat_tables.sql` | `chat_rooms`・`chat_messages`・`chat_seats` の作成と、ルーム `main` の登録 | 既存のテーブル |
| 依存 | `package.json`（変更） | `socket.io` を追加。`dev`・`start` を `local.ts` に向ける | Redis 関係（使わない【決定 Q-06】） |
| ビルド | `tsconfig.json`（変更） | `include` に `local.ts` を追加 | — |

- 要望書の案との違い：ブラウザ JS は `public/chat/chat.js` ではなく `public/js/chat/` に置く（DES-CHAT-002 の理由）。SQL は `sql/chat/040_…` ではなく、既存の連番に続けて `sql/050_create_chat_tables.sql` にする（`040` は AI V2 が使用済み【現状】）。
- `vercel.json` は作らない。今の Vercel の自動検出のまま使う（DES-CHAT-003）。

### DES-CHAT-002 URL・登録順・404 とエラーハンドラへの影響
対応：REQ-CHAT-001、021、023

**実際の URL**

| URL | 処理するもの | 備考 |
|---|---|---|
| `GET /chat` | `chatViewRouter` | チャット画面 |
| `GET /js/chat/chatApp.js` ほか3ファイル | ローカル：`express.static`／Vercel：CDN【R-01】 | `<script type="module">` で読む |
| `GET /css/style.css` | 同上 | 既存の CSS を使う。チャット専用の見た目は EJS の `<style>`（TODO と同じ【現状】） |
| `GET /api/chat/socket.io/socket.io.min.js` | Socket.IO（`serveClient: true`） | クライアントライブラリ。サーバーと同じ版が必ず配られる |
| `GET /api/chat/socket.io/?EIO=4&transport=websocket`（Upgrade） | Socket.IO | WebSocket の接続。long-polling の要求は拒否される |
| `/api/chat/` のそれ以外 | どれも処理しない → Express の既定の 404 | 今と同じ動作（DES-CHAT-006） |

**登録順（`index.ts`）**
1. `express.urlencoded`、`express.static`、`view engine` の設定（今のまま）。
2. 既存のルート（`/`、`/api/db-check`、`/db-sample`、`/todo`、`/api/v1/todos`、`/ai`、`/api/v1/ai`、`/ai/v2`、`/api/ai/v2`）（今のまま・今の順）。
3. `app.use('/chat', chatViewRouter)` を最後に追加する。
4. `const server = http.createServer(app)` → `new Server(server, {...})` → `registerChatSocket(io)` → `export default server`。

- Socket.IO は `http.Server` の `request` と `upgrade` を Express より先に受け取り、自分のパス（`/api/chat/socket.io/`）の要求だけを処理する。そのため Express のルーティングと 404 の順番には入らない。
- **静的ファイルの置き場所**：`public/chat/` を作ると、ローカルでは `express.static` が `GET /chat` を `public/chat` フォルダと見なし `/chat/` へ転送してしまう（serve-static の既定の動作。TODO の `public/todo/` も同じ形【現状】）。チャットはこれを避けるため `public/js/chat/` に置く（`public/js/ai/` と同じ形【現状】）。
- **404 への影響**：`index.ts` には全体の 404 ハンドラがない【現状】。チャットも追加しない【決定 Q-09】。`/chat/xxx` や `/api/chat/xxx` は今と同じ Express の既定の 404（`Cannot GET …`）になる。既存の Router の中の 404（`/api/v1/todos`・`/api/v1/ai`・`/api/ai/v2` の下）は変わらない。
- **共通エラーハンドラへの影響**：`index.ts` に全体のエラーハンドラはない【現状】。チャットは `chatViewRouter` の中にエラーハンドラを持ち（DES-CHAT-025）、他の Router のエラーを受け取らない。Socket.IO の例外は Express を通らない（DES-CHAT-026）。

### DES-CHAT-003 HTTP サーバーの起動（ローカルと Vercel）
対応：REQ-CHAT-019、021、024

| 項目 | 今【現状】 | 変更後 |
|---|---|---|
| `index.ts` | `app.listen(3000)` を呼ぶ。何も export しない | `http.createServer(app)` に Socket.IO を組み込み、`export default server`。`listen` しない |
| `local.ts` | ない | `import server from './index'` → `server.listen(PORT)`。`PORT` は環境変数（既定3000）。起動時に `http://localhost:PORT/chat` とインスタンスIDを表示 |
| `npm run dev` | `tsx watch ./index.ts` | `tsx watch ./local.ts` |
| `npm run build` | `tsc`（`include: ["index.ts"]`） | `tsc`（`include: ["index.ts", "local.ts"]`） |
| `npm start` | `node ./dist/index.js` | `node ./dist/local.js` |
| Vercel | `index.ts` を Express として自動検出し、`app.listen` のまま動いている | `index.ts` の `export default server` を使う。Vercel の WebSocket の例は Express の `app` から `createServer(app)` で作った `server` を export している【R-01】 |

- Vercel は `index.*` などで `express` を import するファイルを入口として検出する【R-01】。`local.ts` はこの対象の名前ではないので、Vercel の入口にはならない。
- Socket.IO サーバーの設定：`path: '/api/chat/socket.io'`、`transports: ['websocket']`、`serveClient: true`、`maxHttpBufferSize: 16 KB`（DES-CHAT-022）、CORS は設定しない（同じオリジンからだけ使う）、`connectionStateRecovery` は使わない（別のインスタンスでは復元できないため）。
- 関数の最大実行時間（Hobby は300秒が既定かつ上限）に達すると WebSocket は閉じる【R-01】。これは正常な動作として DES-CHAT-016 の再接続で扱う。
- **早期デプロイで確かめること**（DES-CHAT-030）：`export default server` で既存の画面と `/chat` が動くこと、`/api/chat/socket.io/` の Upgrade が関数に届くこと。動かない場合は11章 U-01 の代わりの案に切り替える。

---

## 2. 画面とブラウザ

### DES-CHAT-004 画面（`views/chat/index.ejs`）
対応：REQ-CHAT-001、002、003、010、013、015、022

- EJS に渡す値：`userNameMaxLength`（20）、`commentMaxLength`（500）、`capacity`（5）、`socketPath`。投稿・参加者・インスタンスIDは渡さない。
- 要素：

| 要素 | id | 初期状態 |
|---|---|---|
| 接続状態 | `chatStatus` | 「接続中…」 |
| 満席の案内 | `chatFull` | 非表示。文言「このルームは満席です（定員5名）。しばらくしてから再試行してください」と「再試行」ボタン `chatRetry` |
| 利用できない案内 | `chatUnavailable` | 非表示。文言「現在チャットを利用できません。時間をおいて再度お試しください」と「再試行」ボタン・「再読み込み」ボタン |
| メッセージ一覧 | `chatMessages`（`<ol>`、`aria-live="polite"`） | 空・非表示 |
| 投稿フォーム | `chatForm` | 非表示 |
| ユーザー名 | `chatUserName`（`<input>`） | — |
| コメント | `chatComment`（`<textarea>`） | — |
| 文字数 | `chatCommentCount` | 「0 / 500」 |
| 送信ボタン | `chatSend` | 押せない |
| エラー表示 | `chatError`（`role="alert"`） | 空 |
| 接続先（確認用） | `chatInstance` | 非表示。URL に `?debug=1` があるときだけ、入室時に受け取ったインスタンスIDを表示（DES-CHAT-021） |

- 入力欄の `maxlength` は上限の2倍（ユーザー名40・コメント1000）にする。`maxlength` は UTF-16 の単位で数えるので、絵文字などを含む「500文字」を途中で切らないためである。上限の判定は文字数の表示と送信前の確認（DES-CHAT-022）で行う。
- 読み込むスクリプト：`/api/chat/socket.io/socket.io.min.js`、`<script type="module" src="/js/chat/chatApp.js">`。
- ユーザー名は `localStorage` に保存して次回も入力欄に入れる【提案】。サーバーには投稿のときだけ送る。

### DES-CHAT-005 ブラウザの状態
対応：REQ-CHAT-002、010、013、015、018

| 状態 | 画面 | 投稿 | 次の状態 |
|---|---|---|---|
| `connecting` | 「接続中…」 | 不可 | 接続 → `joining`／接続失敗 → `reconnecting` |
| `joining` | 「入室しています…」 | 不可 | 許可 → `joined`／満席 → `full`／DB 障害 → `unavailable` |
| `joined` | 一覧・フォームを表示 | 可 | 切断 → `reconnecting`／席を失った → `joining` |
| `full` | 満席の案内。一覧・フォームは非表示で、一覧の中身は消す | 不可 | 「再試行」 → `joining` |
| `unavailable` | 利用できない案内。一覧・フォームは非表示 | 不可 | 「再試行」 → `joining`（未接続なら `connecting`） |
| `reconnecting` | 「接続が切れました。再接続しています」。一覧は残す（読むだけ） | 不可 | 再接続 → `joining`／上限 → `failed` |
| `failed` | 「接続できませんでした。ページを再読み込みしてください」と「再読み込み」ボタン | 不可 | 再読み込み |

- `full` と `unavailable` では、それまで表示していた投稿も消す（満席の人が古い表示を読み続けないため）。`reconnecting` では消さない（再入室までの一時的な状態のため）。ただし `reconnecting` から `full` になったら消す。

---

## 3. HTTP と Socket.IO の仕様

### DES-CHAT-006 HTTP の一覧
対応：REQ-CHAT-001、002、010、016、023

| メソッド | パス | 認可 | 正常 | エラー |
|---|---|---|---|---|
| GET | `/chat` | なし（誰でも画面を開ける。参加資格は入室のイベントで判定する） | 200、HTML（設定の定数だけ） | 表示に失敗：500、本文「チャット画面を表示できませんでした」（DES-CHAT-025） |
| GET | `/api/chat/socket.io/socket.io.min.js` | なし | 200、JavaScript | — |
| GET（Upgrade） | `/api/chat/socket.io/?EIO=4&transport=websocket` | なし（接続しただけでは何も読めない。DES-CHAT-007） | 101 Switching Protocols | long-polling の要求：400（Socket.IO の既定） |

- **履歴を返す HTTP API は作らない。** 理由：席は WebSocket の接続ごとに持ち、その接続の中（`socket.data`）で確認できる。HTTP で返すと、席のトークンを HTTP でも送って DB で確かめる仕組みが別に要り、確認する場所が2つになる。
- 将来 HTTP で履歴を返す場合は、要求に `X-Chat-Seat` ヘッダーで席のトークンを付け、`chat_seats` に「同じルーム・期限内」の行があるときだけ返し、なければ 403 `NOT_JOINED`、DB 障害なら 503 `DB_UNAVAILABLE` とする（今回は作らない）。

### DES-CHAT-007 接続とルーム参加の区別
対応：REQ-CHAT-002、009、010、013

| 段階 | 何が起きるか | できること |
|---|---|---|
| 接続（`connect`） | WebSocket がつながる。席はない。Socket.IO のルームにも入っていない | `chat:join` を送ることだけ。他のイベントは `NOT_JOINED` で拒否 |
| 入室（`chat:join` が成功） | DB に席を確保 → `socket.data.seatToken` に保存 → `socket.join('chat:main')` → 最新20件を返す | 投稿・同期・延長・新着の受信 |
| 退出（切断） | `socket.leave` は自動。DB の席を削除 | — |

- 6人目は接続まではできるが、入室が拒否されるので Socket.IO のルームに入らず、新着（`chat:message`）も届かない。履歴も返さない。
- サーバーは `chat:send`・`chat:sync`・`chat:heartbeat` のたびに `socket.data.seatToken` があるかを確かめ、さらに DB で席が期限内かを確かめる（DES-CHAT-014・015）。

### DES-CHAT-008 Socket.IO のイベント一覧
対応：REQ-CHAT-003〜018

すべて ack（返事の関数）を使う。ブラウザは `socket.timeout(5000).emitWithAck(...)` で送り、5秒で返事がなければ失敗として扱う。

| イベント | 送信元 → 受信先 | payload | ack（成功） | ack（失敗）と挙動 |
|---|---|---|---|---|
| `chat:join` | ブラウザ → 接続先のサーバー | `{ resumeToken: string \| null }` | `{ ok: true, seatToken, resumed: boolean, messages: ChatMessage[], capacity: 5, instanceId }` | `ROOM_FULL` → 状態 `full`。`DB_UNAVAILABLE`・`INTERNAL_ERROR` → `unavailable`。`BAD_REQUEST` → `unavailable`（不正な送信） |
| `chat:send` | ブラウザ → 接続先のサーバー | `{ clientMessageId: string(UUID), userName: string, comment: string }` | `{ ok: true, message: ChatMessage, duplicated: boolean }` | `VALIDATION_ERROR`（`field` 付き）→ 入力を残して文言を表示。`NOT_JOINED`・`SEAT_LOST` → 入力を残し、`joining` で再入室。`DB_UNAVAILABLE` → 「保存できませんでした」。待機期限切れ → 「送信できたか確認できませんでした」。同じ `clientMessageId` で再送できる |
| `chat:message` | サーバー → 同じインスタンスの `chat:main` ルームの全員（送信者を含む） | `ChatMessage` | なし | ブラウザは投稿IDで重複を除いて追加する |
| `chat:sync` | ブラウザ → 接続先のサーバー（2秒ごと） | `{ afterId: number }` | `{ ok: true, messages: ChatMessage[], truncated: boolean }` | `SEAT_LOST`・`NOT_JOINED` → `joining`。`DB_UNAVAILABLE` → 「接続状態を確認できません」を表示して投稿を止め、次の同期で回復したら戻す。3回続けて失敗したら `unavailable` |
| `chat:heartbeat` | ブラウザ → 接続先のサーバー（20秒ごと） | `{}` | `{ ok: true, expiresInMs }` | `SEAT_LOST` → `joining`。`DB_UNAVAILABLE` → `chat:sync` と同じ |
| `connect`／`disconnect`／`connect_error` | Socket.IO の組み込み | — | — | DES-CHAT-016 |

- `ChatMessage` は `{ id: number, userName: string, comment: string, createdAt: string(ISO 8601) }`。ルームID・クライアント投稿ID・席の情報は含めない。
- 退出のイベントは作らない。タブを閉じる・移動すると WebSocket が閉じ、サーバーの `disconnect` で席を解放する。
- サーバーは ack が関数でないイベント、知らないイベントを無視し、ログに記録する。

### DES-CHAT-009 エラーコード
対応：REQ-CHAT-014〜017

失敗の ack は `{ ok: false, code, message, field? }`。`message` は利用者向けの文言で、そのまま画面に表示してよい（内部の情報を含めない）。

| code | 意味 | 文言（例） |
|---|---|---|
| `BAD_REQUEST` | payload の形が違う（オブジェクトでない、型が違う、UUID でない） | 送信内容が正しくありません |
| `VALIDATION_ERROR` | 空・空白のみ・文字数超過・改行（ユーザー名） | ユーザー名は1〜20文字で入力してください（改行は使えません）／コメントは1〜500文字で入力してください |
| `NOT_JOINED` | 入室していない接続からの要求 | 入室していません。再入室しています |
| `ROOM_FULL` | 定員5人に達している | このルームは満席です（定員5名） |
| `SEAT_LOST` | 席が期限切れ・別のタブに引き継がれた | 接続が確認できなくなりました。再入室しています |
| `DB_UNAVAILABLE` | DB に接続できない・時間切れ | 現在チャットを利用できません。時間をおいて再度お試しください |
| `INTERNAL_ERROR` | それ以外の予期しない例外 | エラーが発生しました。時間をおいて再度お試しください |

ブラウザだけで作るもの：`TIMEOUT`（ack が5秒で来ない）、`DISCONNECTED`（未接続で送ろうとした）。

---

## 4. データベース

### DES-CHAT-010 テーブル
対応：REQ-CHAT-005、006、009、011、012

`sql/050_create_chat_tables.sql`。`IF NOT EXISTS` で2回実行してもよい形にし、既存のテーブルには触れない（AI V2 の SQL と同じ方針【現状】）。

**`chat_rooms`（ルーム。定員の確認のときにロックする行）**

| 列 | 型 | 制約 |
|---|---|---|
| `id` | `TEXT` | 主キー。`CHECK (id ~ '^[a-z0-9_-]{1,32}$')` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |

- SQL の最後で `INSERT INTO chat_rooms (id) VALUES ('main') ON CONFLICT DO NOTHING`。ルームは固定の1つ【決定 Q-03】だが、将来に備えて表にする。
- 定員（5）は `chatConfig.ts` の定数だけに置き、DB には持たない（値の置き場所を1つにする）。

**`chat_messages`（投稿）**

| 列 | 型 | 制約 |
|---|---|---|
| `id` | `INTEGER GENERATED ALWAYS AS IDENTITY` | 主キー。投稿ID |
| `room_id` | `TEXT` | `NOT NULL REFERENCES chat_rooms (id)` |
| `client_message_id` | `UUID` | `NOT NULL UNIQUE`。再送の重複を防ぐ |
| `user_name` | `TEXT` | `NOT NULL`、`CHECK (char_length(btrim(user_name)) >= 1)`、`CHECK (char_length(user_name) <= 20)`、`CHECK (user_name !~ '[\r\n]')` |
| `comment` | `TEXT` | `NOT NULL`、`CHECK (char_length(btrim(comment)) >= 1)`、`CHECK (char_length(comment) <= 500)` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |

- インデックス：`chat_messages_room_id_idx ON chat_messages (room_id, id DESC)`（最新20件と同期の両方に使う）。
- `char_length` はコードポイントで数え、アプリの `[...文字列].length` と同じ数え方になる。DB の CHECK はアプリの検証の後ろの安全網で、上限の値は `chatConfig.ts` と同じにする（コメントで対応を書く。AI V2 と同じ【現状】）。
- `btrim` は半角空白だけを除くため、全角空白だけの値はアプリ側（`String.prototype.trim` は全角空白も除く）で拒否する。

**`chat_seats`（席・参加状態）**

| 列 | 型 | 制約 |
|---|---|---|
| `id` | `INTEGER GENERATED ALWAYS AS IDENTITY` | 主キー |
| `room_id` | `TEXT` | `NOT NULL REFERENCES chat_rooms (id)` |
| `seat_token` | `UUID` | `NOT NULL UNIQUE`。入室のたびに新しい値にする |
| `socket_id` | `TEXT` | `NOT NULL`（ログと調査用） |
| `instance_id` | `TEXT` | `NOT NULL`（どのインスタンスが持つ席か。2台の確認に使う） |
| `expires_at` | `TIMESTAMPTZ` | `NOT NULL` |
| `created_at`・`updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |

- インデックス：`chat_seats_room_expires_idx ON chat_seats (room_id, expires_at)`。
- 期限は DB の時刻（`NOW()`）だけで判定し、各インスタンスの時計の違いの影響を受けないようにする。

### DES-CHAT-011 SQL の方針
対応：REQ-CHAT-005、011、016、020、022

- すべての SQL は固定の文で、値は `$1` などのパラメーターで渡す。文字列をつないで SQL を作らない（既存の Model と同じ【現状】）。
- 接続は既存の `pool`（`db.ts`、`max: 2`）を使い、`db.ts` は変更しない。
- 席の確保だけトランザクションにする（`pool.connect()` → `BEGIN` … `COMMIT`／失敗時 `ROLLBACK` → `release()`）。トランザクションの中で `SET LOCAL statement_timeout = '3s'`、`SET LOCAL lock_timeout = '2s'` とし、長く待たない。
- それ以外は1文ずつ `pool.query` で行う。

| No. | 用途 | SQL の要点 |
|---|---|---|
| M1 | 最新20件 | DES-CHAT-012 |
| M2 | 同期 | `SELECT id, user_name, comment, created_at FROM chat_messages WHERE room_id = $1 AND id > $2 ORDER BY id ASC LIMIT $3`（`$2` は `afterId − 10`、`$3` は 100） |
| M3 | 保存 | `INSERT INTO chat_messages (room_id, client_message_id, user_name, comment) VALUES ($1, $2, $3, $4) ON CONFLICT (client_message_id) DO NOTHING RETURNING id, user_name, comment, created_at` |
| M4 | 再送の確認 | M3 が0行のとき：`SELECT … FROM chat_messages WHERE client_message_id = $1 AND room_id = $2` |
| S1 | 席の確保 | DES-CHAT-018 |
| S2 | 席の確認 | `SELECT 1 FROM chat_seats WHERE seat_token = $1 AND room_id = $2 AND expires_at > NOW()` |
| S3 | 延長 | `UPDATE chat_seats SET expires_at = NOW() + make_interval(secs => $3), updated_at = NOW() WHERE seat_token = $1 AND room_id = $2 AND expires_at > NOW() RETURNING expires_at` |
| S4 | 解放 | `DELETE FROM chat_seats WHERE seat_token = $1` |

### DES-CHAT-012 ルームごとの最新20件を古い順に表示する方法
対応：REQ-CHAT-006

```sql
SELECT id, user_name, comment, created_at
FROM (
  SELECT id, user_name, comment, created_at
  FROM chat_messages
  WHERE room_id = $1
  ORDER BY id DESC
  LIMIT $2            -- 20
) AS latest
ORDER BY id ASC;
```

- 内側で「ルームの新しい順に20件」を選び、外側で古い順に並べ替える。`(room_id, id DESC)` のインデックスで、全件を読まずに20件だけ読む。
- 並び順は **投稿ID** を使う。要件（REQ-CHAT-004 の 7）は「作成日時、同じなら投稿ID」としていたが、`created_at` はトランザクションの開始時刻で、保存の順と前後することがある。投稿IDは保存の順に増えるので、画面の順番・同期・重複排除をすべて投稿IDに統一する（11章 U-05。承認済みで、要件定義書 v0.3 に反映）。

---

## 5. 処理の順序

### DES-CHAT-013 入室（接続 → 席 → ルーム参加 → 履歴）
対応：REQ-CHAT-002、006、007、009〜013

```
ブラウザ                          サーバー（接続先）                     DB
  | connect（WebSocket）            |                                    |
  |-------------------------------->| socket.data は空                   |
  | chat:join {resumeToken}         |                                    |
  |-------------------------------->| 1. payload を検証                   |
  |                                 | 2. 席の確保 S1（トランザクション） ->|
  |                                 |    満席なら ack ROOM_FULL で終わり  |
  |                                 | 3. socket.data.seatToken を保存     |
  |                                 | 4. socket.join('chat:main')        |
  |                                 | 5. 最新20件 M1 ------------------->|
  |<--------------------------------| 6. ack {seatToken, messages, …}    |
  | 7. sessionStorage に seatToken  |                                    |
  | 8. 受け取った新着と統合して描画   |                                    |
  | 9. 同期・延長のタイマーを開始     |                                    |
```

- **4 を 5 より先に行う**：履歴を読んでいる間に保存された投稿は `chat:message` で届く。履歴にも新着にも入る投稿は、ブラウザが投稿IDで1つにする。
- **ブラウザでの統合**：`joining` の間に届いた `chat:message` は捨てずに `chatMessageStore` に入れておき、ack の `messages` と合わせて投稿IDで重複を除き、IDの昇順に並べる。
- 5 が失敗した場合：席を解放（S4）し、`socket.leave`、`socket.data.seatToken` を消してから `DB_UNAVAILABLE` を返す（席だけ残さない）。
- ack を返す前に接続が切れた場合：`disconnect` の処理（DES-CHAT-016）で席を解放する。
- `resumeToken` は、ブラウザが前回の入室で受け取り `sessionStorage`（タブごと）に保存した値。DES-CHAT-018 で引き継ぎに使う。

### DES-CHAT-014 投稿（検証 → 席の確認 → 保存 → 配信）
対応：REQ-CHAT-003、004、005、007、014、016

1. ブラウザ：文字数を確認（DES-CHAT-022）し、`clientMessageId` を `crypto.randomUUID()` で作る。送信ボタンを押せなくして `chat:send` を送る。
2. サーバー：`socket.data.seatToken` がなければ `NOT_JOINED`。
3. サーバー：payload を検証。だめなら `VALIDATION_ERROR`／`BAD_REQUEST`（DB は使わない）。
4. サーバー：席の確認（S2）。期限切れなら `SEAT_LOST`（`socket.data.seatToken` を消し、`socket.leave`）。
5. サーバー：保存（M3）。0行なら再送なので M4 で既存の投稿を読み、`duplicated: true` で返す（配信はしない。最初の保存のときに配信済み）。
6. サーバー：保存に成功したら `io.to('chat:main').emit('chat:message', message)` で配信し、ack で送信者に `message` を返す。
7. 保存に失敗したら配信せず、ack で `DB_UNAVAILABLE`／`INTERNAL_ERROR` を返す。
8. ブラウザ：成功ならコメント欄を空にし、`message` を一覧に統合する（`chat:message` でも届くが、投稿IDで1つになる）。失敗なら入力を残してエラーを表示する。待機期限切れのときは `clientMessageId` を残し、もう一度「送信」を押すと同じ `clientMessageId` で再送する（二重保存にならない）。

- 6 の配信は、Socket.IO にアダプターを付けないので **同じインスタンスに接続している人だけ** に届く。別のインスタンスの人には DES-CHAT-015 の同期で届く。
- 4 と 5 の間に席が期限切れになる可能性は残るが、期限60秒・延長20秒で、その間に投稿が1件入るだけなので許容する。

### DES-CHAT-015 同期（複数インスタンス間）
対応：REQ-CHAT-007、008、016

- **方式**：DB 同期【決定 Q-06】。ブラウザが2秒ごとに `chat:sync { afterId }` を送り、接続先のサーバーが席を確認（S2）してから M2 で DB を読み、ack で返す。
- **ブラウザから問い合わせる理由**：Vercel の公式ドキュメントには、接続が開いている間にサーバー側のタイマー（`setInterval`）が動き続けるかが書かれていない【R-01】。ブラウザからのイベントであれば、そのたびにサーバーの処理が起動するので、タイマーの動作に頼らずに済む。どのインスタンスに接続していても同じ DB を読むので、インスタンスの数と関係なく投稿が届く。
- これは Socket.IO の HTTP long-polling（WebSocket が使えないときの通信方式）とは別物で、通信はすべて WebSocket の上のイベントである。
- **取りこぼしの防止**：`afterId` はブラウザが持つ最大の投稿ID。サーバーは `afterId − 10` より大きいIDを返す（再確認幅10）。同時に保存された投稿は、IDの小さい方が後から見えるようになることがあるため、直近10件は毎回読み直す。5人のルームで同時に保存中の投稿は最大5件なので、10で足りる。
- **重複排除**：読み直した分と `chat:message` で届いた分は、ブラウザが投稿IDで除く。
- **件数の上限**：1回100件まで。100件に達した（`truncated: true`）ときは、ブラウザが一覧を消して `chat:join` をやり直し、最新20件から表示し直す（長くタブが止まっていた場合）。
- **負荷の見積もり**：5人 × 2秒ごと × 2文（S2 と M2）＝ 毎秒5文程度。延長は5人 × 20秒ごと。
- **タブが裏にある場合**：ブラウザはタイマーの間隔を延ばすことがある。`visibilitychange` で表に戻ったときに、すぐ同期と延長を1回送る。席が期限切れになっていたら `SEAT_LOST` → 再入室する。

### DES-CHAT-016 切断・再接続・再入室
対応：REQ-CHAT-012、015、018

**サーバー（`disconnect`）**
1. `socket.data.seatToken` があれば S4 で席を削除する。失敗したらログに記録するだけにする（期限切れで回収される。DES-CHAT-019）。
2. Socket.IO のルームからは自動で外れる。

**ブラウザ**
| 出来事 | 処理 |
|---|---|
| `disconnect`（最大実行時間・再デプロイ・回線） | 同期・延長のタイマーを止める。状態 `reconnecting`、投稿不可。Socket.IO が自動で再接続する |
| `connect`（初回・再接続のどちらも） | 状態 `joining`。`chat:join { resumeToken: sessionStorage の値 }` を送る |
| 再入室の成功 | 一覧を ack の最新20件と、手元の投稿で統合し直す（DES-CHAT-013）。タイマーを再開。投稿可 |
| `reconnect_failed`（10回失敗） | 状態 `failed`。「再読み込み」ボタン |

- 再接続の設定：`reconnection: true`、`reconnectionAttempts: 10`、`reconnectionDelay: 1000`、`reconnectionDelayMax: 5000`、`randomizationFactor: 0.5`（全員が同時に再接続しないように）。
- 再接続先は別のインスタンスでもよい【R-01】。席と履歴は DB にあるので、どこにつながっても同じ結果になる。
- 再入室が許可されるまで送信ボタンは押せない（REQ-CHAT-018）。

### DES-CHAT-017 イベントリスナーとタイマーを増やさない
対応：REQ-CHAT-015、018

- **ブラウザ**
  - `io()` はページを開いたときに1回だけ呼ぶ。再接続は Socket.IO が同じ `socket` オブジェクトのまま行うので、`socket.on(...)` はモジュールの読み込み時に1回だけ登録し、`connect` の処理の中で登録しない。
  - 「再試行」ボタンは新しい接続を作らず、`chat:join` を送り直すだけにする（未接続なら `socket.connect()`）。
  - 同期・延長のタイマーは `chatConnection.js` の中の変数1つずつで持ち、開始する前に必ず `clearInterval` する。`disconnect`・`full`・`unavailable` でも止める。
  - フォーム・ボタンのイベントは画面の読み込み時に1回だけ登録する。
- **サーバー**
  - `io.on('connection', socket => registerHandlers(socket))` の中では、その `socket` にだけイベントを登録する。`io` や `process` など、接続より長く残るものには接続ごとの登録をしない。
  - `socket` は切断で破棄されるので、登録したイベントも一緒に消える。
- 確認方法：再接続を5回起こした後に1回投稿し、一覧に1回だけ表示され、ブラウザの開発者ツールで `chat:sync` が2秒に1回だけ送られていること（DES-CHAT-030）。

---

## 6. 参加人数の管理

### DES-CHAT-018 席の確保・解放（1台と複数台）
対応：REQ-CHAT-009、010、011、012、013

**数え方**：`chat_seats` の `room_id = 'main'` かつ `expires_at > NOW()` の行の数。1接続（タブ）が1行【決定 Q-02】。

**席の確保（S1）**：1つのトランザクションで行う。
1. `SELECT id FROM chat_rooms WHERE id = $1 FOR UPDATE` — ルームの行をロックし、同じルームの入室を1つずつ処理する（他のルームと別のロックになる）。
2. `DELETE FROM chat_seats WHERE room_id = $1 AND expires_at <= NOW()` — 期限切れの席を回収する。
3. `resumeToken` がある場合：`UPDATE chat_seats SET seat_token = $new, socket_id = $s, instance_id = $i, expires_at = NOW() + 60秒, updated_at = NOW() WHERE seat_token = $resume AND room_id = $1 RETURNING …` — 1行なら引き継ぎ（`resumed: true`）として 6 へ。
4. `SELECT count(*) FROM chat_seats WHERE room_id = $1` — 2 の後なので、すべて期限内の席。
5. 5以上なら `ROLLBACK` して `ROOM_FULL`。5未満なら `INSERT … (seat_token = $new, expires_at = NOW() + 60秒)`。
6. `COMMIT`。

- 1 のロックで、5人目と6人目が同時に入室しても、2つ目は1つ目の `COMMIT` を待ってから数えるので、5人を超えない。
- **引き継ぎ**：同じタブの再接続（最大実行時間での切断など）では、切断の処理が間に合わず席が残っていることがある。その席をトークンで引き継ぐことで、本人の古い席と新しい席で2席使うことや、再接続の間に満席になって締め出されることを防ぐ。
- トークンは引き継ぐたびに新しくする。古いトークンを持つ接続（タブを複製した場合など）は、次の同期・延長で `SEAT_LOST` になり、再入室を求められる（空きがなければ満席の表示）。
- **1台の場合**：同じ DB の仕組みで数える。1台でも、プロセス内のメモリで数えない（再起動で数がずれる、Vercel で複数台になると壊れるため）。切断時の解放と、同じ台への即時配信がすぐ効く。
- **複数台の場合**：席はすべて DB にあるので、全インスタンスの合計で5人を守る。席には `instance_id` を記録する。

**解放**：切断時に S4。

**延長**：ブラウザが20秒ごとに `chat:heartbeat` を送り、S3 で期限を「今から60秒後」にする【決定 Q-12】。

### DES-CHAT-019 異常終了時の席の回収
対応：REQ-CHAT-012

| 起きること | 席はどうなるか |
|---|---|
| タブを閉じる・ページを移動する | WebSocket が閉じ、`disconnect` で即時に削除 |
| 回線が切れる | Socket.IO の ping が途切れて `disconnect`（既定で約45秒以内）→ 削除。届かなければ期限切れ |
| 最大実行時間・再デプロイでインスタンスが止まる | `disconnect` の処理が動かないことがある → 最後の延長から60秒で期限切れ |
| サーバーのプロセスが強制終了する | 同上 |

- 期限切れの席は、次の入室（S1 の 2）で削除する。削除されるまでも、S2・S3・S4 の条件と S1 の数え方は `expires_at > NOW()` を使うので、期限切れの席は数に入らない。
- 定期的な掃除の処理は作らない（サーバー側のタイマーに頼らない）。

### DES-CHAT-020 障害時の扱い
対応：REQ-CHAT-013、015、016、017

| 障害 | 入室 | 投稿 | 同期・延長 | 画面 |
|---|---|---|---|---|
| DB に接続できない／時間切れ | 拒否（`DB_UNAVAILABLE`）。席も履歴も返さない | 拒否。保存も配信もしない | 失敗。3回続いたら `unavailable` | 利用できない案内と「再試行」 |
| 席の確保のロック待ちが2秒を超える | `DB_UNAVAILABLE` として拒否 | — | — | 同上 |
| 入室中に DB が止まった | — | 拒否 | 1〜2回目は「接続状態を確認できません」を表示して投稿を止める | 回復すれば戻る |
| 切断の処理で席を消せない | — | — | — | 画面への影響なし。60秒で回収 |
| WebSocket がつながらない（ネットワークの制限など） | — | — | — | `reconnecting` → 10回で `failed`。long-polling には切り替えない |
| 予期しない例外 | `INTERNAL_ERROR` | 同左 | 同左 | 汎用の文言。プロセスは止めない（DES-CHAT-026） |

- 「共有状態を確認できないときは許可しない」（REQ-CHAT-013）は、入室・投稿・同期のすべてで、DB の確認に成功したときだけ処理を進めることで満たす。DB の失敗を「空きあり」「席あり」とみなす分岐は作らない。

### DES-CHAT-021 接続先が別の2台を使う確認方法
対応：REQ-CHAT-008、009、024

- **インスタンスの識別**：各プロセスは起動時に `instanceId`（乱数8文字。秘密ではない）を作る。入室の ack・ログ・`chat_seats.instance_id` に入れる。画面には `?debug=1` のときだけ表示する。
- **ローカル（代わりの環境）**
  1. `PORT=3000 npm run dev` と `PORT=3001 npm run dev` を、同じ `.env`（同じ DB）で起動する。
  2. `http://localhost:3000/chat?debug=1` で3タブ、`http://localhost:3001/chat?debug=1` で2タブ開き、`instanceId` が2種類あることを確かめる。
  3. 3000 で投稿 → 3001 のタブに2秒程度で届く。逆も同じ。
  4. 3001 で6つ目のタブを開く → 満席。`chat_seats` を `instance_id` ごとに数えると 3 と 2。
  5. 3000 のプロセスを強制終了 → 60秒後に3席が空き、3001 から入室できる。
- **Vercel（Preview）**
  1. 複数の端末・回線・タブから `?debug=1` で開き、表示された `instanceId` と `chat_seats.instance_id` を記録する。
  2. 2種類以上の `instanceId` が見えた場合：その組み合わせで送受信と定員（合計5人）を確認する。
  3. 1種類しか見えなかった場合：「異なるインスタンスでの確認は未実施」と理由を記録し、ローカルの結果と分けて書く（合格にしない。REQ-CHAT-024）。
  4. 補助として、同じコミットの Preview を2つデプロイ（別のデプロイは別の関数になる）し、同じ DB を使う2つの URL の間で送受信と定員を確かめる。これは「別のデプロイ間の確認」として、同じデプロイの別インスタンスの確認とは分けて記録する。

---

## 7. 入力・表示・秘密情報・エラー処理

### DES-CHAT-022 入力検証
対応：REQ-CHAT-014

サーバー（`chatValidation.ts`）を正とし、ブラウザの確認は同じ規則の補助とする。

| 対象 | 型 | 前処理 | 規則 | 失敗 |
|---|---|---|---|---|
| payload 全体 | 普通のオブジェクト（配列・`null` は不可） | — | 知らない項目は無視 | `BAD_REQUEST` |
| `userName` | 文字列 | `trim()`（全角空白・改行も除く） | 1〜20文字（`[...s].length`）、改行・制御文字（U+0000〜U+001F、U+007F）を含まない | `VALIDATION_ERROR`（`field: 'userName'`） |
| `comment` | 文字列 | `\r\n`・`\r` を `\n` にそろえてから `trim()` | 1〜500文字、`\n` 以外の制御文字を含まない。改行も1文字と数える | `VALIDATION_ERROR`（`field: 'comment'`） |
| `clientMessageId` | 文字列 | — | UUID の形式 | `BAD_REQUEST` |
| `afterId` | 数値 | — | 0以上の整数で INTEGER の上限以下 | `BAD_REQUEST` |
| `resumeToken` | 文字列または `null` | — | UUID の形式。違えば `null` とみなす（引き継がない） | — |

- 保存するのは前処理の後の値。
- 1回のイベントの大きさは `maxHttpBufferSize: 16 KB` まで（500文字×4バイト＋20文字×4バイトに余裕を持たせた値）。超えると Socket.IO が接続を閉じ、ブラウザは再接続する。入力欄の `maxlength`（DES-CHAT-004）で通常は超えない。
- ブラウザ：文字数を `[...s].length` で数えて「n / 500」を表示し、空・超過のときは送信ボタンを押せなくする。コメント欄は Enter で送信、Shift+Enter で改行し、日本語の変換中（`isComposing`）の Enter では送信しない【決定 Q-01】。

### DES-CHAT-023 画面のエスケープ
対応：REQ-CHAT-022

- EJS は `<%= %>` だけを使う。`<%- %>` は使わない。EJS に渡すのは数値と固定の文字列だけ（DES-CHAT-004）。
- `chatView.js` は `document.createElement` と `textContent` で1件ずつ作る。`innerHTML`・`insertAdjacentHTML`・`outerHTML` に利用者の値を入れない。
- コメントの改行は CSS の `white-space: pre-wrap` で表示する（`<br>` を組み立てない）。長い単語は `overflow-wrap: anywhere`。
- エラーの文言もサーバーの `message` を `textContent` で表示する。
- DB には入力をそのまま保存し、表示のときだけ無害化する。
- 作成日時は `Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', … })` で表示する。

### DES-CHAT-024 サーバー専用の環境変数・秘密情報
対応：REQ-CHAT-020

| 変数 | 用途 | 置き場所 | 新規か |
|---|---|---|---|
| `DATABASE_URL` | Neon への接続（既存の `db.ts` が読む） | ローカル `.env`（`.gitignore` 済み【現状】）、Vercel の環境変数 | 既存 |
| `PORT` | `local.ts` の待ち受けポート（秘密ではない） | 起動時に指定。なければ3000 | 新規・任意 |

- `DATABASE_URL_POOLED`・`REDIS_URL` は使わない（今のコードは `DATABASE_URL` だけ【現状】、Redis は使わない【決定 Q-06】）。
- 秘密情報は `db.ts` の中だけで読む。チャットのコードは `process.env` を読まない（`local.ts` の `PORT` を除く）。
- EJS・`public/js/chat/`・Socket.IO の payload・ack・ログに、接続文字列・SQL・エラーのメッセージやスタックトレースを含めない。
- 確認方法：`git grep -n "postgres"`・`git grep -n "neon.tech"` で実値がないこと。ブラウザの開発者ツールで HTML・JS・WebSocket のフレームに含まれないこと。

### DES-CHAT-025 HTTP のエラー処理
対応：REQ-CHAT-016、017、023

- `chatViewRouter` の最後に、Router の中のエラーハンドラを置く（TODO・AI と同じ形【現状】。`index.ts` に全体のハンドラは追加しない【決定 Q-09】）。
  - `res.headersSent` なら `next(error)`。
  - そうでなければ `chatLogger` に `{ event: 'chat_view', outcome: 'error', errorName }` を出し、500 で「チャット画面を表示できませんでした」をテキストで返す。
- `GET /chat` は DB を使わないので、DB 障害でも画面は 200 で表示され、入室の段階で利用できない案内になる。
- Express の既定のエラーハンドラは、`NODE_ENV` が `production` でないときにスタックトレースを表示する。チャットのエラーは Router の中で処理を終えるので、既定のハンドラには届かない。

### DES-CHAT-026 Socket.IO のエラー処理（捕捉・ログ・画面通知）
対応：REQ-CHAT-015、016、017

- すべてのイベントを共通の包み関数 `handleEvent(eventName, handler)` で登録する。包み関数は次を行う。
  1. 最後の引数が関数（ack）でなければ、ログに記録して何もしない。
  2. `try` の中で `await handler(payload, socket)` を呼び、結果を ack で返す。
  3. `catch` で、`ChatError` はそのコードで返し、DB 障害（`chatErrors.isDbUnavailable`：接続エラーのコード、PostgreSQL の `08xxx`・`57P01`・`57014`（時間切れ）・`55P03`（ロック待ち））は `DB_UNAVAILABLE`、それ以外は `INTERNAL_ERROR` で返す。
  4. ログを1行出す（DES-CHAT-028）。
  5. ack を呼ぶところでも例外を出さない（切断済みの場合など）。
- `disconnect` の処理も同じく `try/catch` で包み、失敗はログだけにする。
- `io.engine.on('connection_error')` で、接続の失敗（long-polling の要求など）をログに記録する。
- 例外がイベントの外に出ないので、`process.on('uncaughtException')` などの全体の処理は追加しない（既存の動作を変えない）。
- 画面への通知は ack の `message` と、ブラウザが作る `TIMEOUT`・`DISCONNECTED` の文言で行う（DES-CHAT-009）。

### DES-CHAT-027 TOP のリンクと既存機能の維持
対応：REQ-CHAT-001、023

- `views/index.ejs` の `<main>` に `<a href="/chat">チャット</a>` を1つ追加する。それ以外は変えない。
- 既存のファイルへの変更は次だけにする：`index.ts`（import、チャットの Router のマウント、サーバーの作成と export、`listen` の削除）、`views/index.ejs`（リンク）、`package.json`（`socket.io`、`dev`・`start`）、`tsconfig.json`（`include`）。`db.ts` と既存の Router・Service・View・JS は変えない。
- `index.ts` に全体の `express.json()`・404・エラーハンドラは追加しない。
- 回帰確認は REQ-CHAT-023 の表のとおり。起動方法が変わるので、`npm run dev`・`npm run build`・`npm start` のそれぞれで TOP・TODO・AI が動くことも確かめる。

### DES-CHAT-028 ログ
対応：REQ-CHAT-017、020

`chatLogger.ts`。許可した項目だけを1行の JSON で出す。

| 項目 | 内容 |
|---|---|
| `event` | `chat_view`・`chat_connect`・`chat_join`・`chat_send`・`chat_sync`・`chat_heartbeat`・`chat_disconnect`・`chat_connection_error`・`chat_unknown_event` |
| `outcome` | `success`・`error`・`rejected`（満席など） |
| `code` | DES-CHAT-009 のコード |
| `instanceId` | DES-CHAT-021 |
| `seatCount` | 入室時の席の数（満席の確認用） |
| `resumed` | 引き継いだか |
| `commentLength` | コメントの文字数（本文は出さない） |
| `durationMs` | 処理時間 |
| `disconnectReason` | Socket.IO の切断の理由 |
| `errorName`・`dbErrorCode` | 予期しないエラーのときだけ（メッセージ・スタックトレースは出さない） |

- 出さないもの：コメントの本文、ユーザー名、席のトークン、`clientMessageId`、IP アドレス、接続文字列。
- `chat_sync`・`chat_heartbeat` は成功のときは出さない（2秒ごとでログが多くなりすぎるため）。失敗だけ出す。

---

## 8. デプロイと確認

### DES-CHAT-029 SQL の実行と確認用データ
対応：REQ-CHAT-005、024

- `sql/050_create_chat_tables.sql` を Neon の SQL Editor で実行する（既存の SQL と同じ手順【現状】）。ローカル・Preview・Production は同じ DB なので、1回の実行で兼ねる。
- 確認用の投稿は、ユーザー名を「確認用」で始める【決定 Q-10】。確認後に `DELETE FROM chat_messages WHERE user_name LIKE '確認用%'` で消し、件数を記録する。席は期限切れで自然に消える。

### DES-CHAT-030 早期デプロイと確認の順番
対応：REQ-CHAT-019、021、024

1. **段階1（基本接続）**：`index.ts`・`local.ts`・Socket.IO の接続だけ（入室・投稿なし）を作り、Preview にデプロイする。確認：TOP・TODO・AI が動く、`/chat` で WebSocket がつながる（開発者ツールで `101` と `transport=websocket` のみ）、300秒後に切れて再接続する。
2. 段階1が失敗したら、先に進まず11章 U-01 の代わりの案を依頼者と決める。
3. **段階2**：テーブル・入室・投稿・同期・席を実装し、ローカルで 02_requirements.md の 6.1 を確認する。
4. **段階3**：Preview で 6.2（DES-CHAT-021 を含む）と REQ-CHAT-023 を確認する。
5. **段階4**：Production に反映し、`/chat` と既存機能を確認する【決定 Q-05】。

---

## 9. 要件との対応

| 要件 | 設計 |
|---|---|
| REQ-CHAT-001 | DES-CHAT-002、004、006、027 |
| REQ-CHAT-002 | DES-CHAT-004、005、006、007、013 |
| REQ-CHAT-003 | DES-CHAT-004、008、014 |
| REQ-CHAT-004 | DES-CHAT-008、014 |
| REQ-CHAT-005 | DES-CHAT-010、011、014、029 |
| REQ-CHAT-006 | DES-CHAT-012、013 |
| REQ-CHAT-007 | DES-CHAT-013、014、015 |
| REQ-CHAT-008 | DES-CHAT-015、021 |
| REQ-CHAT-009 | DES-CHAT-007、018、021 |
| REQ-CHAT-010 | DES-CHAT-004、005、007、018 |
| REQ-CHAT-011 | DES-CHAT-018 |
| REQ-CHAT-012 | DES-CHAT-016、018、019 |
| REQ-CHAT-013 | DES-CHAT-007、020 |
| REQ-CHAT-014 | DES-CHAT-009、022 |
| REQ-CHAT-015 | DES-CHAT-005、008、016、017、020、026 |
| REQ-CHAT-016 | DES-CHAT-009、020、025、026 |
| REQ-CHAT-017 | DES-CHAT-025、026、028 |
| REQ-CHAT-018 | DES-CHAT-005、016、017 |
| REQ-CHAT-019 | DES-CHAT-003、006、030 |
| REQ-CHAT-020 | DES-CHAT-024、028 |
| REQ-CHAT-021 | DES-CHAT-002、003、030 |
| REQ-CHAT-022 | DES-CHAT-023 |
| REQ-CHAT-023 | DES-CHAT-002、025、027 |
| REQ-CHAT-024 | DES-CHAT-021、029、030 |

---

## 10. 調査記録（R-01：Vercel と Socket.IO の公式ドキュメント、2026-12-16 確認）

| 項目 | 内容 | 出典 |
|---|---|---|
| 対応プラン | WebSocket はすべてのプランで使える。Fluid compute が必要（2025-04-23 以降に作ったプロジェクトでは既定） | vercel.com/docs/functions/websockets |
| 一般提供 | Vercel Functions の WebSocket は一般提供（2026-10-20 の changelog） | vercel.com/changelog/websocket-support-is-now-generally-available |
| 書き方 | Node.js では `ws`・`socket.io` をそのまま使える。Express の例は `createServer(app)` で作った `server` を `export default server` | vercel.com/docs/functions/websockets |
| 接続の長さ | 関数が最大実行時間に達すると WebSocket は閉じる。Hobby は既定・上限とも300秒 | vercel.com/docs/functions/websockets、vercel.com/docs/functions/limitations |
| インスタンス | 1つの接続は1つのインスタンスに固定。同じルームの利用者は別のインスタンスにつながることがあり、再接続も別のインスタンスに届くことがある。ルームの参加者や数は外部のデータストアに置くよう推奨 | vercel.com/docs/functions/websockets |
| 料金 | 待機中の接続も Provisioned Memory に数えられる。メッセージを待つ間は Active CPU の課金が止まる | vercel.com/docs/functions/websockets |
| Upgrade の要求 | Routing Middleware・rewrite・Firewall・レート制限を通る | vercel.com/docs/functions/websockets |
| Socket.IO のクライアント | `transports: ['websocket']` が必要（既定は long-polling から始まる）。`path` を関数のルートに合わせる | vercel.com/docs/functions/websockets |
| sticky session | WebSocket だけを使うなら sticky session は不要。ただし制限のあるネットワークではつながらないことがある | socket.io/docs/v4/using-multiple-nodes/ |
| Express | `index.*` などで `express` を import するファイルを検出。アプリ全体が1つの関数。`express.static()` は無視され、`public/` は CDN が配信 | vercel.com/docs/frameworks/backend/express |
| 見つからなかったこと | 接続中にサーバー側のタイマーが動き続けるか、WebSocket の1メッセージの大きさの上限、同時接続数の上限 | — |

---

## 11. 未確定事項と前提

### 11.1 未確定事項
| ID | 内容 | 確定のしかた | 確定しなかった場合 |
|---|---|---|---|
| U-01 | Express の自動検出で `export default server`（`http.Server`）を入口にでき、`/api/chat/socket.io/` の Upgrade が関数に届くか | **解決（2026-12-16、TASK-CHAT-A5）**：Preview で `chat_connect` を確認。接続から約300秒で切れ、約3秒後に別のインスタンスに再接続した（06_test_results.md） | Vercel の例と同じ `path`（`/api/socket-io/socket.io` など）への変更、`vercel.json` の追加を検討し、依頼者に報告する |
| U-02 | 接続中にサーバー側のタイマーが動くか | 今回の設計はタイマーに頼らないので、確定しなくてよい。段階1で参考として観察する | — |
| U-03 | Hobby の利用枠で、5人が常時接続したときの Provisioned Memory などの使用量が収まるか | Preview での確認中に Vercel の Usage を見る | 依頼者に報告（Production で止める、接続を閉じる条件を足すなど） |
| U-04 | 既存の `pool`（`max: 2`）で、同期（毎秒5文程度）と TODO・AI の処理が待たされないか | 段階3で5人接続中に TODO・AI を操作して確かめる | `db.ts` は変えずにチャット専用の `Pool` を作る案を依頼者に相談する |
| U-05 | **要件定義書 v0.2 の文言の修正**：①REQ-CHAT-008 の「各インスタンスが一定の間隔で DB から取る」→「ブラウザの2秒ごとの問い合わせで、接続先のインスタンスが DB から取る」（DES-CHAT-015）、②REQ-CHAT-004 の並び順「作成日時、同じなら投稿ID」→「投稿ID」（DES-CHAT-012）、③要望書のファイルの置き場所（`public/chat/`・`sql/chat/040_…`）からの変更（DES-CHAT-001・002） | **解決（2026-12-16 承認、要件定義書 v0.3 に反映）** | — |

### 11.2 前提
1. ログインはなく、ユーザー名は自己申告である。同じ名前の別人を区別しない。
2. ルームは `main` の1つ、定員は5人で、どちらも `chatConfig.ts` の定数で決まる。
3. 1つのタブが1席を使う。タブを複製すると `sessionStorage` が写されるため、複製したタブが席を引き継ぎ、元のタブは次の同期で再入室になる。
4. 別のインスタンスの利用者には、投稿が最大で約2秒（同期の間隔）遅れて届く【決定 Q-06】。
5. 異常終了した席は最大60秒残る【決定 Q-12】。その間、満席に見えることがある。
6. ブラウザが裏のタブのタイマーを遅らせ、席が期限切れになることがある。その場合は表に戻ったときに再入室する（空きがなければ満席の表示）。
7. 連続投稿の制限はない【決定 Q-08】。Socket.IO のイベントの大きさの上限だけを設ける。
8. WebSocket を通さないネットワークでは使えない（long-polling に切り替えない）。
9. 20件より古い履歴は画面で読めない【決定 Q-07】。画面の一覧は最大100件を残し、それより古いものは画面から消す。
10. `chat_messages` は削除しない（保存期間は対象外）。確認用の投稿だけを手で削除する。

---

## 改訂履歴
| 版 | 日付 | 内容 |
|---|---|---|
| v0.1 | 2026-12-16 | 初版。02_requirements.md v0.2 と R-01 の調査結果から作成 |
| v0.2 | 2026-12-16 | 依頼者が設計を承認。U-05 を解決とし、根拠を要件定義書 v0.3 に更新 |
