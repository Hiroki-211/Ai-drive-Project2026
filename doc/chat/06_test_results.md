# リアルタイムチャット 確認結果

- 根拠：[04_implementation.md](./04_implementation.md) の各 TASK の「記録」
- 未実施の項目は理由を書き、合格としない。

---

## TASK-CHAT-A1 既存アプリの動作確認（変更前の記録）
- 実施日：2026-12-16
- 環境：ローカル（Windows 11、Node v24.19.0、npm 11.17.0）、`npm run dev`（`tsx watch ./index.ts`）

| 確認項目 | 実測 | 判定 |
|---|---|---|
| ブランチ・未コミット | `feature/chat`、HEAD は `main` と同じ `385f5a2`。未コミットは `doc/chat/` だけ | OK |
| `npm install` | 成功。警告：`esbuild`・`protobufjs` の install script が allowScripts の対象外（既存の依存。動作への影響なし） | OK |
| `npm run build` | 成功（終了コード 0） | OK |
| 起動 | `Server started: http://localhost:3000` が1回。`netstat` の LISTENING は PID 1つ（IPv4・IPv6 の2行） | OK |
| 起動時の警告 | pg の `SSL modes 'prefer', 'require', 'verify-ca'` に関する SECURITY WARNING（`DATABASE_URL` の `sslmode` による既存の警告。チャットでは変えない） | 記録のみ |
| `GET /` | 200 | OK |
| `GET /todo` | **301 → `/todo/`**、`/todo/` は 200（`public/todo/` フォルダーがあるための serve-static の転送。設計書 DES-CHAT-002 で予想した動作と一致） | OK（既存の動作） |
| `GET /ai`・`GET /ai/v2` | 200・200 | OK |
| `GET /db-sample` | 200 | OK |
| `GET /api/db-check` | 200 `{"status":"ok","database":"connected"}` | OK |
| `GET /api/v1/todos` | 200 | OK |
| `POST /api/v1/todos`（不正な JSON） | 400 `{"status":"error","code":"BAD_REQUEST","message":"リクエスト本文のJSONが不正です","details":[]}` | OK |
| `GET /api/v1/ai/questions` | 200、`aiEnabled: true`、履歴あり | OK |
| `GET /api/v1/ai/nothing` | 404 `{"status":"error","code":"NOT_FOUND","message":"指定されたURLは見つかりません","details":[]}` | OK |
| `GET /chat`（変更前） | 404、Express の既定の HTML（`Cannot GET /chat`） | OK |
| `GET /nothing-at-all` | 404、Express の既定の HTML | OK |
| ブラウザでの画面の表示 | **未実施**（HTTP ステータスだけを curl で確認。画面の見た目は本人がブラウザで確認して追記する） | 未実施 |

## TASK-CHAT-A2 文書のコミットと socket.io の追加
- 実施日：2026-12-16

| 確認項目 | 実測 | 判定 |
|---|---|---|
| 文書のコミットのハッシュ | `3aa69e7`（`doc/chat/` の5ファイル） | OK |
| socket.io の版 | `4.8.4`（`npm view socket.io version` の最新版と同じ。4.6 以上の条件を満たす） | OK |
| `package.json` の差分 | `dependencies` に `"socket.io": "^4.8.4"` の1行だけ。Redis 関係は入れていない | OK |
| 配信されるクライアント | `node_modules/socket.io/client-dist/` に `socket.io.min.js` がある（A4 の要確認「`socket.io.min.js` が配信されるか」の手がかり。実際の配信は A4 で curl で確認する） | OK |
| `npm run build` | 成功 | OK |

## TASK-CHAT-A3 起動の分割（`index.ts` は export、`local.ts` で待ち受け）
- 実施日：2026-12-16
- 変更：`index.ts`（import、`app.listen` と `const port` の削除、`http.Server` と Socket.IO の作成、`export default server`）、`local.ts`（新規）、`package.json`（`dev`・`start`）、`tsconfig.json`（`include`）、`src/apps/chat/chatConfig.ts`・`chatLogger.ts`・`chatSocketHandlers.ts`（新規）
- `/chat` の画面 Router のマウントは TASK-CHAT-A4 で行う（A3 では Router を作らない）

