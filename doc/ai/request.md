# AI質問アプリ 機能要望書 (v1.2)

> 詳細な要件は [requirements.md](./requirements.md)、設計は [spec.md](./spec.md) を参照する。この文書と食い違う場合は、要件定義書を優先する。

## 1. 目的と対象範囲

### 1.1 目的
既存の Express + TypeScript + EJS で作ったWebアプリに、ユーザーが質問文を送るとAIが回答を返す「AI質問アプリ」を追加する。
既存機能（TOP・DBサンプル・TODO）の挙動は変えない。

### 1.2 対象範囲
- 画面 `/ai` と REST API `/api/v1/ai` を新しく追加する。
- 画面 `/ai` からブラウザの Fetch API で `/api/v1/ai` を非同期に呼び出す。
- AI APIの呼び出しはサーバー側（Express）だけで行う。APIキーはブラウザに渡さない。
- AIサービスは Gemini API を使う（2026-11-25 確定）。
- 回答を得られた質問と回答を、DBのテーブル `ai_qa_logs` に保存する。画面を開いたときに、保存済みの質問と回答を一覧で表示する（2026-11-25 確定）。
- AI機能のON/OFFと、固定応答モード（Gemini を呼ばずに決められた応答を返す）のデモ制御を用意する（2026-11-25 確定）。
- デプロイ先は既存と同じ Vercel とする。

### 1.3 対象外 (V1)
- ユーザー認証・認可
- 会話履歴を引き継ぐ複数ターンの対話（V1は1問1答。保存した履歴はAIに送らない）
- 回答のストリーミング表示
- 利用者による履歴の編集・削除
- サーバー側での送信回数の制限（2026-11-25 確定）
- ファイルや画像の添付

---

## 2. 現状の構成（2026-11-25 時点で確認済み）

| 項目 | 内容 |
|---|---|
| 起動 | `npm run dev`（`tsx watch ./index.ts`）、ポート3000を直接指定 |
| ビルド/本番 | `npm run build`（`tsc` → `dist/`）、`npm start`（`node ./dist/index.js`） |
| エントリ | ルート直下の `index.ts`（`src/index.ts` は存在しない） |
| DB接続 | ルート直下の `db.ts`（`pg.Pool`、`DATABASE_URL` を使用） |
| 全体に効く設定 | `express.urlencoded`、`express.static(public)`、EJS（`views/`） |
| JSON解析 | **全体設定ではない**。`todoRouter` の中だけで `express.json()` を使用 |
| 404・エラー処理 | **共通ハンドラはない**。エラーハンドラは TODO Router の中だけ |
| 機能の配置ルール | `src/apps/<機能名>/` に Router・View Router・Service・types を置き、`index.ts` でマウントする |

---

## 3. 機能要件

### 3.1 REQ-AI-01: 質問画面の表示
- **操作**: ブラウザで `/ai` を開く。
- **結果**: 質問の入力欄、送信ボタン、回答の表示欄、エラーの表示欄、履歴の一覧がある画面が表示される。履歴は全利用者で共有されるため、個人情報を入力しないよう注意書きを表示する。
- **受け入れ条件**: `GET /ai` が HTTP 200 で画面を返す。既存の `public/css/style.css` を読み込み、見た目を既存画面に揃える。

### 3.2 REQ-AI-02: 質問の送信と回答の表示
- **操作**: 質問文を入力して送信する。
- **入力**: `POST /api/v1/ai/questions`、本文は `{"question": "..."}`。
  - 前後の空白を除いた `question` は 1〜1000文字（絵文字は1文字として数える）。【要確認：上限文字数】
- **結果**: 成功時は HTTP 200 で次の形式を返す。
  ```json
  { "status": "success", "data": { "question": "...", "answer": "...", "createdAt": "ISO8601" } }
  ```
  - v1.1 で、保存に関する項目（`id`・`saved`・`source`）を追加した。
  - v1.2 で、`answeredAt` を `createdAt` に名前を変えた（履歴の取得とそろえるため）。
  - 詳細は requirements.md の REQ-AI-D002 を参照する。
- **画面の動作**:
  - 送信中は送信ボタンを無効にし、「回答を生成中…」と表示する。二重送信を防ぐ。
  - 成功したら回答を表示する。回答はテキストとして表示し、HTMLとして解釈しない（XSS対策）。
  - 失敗したら、エラー表示欄に `message` を表示する。
- **受け入れ条件**: 正しい質問を送ると回答が表示される。空の質問や長すぎる質問ではAIを呼び出さず、エラーが表示される。

---

## 4. API仕様（エラー）

TODO APIと同じ形式で返す。

```json
{ "status": "error", "code": "...", "message": "...", "details": [] }
```

| HTTP | code | 条件 |
|---|---|---|
| 400 | `BAD_REQUEST` | 本文のJSONが不正、`question` が無い、または文字列ではない |
| 422 | `VALIDATION_ERROR` | 空白を除いた `question` が0文字、または上限を超えている |
| 502 | `AI_UPSTREAM_ERROR` | AI APIがエラーを返した、または応答の形式が不正 |
| 503 | `AI_UNAVAILABLE` | AI機能がOFF、APIキーが未設定、AI APIの利用制限（レート制限など）、または一時的に使えない |
| 504 | `AI_TIMEOUT` | AI APIの応答が制限時間を超えた【要確認：制限秒数】 |
| 500 | `INTERNAL_ERROR` | 上記以外の予期しないエラー |

- APIキー、AI APIからのエラー本文、スタックトレースはクライアントに返さず、サーバーログにだけ出す。
- v1.1 で、404 `NOT_FOUND` と 503 `DB_UNAVAILABLE` を追加した。詳細は requirements.md の4章を参照する。

