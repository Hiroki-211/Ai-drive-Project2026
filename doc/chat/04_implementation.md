# リアルタイムチャット 実装手順書（v0.1）

- 作成日：2026-12-16
- 根拠となる文書：[02_requirements.md](./02_requirements.md)（v0.3）、[03_design.md](./03_design.md)（v0.2）
- 進め方：工程 A → B → C → D → E の順に進める。各 TASK の「次へ進む条件」をすべて満たしてから次の TASK に進む。
- 各 TASK の「記録」の表は、**実行した後に自分で記入する**。最後に `06_test_results.md` にまとめる（TASK-CHAT-E6）。
- コードの例は、その工程で必要な部分だけの**最小例**である。設計書の DES-CHAT-xxx を見ながら、ファイルの残りを書く。

---

## 0. 作業の前提

### 0.1 表記
| 表記 | 意味 |
|---|---|
| 【確認済み】 | この手順書を作るときに、ファイル・コマンドで確かめたもの（2026-12-16） |
| 【要確認】 | まだ確かめていないもの。書いてある調べ方で、その TASK の中で確かめてから使う |

### 0.2 作業環境【確認済み】
| 項目 | 状態 |
|---|---|
| OS | Windows 11 |
| Node.js・npm | v24.19.0・11.17.0 |
| ブランチ | `feature/chat`（作成済み。`doc/chat/` だけが未コミット） |
| npm のスクリプト | `dev`：`tsx watch ./index.ts`、`build`：`tsc`、`start`：`node ./dist/index.js` の3つ。`npm test` はない |
| 起動ファイル | `index.ts` の最後で `app.listen(port)`（`port` は `3000` の固定値）。何も export しない |
| `tsconfig.json` | `"include": ["index.ts"]`、`"module": "commonjs"`、`"outDir": "./dist"` |
| DB の接続 | `db.ts` が `import 'dotenv/config'` の後に `process.env.DATABASE_URL` を読み、`new Pool({ connectionString, max: 2 })` を export。未設定なら起動時に例外 |
| `.env` の変数名 | `DATABASE_URL`、`AI_ENABLED`、`GEMINI_API_KEY`、`GEMINI_MODEL`（値は見ていない）。**`DATABASE_URL_POOLED` はない** |
| DB の接続先 | `DATABASE_URL` は Neon の接続プーラー（ホスト名に `-pooler`）。ローカル・Preview・Production で同じ DB（doc/ai/v2/03_implementation_plan.md 0.3、要件定義書【決定 Q-10】） |
| TODO の構成 | `src/apps/todo/todoRouter.ts`（入力の確認・エラー応答・`isDbUnavailable`）、`todoService.ts`（SQL）、`todoViewRouter.ts`（画面）、`types.ts`、`public/todo/todoApi.js`（`type="module"`） |
| 全体の 404・エラーハンドラ | `index.ts` にはない。TODO・AI の API は Router の中に持つ |
| `psql`・`jq` | ない。SQL は Neon の SQL Editor で実行する |

### 0.3 DB の接続方法（再利用するもの）
- 要望書には `DATABASE_URL` と `DATABASE_URL_POOLED` が書かれているが、今のコードが使っているのは **`DATABASE_URL` だけ**【確認済み】。チャットも `db.ts` の `pool` を import して使い、**新しい環境変数は足さない**。`db.ts` は変更しない。
- `DATABASE_URL` はすでにプーラー経由なので、`DATABASE_URL_POOLED` を別に作る必要はない。
- プーラー（トランザクションモード）では、1つのトランザクションの中の `SET LOCAL` と `SELECT … FOR UPDATE` は使える。セッションをまたぐ機能（`LISTEN`・セッション単位のアドバイザリーロック）は使わない（設計もこれらを使っていない）。
- 秘密情報（`DATABASE_URL`）を読むのは `db.ts` だけ。チャットのコードは `process.env` を読まない（`local.ts` の `PORT` を除く）。

### 0.4 コマンドを実行する場所
| 場所 | 使う場面 |
|---|---|
| VS Code のターミナル（**Git Bash**）、リポジトリの直下 | `git`・`npm`・`curl`・`grep` |
| 2つ目の Git Bash | 2台目のサーバー（工程 E） |
| ブラウザ（Chrome か Edge）と開発者ツール（F12） | 画面・WebSocket の確認 |
| Neon の SQL Editor（Neon のコンソール → プロジェクト → SQL Editor） | SQL の実行・データの確認 |
| Vercel のダッシュボード | Preview の URL・ログ・環境変数の確認 |

- PowerShell では `curl` が別のコマンドの別名になっているので、curl は Git Bash で実行する。環境変数の付け方も違う（Git Bash：`PORT=3001 npm run dev`／PowerShell：`$env:PORT=3001; npm run dev`）。

### 0.5 同じポートで2回待ち受けないための決まり
- 変更後は、**`listen` を呼ぶのは `local.ts` だけ**にする。`index.ts` は `server` を作って export するだけで、`app.listen` も `server.listen` も呼ばない。
- `app.listen()` は内部で新しい HTTP サーバーを作る。`index.ts` に `app.listen` を残したまま `local.ts` で `server.listen` すると、別々の2つのサーバーが同じ 3000 番で待とうとして `EADDRINUSE` になる。仮に別のポートで動いても、Socket.IO は片方のサーバーにしか付いていないので、`/chat` の接続が失敗する。
- Vercel は `index.ts` の `export default server` を使い、自分で待ち受ける（設計書 DES-CHAT-003）。

---

## 工程 A：既存アプリの確認・socket.io の追加・`/chat` と接続ログ

### TASK-CHAT-A1 既存アプリの動作確認（変更前の記録）
| 項目 | 内容 |
|---|---|
| 目的 | 変更の後で「既存機能が変わっていない」と判定するための基準を取る |
| 対応 | REQ-CHAT-023 ／ DES-CHAT-027 |
| 変更ファイル | なし |

**コマンド**（Git Bash、リポジトリの直下）
```bash
git branch --show-current
git status --short
npm install
npm run build
npm run dev
```
別の Git Bash で：
```bash
B=http://localhost:3000
curl -s -o /dev/null -w "%{http_code}\n" $B/
curl -s -i $B/api/db-check
curl -s -i $B/api/v1/todos | head -1
curl -s -i -X POST $B/api/v1/todos -H 'Content-Type: application/json' -d '{bad json'
curl -s -i $B/api/v1/ai/nothing | head -1
curl -s -i $B/chat | head -1
curl -s -i $B/nothing-at-all | head -1
```

**確認操作と期待結果**
- ブランチは `feature/chat`。未コミットは `doc/chat/` だけ。
- `npm run build` が成功する。
- `/` は 200、`/api/db-check` は 200 で `"database":"connected"`、TODO の不正な JSON は 400。
- `/chat` と `/nothing-at-all` は、今は Express の既定の 404（`Cannot GET /chat`）。
- ブラウザで `/`・`/todo`・`/ai`・`/ai/v2` を開き、表示を記録する（スクリーンショットでもよい）。

**つまずいたとき**
| 症状 | 切り分け |
|---|---|
| `DATABASE_URLが設定されていません` | `.env` がリポジトリの直下にあるか。`ls -a` で確かめる |
| `/api/db-check` が 503 | Neon のコンソールでプロジェクトが止まっていないか。Wi-Fi がつながっているか |
| `EADDRINUSE :3000` | 前の `npm run dev` が残っている。`netstat -ano | findstr :3000` で PID を見て、そのターミナルを閉じる |

**次へ進む条件**：build が成功し、既存の画面が動いている。記録を埋めた。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| ブランチ・未コミット | | |
| `npm run build` | | |
| `/`・`/todo`・`/ai`・`/ai/v2` | | |
| `/api/db-check` | | |
| TODO の不正な JSON | | |
| `/chat`・`/nothing-at-all`（変更前） | | |

### TASK-CHAT-A2 文書のコミットと socket.io の追加
| 項目 | 内容 |
|---|---|
| 目的 | 文書と実装の変更を分け、Socket.IO を依存に入れる |
| 対応 | REQ-CHAT-019、021 ／ DES-CHAT-001 |
| 変更ファイル | `doc/chat/*`、`package.json`、`package-lock.json` |

**コマンド**（Git Bash、リポジトリの直下）
```bash
git add doc/chat
git commit -m "docs: リアルタイムチャットの要望書・要件定義書・設計書・実装手順書を追加"
npm install socket.io
npm ls socket.io
```

**確認操作と期待結果**
- `package.json` の `dependencies` に `socket.io` が1行増えている。Redis 関係（`@socket.io/redis-adapter`・`redis`）は**入れない**【決定 Q-06】。
- `npm ls socket.io` に入った版が表示される。**版を記録する**【要確認：4.6 以上であること。ブラウザの `emitWithAck` と `timeout` は 4.6 で入った。`npm view socket.io version` で最新版も確かめられる】。
- 型は `socket.io` に含まれるので、`@types/socket.io` は入れない。

**つまずいたとき**：`npm install` が失敗したら、エラーの最初の行を読む。ネットワークのエラーなら時間をおいてやり直す。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| 文書のコミットのハッシュ | | |
| socket.io の版 | | |

### TASK-CHAT-A3 起動の分割（`index.ts` は export、`local.ts` で待ち受け）
| 項目 | 内容 |
|---|---|
| 目的 | Socket.IO を組み込める `http.Server` を作り、ローカルと Vercel の両方で動く形にする。待ち受けを1か所にする |
| 対応 | REQ-CHAT-019、021、023 ／ DES-CHAT-002、003 |
| 変更ファイル | `index.ts`、`local.ts`（新規）、`package.json`（`scripts`）、`tsconfig.json`、`src/apps/chat/chatConfig.ts`（新規）、`src/apps/chat/chatLogger.ts`（新規）、`src/apps/chat/chatSocketHandlers.ts`（新規） |

**追加・変更する処理**
1. `chatConfig.ts` に定数を置く（DES-CHAT-001）。
2. `chatLogger.ts` に、許可した項目だけを出すログ関数を置く（`src/apps/ai/aiLogger.ts` と同じ作り）。
3. `chatSocketHandlers.ts` に `registerChatSocket(io)` を作り、この段階では接続と切断のログだけを出す。
4. `index.ts` の `app.listen(...)` と `const port` を消し、`server` を作って export する。
5. `local.ts` で `listen` する。
6. `package.json` の `dev`・`start` を `local.ts` に向け、`tsconfig.json` の `include` に `local.ts` を足す。

**最小例**