| 確認項目 | 実測 | 判定 |
|---|---|---|
| `grep -n "listen(" index.ts local.ts` | `local.ts:9` の1行だけ | OK |
| `npm run build`・`dist/local.js` | 成功。`dist/index.js`・`dist/local.js`・`dist/src/apps/chat/*.js` ができた（確認のため `dist/` を消してから実行） | OK |
| `Server started` の回数・インスタンスID | `npm run dev` で1回、`(instance d271eeff)` | OK |
| `netstat` の LISTENING の PID の数 | 1つ（PID 3900、IPv4・IPv6 の2行） | OK |
| A1 の curl の結果 | すべて A1 と同じ（`/` 200、`/todo` 301、`/todo/`・`/ai`・`/ai/v2`・`/db-sample` 200、`/api/db-check` connected、TODO の不正な JSON 400、`/api/v1/ai/nothing` JSON の 404、`/chat`・`/nothing-at-all` 既定の 404） | OK |
| `GET /api/chat/socket.io/socket.io.min.js` | 200（A4 の要確認を前倒しで確認） | OK |
| long-polling の要求 | 400 `{"code":0,"message":"Transport unknown"}`。ログに `{"event":"chat_connection_error",…,"code":"0"}` | OK |
| `npm start`（`node ./dist/local.js`） | `Server started … (instance b20bcdcc)`、`/` 200 | OK |
| `node dist/index.js` だけを実行 | 待ち受けずに終了（終了コード 0、3000 番に LISTENING なし） | OK |

## TASK-CHAT-A4 `/chat` の画面と接続ログ
- 実施日：2026-12-16
- 変更：`src/apps/chat/chatController.ts`・`chatViewRouter.ts`（新規）、`views/chat/index.ejs`（新規）、`public/js/chat/chatApp.js`（新規）、`views/index.ejs`（リンク1行）、`index.ts`（import と `app.use('/chat', chatViewRouter)` を既存のルートの最後に追加）

| 確認項目 | 実測 | 判定 |
|---|---|---|
| `/chat` のステータス | 200。`/chat/` も 200（Express の既定で末尾の `/` を同じに扱う）。転送なし | OK |
| `socket.io.min.js`／polling／`/api/chat/nothing`／`/chat/nothing` | 200／400／404（既定）／404（既定） | OK |
| `/js/chat/chatApp.js` | 200、`text/javascript` | OK |
| `/chat` の HTML | 埋め込まれた値は設定の定数だけ（パス・20・500・5・2000・20000）。`postgres`・`neon`・`password`・`<%` を含まない | OK |
| WS の接続（Node 24 の組み込み `WebSocket` で Engine.IO の手順を実行） | 接続 → `0{"sid":…,"upgrades":[]…}` → `40` を送信 → `40{"sid":…}`。`upgrades` が空（WebSocket のみ） | OK |
| 接続・切断のログ | `{"event":"chat_connect",…,"outcome":"success"}`、切断で `{"event":"chat_disconnect",…,"disconnectReason":"transport close"}` | OK |
| TOP のリンク | `views/index.ejs` の17行目に `<a href="/chat">チャット</a>` | OK |
| 既存のルート | `/` 200、`/todo` 301、`/todo/`・`/ai`・`/ai/v2`・`/db-sample`・`/api/db-check`・`/api/v1/todos` 200、`/nothing-at-all` 404（A1 と同じ） | OK |
| 見つかった不具合と修正 | EJS の HTML コメントに書いた `<%= %>` が EJS のタグとして処理され、空の出力になっていた。EJS のコメント（`<%# %>`）に変えて解消（ブラウザには送られない） | 修正済み |
| ブラウザでの表示・開発者ツールの WS（101・polling なし）・サーバー再起動での再接続 | **未実施**（ブラウザの操作は本人が行って追記する） | 未実施 |

## TASK-CHAT-A5 コミットと Preview への早期デプロイ（段階1）
- 実施日：2026-12-16
- 確認したのは本人（ブラウザと Vercel のダッシュボード）。ログの読み取りと記録はアシスタント

