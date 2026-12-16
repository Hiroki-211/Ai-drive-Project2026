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