`src/apps/chat/chatConfig.ts`
```ts
import { randomBytes } from 'crypto';

export const ROOM_ID = 'main';
export const SOCKET_ROOM = `chat:${ROOM_ID}`;
export const CAPACITY = 5;
export const USER_NAME_MAX_LENGTH = 20;
export const COMMENT_MAX_LENGTH = 500;
export const HISTORY_LIMIT = 20;
export const SEAT_TTL_SECONDS = 60;
export const HEARTBEAT_INTERVAL_MS = 20_000;
export const SYNC_INTERVAL_MS = 2_000;
export const SYNC_RECHECK = 10;
export const SYNC_LIMIT = 100;
export const SOCKET_PATH = '/api/chat/socket.io';
export const MAX_EVENT_BYTES = 16 * 1024;
export const INSTANCE_ID = randomBytes(4).toString('hex'); // 起動ごとに変わる。秘密ではない
```

`src/apps/chat/chatLogger.ts`（項目は DES-CHAT-028）
```ts
import { INSTANCE_ID } from './chatConfig';

export interface ChatLogEntry {
  event: string;
  outcome?: 'success' | 'error' | 'rejected';
  code?: string;
  seatCount?: number;
  resumed?: boolean;
  commentLength?: number;
  durationMs?: number;
  disconnectReason?: string;
  errorName?: string;
  dbErrorCode?: string;
}

const ALLOWED = ['outcome', 'code', 'seatCount', 'resumed', 'commentLength',
  'durationMs', 'disconnectReason', 'errorName', 'dbErrorCode'] as const;

export function logChat(entry: ChatLogEntry): void {
  const line: Record<string, unknown> = { event: entry.event, instanceId: INSTANCE_ID };
  for (const key of ALLOWED) {
    const value = entry[key];
    if (value !== undefined) line[key] = typeof value === 'string' ? value.slice(0, 64) : value;
  }
  console.log(JSON.stringify(line)); // 本文・ユーザー名・トークンは項目にないので出せない
}
```

`src/apps/chat/chatSocketHandlers.ts`（この段階）
```ts
import { Server, Socket } from 'socket.io';
import { logChat } from './chatLogger';

export function registerChatSocket(io: Server): void {
  io.engine.on('connection_error', (err: { code?: number }) => {
    logChat({ event: 'chat_connection_error', outcome: 'error', code: String(err.code ?? '') });
  });

  io.on('connection', (socket: Socket) => {
    logChat({ event: 'chat_connect', outcome: 'success' });
    socket.on('disconnect', (reason) => {
      logChat({ event: 'chat_disconnect', disconnectReason: reason });
    });
  });
}
```

`index.ts`（変更する部分だけ。既存の行の順番は変えない）
```ts
import { createServer } from 'http';
import { Server } from 'socket.io';
import chatViewRouter from './src/apps/chat/chatViewRouter';
import { registerChatSocket } from './src/apps/chat/chatSocketHandlers';
import { MAX_EVENT_BYTES, SOCKET_PATH } from './src/apps/chat/chatConfig';

// （既存の設定・ルートはそのまま）
app.use('/ai/v2', aiV2ViewRouter);
app.use('/api/ai/v2', aiV2Router);
app.use('/chat', chatViewRouter); // チャット 画面（最後に追加）

// ------------------------------
// HTTPサーバーと Socket.IO（待ち受けは local.ts。Vercel はこの server を使う）
// ------------------------------
const server = createServer(app);
const io = new Server(server, {
  path: SOCKET_PATH,
  transports: ['websocket'], // long-polling を使わない
  serveClient: true,
  maxHttpBufferSize: MAX_EVENT_BYTES,
});
registerChatSocket(io);

export default server;
// app.listen(...) と const port は削除する（二重の待ち受けを防ぐ）
```