| 確認項目 | 実測 | 判定 |
|---|---|---|
| Preview の URL・コミット | `feature/chat` の `f7c211c` を push し、Vercel が Preview を作成（URL は Vercel の Deployments に記録がある） | OK |
| 既存の画面（Preview） | 動いた（本人が確認） | OK |
| `/chat` の WS 接続（Preview） | 画面が「接続しました」になった。Vercel の Logs に `/api/chat/socket.io/` からの `chat_connect` が出ている。`export default server` を入口にでき、Upgrade も関数に届いている（設計書 U-01 を解消） | OK |
| 開発者ツールの WS（101・polling なし） | 本人が開発者ツールで確認：WebSocket の接続が **101**。polling の要求の有無は未確認（ローカルではサーバーが polling を 400 で拒否することを確認済み。TASK-CHAT-A3） | OK（101）／polling は未確認 |
| 自動で切れて再接続するまでの時間 | Logs より：17:34:43.26 に接続（instance `0ab5a750`）→ 17:39:42.99 に `chat_disconnect`（`transport close`）＝**接続から約300秒**（Hobby の最大実行時間）→ 17:39:46.14 に再接続（**instance `e3f91cd8`、約3.2秒後**） | OK |
| 画面の表示 | 本人は切断に気づかなかった。切れていたのは約3秒で、その間だけ「接続が切れました…」が表示されたと考えられる（画面では確認できていない） | 記録のみ |
| Vercel の Logs の接続ログ | `chat_connect`・`chat_disconnect` の JSON が出ている。本文・ユーザー名などは含まれない | OK |
| 分かったこと | 再接続が**別のインスタンス**（`0ab5a750` → `e3f91cd8`）につながった。設計の前提（再接続先は別のインスタンスでもよい。席と履歴は DB に置く）が実際に起きることを確認した | 記録 |

## TASK-CHAT-B1 Neon への SQL の適用
- 実施日：2026-12-16
- 実行：本人が Neon の SQL Editor で `sql/050_create_chat_tables.sql` を実行。結果の読み取り（テーブル・制約・インデックス・件数）は、アプリと同じ `db.ts` の接続で読み取り専用の確認用スクリプト（確認後に削除）を使って行った
- この DB はローカル・Preview・Production で共有（要件 Q-10）。本番にも同じテーブルがある

| 確認項目 | 実測 | 判定 |
|---|---|---|
| `current_database()` | `neondb`（SQL Editor とアプリの接続の両方で同じ） | OK |
| 3つのテーブル | `chat_messages`・`chat_rooms`・`chat_seats` の3行 | OK |
| `chat_rooms` | `main` の1行 | OK |
| 制約 | CHECK：`chat_rooms_id_format`、`chat_messages_user_name_not_blank`・`_user_name_max`・`_user_name_no_newline`・`_comment_not_blank`・`_comment_max`。UNIQUE：`chat_messages_client_message_id_key`、`chat_seats_seat_token_key`。外部キー：`chat_messages_room_id_fkey`、`chat_seats_room_id_fkey` | OK |
| インデックス | `chat_messages_room_id_idx`、`chat_seats_room_expires_idx`（ほかに主キー・UNIQUE のもの） | OK |
| 制約の確認（3つの INSERT） | 3つともエラー（本人が確認）。その後の `chat_messages` の件数は 0（どれも保存されていない） | OK |
| 2回目の実行 | 未確認（本人の報告なし。SQL は `IF NOT EXISTS`・`ON CONFLICT DO NOTHING` で書いている） | 未確認 |
| 既存のテーブル | 触れていない（SQL に既存のテーブルへの文がない） | OK |

## TASK-CHAT-B2 型・エラー・投稿の Model
- 実施日：2026-12-16
- 変更：`src/apps/chat/types.ts`・`chatErrors.ts`・`chatMessageModel.ts`（新規）

| 確認項目 | 実測 | 判定 |
|---|---|---|
| 型の確認 | まだ `index.ts` から import されないので `npm run build` の対象外。`npx tsc --ignoreConfig --noEmit --strict --esModuleInterop --skipLibCheck --target ES2022 --module commonjs` で3ファイルを確認し、エラーなし | OK |
| `npm run build` | 成功 | OK |
| SQL の書き方 | 3つとも固定の文で、値は `$1`〜`$4` のパラメーター。接続は `db.ts` の `pool` を再利用 | OK |
| 動作の確認 | TASK-CHAT-B3 で行う | — |

## TASK-CHAT-B3 Model の確認（確認用スクリプト）
- 実施日：2026-12-16
- 準備：本人が SQL Editor で、ユーザー名「確認用」の投稿を25件入れた（`確認用 1`〜`確認用 25`）
- 確認用スクリプト `chat-model-check.ts` をリポジトリの直下に置いて `npx tsx` で実行し、実行後に削除した（コミットしていない）