---

## 5. 想定するファイル配置（案）

確定した配置は spec.md の2章を参照する（Controller・Model の層、Gemini 用と固定応答モード用の接続部分、SQL を追加している）。主なファイルは次のとおり。

```
src/apps/ai/
├── aiRouter.ts       # API。/api/v1/ai にマウント。express.json() とJSONエラー処理をこの中に持つ
├── aiViewRouter.ts   # 画面。/ai にマウント
├── aiController.ts   # 入力の検証とレスポンスの形
├── aiService.ts      # 回答の生成と保存
├── aiModel.ts        # ai_qa_logs の操作
└── ...               # 残りは spec.md を参照
views/ai/index.ejs
public/js/ai/aiApi.js         # ES Module。public/ai/ に置くと /ai が /ai/ にリダイレクトされるため、ここに置く
sql/030_create_ai_qa_logs.sql
```

`index.ts` への変更は、次の import 2行と `app.use` 2行の追加だけとする。

```ts
import aiRouter from './src/apps/ai/aiRouter';
import aiViewRouter from './src/apps/ai/aiViewRouter';

app.use('/ai', aiViewRouter);       // 画面
app.use('/api/v1/ai', aiRouter);    // API
```

---

## 6. 壊してはいけない既存機能（制約）

- 次のルートの挙動を変えない: `GET /`、`GET /api/db-check`、`GET /db-sample`、`/todo`、`/api/v1/todos`
- `index.ts` に `app.use(express.json())` を**追加しない**。TODO API の JSON不正時の 400 レスポンス形式が変わるおそれがあるため。
- 全体共通の404・エラーハンドラを**追加しない**。既存ルートの404やエラー時の挙動が変わるため。追加したい場合は別の要望として扱う。
- `db.ts` は変更しない。`ai_qa_logs` への保存も、既存の `pool` を使う。
- TODOのレスポンス形式（`ApiResponse`）は変更しない。共通化したい場合は別の作業とする。

---

## 7. 未確定事項（要確認）

| # | 項目 | 案 / 確認方法 |
|---|---|---|
| 1 | 使用するAIサービスとモデル | **確定（2026-11-25）**: Gemini API。モデルIDは環境変数で指定する。モデルIDの値と、SDKのパッケージ・バージョンは未確認（requirements.md U-08、spec.md 11章） |
| 2 | 必要な環境変数 | **確定（2026-11-25）**: 既存の `DATABASE_URL`、追加の `GEMINI_API_KEY`・`GEMINI_MODEL`・`AI_ENABLED`・`AI_DEMO_MODE`（`AI_ENABLED` と `AI_DEMO_MODE` の名前と値は提案）。`.env` と Vercel の環境変数の両方に設定する |
| 3 | 質問・回答のDB保存 | **確定（2026-11-25）**: 保存する。テーブルは `ai_qa_logs`。保存期間は未決（requirements.md U-16） |
| 4 | 質問の上限文字数・回答の最大トークン数 | 案: 質問1000文字。最大トークン数はコストを見て決める |
| 5 | タイムアウト秒数 | Vercel の関数実行時間の上限を確認して決める |
| 6 | 回答の言語・口調（システムプロンプト） | **確定（2026-11-25）**: 質問と同じ言語で回答し、口調は質問文の口調に合わせる |
| 7 | 利用の制限（連続送信・利用料金の上限） | **確定（2026-11-25）**: サーバー側では制限しない。画面側の二重送信防止と、利用料金の上限で対応する（料金の上限額は #4 と合わせて決める） |
| 8 | Vercel での起動方式 | `vercel.json` が無く、`index.ts` は `app` を export していない。現在の自動デプロイがどう動いているかを Vercel の設定で確認する |

---

## 8. 確認方法

- `npm run dev` で起動し、`/ai` から正しい質問を送って回答が表示されることを確認する。
- 空の質問、1001文字の質問、不正なJSON（curl で送る）で、それぞれ 422・422・400 が標準エラー形式で返ることを確認する。
- `AI_ENABLED` をOFF（`false`）にして起動し、質問の送信で 503 が返り、TOP・TODO は通常どおり動くことを確認する。
- 成功した質問が `ai_qa_logs` に保存され、画面を開き直すと履歴の一覧に表示されることを確認する。
- 詳しい確認方法は spec.md の10章を参照する。
- 既存の `/`、`/api/db-check`、`/db-sample`、`/todo`、`/api/v1/todos`（正常系と、不正JSONで400になること）が変わっていないことを確認する。
- `npm run build` が成功することを確認する。

---

## 9. 参考：AI機能とは別の既存の問題

- `views/index.ejs` は `/js/script.js` を読み込んでいるが、実際のファイル名は `public/js/scripts.js`（ファイル名が違う）。
- `package.json` の依存に `xepress`（npm の security holding package。中身は空）が入っている。削除を検討する。

---

## 改訂履歴

| 版 | 日付 | 内容 |
|---|---|---|
| v1 | 2026-11-25 | 初版 |
| v1.1 | 2026-11-25 | 決定事項を反映。<br>・7章 #6・#7 を確定<br>・Gemini を使うと確定（#1・#2）<br>・DBに保存し履歴を一覧表示すると確定（#3）<br>・デモ制御を追加<br>・ファイル配置を spec.md に合わせて修正<br>・確認方法を `AI_ENABLED` に変更 |
| v1.2 | 2026-11-25 | 成功レスポンスの `answeredAt` を `createdAt` に変更 |