`local.ts`（新規）
```ts
import server from './index';
import { INSTANCE_ID } from './src/apps/chat/chatConfig';

const port = Number(process.env.PORT ?? 3000);

server.listen(port, (): void => {
  console.log(`Server started: http://localhost:${port} (instance ${INSTANCE_ID})`);
});
```

`package.json` の `scripts`（`build` は変えない）
```json
"dev": "tsx watch ./local.ts",
"build": "tsc",
"start": "node ./dist/local.js"
```

`tsconfig.json`
```json
"include": ["index.ts", "local.ts"]
```

`chatViewRouter.ts` は TASK-CHAT-A4 で作る。A3 の確認の前に A4 の Router まで作ってから起動してよい。

**コマンド**（Git Bash、リポジトリの直下）
```bash
grep -n "listen(" index.ts local.ts
npm run build
ls dist/index.js dist/local.js
npm run dev
```
別の Git Bash で：
```bash
netstat -ano | findstr :3000
```

**確認操作と期待結果**
- `grep` の結果が `local.ts` の1行だけ（`index.ts` に `listen(` がない）。
- `npm run build` が成功し、`dist/index.js` と `dist/local.js` ができる。
- `npm run dev` で `Server started: http://localhost:3000 (instance xxxxxxxx)` が**1回だけ**出る。
- `netstat` の `LISTENING` の行の PID が1つだけ。
- TASK-CHAT-A1 の curl を同じように実行し、結果が変わらない。

**つまずいたとき**
| 症状 | 切り分け |
|---|---|
| `EADDRINUSE` | `index.ts` に `app.listen` が残っていないか（上の `grep`）。前の `npm run dev` が残っていないか |
| `Server started` が出ない | `package.json` の `dev` が `local.ts` になっているか |
| `Cannot find module './index'` | `local.ts` がリポジトリの直下にあるか |
| `npm start` で何も起きない | `start` が `dist/local.js` になっているか。`dist/index.js` は待ち受けないので、そちらを起動しても何も起きないのが正しい |
| TS のエラー `Module has no default export` | `index.ts` に `export default server;` があるか |

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| `grep -n "listen("` の結果 | | |
| `npm run build`・`dist/local.js` | | |
| `Server started` の回数・インスタンスID | | |
| `netstat` の LISTENING の PID の数 | | |
| A1 の curl の結果（変わらないか） | | |

### TASK-CHAT-A4 `/chat` の画面と接続ログ
| 項目 | 内容 |
|---|---|
| 目的 | `/chat` を表示し、WebSocket だけで Socket.IO に接続できることを確かめる |
| 対応 | REQ-CHAT-001、002、019、022 ／ DES-CHAT-002、004、006、023、025、027 |
| 変更ファイル | `src/apps/chat/chatViewRouter.ts`・`chatController.ts`（新規）、`views/chat/index.ejs`（新規）、`public/js/chat/chatApp.js`（新規）、`views/index.ejs`（リンク） |

**追加・変更する処理**
1. Controller は設定の定数だけを EJS に渡す（投稿は渡さない）。
2. Router の最後に、Router の中のエラーハンドラを置く（`index.ts` に全体のハンドラは足さない【決定 Q-09】）。
3. EJS は `<%= %>` だけを使う。値は `data-` 属性で JS に渡す。
4. `chatApp.js` で接続し、状態を `textContent` で表示する。
5. TOP に `/chat` へのリンクを足す。

**最小例**

`src/apps/chat/chatController.ts`
```ts
import { Request, Response } from 'express';
import { CAPACITY, COMMENT_MAX_LENGTH, HEARTBEAT_INTERVAL_MS, SOCKET_PATH,
  SYNC_INTERVAL_MS, USER_NAME_MAX_LENGTH } from './chatConfig';

export function showChat(_req: Request, res: Response): void {
  res.render('chat/index', {
    userNameMaxLength: USER_NAME_MAX_LENGTH,
    commentMaxLength: COMMENT_MAX_LENGTH,
    capacity: CAPACITY,
    socketPath: SOCKET_PATH,
    syncIntervalMs: SYNC_INTERVAL_MS,
    heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
  });
}
```

`src/apps/chat/chatViewRouter.ts`
```ts
import { NextFunction, Request, Response, Router } from 'express';
import { showChat } from './chatController';
import { logChat } from './chatLogger';

const chatViewRouter = Router();
chatViewRouter.get('/', showChat);

// Router の中のエラーハンドラ（DES-CHAT-025）
chatViewRouter.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) { next(error); return; }
  logChat({ event: 'chat_view', outcome: 'error', errorName: error instanceof Error ? error.name : 'unknown' });
  res.status(500).type('text/plain').send('チャット画面を表示できませんでした');
});

export default chatViewRouter;
```

`views/chat/index.ejs`（骨組み。要素は DES-CHAT-004 の表のとおりに足していく）
```html
<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>チャット</title>
  <link rel="stylesheet" href="/css/style.css">
</head>
<body>
  <main id="chatRoot"
        data-socket-path="<%= socketPath %>"
        data-user-name-max="<%= userNameMaxLength %>"
        data-comment-max="<%= commentMaxLength %>"
        data-capacity="<%= capacity %>"
        data-sync-interval-ms="<%= syncIntervalMs %>"
        data-heartbeat-interval-ms="<%= heartbeatIntervalMs %>">
    <h1>チャット</h1>
    <p id="chatStatus">接続中…</p>
    <p id="chatInstance" hidden></p>
  </main>
  <script src="<%= socketPath %>/socket.io.min.js"></script>
  <script type="module" src="/js/chat/chatApp.js"></script>
</body>
</html>
```

`public/js/chat/chatApp.js`（この段階）
```js
const root = document.getElementById('chatRoot');
const statusText = document.getElementById('chatStatus');

// io() はページで1回だけ呼ぶ（DES-CHAT-017）
const socket = io({ path: root.dataset.socketPath, transports: ['websocket'] });

socket.on('connect', () => { statusText.textContent = '接続しました'; });
socket.on('disconnect', () => { statusText.textContent = '接続が切れました。再接続しています'; });
socket.on('connect_error', () => { statusText.textContent = 'チャットサーバーに接続できません。再接続しています'; });
```

`views/index.ejs`（`<main>` の中に1行足す）
```html
<p><a href="/chat">チャット</a></p>
```

**コマンド**（Git Bash）
```bash
curl -s -i $B/chat | head -1
curl -s -o /dev/null -w "%{http_code}\n" $B/api/chat/socket.io/socket.io.min.js
curl -s -o /dev/null -w "%{http_code}\n" "$B/api/chat/socket.io/?EIO=4&transport=polling"
curl -s -o /dev/null -w "%{http_code}\n" $B/api/chat/nothing
```

**確認操作と期待結果**
- `/chat` は 200。`socket.io.min.js` は 200【要確認：もし 404 なら `socket.io.js` は 200 になるかを試し、返った方の名前を EJS に書く】。
- `transport=polling` の要求は 400（long-polling を拒否している）。`/api/chat/nothing` は既定の 404。
- ブラウザで `http://localhost:3000/chat` を開くと「接続しました」になる。
- 開発者ツールの Network で「WS」で絞り込むと、`/api/chat/socket.io/?EIO=4&transport=websocket` が 101 で1本だけある。`transport=polling` の要求がない。
- サーバーのターミナルに `{"event":"chat_connect",...}` が出る。タブを閉じると `chat_disconnect` が出る。
- サーバーを Ctrl+C で止めると画面が「接続が切れました…」になり、`npm run dev` で起動し直すと「接続しました」に戻る。
- TOP にリンクが1つ増え、押すと `/chat` が開く。
- ページのソース（Ctrl+U）に投稿・接続文字列が含まれない。

**つまずいたとき**
| 症状 | 切り分け |
|---|---|
| `io is not defined` | `socket.io.min.js` の `<script>` が `chatApp.js` より前にあるか。その URL が 200 か |
| ずっと「接続中…」 | 開発者ツールの Console のエラーを見る。サーバーとクライアントの `path` が同じか（`/api/chat/socket.io`）。`transports` が両方 `['websocket']` か |
| `/chat` が `/chat/` に転送される | `public/chat/` というフォルダーを作っていないか。JS は `public/js/chat/` に置く |
| `/chat` が 500 | ターミナルの `chat_view` のログ。`views/chat/index.ejs` のファイル名と、EJS に渡す変数名が合っているか |
| `chatApp.js` が 404 | `public/js/chat/chatApp.js` の場所と、`<script>` の `/js/chat/chatApp.js` |

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| `/chat` のステータス | | |
| `socket.io.min.js`／polling／`/api/chat/nothing` | | |
| WS の要求（101・本数・polling の有無） | | |
| 接続・切断のログ | | |
| サーバー再起動での再接続 | | |
| TOP のリンク | | |

### TASK-CHAT-A5 コミットと Preview への早期デプロイ（段階1）
| 項目 | 内容 |
|---|---|
| 目的 | Vercel で `export default server` と WebSocket が動くかを、実装を進める前に確かめる（設計書 U-01） |
| 対応 | REQ-CHAT-019、021、024 ／ DES-CHAT-003、030 |
| 変更ファイル | なし（コミットとデプロイ） |

**コマンド**（Git Bash）
```bash
git add -A
git status --short
git commit -m "feat: チャットの画面と Socket.IO の接続を追加（起動を local.ts に分割）"
git push -u origin feature/chat
```
- `git status --short` で `.env` が含まれていないことを確かめてからコミットする。

**Preview の URL の調べ方**【要確認】
- これまでは GitHub に push すると Vercel が Preview を作っていた（doc/ai/ai-log.md）。Vercel のダッシュボード → プロジェクト → Deployments で、`feature/chat` の行の URL を開く。
- Vercel の Settings → Environment Variables で、`DATABASE_URL` が **Preview** にも設定されていることを確かめる（値は表示しない）。

**確認操作と期待結果**（Preview の URL で）
- `/`・`/todo`・`/ai`・`/db-sample`・`/api/db-check` が A1 と同じに動く。
- `/chat` で「接続しました」になる。開発者ツールの WS に 101 の接続があり、polling の要求がない。
- 画面を開いたまま **5分以上** 待つと、一度「接続が切れました…」になり、自動で「接続しました」に戻る（Hobby の最大実行時間300秒【R-01】）。かかった時間を記録する。
- Vercel の Logs に `chat_connect`・`chat_disconnect` の JSON が出ている。

**つまずいたとき**
| 症状 | 切り分け |
|---|---|
| 既存の画面も 500 / 404 になる | Vercel の Build Logs。入口が `index.ts` として検出されているか。`export default server` を `export default app` に戻すと既存の画面が動くかで、原因が `server` の export かを切り分ける |
| 既存は動くが WS が 404・失敗 | `/api/chat/socket.io/` が関数に届いていない可能性。Vercel の Logs に要求が来ているかを見る |
| 上の2つが解決しない | **先に進まない。** 設計書 11章 U-01 の代わりの案（`path` の変更、`vercel.json` の追加）を検討し、結果を記録して相談する |

**次へ進む条件**：Preview で既存の画面と `/chat` の WebSocket 接続が動く。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| Preview の URL・コミット | | |
| 既存の画面（Preview） | | |
| `/chat` の WS 接続（Preview） | | |
| 自動で切れて再接続するまでの時間 | | |
| Vercel の Logs の接続ログ | | |

---

## 工程 B：SQL の適用・投稿の保存と最新20件の取得

### TASK-CHAT-B1 Neon への SQL の適用
| 項目 | 内容 |
|---|---|
| 目的 | 投稿・席・ルームのテーブルを作る |
| 対応 | REQ-CHAT-005、006、009 ／ DES-CHAT-010、029 |
| 変更ファイル | `sql/050_create_chat_tables.sql`（新規） |

**検証用の DB について**：今のプロジェクトでは、ローカル・Preview・Production が**同じ Neon の DB** を使っている【決定 Q-10】。そのため「検証用 Neon」に実行すると、本番にもテーブルができる。SQL は新しいテーブルを作るだけで、既存のテーブルには触れない。確認用の投稿は、ユーザー名を「確認用」で始め、最後に消す（TASK-CHAT-E6）。

**最小例**（`sql/050_create_chat_tables.sql`。上限の値は `chatConfig.ts` と同じにする）
```sql
-- リアルタイムチャット用のテーブル（doc/chat/03_design.md DES-CHAT-010）
-- 新しいテーブルを作るだけで、既存のテーブルには触れない。2回実行してもエラーにならない。

CREATE TABLE IF NOT EXISTS chat_rooms (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_rooms_id_format CHECK (id ~ '^[a-z0-9_-]{1,32}$')
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES chat_rooms (id),
  client_message_id UUID NOT NULL UNIQUE,
  user_name TEXT NOT NULL,
  comment TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_messages_user_name_not_blank CHECK (char_length(btrim(user_name)) >= 1),
  CONSTRAINT chat_messages_user_name_max CHECK (char_length(user_name) <= 20),   -- USER_NAME_MAX_LENGTH
  CONSTRAINT chat_messages_user_name_no_newline CHECK (user_name !~ '[\r\n]'),
  CONSTRAINT chat_messages_comment_not_blank CHECK (char_length(btrim(comment)) >= 1),
  CONSTRAINT chat_messages_comment_max CHECK (char_length(comment) <= 500)       -- COMMENT_MAX_LENGTH
);
CREATE INDEX IF NOT EXISTS chat_messages_room_id_idx ON chat_messages (room_id, id DESC);

CREATE TABLE IF NOT EXISTS chat_seats (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES chat_rooms (id),
  seat_token UUID NOT NULL UNIQUE,
  socket_id TEXT NOT NULL,
  instance_id TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS chat_seats_room_expires_idx ON chat_seats (room_id, expires_at);

INSERT INTO chat_rooms (id) VALUES ('main') ON CONFLICT (id) DO NOTHING;

-- 確認：3行が返れば成功
SELECT table_name FROM information_schema.tables
WHERE table_name IN ('chat_rooms', 'chat_messages', 'chat_seats');
```

**実行場所と操作**
1. Neon の SQL Editor で、まず `sql/000_check_connection.sql` を実行し、`current_database()` が `.env` の接続先と同じ DB 名であることを確かめる（接続先のホスト名・DB 名は、Neon のコンソールの Connection Details で見る。`.env` の値をチャットや文書に貼らない）。
2. `sql/050_create_chat_tables.sql` の中身を貼って実行する。
3. もう一度実行して、エラーにならないことを確かめる。

**確認操作と期待結果**
- 最後の SELECT が3行。`SELECT * FROM chat_rooms;` が `main` の1行。
- 制約の確認（すべてエラーになるのが正しい）：
```sql
INSERT INTO chat_messages (room_id, client_message_id, user_name, comment) VALUES ('main', gen_random_uuid(), ' ', 'x');
INSERT INTO chat_messages (room_id, client_message_id, user_name, comment) VALUES ('main', gen_random_uuid(), repeat('a', 21), 'x');
INSERT INTO chat_messages (room_id, client_message_id, user_name, comment) VALUES ('nope', gen_random_uuid(), '確認用', 'x');
```

**つまずいたとき**
| 症状 | 切り分け |
|---|---|
| `gen_random_uuid() does not exist` | `SELECT version();` で PostgreSQL 13 以上か。Neon は通常 16 以上 |
| 日本語が文字化けする | SQL Editor ではなくターミナルから送っていないか。SQL Editor に直接貼る |

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| `current_database()` | | |
| 3つのテーブル・`main` の行 | | |
| 2回目の実行 | | |
| 制約の確認（3つともエラー） | | |

### TASK-CHAT-B2 型・エラー・投稿の Model
| 項目 | 内容 |
|---|---|
| 目的 | 投稿の保存と、ルームごとの最新20件を古い順で取り出す処理を作る |
| 対応 | REQ-CHAT-005、006、007 ／ DES-CHAT-009、011、012 |
| 変更ファイル | `src/apps/chat/types.ts`・`chatErrors.ts`・`chatMessageModel.ts`（新規） |

**追加・変更する処理**
- SQL はすべて固定の文で、値は `$1` などで渡す（TODO の `todoService.ts` と同じ）。
- DB の行（snake_case）を画面用の形（camelCase）に変える関数を1つ置く（TODO の `mapToTodo` と同じ）。
- `chatErrors.ts` に `ChatError` と、TODO の `isDbUnavailable` と同じ判定を置く（ロック待ちの `55P03`、時間切れの `57014` を足す）。

**最小例**

`src/apps/chat/types.ts`
```ts
export interface ChatMessage { id: number; userName: string; comment: string; createdAt: string; }
export interface DbChatMessageRow { id: number; user_name: string; comment: string; created_at: Date; }
export interface NewChatMessage { clientMessageId: string; userName: string; comment: string; }
```

`src/apps/chat/chatErrors.ts`
```ts
export type ChatErrorCode = 'BAD_REQUEST' | 'VALIDATION_ERROR' | 'NOT_JOINED' | 'ROOM_FULL'
  | 'SEAT_LOST' | 'DB_UNAVAILABLE' | 'INTERNAL_ERROR';

export class ChatError extends Error {
  constructor(public code: ChatErrorCode, message: string, public field?: string) {
    super(message);
    this.name = 'ChatError';
  }
}

export const chatErrors = {
  badRequest: () => new ChatError('BAD_REQUEST', '送信内容が正しくありません'),
  notJoined: () => new ChatError('NOT_JOINED', '入室していません。再入室しています'),
  roomFull: () => new ChatError('ROOM_FULL', 'このルームは満席です（定員5名）'),
  seatLost: () => new ChatError('SEAT_LOST', '接続が確認できなくなりました。再入室しています'),
  dbUnavailable: () => new ChatError('DB_UNAVAILABLE', '現在チャットを利用できません。時間をおいて再度お試しください'),
  internal: () => new ChatError('INTERNAL_ERROR', 'エラーが発生しました。時間をおいて再度お試しください'),
};

// TODO の todoRouter.ts の isDbUnavailable と同じ判定に、時間切れとロック待ちを足す
export function isDbUnavailable(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code;
  if (typeof code !== 'string') return false;
  return ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN'].includes(code)
    || code.startsWith('08') || ['57P01', '57014', '55P03'].includes(code);
}
```

`src/apps/chat/chatMessageModel.ts`
```ts
import { pool } from '../../../db'; // 既存の接続を再利用する（db.ts は変更しない）
import { ChatMessage, DbChatMessageRow, NewChatMessage } from './types';

const SQL_INSERT = `
INSERT INTO chat_messages (room_id, client_message_id, user_name, comment)
VALUES ($1, $2, $3, $4)
ON CONFLICT (client_message_id) DO NOTHING
RETURNING id, user_name, comment, created_at;`;

// 内側で新しい順に20件 → 外側で古い順に並べ替える（DES-CHAT-012）
const SQL_LATEST = `
SELECT id, user_name, comment, created_at
FROM (
  SELECT id, user_name, comment, created_at
  FROM chat_messages WHERE room_id = $1
  ORDER BY id DESC LIMIT $2
) AS latest
ORDER BY id ASC;`;

const SQL_FIND_BY_CLIENT_ID =
  'SELECT id, user_name, comment, created_at FROM chat_messages WHERE client_message_id = $1 AND room_id = $2;';

function toMessage(row: DbChatMessageRow): ChatMessage {
  return { id: row.id, userName: row.user_name, comment: row.comment, createdAt: row.created_at.toISOString() };
}

// 保存できたら投稿を、同じ clientMessageId が保存済みなら null を返す
export async function insertMessage(roomId: string, input: NewChatMessage): Promise<ChatMessage | null> {
  const res = await pool.query<DbChatMessageRow>(SQL_INSERT,
    [roomId, input.clientMessageId, input.userName, input.comment]);
  return res.rows.length > 0 ? toMessage(res.rows[0]) : null;
}

export async function findLatest(roomId: string, limit: number): Promise<ChatMessage[]> {
  const res = await pool.query<DbChatMessageRow>(SQL_LATEST, [roomId, limit]);
  return res.rows.map(toMessage);
}

export async function findByClientId(roomId: string, clientMessageId: string): Promise<ChatMessage | null> {
  const res = await pool.query<DbChatMessageRow>(SQL_FIND_BY_CLIENT_ID, [clientMessageId, roomId]);
  return res.rows.length > 0 ? toMessage(res.rows[0]) : null;
}
```

### TASK-CHAT-B3 Model の確認（確認用スクリプト）
| 項目 | 内容 |
|---|---|
| 目的 | 画面を作る前に、保存・再送・最新20件の並び順を確かめる |
| 対応 | REQ-CHAT-005、006、007 ／ DES-CHAT-011、012 |
| 変更ファイル | `chat-model-check.ts`（一時ファイル。確認後に削除し、コミットしない） |

**準備**：Neon の SQL Editor で確認用の投稿を25件入れる。
```sql
INSERT INTO chat_messages (room_id, client_message_id, user_name, comment)
SELECT 'main', gen_random_uuid(), '確認用', '確認用 ' || g FROM generate_series(1, 25) AS g;
```

**最小例**（リポジトリの直下に一時的に置く）
```ts
import { randomUUID } from 'crypto';
import { pool } from './db';
import { findLatest, insertMessage } from './src/apps/chat/chatMessageModel';

async function main(): Promise<void> {
  const latest = await findLatest('main', 20);
  console.log('件数', latest.length, '最初', latest[0]?.comment, '最後', latest.at(-1)?.comment);

  const id = randomUUID();
  const first = await insertMessage('main', { clientMessageId: id, userName: '確認用', comment: '再送の確認' });
  const second = await insertMessage('main', { clientMessageId: id, userName: '確認用', comment: '再送の確認' });
  console.log('1回目', first?.id, '2回目', second); // 2回目は null
  await pool.end();
}
main().catch((e) => { console.error(e.name, e.code); process.exit(1); });
```

**コマンド**（Git Bash、リポジトリの直下）
```bash
npx tsx chat-model-check.ts
rm chat-model-check.ts
```

**確認操作と期待結果**
- `件数 20`、最初が `確認用 6`、最後が `確認用 25`（新しい20件が古い順）。ほかに投稿がある場合は、SQL Editor の `SELECT id, comment FROM chat_messages ORDER BY id DESC LIMIT 20;` と比べる。
- 2回目は `null`（同じ `clientMessageId` は2回保存されない）。
- SQL Editor で `SELECT count(*) FROM chat_messages WHERE comment = '再送の確認';` が 1。
- `git status --short` に `chat-model-check.ts` がない。

**つまずいたとき**
| 症状 | 切り分け |
|---|---|
| 順番が逆 | `SQL_LATEST` の外側の `ORDER BY id ASC` があるか |
| `relation "chat_messages" does not exist` | B1 を実行した DB と `.env` の接続先が同じか（`current_database()`） |
| `created_at.toISOString is not a function` | 列の型が `TIMESTAMPTZ` か（pg は Date で返す） |

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| 最新20件の件数・最初・最後 | | |
| 再送の2回目・DB の件数 | | |

**工程 B のコミット**
```bash
git add sql/050_create_chat_tables.sql src/apps/chat
git commit -m "feat: チャットのテーブルと投稿の保存・最新20件の取得を追加"
```

---

## 工程 C：投稿フォーム・サーバーの検証・同じルームへの配信

### TASK-CHAT-C1 サーバーの入力検証と、イベントの共通処理
| 項目 | 内容 |
|---|---|
| 目的 | どのイベントでも、例外を捕まえてログに出し、ack で画面に知らせる形にする。入力をサーバーで検証する |
| 対応 | REQ-CHAT-014、016、017 ／ DES-CHAT-009、022、026 |
| 変更ファイル | `src/apps/chat/chatValidation.ts`（新規）、`chatSocketHandlers.ts` |

**最小例**

`src/apps/chat/chatValidation.ts`
```ts
import { COMMENT_MAX_LENGTH, USER_NAME_MAX_LENGTH } from './chatConfig';
import { ChatError, chatErrors } from './chatErrors';
import { NewChatMessage } from './types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL_IN_NAME = /[\u0000-\u001f\u007f]/;               // 改行も含めて不可
const CONTROL_IN_COMMENT = /[\u0000-\u0009\u000b-\u001f\u007f]/; // \n だけ可

const length = (s: string): number => [...s].length; // 絵文字などを1文字と数える（TODO と同じ）

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function validateSend(payload: unknown): NewChatMessage {
  if (!isPlainObject(payload)) throw chatErrors.badRequest();
  const { clientMessageId, userName, comment } = payload;
  if (typeof clientMessageId !== 'string' || !UUID_RE.test(clientMessageId)
    || typeof userName !== 'string' || typeof comment !== 'string') throw chatErrors.badRequest();

  const name = userName.trim(); // trim は全角空白・改行も除く
  if (length(name) < 1 || length(name) > USER_NAME_MAX_LENGTH || CONTROL_IN_NAME.test(name)) {
    throw new ChatError('VALIDATION_ERROR',
      `ユーザー名は1〜${USER_NAME_MAX_LENGTH}文字で入力してください（改行は使えません）`, 'userName');
  }
  const text = comment.replace(/\r\n?/g, '\n').trim();
  if (length(text) < 1 || length(text) > COMMENT_MAX_LENGTH || CONTROL_IN_COMMENT.test(text)) {
    throw new ChatError('VALIDATION_ERROR', `コメントは1〜${COMMENT_MAX_LENGTH}文字で入力してください`, 'comment');
  }
  return { clientMessageId, userName: name, comment: text };
}
```

`chatSocketHandlers.ts` に足す共通処理
```ts
type Ack = (body: object) => void;
type Handler = (payload: unknown) => Promise<object>;

function toChatError(error: unknown): ChatError {
  if (error instanceof ChatError) return error;
  if (isDbUnavailable(error)) return chatErrors.dbUnavailable();
  return chatErrors.internal();
}

// すべてのイベントをこの関数で登録する（DES-CHAT-026）
function handleEvent(socket: Socket, event: string, logEvent: string, handler: Handler): void {
  socket.on(event, async (...args: unknown[]) => {
    const ack = args[args.length - 1];
    if (typeof ack !== 'function') {
      logChat({ event: logEvent, outcome: 'error', code: 'BAD_REQUEST' });
      return;
    }
    const started = Date.now();
    try {
      const result = await handler(args.length > 1 ? args[0] : undefined);
      safeAck(ack as Ack, { ok: true, ...result });
    } catch (error) {
      const e = toChatError(error);
      const unexpected = !(error instanceof ChatError);
      logChat({
        event: logEvent, outcome: e.code === 'ROOM_FULL' ? 'rejected' : 'error', code: e.code,
        durationMs: Date.now() - started,
        errorName: unexpected && error instanceof Error ? error.name : undefined,
        dbErrorCode: unexpected ? String((error as { code?: unknown })?.code ?? '') || undefined : undefined,
      });
      safeAck(ack as Ack, { ok: false, code: e.code, message: e.message, field: e.field });
    }
  });
}

function safeAck(ack: Ack, body: object): void {
  try { ack(body); } catch { /* 切断済みなど。ここで例外を外に出さない */ }
}
```

### TASK-CHAT-C2 仮の入室と投稿・配信（サーバー）
| 項目 | 内容 |
|---|---|
| 目的 | 入室で最新20件を返し、投稿を「検証 → 保存 → 同じルームへ配信」の順で処理する |
| 対応 | REQ-CHAT-003、004、005、006、007 ／ DES-CHAT-007、008、013、014 |
| 変更ファイル | `src/apps/chat/chatService.ts`（新規）、`chatSocketHandlers.ts` |

この工程の入室は**仮**で、席は使わず `socket.data.joined = true` にするだけ。席は工程 D で入れる。

**最小例**

`src/apps/chat/chatService.ts`（この段階）
```ts
import { HISTORY_LIMIT, ROOM_ID } from './chatConfig';
import { chatErrors } from './chatErrors';
import { findByClientId, findLatest, insertMessage } from './chatMessageModel';
import { ChatMessage, NewChatMessage } from './types';

export async function loadHistory(): Promise<ChatMessage[]> {
  return findLatest(ROOM_ID, HISTORY_LIMIT);
}

export async function sendMessage(input: NewChatMessage): Promise<{ message: ChatMessage; duplicated: boolean }> {
  const saved = await insertMessage(ROOM_ID, input);
  if (saved) return { message: saved, duplicated: false };
  const existing = await findByClientId(ROOM_ID, input.clientMessageId); // 再送
  if (!existing) throw chatErrors.internal();
  return { message: existing, duplicated: true };
}
```

`registerChatSocket` の `connection` の中（この段階）
```ts
io.on('connection', (socket: Socket) => {
  logChat({ event: 'chat_connect', outcome: 'success' });

  handleEvent(socket, 'chat:join', 'chat_join', async () => {
    socket.join(SOCKET_ROOM);              // 先にルームに入る（履歴の間の新着も受け取る）
    socket.data.joined = true;
    const messages = await chatService.loadHistory();
    return { messages, instanceId: INSTANCE_ID, capacity: CAPACITY };
  });

  handleEvent(socket, 'chat:send', 'chat_send', async (payload) => {
    if (!socket.data.joined) throw chatErrors.notJoined();
    const input = validateSend(payload);    // 1. 検証（DB を使わない）
    const result = await chatService.sendMessage(input); // 2. 保存
    if (!result.duplicated) io.to(SOCKET_ROOM).emit('chat:message', result.message); // 3. 保存できたものだけ配信
    logChat({ event: 'chat_send', outcome: 'success', commentLength: [...input.comment].length });
    return result;
  });

  socket.on('disconnect', (reason) => logChat({ event: 'chat_disconnect', disconnectReason: reason }));
});
```
- 保存（2）で例外が出ると 3 に進まないので、保存に失敗した投稿は配信されない。例外は `handleEvent` が捕まえて ack で返す。
- `io.on('connection', …)` の中では、その `socket` にだけ登録する（DES-CHAT-017）。

### TASK-CHAT-C3 投稿フォームと表示（ブラウザ）
| 項目 | 内容 |
|---|---|
| 目的 | ユーザー名とコメントを送り、届いた投稿を `textContent` で表示する。投稿IDで重複を除く |
| 対応 | REQ-CHAT-003、004、006、007、014、022 ／ DES-CHAT-004、005、013、014、022、023 |
| 変更ファイル | `views/chat/index.ejs`、`public/js/chat/chatApp.js`・`chatConnection.js`・`chatMessageStore.js`・`chatView.js`（新規） |

**追加・変更する処理**
- EJS に一覧・フォーム・エラー表示・文字数を足す（DES-CHAT-004 の表）。`maxlength` は上限の2倍。
- `chatMessageStore.js`：`Map` に投稿IDで入れ、IDの昇順で最大100件を返す。
- `chatView.js`：`createElement` と `textContent` だけで描く。`innerHTML` を使わない。
- `chatConnection.js`：`io()` を1回だけ呼び、`emitWithAck` に5秒の待機期限を付ける。
- `chatApp.js`：接続したら `chat:join`、成功で一覧とフォームを表示。送信で `chat:send`。

**最小例**

`views/chat/index.ejs` に足す部分
```html
<p id="chatError" role="alert"></p>
<ol id="chatMessages" class="chat-messages" aria-live="polite" hidden></ol>
<form id="chatForm" hidden>
  <label>ユーザー名
    <input id="chatUserName" autocomplete="nickname" maxlength="<%= userNameMaxLength * 2 %>">
  </label>
  <label>コメント
    <textarea id="chatComment" rows="3" maxlength="<%= commentMaxLength * 2 %>"></textarea>
  </label>
  <span id="chatCommentCount">0 / <%= commentMaxLength %></span>
  <button id="chatSend" type="submit" disabled>送信</button>
</form>
<style>
  .chat-comment { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
```

`public/js/chat/chatMessageStore.js`
```js
const MAX_KEEP = 100;
const byId = new Map();

export function addMessages(list) { for (const m of list) byId.set(m.id, m); } // 同じIDは1つになる
export function getMessages() { return [...byId.values()].sort((a, b) => a.id - b.id).slice(-MAX_KEEP); }
export function getMaxId() { let max = 0; for (const id of byId.keys()) if (id > max) max = id; return max; }
export function clearMessages() { byId.clear(); }
```

`public/js/chat/chatView.js`
```js
const list = document.getElementById('chatMessages');
const errorText = document.getElementById('chatError');
const timeFormat = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
});

function createItem(m) {
  const li = document.createElement('li');
  const name = document.createElement('strong');
  name.textContent = m.userName;              // textContent なのでタグとして解釈されない
  const time = document.createElement('time');
  time.dateTime = m.createdAt;
  time.textContent = timeFormat.format(new Date(m.createdAt));
  const comment = document.createElement('p');
  comment.className = 'chat-comment';
  comment.textContent = m.comment;            // 改行は CSS の pre-wrap で表示
  li.append(name, ' ', time, comment);
  return li;
}

export function renderMessages(messages) {
  list.replaceChildren(...messages.map(createItem));
  list.lastElementChild?.scrollIntoView({ block: 'end' });
}

export function showError(message) { errorText.textContent = message ?? ''; }
```

`public/js/chat/chatConnection.js`（この段階）
```js
const root = document.getElementById('chatRoot');

// ページを開いたときに1回だけ作る。再接続しても同じ socket を使う
export const socket = io({ path: root.dataset.socketPath, transports: ['websocket'] });

export async function request(event, payload) {
  if (!socket.connected) return { ok: false, code: 'DISCONNECTED', message: '接続していません。再接続を待っています' };
  try {
    return await socket.timeout(5000).emitWithAck(event, payload);
  } catch {
    return { ok: false, code: 'TIMEOUT', message: 'サーバーから応答がありませんでした' };
  }
}
```

`public/js/chat/chatApp.js`（この段階の要点）
```js
import { socket, request } from './chatConnection.js';
import { addMessages, getMessages, clearMessages } from './chatMessageStore.js';
import { renderMessages, showError } from './chatView.js';

// イベントは読み込み時に1回だけ登録する（connect の中で登録しない）
socket.on('chat:message', (m) => { addMessages([m]); renderMessages(getMessages()); });
socket.on('connect', join);

async function join() {
  const res = await request('chat:join', {});
  if (!res.ok) { showError(res.message); return; }
  addMessages(res.messages);                   // 入室中に届いた新着と ID で統合
  renderMessages(getMessages());
  // 一覧とフォームを表示し、送信ボタンを使えるようにする
}

let pendingId = null; // 応答がなかった投稿を、同じIDで再送するため
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  pendingId ??= crypto.randomUUID();
  sendButton.disabled = true;
  const res = await request('chat:send', {
    clientMessageId: pendingId, userName: nameInput.value, comment: commentInput.value,
  });
  if (res.ok) {
    pendingId = null;
    commentInput.value = '';
    addMessages([res.message]);
    renderMessages(getMessages());
    showError('');
  } else {
    if (res.code !== 'TIMEOUT') pendingId = null; // 確実に保存されていないときだけ新しいIDにする
    showError(res.message);                      // 入力は残す
  }
  updateSendButton();
});
```
- 文字数は `[...value].length` で数え、`0〜上限` の外なら送信ボタンを押せなくする。`comment` の Enter で送信、Shift+Enter で改行、`e.isComposing` の間は送信しない。
- `localStorage` にユーザー名を保存し、次回の入力欄に入れる（DES-CHAT-004）。

### TASK-CHAT-C4 2タブでの確認
| 項目 | 内容 |
|---|---|
| 目的 | 保存・配信・履歴・検証・XSS 対策を画面で確かめる |
| 対応 | REQ-CHAT-003〜007、014、016、022 ／ DES-CHAT-013、014、022、023 |
| 変更ファイル | なし |

**確認操作と期待結果**（ブラウザ、`http://localhost:3000/chat` を2タブ）
| No. | 操作 | 期待結果 |
|---|---|---|
| 1 | タブ1でユーザー名「確認用A」、コメント「こんにちは」を送る | 両方のタブに再読み込みなしで表示される。タブ1では1回だけ表示される |
| 2 | SQL Editor で `SELECT * FROM chat_messages ORDER BY id DESC LIMIT 1;` | 1 の投稿が保存されている |
| 3 | タブ2を再読み込み | 最新20件が古い順に表示され、1 の投稿が最後にある |
| 4 | コメントを空・空白だけ・全角空白だけにする | 送信ボタンが押せない |
| 5 | 開発者ツールの Console で検証を通さずに送る（下のコード） | エラーの文言が返り、DB の件数が増えない |
| 6 | ユーザー名・コメントに `<script>alert(1)</script>`、`<img src=x onerror=alert(1)>`、`"><b>太字</b>` を入れて送る | 何も実行されず、太字にもならず、入力した文字のとおりに両方のタブに表示される。再読み込み後も同じ |
| 7 | コメントに「1行目」Shift+Enter「2行目」 | 2行で表示される |
| 8 | 絵文字を含めて上限ちょうど（500文字）を送る | 保存される。501文字は送れない |
| 9 | Wi-Fi を切ってから送る（サーバーはローカルなので動いたまま） | 「現在チャットを利用できません…」が表示され、どちらのタブにも投稿が出ない。入力は残る。サーバーは止まらない |
| 10 | Wi-Fi を戻して同じ内容をもう一度送る | 保存・表示される |

No.5 の Console（検証を飛ばしてサーバーの検証を確かめる。`io` で別の接続を1本作る）
```js
const s = io({ path: '/api/chat/socket.io', transports: ['websocket'] });
await new Promise((r) => s.on('connect', r));
await s.emitWithAck('chat:join', {});
console.log(await s.emitWithAck('chat:send', { clientMessageId: crypto.randomUUID(), userName: '確認用', comment: '   ' }));
console.log(await s.emitWithAck('chat:send', { clientMessageId: crypto.randomUUID(), userName: 123, comment: 'x' }));
console.log(await s.emitWithAck('chat:send', { clientMessageId: crypto.randomUUID(), userName: '確認用', comment: 'a'.repeat(501) }));
console.log(await s.emitWithAck('chat:send', { clientMessageId: crypto.randomUUID(), userName: '確認\n用', comment: 'x' }));
s.disconnect();
```
期待：順に `VALIDATION_ERROR`（comment）、`BAD_REQUEST`、`VALIDATION_ERROR`（comment）、`VALIDATION_ERROR`（userName）。

**つまずいたとき**
| 症状 | 切り分け |
|---|---|
| 自分のタブに2回表示される | ストアが投稿IDで `Map` に入れているか。ID が文字列と数値で混ざっていないか（`typeof m.id`） |
| もう片方のタブに届かない | `chat:join` で `socket.join(SOCKET_ROOM)` しているか。`emit` の部屋の名前が同じか |
| 送信しても反応がない | Console のエラー。サーバーのログに `chat_send` が出ているか。ack を返しているか |
| No.9 で 500 系の文言にならない | ログの `dbErrorCode`。`isDbUnavailable` に入っていないコードなら、判定に足すか記録する |
| 送るたびに接続が切れる | 送った大きさが `maxHttpBufferSize`（16KB）を超えていないか |

**記録**：上の表の No.1〜10 の実測と判定。

**工程 C のコミット**
```bash
git add -A && git status --short
git commit -m "feat: チャットの投稿・保存・同じルームへの配信と入力検証を追加"
```

---

## 工程 D：5人の定員・切断時の席の解放・再入室・例外の表示

### TASK-CHAT-D1 席の Model（確保・確認・延長・解放）
| 項目 | 内容 |
|---|---|
| 目的 | 全インスタンスで共有できる DB の席で、定員5人を原子的に守る |
| 対応 | REQ-CHAT-009、011、012、013 ／ DES-CHAT-011、018、019 |
| 変更ファイル | `src/apps/chat/chatSeatModel.ts`（新規） |

**最小例**（確保。DES-CHAT-018 の 1〜6）
```ts
import { randomUUID } from 'crypto';
import { PoolClient } from 'pg';
import { pool } from '../../../db';
import { CAPACITY, SEAT_TTL_SECONDS } from './chatConfig';

export type AcquireResult =
  | { status: 'ok'; seatToken: string; resumed: boolean; seatCount: number }
  | { status: 'full'; seatCount: number };

export async function acquireSeat(roomId: string, socketId: string, instanceId: string,
  resumeToken: string | null): Promise<AcquireResult> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL statement_timeout = '3s'");
    await client.query("SET LOCAL lock_timeout = '2s'");
    // 1. ルームの行をロック（同じルームの入室を1つずつ処理する）
    const room = await client.query('SELECT id FROM chat_rooms WHERE id = $1 FOR UPDATE', [roomId]);
    if (room.rowCount === 0) throw new Error('chat room not found');
    // 2. 期限切れの席を回収
    await client.query('DELETE FROM chat_seats WHERE room_id = $1 AND expires_at <= NOW()', [roomId]);

    const newToken = randomUUID();
    // 3. 同じタブの再接続なら席を引き継ぐ（トークンは新しくする）
    if (resumeToken) {
      const resumed = await client.query(
        `UPDATE chat_seats SET seat_token = $1, socket_id = $2, instance_id = $3,
           expires_at = NOW() + make_interval(secs => $4), updated_at = NOW()
         WHERE seat_token = $5 AND room_id = $6`,
        [newToken, socketId, instanceId, SEAT_TTL_SECONDS, resumeToken, roomId]);
      if (resumed.rowCount === 1) {
        const count = await countSeats(client, roomId);
        await client.query('COMMIT');
        return { status: 'ok', seatToken: newToken, resumed: true, seatCount: count };
      }
    }
    // 4〜5. 数えて、5未満なら確保
    const count = await countSeats(client, roomId);
    if (count >= CAPACITY) {
      await client.query('ROLLBACK');
      return { status: 'full', seatCount: count };
    }
    await client.query(
      `INSERT INTO chat_seats (room_id, seat_token, socket_id, instance_id, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + make_interval(secs => $5))`,
      [roomId, newToken, socketId, instanceId, SEAT_TTL_SECONDS]);
    await client.query('COMMIT'); // 6.
    return { status: 'ok', seatToken: newToken, resumed: false, seatCount: count + 1 };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function countSeats(client: PoolClient, roomId: string): Promise<number> {
  const res = await client.query<{ count: string }>('SELECT count(*) FROM chat_seats WHERE room_id = $1', [roomId]);
  return Number(res.rows[0].count); // count は文字列で返る
}
```

残りの3つ（S2〜S4。設計書 DES-CHAT-011 の表のとおり）
```ts
export async function isSeatValid(seatToken: string, roomId: string): Promise<boolean> {
  const res = await pool.query(
    'SELECT 1 FROM chat_seats WHERE seat_token = $1 AND room_id = $2 AND expires_at > NOW()', [seatToken, roomId]);
  return res.rows.length > 0;
}

export async function extendSeat(seatToken: string, roomId: string): Promise<boolean> {
  const res = await pool.query(
    `UPDATE chat_seats SET expires_at = NOW() + make_interval(secs => $3), updated_at = NOW()
     WHERE seat_token = $1 AND room_id = $2 AND expires_at > NOW()`, [seatToken, roomId, SEAT_TTL_SECONDS]);
  return res.rowCount === 1;
}

export async function releaseSeat(seatToken: string): Promise<void> {
  await pool.query('DELETE FROM chat_seats WHERE seat_token = $1', [seatToken]);
}
```
- 1 のロックがあるので、5人目と6人目が同時に来ても、後の方は前の方の `COMMIT` を待ってから数える。
- `pool` は `max: 2`。トランザクションは短く保ち、必ず `release()` する（`finally`）。

### TASK-CHAT-D2 入室・投稿・延長・切断に席を入れる（サーバー）
| 項目 | 内容 |
|---|---|
| 目的 | 仮の入室（工程 C）を、席の確保に置き換える。席のない接続には何も返さない |
| 対応 | REQ-CHAT-002、009、010、012、013、016、017 ／ DES-CHAT-007、008、013、014、016、018、020、026 |
| 変更ファイル | `chatService.ts`、`chatSocketHandlers.ts`、`chatValidation.ts` |

**追加・変更する処理**
1. `chat:join`：`resumeToken` を検証（UUID でなければ `null`）→ 席の確保 → 満席なら `ROOM_FULL` → `socket.data.seatToken` に保存 → `socket.join` → 最新20件。最新20件で失敗したら席を解放して `socket.leave` してから例外を投げる。
2. `chat:send`：`socket.data.joined` の確認を、`seatToken` の確認と DB の席の確認（`isSeatValid`）に置き換える。期限切れなら `SEAT_LOST` にして、`socket.data.seatToken` を消し `socket.leave`。
3. `chat:heartbeat`：`extendSeat`。0行なら `SEAT_LOST`。
4. `disconnect`：`seatToken` があれば `releaseSeat`。失敗はログだけ（60秒で回収される）。
5. 知らないイベントは `socket.onAny` でログだけ出す。

**最小例**（`connection` の中。工程 C の `chat:join` を置き換える）
```ts
function dropSeat(socket: Socket): void {
  socket.data.seatToken = undefined;
  socket.leave(SOCKET_ROOM);
}

function requireSeat(socket: Socket): string {
  const token = socket.data.seatToken as string | undefined;
  if (!token) throw chatErrors.notJoined();
  return token;
}

handleEvent(socket, 'chat:join', 'chat_join', async (payload) => {
  const resumeToken = parseResumeToken(payload); // UUID でなければ null
  const seat = await acquireSeat(ROOM_ID, socket.id, INSTANCE_ID, resumeToken);
  if (seat.status === 'full') throw chatErrors.roomFull(); // 席・履歴・ルームのどれも与えない

  socket.data.seatToken = seat.seatToken;
  socket.join(SOCKET_ROOM);
  try {
    const messages = await chatService.loadHistory();
    logChat({ event: 'chat_join', outcome: 'success', seatCount: seat.seatCount, resumed: seat.resumed });
    return { seatToken: seat.seatToken, resumed: seat.resumed, messages, capacity: CAPACITY, instanceId: INSTANCE_ID };
  } catch (error) {
    dropSeat(socket);
    await releaseSeat(seat.seatToken).catch(() => undefined); // 席だけ残さない
    throw error;
  }
});

handleEvent(socket, 'chat:heartbeat', 'chat_heartbeat', async () => {
  const token = requireSeat(socket);
  if (!(await extendSeat(token, ROOM_ID))) { dropSeat(socket); throw chatErrors.seatLost(); }
  return { expiresInMs: SEAT_TTL_SECONDS * 1000 };
});

socket.on('disconnect', async (reason) => {
  const token = socket.data.seatToken as string | undefined;
  logChat({ event: 'chat_disconnect', disconnectReason: reason });
  if (!token) return;
  try { await releaseSeat(token); }
  catch (error) { logChat({ event: 'chat_disconnect', outcome: 'error', errorName: (error as Error)?.name }); }
});
```
- `chat:send` は、検証の前に `requireSeat(socket)`、検証の後に `isSeatValid` を確かめてから保存する（DES-CHAT-014 の 2〜5）。
- 満席のときは `socket.join` も履歴の取得もしないので、6人目には新着も履歴も届かない。

### TASK-CHAT-D3 状態の表示・再試行・再接続・再入室（ブラウザ）
| 項目 | 内容 |
|---|---|
| 目的 | 満席・利用不可・再接続中を画面に出し、自動で再接続・再入室する。リスナーとタイマーを増やさない |
| 対応 | REQ-CHAT-010、013、015、018 ／ DES-CHAT-005、016、017 |
| 変更ファイル | `views/chat/index.ejs`（`chatFull`・`chatUnavailable`・再試行ボタン）、`chatApp.js`、`chatConnection.js`、`chatView.js` |

**追加・変更する処理**
1. `setState(state)` を1つ作り、DES-CHAT-005 の表のとおりに表示・非表示・送信ボタンを切り替える。`full`・`unavailable` では `clearMessages()` して一覧を消す。
2. 入室の ack の `seatToken` を `sessionStorage` に保存し、次の `chat:join` で `resumeToken` として送る。
3. 再接続の設定を `io()` に足す。`reconnect_failed` で `failed`。
4. 延長（20秒）のタイマーを、変数1つで持つ。開始の前に必ず止める。
5. 「再試行」は新しい接続を作らず、`join()` を呼ぶだけ。

**最小例**（`chatConnection.js` と `chatApp.js` の要点）
```js
// chatConnection.js
export const socket = io({
  path: root.dataset.socketPath,
  transports: ['websocket'],
  reconnectionAttempts: 10,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  randomizationFactor: 0.5,
});

let heartbeatTimer = null;
export function startTimers(onHeartbeat) {
  stopTimers();                                     // 二重に動かさない
  heartbeatTimer = setInterval(onHeartbeat, Number(root.dataset.heartbeatIntervalMs));
}
export function stopTimers() {
  clearInterval(heartbeatTimer);
  heartbeatTimer = null;
}
```

```js
// chatApp.js（イベントの登録はモジュールの読み込み時の1回だけ）
const SEAT_KEY = 'chatSeatToken';

socket.on('connect', join);
socket.on('disconnect', () => { stopTimers(); setState('reconnecting'); });
socket.io.on('reconnect_failed', () => setState('failed'));
retryButtons.forEach((b) => b.addEventListener('click', () => (socket.connected ? join() : socket.connect())));

async function join() {
  setState('joining');
  const res = await request('chat:join', { resumeToken: sessionStorage.getItem(SEAT_KEY) });
  if (!res.ok) {
    sessionStorage.removeItem(SEAT_KEY);
    setState(res.code === 'ROOM_FULL' ? 'full' : 'unavailable', res.message);
    return;
  }
  sessionStorage.setItem(SEAT_KEY, res.seatToken);
  addMessages(res.messages);
  renderMessages(getMessages());
  showInstance(res.instanceId);                    // ?debug=1 のときだけ表示
  setState('joined');
  startTimers(heartbeat);
}

async function heartbeat() {
  const res = await request('chat:heartbeat', {});
  if (!res.ok && (res.code === 'SEAT_LOST' || res.code === 'NOT_JOINED')) { stopTimers(); join(); }
  else if (!res.ok) showError(res.message);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && currentState === 'joined') heartbeat();
});
```
- `chat:send` の結果が `SEAT_LOST`・`NOT_JOINED` のときも、入力を残したまま `join()` する。

### TASK-CHAT-D4 定員・席の解放・再入室・例外表示の確認（1台）
| 項目 | 内容 |
|---|---|
| 目的 | 1台のサーバーで、定員・解放・回収・再入室・障害の表示を確かめる |
| 対応 | REQ-CHAT-009〜013、015〜018 ／ DES-CHAT-005、016〜020 |
| 変更ファイル | なし |

席の数は Neon の SQL Editor で見る。
```sql
SELECT instance_id, count(*) FILTER (WHERE expires_at > NOW()) AS active, count(*) AS total
FROM chat_seats WHERE room_id = 'main' GROUP BY instance_id;
```

| No. | 操作 | 期待結果 |
|---|---|---|
| 1 | `/chat` を5タブ開く | 5タブとも入室。`active` が 5 |
| 2 | 6タブ目を開く | 満席の案内と「再試行」。一覧・フォームが出ない。開発者ツールの WS の Messages に `chat:message` が来ない。`active` は 5 のまま |
| 3 | 6タブ目の Console で、C4 の No.5 の方法で `chat:send` を送る | `NOT_JOINED`。DB の件数が増えない |
| 4 | タブ1で投稿する | タブ2〜5に届き、6タブ目には届かない |
| 5 | タブ1を閉じ、6タブ目で「再試行」 | 入室でき、最新20件が表示される。サーバーのログに `chat_disconnect` |
| 6 | 2つのタブで同時に入室する（4人入室中に、2つのタブで「再試行」をほぼ同時に押す） | 入れるのは1つだけ。`active` は 5 を超えない |
| 7 | 5人入室中にサーバーを Ctrl+C で止め、すぐ `npm run dev` で起動する | 各タブが自動で再接続・再入室し、最新20件が戻る。再入室までは送信ボタンが押せない。`active` は 5 のまま（席を引き継いだ）。ログの `resumed` が true |
| 8 | 5タブを閉じ、Ctrl+C でサーバーを止めてから再起動し、すぐ SQL を見る | 閉じたタブの席は消えている。止める前に開いていたタブがあれば、その席は最大60秒残り、60秒後の入室で消える |
| 9 | 入室中に Wi-Fi を切る | 投稿で「現在チャットを利用できません…」。延長の失敗も表示される。Wi-Fi を戻すと投稿できる。サーバーは止まらない |
| 10 | Wi-Fi を切った状態で新しいタブを開く | 利用できない案内と「再試行」。履歴が表示されない |
| 11 | タブを複製する（タブを右クリック →「複製」） | 複製したタブが入室し、元のタブは次の延長（20秒以内）で再入室になる（設計書 11.2 の 3） |
| 12 | 再接続を5回起こした後（ソースを保存して `tsx watch` を5回再起動）、1回投稿する | 一覧に1回だけ表示される。WS の Messages で `chat:heartbeat` が20秒に1回だけ |

**つまずいたとき**
| 症状 | 切り分け |
|---|---|
| 6人目も入れる | `countSeats` が期限切れの削除の後か。`FOR UPDATE` があるか。`chat_rooms` に `main` があるか |
| 再起動で全員が満席になる | `resumeToken` を送っているか（`sessionStorage`）。古い席が引き継がれず、新しい席を取ろうとしている |
| 席が減らない | `disconnect` の処理で `releaseSeat` を呼んでいるか。ログに `chat_disconnect` の `outcome: error` が出ていないか |
| 投稿が2回表示・延長が2回送られる | `socket.on` を `connect` や `join` の中で登録していないか。`startTimers` の最初に `stopTimers` があるか |
| `lock_timeout` のエラーが出る | 別のトランザクションが `COMMIT` されずに残っていないか。`finally` の `release()` |

**記録**：No.1〜12 の実測と判定。

**工程 D のコミット**
```bash
git add -A && git status --short
git commit -m "feat: チャットの定員（5人）・席の解放と回収・再接続と再入室を追加"
```

---

## 工程 E：複数インスタンスの同期・共有の定員・2台での確認・回帰確認

### TASK-CHAT-E1 同期（`chat:sync`）
| 項目 | 内容 |
|---|---|
| 目的 | 別のインスタンスに接続している人にも投稿が届くようにする |
| 対応 | REQ-CHAT-007、008 ／ DES-CHAT-008、015、017 |
| 変更ファイル | `chatMessageModel.ts`、`chatService.ts`、`chatValidation.ts`、`chatSocketHandlers.ts`、`chatConnection.js`、`chatApp.js` |

**最小例**

サーバー（Model と ハンドラ）
```ts
// chatMessageModel.ts
const SQL_AFTER = `SELECT id, user_name, comment, created_at FROM chat_messages
WHERE room_id = $1 AND id > $2 ORDER BY id ASC LIMIT $3;`;
export async function findAfter(roomId: string, afterId: number, limit: number): Promise<ChatMessage[]> {
  const res = await pool.query<DbChatMessageRow>(SQL_AFTER, [roomId, afterId, limit]);
  return res.rows.map(toMessage);
}

// chatSocketHandlers.ts（connection の中）
handleEvent(socket, 'chat:sync', 'chat_sync', async (payload) => {
  const token = requireSeat(socket);
  const afterId = validateAfterId(payload);     // 0以上の整数で 2147483647 以下。違えば BAD_REQUEST
  if (!(await isSeatValid(token, ROOM_ID))) { dropSeat(socket); throw chatErrors.seatLost(); }
  const from = Math.max(0, afterId - SYNC_RECHECK); // 直近10件は毎回読み直す（取りこぼし防止）
  const messages = await findAfter(ROOM_ID, from, SYNC_LIMIT);
  return { messages, truncated: messages.length >= SYNC_LIMIT };
});
```
- `chat_sync` の成功のログは出さない（2秒ごとで多すぎるため。DES-CHAT-028）。`handleEvent` は失敗のときだけログを出すので、成功のログを書かなければよい。

ブラウザ（`chatConnection.js` のタイマーに同期を足す）
```js
let syncTimer = null;
export function startTimers(onHeartbeat, onSync) {
  stopTimers();
  heartbeatTimer = setInterval(onHeartbeat, Number(root.dataset.heartbeatIntervalMs));
  syncTimer = setInterval(onSync, Number(root.dataset.syncIntervalMs));
}
export function stopTimers() {
  clearInterval(heartbeatTimer); clearInterval(syncTimer);
  heartbeatTimer = null; syncTimer = null;
}
```

```js
// chatApp.js
let syncFailures = 0;
async function sync() {
  const res = await request('chat:sync', { afterId: getMaxId() });
  if (res.ok) {
    syncFailures = 0;
    if (res.truncated) { stopTimers(); clearMessages(); join(); return; } // 長く止まっていた
    addMessages(res.messages);
    renderMessages(getMessages());
    enableSend();
    return;
  }
  if (res.code === 'SEAT_LOST' || res.code === 'NOT_JOINED') { stopTimers(); join(); return; }
  syncFailures += 1;
  disableSend('接続状態を確認できません');
  if (syncFailures >= 3) { stopTimers(); setState('unavailable', res.message); }
}
```
- `join()` の最後を `startTimers(heartbeat, sync)` に変える。`visibilitychange` で表に戻ったときに `sync()` も呼ぶ。
- 描画は、新しい投稿がないときは省いてよい（`res.messages.length === 0`）。

### TASK-CHAT-E2 異なる2台での確認（ローカルの2プロセス）
| 項目 | 内容 |
|---|---|
| 目的 | 別のプロセス（＝別のインスタンスの代わり）の間で、投稿の同期と定員の合計5人を確かめる |
| 対応 | REQ-CHAT-008、009、011、012 ／ DES-CHAT-015、018、019、021 |
| 変更ファイル | なし |

**コマンドと実行場所**
- Git Bash（1つ目）：`npm run dev`（3000）
- Git Bash（2つ目）：`PORT=3001 npm run dev`（PowerShell なら `$env:PORT=3001; npm run dev`）
- 2つのターミナルの `Server started … (instance xxxxxxxx)` のインスタンスIDが違うことを記録する。

**確認操作と期待結果**
| No. | 操作 | 期待結果 |
|---|---|---|
| 1 | `http://localhost:3000/chat?debug=1` を3タブ、`http://localhost:3001/chat?debug=1` を2タブ | 画面の接続先の表示が2種類。SQL（D4）で `instance_id` ごとに 3 と 2 |
| 2 | 3000 のタブで投稿 | 3000 の他のタブには即時、3001 のタブには約2秒以内に届く。どのタブでも1回だけ表示 |
| 3 | 3001 のタブで投稿 | 逆も同じ |
| 4 | 3001 で6タブ目 | 満席。合計が5を超えない |
| 5 | 3000 のサーバーを Ctrl+C で止める（起動し直さない） | 3000 のタブは再接続を繰り返す。約60秒後に 3001 の6タブ目で「再試行」すると入室できる（異常終了した席の回収） |
| 6 | 3000 を起動し直す | 3000 のタブが再入室を試み、空きがあれば入室、なければ満席の表示 |
| 7 | 両方のサーバーを動かしたまま、同時に3000と3001で1件ずつ投稿を10回繰り返す | 全員の一覧で、投稿が抜けず重複せず、IDの順に並ぶ |

**つまずいたとき**
| 症状 | 切り分け |
|---|---|
| 3001 が `EADDRINUSE` | `PORT` が渡っていない。`echo $PORT` ではなく、`Server started` の表示のポートを見る |
| 3001 に届かない | WS の Messages で `chat:sync` が2秒ごとに出ているか。ack の `messages` が空か。`afterId` が大きすぎないか |
| 同じ投稿が2回出る | ストアの `Map` のキーが数値の ID か |
| 合計が5を超える | 両方のプロセスが同じ DB を見ているか（同じ `.env`）。`acquireSeat` が1つのトランザクションか |

**記録**：No.1〜7 の実測と判定、2つのインスタンスID。

### TASK-CHAT-E3 Preview での確認（複数台）
| 項目 | 内容 |
|---|---|
| 目的 | Vercel の実環境で、送受信・履歴・定員・切断からの復帰・別のインスタンスの間の同期を確かめる |
| 対応 | REQ-CHAT-008、009、012、018、019、024 ／ DES-CHAT-021、030 |
| 変更ファイル | なし（push してデプロイ） |

**コマンド**：`git push`。Vercel の Deployments に新しい Preview ができるのを待つ。

**確認操作と期待結果**（Preview の URL に `?debug=1`）
| No. | 操作 | 期待結果 |
|---|---|---|
| 1 | PC のブラウザ2タブとスマートフォンで開く | 送受信できる。最新20件が表示される |
| 2 | 各画面の接続先の表示と、SQL の `instance_id` を記録する | 2種類以上なら、その組み合わせで No.3・4 を行う。1種類だけなら下の「再現できなかった場合」 |
| 3 | 別のインスタンスどうしで投稿 | 約2秒以内に届き、重複しない |
| 4 | 合計5人入室し、6人目を開く | 満席の表示 |
| 5 | 5分以上開いたままにする | 自動で再接続・再入室し、履歴が戻る。再入室までは送信できない。再接続後の接続先の表示が変わることがある |
| 6 | 接続中に、別のコミットを push して再デプロイする | 古い接続が切れた後、再接続する（または「再読み込み」の案内）。結果を記録する |
| 7 | 6人目の画面で、1人がタブを閉じた後に「再試行」 | 入室できる |

**再現できなかった場合**：異なるインスタンスの組み合わせが作れなかったときは、「Preview での異なるインスタンスの確認：未実施」と理由（例：すべて同じ `instance_id` だった）を記録し、E2 の結果と分けて書く。**合格にしない**（REQ-CHAT-024）。補助として、同じコミットを2つの Preview にデプロイし、2つの URL の間で No.3・4 を行い、「別のデプロイ間の確認」として分けて記録する（設計書 DES-CHAT-021）。

**つまずいたとき**
| 症状 | 切り分け |
|---|---|
| ローカルでは動くが Preview で入室できない | Vercel の Logs の `chat_join` の `code`・`dbErrorCode`。Preview の環境変数に `DATABASE_URL` があるか |
| 切断が頻繁すぎる | Logs の `disconnectReason`。Firewall・レート制限の設定（Upgrade の要求に効く【R-01】） |
| 使用量が多い | Vercel の Usage を記録する（設計書 U-03） |

**記録**：No.1〜7 の実測と判定、見えた `instance_id` の一覧、Usage の値。

### TASK-CHAT-E4 秘密情報・ログ・表示の点検
| 項目 | 内容 |
|---|---|
| 目的 | 秘密情報がサーバーの外に出ていないこと、表示が安全なことを確かめる |
| 対応 | REQ-CHAT-020、022 ／ DES-CHAT-023、024、028 |
| 変更ファイル | なし |

**コマンド**（Git Bash、リポジトリの直下）
```bash
git grep -n "process.env" -- src/apps/chat public/js/chat views/chat local.ts index.ts
git grep -n -i "postgres\|neon.tech\|password" -- src public views sql local.ts index.ts
git grep -n "innerHTML\|insertAdjacentHTML\|outerHTML" -- public/js/chat
git grep -n "<%-" -- views/chat views/index.ejs
git ls-files | grep -i "\.env"
```

**期待結果**
- `process.env` は `local.ts` の `PORT` だけ（`DATABASE_URL` は `db.ts` の中だけ）。
- 接続文字列・パスワードが見つからない。
- `innerHTML` などがない。`<%-` がない。
- `.env` が Git に入っていない。
- ブラウザの開発者ツールで、HTML・JS・WS のフレームに接続文字列・SQL・スタックトレースが含まれない。
- サーバーのログに、コメントの本文・ユーザー名・席のトークンが出ていない（`chat_send` のログは `commentLength` だけ）。

**記録**：上の5つのコマンドの結果と、ブラウザ・ログの確認。

### TASK-CHAT-E5 既存機能の回帰確認
| 項目 | 内容 |
|---|---|
| 目的 | TOP・TODO・AI・404・エラー処理が変わっていないことを確かめる |
| 対応 | REQ-CHAT-023 ／ DES-CHAT-002、025、027 |
| 変更ファイル | なし |

**コマンド**
```bash
npm run build
npm start          # dist/local.js。止めてから次へ
npm run dev
git diff main --stat
git diff main -- db.ts src/apps/todo src/apps/ai views/todo views/ai public/todo public/js/ai
```
そのあと、TASK-CHAT-A1 の curl とブラウザの確認を、ローカル（`npm start` と `npm run dev` の両方）と Preview で行う。

**期待結果**
- `npm run build` が成功する。`npm start` で `Server started` が出て、`/` が開ける。
- A1 の記録と同じ結果になる。`/nothing-at-all`・`/chat/nothing`・`/api/chat/nothing` は Express の既定の 404。TODO の不正な JSON は 400。
- TOP は、`/chat` へのリンクが増えた以外は同じ。
- `git diff main -- db.ts src/apps/todo …` の差分が空。
- `git diff main --stat` に出る既存のファイルは `index.ts`・`views/index.ejs`・`package.json`・`package-lock.json`・`tsconfig.json` だけ。
- `index.ts` の差分が、import・チャットの Router のマウント・サーバーの作成と export・`listen` の削除だけ。

**記録**：A1 と同じ表に、ローカル（dev・start）と Preview の結果を並べる。

### TASK-CHAT-E6 確認用データの削除・記録・提出
| 項目 | 内容 |
|---|---|
| 目的 | 本番と共有の DB から確認用の投稿を消し、結果をまとめる |
| 対応 | REQ-CHAT-024 ／ DES-CHAT-029、030 |
| 変更ファイル | `doc/chat/06_test_results.md`（新規） |

**操作**
1. Neon の SQL Editor で件数を見てから消す。
```sql
SELECT count(*) FROM chat_messages WHERE user_name LIKE '確認用%';
DELETE FROM chat_messages WHERE user_name LIKE '確認用%';
```
2. 確認のために「確認用」以外の名前で送った投稿があれば、その ID を確かめて消す。
3. 各 TASK の記録を `06_test_results.md` にまとめる。未実施の項目は理由を書き、合格としない。
4. Production への反映は、Preview で合格した後に行う【決定 Q-05】。反映後に `/chat` と既存機能を確かめて記録する。
5. コミットする。
```bash
git add -A && git status --short
git commit -m "docs: リアルタイムチャットの確認結果を追加"
```

---

## 作業と要件・設計の対応
| TASK | REQ-CHAT | DES-CHAT |
|---|---|---|
| A1 | 023 | 027 |
| A2 | 019、021 | 001 |
| A3 | 019、021、023 | 002、003 |
| A4 | 001、002、019、022 | 002、004、006、023、025、027 |
| A5 | 019、021、024 | 003、030 |
| B1 | 005、006、009 | 010、029 |
| B2・B3 | 005、006、007 | 009、011、012 |
| C1 | 014、016、017 | 009、022、026 |
| C2 | 003〜007 | 007、008、013、014 |
| C3・C4 | 003、004、006、007、014、016、022 | 004、005、013、014、022、023 |
| D1 | 009、011、012、013 | 011、018、019 |
| D2 | 002、009、010、012、013、016、017 | 007、008、013、014、016、018、020、026 |
| D3 | 010、013、015、018 | 005、016、017 |
| D4 | 009〜013、015〜018 | 005、016〜020 |
| E1 | 007、008 | 008、015、017 |
| E2 | 008、009、011、012 | 015、018、019、021 |
| E3 | 008、009、012、018、019、024 | 021、030 |
| E4 | 020、022 | 023、024、028 |
| E5 | 023 | 002、025、027 |
| E6 | 024 | 029、030 |

## 要確認の一覧
| 内容 | 調べ方 | TASK |
|---|---|---|
| 入る socket.io の版が 4.6 以上か | `npm ls socket.io`、`npm view socket.io version` | A2 |
| `socket.io.min.js` が配信されるか | `curl` でステータスを見る。404 なら `socket.io.js` | A4 |
| push で Preview が作られるか・URL | Vercel の Deployments | A5 |
| Preview に `DATABASE_URL` があるか | Vercel の Settings → Environment Variables（値は見ない） | A5 |
| Vercel で `export default server` と WS が動くか（設計書 U-01） | 段階1のデプロイ | A5 |
| `.env` の接続先と SQL Editor の DB が同じか | `sql/000_check_connection.sql` | B1 |
| `pool`（max 2）で既存の画面が待たされないか（設計書 U-04） | 5人入室中に TODO・AI を操作して体感・ログを見る | D4・E3 |
| Hobby の使用量（設計書 U-03） | Vercel の Usage | E3 |

## 改訂履歴
| 版 | 日付 | 内容 |
|---|---|---|
| v0.1 | 2026-12-16 | 初版。02_requirements.md v0.3・03_design.md v0.2 と、既存のコード・環境の確認から作成 |