| 確認項目 | 実測 | 判定 |
|---|---|---|
| 実行前の件数 | 25 | OK |
| 最新20件の件数・最初・最後 | 20件、最初が `確認用 6`、最後が `確認用 25`、ID は昇順 | OK |
| 新しい20件と一致するか | `ORDER BY id DESC LIMIT 20` を逆順にしたものと一致 | OK |
| 返る値の型 | `id` は number、`createdAt` は ISO 8601 の文字列（例 `2026-12-16T08:53:20.373Z`） | OK |
| 再送（同じ clientMessageId で2回保存） | 1回目は ID 29、2回目は `null`、`findByClientId` は ID 29。DB の同じ ID の件数は 1 | OK |
| 別のルームで探す | `findByClientId('nope', …)` は `null`（ルームで絞り込めている） | OK |
| `git status` に確認用スクリプトがない | ない | OK |
| 補足 | 投稿IDが 4〜28（25件）・29 になっているのは、TASK-CHAT-B1 の制約の確認でエラーになった3回の INSERT が IDENTITY の値を使ったため（PostgreSQL の通常の動作）。ID に欠番があっても、並び順・同期は「大小」だけを使うので影響しない | 記録 |
| DB に残した確認用の投稿 | 26件（`確認用 1`〜`25` と `再送の確認`）。TASK-CHAT-E6 で削除する | 記録 |

## TASK-CHAT-C1 サーバーの入力検証と、イベントの共通処理
- 実施日：2026-12-17
- 変更：`src/apps/chat/chatValidation.ts`（新規。`validateSend`・`validateAfterId`・`parseResumeToken`）、`chatSocketHandlers.ts`（`handleEvent`・`toChatError`・`safeAck` を追加）
- 確認：一時的なスクリプト `chat-validation-check.ts` を `npx tsx` で実行し、実行後に削除した（コミットしていない）。`handleEvent` は、登録された処理を保存するだけの仮の socket で呼び出して確認した

| 確認項目 | 実測 | 判定 |
|---|---|---|
| `validateSend` の境界（26件） | すべて期待どおり（PASS 26 / FAIL 0）。payload が配列・null、型違い、UUID でない → `BAD_REQUEST`。ユーザー名が空・全角空白だけ・21文字・改行・タブ → `VALIDATION_ERROR`（userName）。コメントが空白だけ・改行だけ・501文字・制御文字 → `VALIDATION_ERROR`（comment）。20文字・絵文字20個・500文字・絵文字500個・改行入りのコメントは OK | OK |
| 前処理 | `' 名前 '` → `名前`、`a\r\nb` → `a\nb`、大文字の UUID → 小文字 | OK |
| `validateAfterId` | 0 は OK。-1・1.5・文字列・INTEGER の上限超え → `BAD_REQUEST` | OK |
| `parseResumeToken` | UUID はそのまま、それ以外・null は `null` | OK |
| `handleEvent`：成功 | ack `{"ok":true,…}` | OK |
| `handleEvent`：満席 | ack `ROOM_FULL`。ログは `outcome: rejected` | OK |
| `handleEvent`：DB 障害（`ECONNREFUSED`） | ack `DB_UNAVAILABLE` と利用者向けの文言。ログに `errorName`・`dbErrorCode` だけ（エラーのメッセージにあった接続先の名前は出ない） | OK |
| `handleEvent`：予期しない例外・pg の制約違反（`23514`） | ack `INTERNAL_ERROR` と汎用の文言。エラーのメッセージ（SQL の文字列など）は ack にもログにも出ない | OK |
| `handleEvent`：ack がない | ログ `BAD_REQUEST` だけで、処理しない | OK |
| `handleEvent`：ack の中で例外 | 外に出ず、プロセスは終了コード 0 | OK |
| `npm run build`・型の確認（`src/apps/chat/*.ts`） | どちらもエラーなし | OK |

## TASK-CHAT-C2 仮の入室と投稿・配信（サーバー）
- 実施日：2026-12-17
- 変更：`src/apps/chat/chatService.ts`（新規。`loadHistory`・`sendMessage`）、`chatSocketHandlers.ts`（`chat:join`（仮。席なし）・`chat:send` を登録）
- 確認：`npm run dev` で起動し、Node 24 の組み込み `WebSocket` で Socket.IO の手順を実行する一時的なクライアントを3つ（A・B は入室、C は入室しない）つないで確認した。スクリプトは実行後に削除した

