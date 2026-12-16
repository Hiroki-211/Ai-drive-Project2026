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