| 確認項目 | 実測 | 判定 |
|---|---|---|
| 入室前の `chat:send`（C） | `NOT_JOINED`。保存も配信もされない | OK |
| `chat:join`（A・B） | `ok: true`、20件（最初 `確認用 7`、最後 `再送の確認`。B3 の26件の最新20件）、`capacity: 5`、`instanceId` あり | OK |
| `chat:send`（A） | `ok: true`、`id: 31`、`duplicated: false`。ユーザー名の前後の空白が除かれて保存された | OK |
| 同じルームへの配信 | A（送信者）と B に `chat:message` が1回ずつ届いた。入室していない C には届かない | OK |
| `<script>` を含む投稿 | 文字のまま保存・配信された（無害化は表示のときに行う。C3・C4 で確認） | OK |
| 同じ clientMessageId で再送 | `ok: true`、`duplicated: true`、同じ `id: 31`。B への配信は増えない（1回のまま） | OK |
| 不正な送信（空白だけ・数値・501文字・名前に改行・ack なし） | `VALIDATION_ERROR`（comment）・`BAD_REQUEST`・`VALIDATION_ERROR`（comment）・`VALIDATION_ERROR`（userName）・ログだけ。どれも配信されない | OK |
| 後から入室した C | 最新20件の最後が `id 31` | OK |
| ログ | `chat_connect`・`chat_join`・`chat_send`（成功は `commentLength` だけ、失敗は `code`）・`chat_disconnect`。本文・ユーザー名は出ていない | OK |
| 補足 | 投稿IDが 31 になったのは、B3 の再送の確認（ON CONFLICT で保存されなかった INSERT）が ID 30 を使ったため。再送もログでは `chat_send` の `success` として出る | 記録 |
| 保存に失敗したときに配信しないこと | 未確認（C4 の No.9、Wi-Fi を切る確認で行う） | — |
| DB に増えた確認用の投稿 | 1件（`確認用A`、ID 31）。累計27件。TASK-CHAT-E6 で削除する | 記録 |

## TASK-CHAT-C3 投稿フォームと表示（ブラウザ）
- 実施日：2026-12-17
- 変更：`views/chat/index.ejs`（一覧・空の表示・フォーム・文字数・エラー表示と CSS）、`public/js/chat/chatApp.js`（入室（仮）・投稿・新着・入力の確認）、`chatConnection.js`・`chatMessageStore.js`・`chatView.js`（新規）
- 画面での動作の確認は TASK-CHAT-C4 で行う

| 確認項目 | 実測 | 判定 |
|---|---|---|
| ブラウザ JS の構文 | 4ファイルとも `node --check` でエラーなし（ES モジュールとして確認） | OK |
| 投稿のストア（Node で確認） | 重複する ID は1つ、ID の昇順、整数でない ID は入れない、130件入れると新しい100件（31〜130）だけ残る、`getMaxId` は最大の ID | OK |
| `innerHTML` などの使用 | `public/js/chat/` になし（コメントの1行だけ）。EJS に `<%-` なし | OK |
| `/chat` と JS の配信 | `/chat` 200。4つの JS は 200、`text/javascript` | OK |
| 入力欄の `maxlength` | ユーザー名 40、コメント 1000（上限の2倍）。文字数の表示 `0 / 500` | OK |
| `npm run build` | 成功 | OK |

## TASK-CHAT-C4 2タブでの確認
- 実施日：2026-12-17
- 確認したのは本人（ローカル、`npm run dev`、ブラウザの2タブ）。本人の報告は「全て OK」
- No.5（開発者ツールの Console からの検証を通さない送信）は、同じ内容を TASK-CHAT-C2 で生の WebSocket のクライアントから確認済みのため、本人の確認は省略してよいとした

| No. | 操作 | 期待結果 | 判定 |
|---|---|---|---|
| 1 | タブ1で「確認用A」が「こんにちは」を送る | 両方のタブに再読み込みなしで表示。タブ1では1回だけ | OK |
| 2 | SQL Editor で最新の行を見る | 1 の投稿が保存されている | OK |
| 3 | タブ2を再読み込み | 最新20件が古い順、1 の投稿が最後 | OK |
| 4 | コメントを空・空白だけ・全角空白だけ | 送信ボタンが押せない | OK |
| 5 | 検証を通さない送信 | エラーの文言、DB の件数が増えない | OK（TASK-CHAT-C2 で確認） |
| 6 | `<script>alert(1)</script>`、`<img src=x onerror=alert(1)>`、`"><b>太字</b>` を送る | 実行されず、太字にならず、文字のとおりに両方のタブに表示。再読み込み後も同じ | OK |
| 7 | 「1行目」Shift+Enter「2行目」 | 2行で表示 | OK |
| 8 | 絵文字を含めて上限ちょうど（500文字）／501文字 | 500文字は保存、501文字は送れない | OK |
| 9 | Wi-Fi を切ってから送る | 「現在チャットを利用できません…」、どちらのタブにも出ない、入力は残る、サーバーは止まらない（保存に失敗した投稿を配信しないことの確認） | OK |
| 10 | Wi-Fi を戻して同じ内容をもう一度送る | 保存・表示される | OK |

## TASK-CHAT-D1 席の Model（確保・確認・延長・解放）
- 実施日：2026-12-17
- 変更：`src/apps/chat/chatSeatModel.ts`（新規。`acquireSeat`・`isSeatValid`・`extendSeat`・`releaseSeat`）
- 確認：一時的なスクリプト `chat-seat-check.ts` を `npx tsx` で実行し、実行後に削除した（コミットしていない）。ルーム `main` の席を使い、最後に確認で作った席（`instance_id` が `check`・`check2`）をすべて削除した
- 確認の時点で、本人の `npm run dev`（3000 番）が動いていたが、まだ席を使わない版なので影響なし（開始時の席は 0）

| 確認項目 | 実測 | 判定 |
|---|---|---|
| 1〜5人目の確保 | 5回とも `ok`、`seatCount` が 1〜5 | OK |
| 期限 | 確保直後で約60秒（1人目は5人分の処理の後で 57秒） | OK |
| 6人目 | `full`、`seatCount: 5`。期限内の席は 5 のまま | OK |
| 同時の入室（1席空けて2人が同時に） | `["ok","full"]`。席は 5（定員を超えない。ルームの行のロックが効いている） | OK |
| 満席での引き継ぎ（resumeToken） | `ok`・`resumed: true`・新しいトークン。席は 5 のまま（2席使わない） | OK |
| 古いトークン | `isSeatValid` も `extendSeat` も false（タブの複製などで古いトークンを持つ接続は使えない） | OK |
| 存在しない resumeToken | 引き継がず、通常の入室として数える → 満席なので `full` | OK |
| 延長 | 残り5秒の席が、延長で残り60秒になった | OK |
| 別のルームのトークン | `isSeatValid(token, 'nope')` は false | OK |
| 期限切れ（異常終了の代わりに期限を過去にした） | `isSeatValid`・`extendSeat` は false、期限内の席は 4。次の入室で `ok`（席 5）になり、期限切れの行は削除された | OK |
| 存在しないルーム | 例外（`chat room not found`）。`handleEvent` では `INTERNAL_ERROR` になる | OK |
| 後片付け | 確認で作った席をすべて削除し、席は 0 | OK |
| 型の確認・`npm run build` | どちらもエラーなし | OK |

## TASK-CHAT-D2 入室・投稿・延長・切断に席を入れる（サーバー）
- 実施日：2026-12-17
- 変更：`src/apps/chat/chatService.ts`（`acquire`・`sendMessage` の席の確認・`heartbeat`・`leave`）、`chatSocketHandlers.ts`（`chat:join` を席の確保に置き換え、`chat:heartbeat` を追加、切断で席を解放、`requireSeat`・`dropSeat`・`withSeat`、不明なイベントのログ）
- 確認：本人の `npm run dev`（3000 番）とは別に、`PORT=3001` で確認用のサーバーを起動し、Node 24 の `WebSocket` で Socket.IO の手順を実行する一時的なクライアントを6つ（＝6タブ）つないで確認した。席の数は同じ接続（`db.ts`）で DB から数えた。スクリプトは実行後に削除した
- 作業中の不具合：書き換えのときに古い `registerChatSocket` の先頭が残り、構文エラーになった（型の確認で発見し、削除して解消）

| 確認項目 | 実測 | 判定 |
|---|---|---|
| 5人の入室 | 5人とも `ok`・履歴20件・席のトークンあり。席 5。ログの `seatCount` が 1〜5 | OK |
| 6人目の入室 | `ROOM_FULL`。席は 5 のまま。ログは `outcome: rejected` | OK |
| 6人目の投稿・延長 | どちらも `NOT_JOINED`（保存されない） | OK |
| 1人目の投稿 | 2〜5人目に1回ずつ届き、6人目には届かない | OK |
| 延長 | `ok`、`expiresInMs: 60000` | OK |
| 入室中の接続が再び `chat:join`（再試行など） | 自分の席を引き継ぐ（`resumed: true`）。席は 5 のまま（2席使わない） | OK |
| 1人が閉じる → 6人目が再試行 | 閉じた後の席は 4（切断で解放）。6人目は入室でき、履歴20件。席 5 | OK |
| 切断で席が消えた後に、前のトークンで再入室 | 引き継げない（`resumed: false`）が、空きがあるので通常の入室になる | OK |
| 席が残ったまま（最大実行時間・異常終了の代わり）、新しい接続が前のトークンで再入室 | 満席でも入室でき（`resumed: true`）、席は 5 のまま | OK |
| 引き継がれた古い接続 | 延長が `SEAT_LOST`。その後の投稿は古い接続に届かない（ルームから外れた） | OK |
| 期限切れの席での投稿 | `SEAT_LOST`（保存されない） | OK |
| 不明なイベント | ログ `chat_unknown_event` だけ | OK |
| 全員が閉じた後 | 席 0（すべて解放された） | OK |
| ログ | 本文・ユーザー名・トークンは出ていない。満席の入室は約0.6秒（トランザクションとロック。Neon との往復による） | OK |
| 型の確認・`npm run build` | どちらもエラーなし | OK |
| 補足（今の画面の動き） | ブラウザ側はまだ延長を送らない（TASK-CHAT-D3 で追加）。そのため今の版では、入室から60秒たつと席が期限切れになり、投稿が `SEAT_LOST`（「接続が確認できなくなりました…」）になる。D3 で解消する | 記録 |

## TASK-CHAT-D3 満席・利用不可・再接続の画面と、延長（ブラウザ）
- 実施日：2026-12-17
- 変更：`views/chat/index.ejs`（満席・利用不可・接続失敗の案内、「再試行」「再読み込み」）、`public/js/chat/chatConnection.js`（再接続の設定：10回・1〜5秒・ゆらぎ 0.5、延長のタイマーを1つだけ持つ `startTimers`・`stopTimers`）、`chatView.js`（`showNotice`）、`chatApp.js`（状態の切り替え、席のトークンを `sessionStorage` に保存して再入室で引き継ぐ、20秒ごとの延長、`SEAT_LOST` での再入室、再接続10回の失敗で「再読み込み」）
- 作業中に見つけて直した点：入室の返事を待っている間に切断すると、5秒後に古い接続の `TIMEOUT` が返り、再接続・再入室した後でも「利用できません」に変わってしまう。切断のたびに数を増やし、古い接続への返事は使わないようにした（入室・延長）

| 確認項目 | 実測 | 判定 |
|---|---|---|
| 構文（4つの JS を `node --check`） | エラーなし | OK |
| `innerHTML` などの使用 | なし（`chatView.js` のコメントに「使わない」とあるだけ） | OK |
| `import` と `export` の名前、EJS の要素ID・クラス | 一致 | OK |
| `npm run build` | 成功 | OK |
| 配信（本人の `npm run dev`、3000 番） | `/chat` と4つの JS が 200。新しい `chatApp.js` が配信されている | OK |
| 画面での動作 | TASK-CHAT-D4 で本人が確認した（No.1〜12、No.3 は省略） | OK |

## TASK-CHAT-D4 定員・席の解放・再入室・例外表示の確認（1台）
- 実施日：2026-12-17
- 実施者：本人（ブラウザ・Neon の SQL Editor）。No.3 は TASK-CHAT-D2 でサーバーの拒否（`NOT_JOINED`）を確認済みのため省略

| No. | 確認項目 | 結果 | 判定 |
|---|---|---|---|
| 1 | 5タブで入室 | 期待どおり | OK |
| 2 | 6タブ目は満席の案内 | 期待どおり | OK |
| 3 | 6タブ目からの `chat:send` | 省略（D2 で確認済み） | ― |
| 4 | 投稿は入室中のタブだけに届く | 期待どおり | OK |
| 5 | 1タブを閉じた後の再試行 | 期待どおり | OK |
| 6 | 同時の再試行で5人を超えない | 期待どおり | OK |
| 7 | サーバーの再起動後に自動で再接続・再入室 | 期待どおり | OK |
| 8 | 閉じたタブの席の解放 | 期待どおり | OK |
| 9 | Wi-Fi を切ったときの表示と復帰 | 期待どおり | OK |
| 10 | Wi-Fi を切った状態の新しいタブ | 期待どおり | OK |
| 11 | タブの複製 | 期待どおり | OK |
| 12 | 再接続5回の後に投稿・延長が二重にならない（サーバーを Ctrl+C →`npm run dev` で5回再起動） | 投稿は1回だけ表示。`chat:heartbeat` は20秒に1回だけ | OK |

## TASK-CHAT-E1 同期（`chat:sync`）
- 実施日：2026-12-17
- 変更：`src/apps/chat/chatMessageModel.ts`（`findAfter`）、`chatService.ts`（`syncMessages`：席の確認 → 直近10件ぶんを読み直して最大100件）、`chatSocketHandlers.ts`（`chat:sync` を追加、`KNOWN_EVENTS` に追加）、`public/js/chat/chatConnection.js`（同期のタイマーを延長と同じ形で追加）、`chatMessageStore.js`（新しく加わった件数を返す）、`chatApp.js`（2秒ごとの同期、返事が遅くても重ねて送らない、`truncated` なら入室し直す、延長・同期の失敗の回数をまとめて扱う、表に戻ったときにも同期）
- 確認：本人の `npm run dev`（3000 番）とは別に、`PORT=3001` と `PORT=3002` で確認用のサーバーを2つ起動し（＝別のインスタンスの代わり）、Node 24 の `WebSocket` で一時的なクライアントをつないで確認した。スクリプトは実行後に削除し、サーバーは止めた

| 確認項目 | 実測 | 判定 |
|---|---|---|
| 2つのインスタンス | `16da8289`（3001）と `7c93b700`（3002）。A は 3001、B は 3002 で入室 | OK |
| 入室前の `chat:sync` | `NOT_JOINED` | OK |
| 不正な `afterId`（-1、1.5、文字列の "10"、2147483648、null、空のオブジェクト） | すべて `BAD_REQUEST` | OK |
| A（3001）の投稿 | 保存（ID 42）。A には `chat:message` で届き、B（3002）には `chat:message` では届かない（別のインスタンス） | OK |
| B の `chat:sync` | A の投稿が返る（約0.2秒）。ID の昇順。直近10件ぶんを読み直している（afterId=41 に対して 33〜42） | OK |
| 返る項目 | `id`・`userName`・`comment`・`createdAt` だけ（`client_message_id`・`room_id` は返さない） | OK |
| 新しい投稿がないとき | 0件 | OK |
| `afterId=0` | 37件・`truncated: false`（最大100件の上限内） | OK |
| ログ | `chat_sync` は失敗（`NOT_JOINED`・`BAD_REQUEST`）の7行だけで、成功のログはない。本文・ユーザー名は出ていない | OK |
| 構文（4つの JS）・型の確認・`npm run build` | すべてエラーなし | OK |
| `truncated: true`（100件以上たまったとき）の画面の動き | 確認用の投稿を100件以上入れる必要があるため未確認。処理は「一覧を空にして入室し直す」だけ | 未確認 |
| ブラウザでの動作 | TASK-CHAT-E2 で本人が確認した | OK |

## TASK-CHAT-E2 異なる2台での確認（ローカルの2プロセス）
- 実施日：2026-12-17
- 実施者：本人（ブラウザ・Neon の SQL Editor）。3000 番（`npm run dev`）と 3001 番（`PORT=3001`）の2プロセスを、別のインスタンスの代わりにした
- これで TASK-CHAT-E1 の「ブラウザでの動作」も確認済みとする

| No. | 確認項目 | 結果 | 判定 |
|---|---|---|---|
| 1 | 3000 番に3タブ・3001 番に2タブ | 接続先の表示が2種類。席は `instance_id` ごとに 3 と 2 | OK |
| 2 | 3000 番のタブで投稿 | 3000 番の他のタブにはすぐ、3001 番のタブには約2秒以内に届く。重複なし | OK |
| 3 | 3001 番のタブで投稿 | 逆も同じ | OK |
| 4 | 3001 番で6タブ目 | 満席。合計は5を超えない | OK |
| 5 | 3000 番を止め、約60秒後に6タブ目で再試行 | 3000 番のタブは再接続をくり返し、6タブ目は入室できた（止まったサーバーの席が回収された） | OK |
| 6 | 3000 番を起動し直す | 3000 番のタブが入室し直す。空きがなければ満席の表示 | OK |
| 7 | 3000 番と 3001 番で交互に約10件投稿 | どのタブでも抜け・重複がなく、同じ順に並ぶ | OK |
