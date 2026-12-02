# AI質問アプリ 設計書（案 v0.3）

- 作成日：2026-11-25
- 根拠となる文書：
  - [requirements.md](./requirements.md)（要件定義書 v0.4）
  - [request.md](./request.md)（機能要望書）
- 状態：**案**。【未決 U-xx】は要件定義書10章の未決事項を指す。
- 表記ルール：
  - 【確認済み】：既存コードや実際の動作で確認した内容
  - 【未確認】：バージョン・モデルID・外部サービスの仕様など、まだ確認していない内容。確定しない
  - 【提案】：設計上の案
- この文書は設計だけを扱う。コードの変更は含まない。

---

## 0. 既存プロジェクトの前提【確認済み】

| 項目 | 内容 |
|---|---|
| エントリ | ルート直下の `index.ts`。`app.listen(3000)` で起動する |
| DB接続 | ルート直下の `db.ts` が `pg.Pool` を export している。`DATABASE_URL` が無いと読み込んだ時点で例外になる |
| 全体に効く設定 | `express.urlencoded`、`express.static(public)`、EJS（`views/`） |
| 既存ルート | `GET /`、`GET /api/db-check`、`GET /db-sample`、`/todo`（画面）、`/api/v1/todos`（API） |
| JSON解析 | `todoRouter` の中だけで `express.json()` を使っている。全体設定ではない |
| 404・エラー処理 | 共通ハンドラはない。存在しないURLには Express 標準の404（HTML）が返る。エラーハンドラは `todoRouter` の中だけ |
| 静的ファイルの挙動 | `public/todo/` フォルダがあるため、`GET /todo` は 301 で `/todo/` にリダイレクトされる（express 5.2.1 で実際に確認）。既存の挙動なので変えない |
| 機能の配置 | `src/apps/<機能名>/`。TODO は Router・View Router・Service・types の構成 |
| ブラウザ側 | ES Module のJSを `public/` に置き、Fetch API で呼び出す（`public/todo/todoApi.js`） |
| SQL | `sql/NNN_*.sql` に置き、Neon の SQL Editor で手動で実行する |

---

## 1. 構成要素の役割（DES-AI-001）

| 構成要素 | 役割 | やらないこと |
|---|---|---|
| ブラウザ（`/ai` の画面と `aiApi.js`） | ・入力と表示<br>・二重送信の防止<br>・画面の状態の切り替え<br>・テキストとしての表示（XSS対策） | ・Gemini API を直接呼び出す<br>・APIキーを持つ<br>・自動で再送する |
| Express（`src/apps/ai/`） | ・入力の検証<br>・AI機能のON/OFFの判定と、固定応答モードの切り替え<br>・Gemini の呼び出し（待機期限付き）<br>・保存<br>・エラーを標準形式に変換する<br>・限定したログを出す | ・会話の記憶<br>・サーバー側での送信回数の制限 |
| Gemini API | 質問に対する回答の生成 | 過去の履歴を受け取る（送らない） |
| DB（Neon PostgreSQL・`ai_qa_logs`） | 回答を得られた質問と回答を保存し、履歴の一覧として返す | APIキー・IPアドレス・ブラウザの情報を保存する |

### 1.1 質問を送るときの流れ

```
ブラウザ ──POST /api/v1/ai/questions──▶ Express
                                         1. AI機能がOFFなら → 503
                                         2. Content-Type がJSONでなければ → 400。JSONを解析する（不正・大きすぎるなら → 400）
                                         3. 入力を検証する（→ 400 / 422）
                                         4. 回答を生成する
                                            ・固定応答モードなら、決められた応答
                                            ・それ以外なら Gemini API（待機期限付き・再試行なし）
                                              （失敗なら → 502 / 503 / 504）
                                         5. ai_qa_logs に保存する
                                            （待機期限付き。失敗・期限切れでも 200。saved: false にする）
ブラウザ ◀────────── 200 / エラー ───────────
```

### 1.2 画面を開いたときの流れ
1. `GET /ai` で画面を返す。EJSには利用者のデータを埋め込まない。
2. 画面のJSが `GET /api/v1/ai/questions` を呼ぶ。
3. 履歴の一覧と、AI機能がONかどうか（`aiEnabled`）を受け取って表示する。AI機能がOFFのときは、サーバーはDBを読まずに `aiEnabled: false`・`items: []` を返し、画面は履歴を表示しない。

---

## 2. ファイル構成と責務（DES-AI-002）

### 2.1 追加・変更するファイル

```
index.ts                          # 変更：import 2行と app.use 2行を追加するだけ
src/apps/ai/
├── aiRouter.ts                   # Router：API
├── aiViewRouter.ts               # Router：画面
├── aiController.ts               # Controller
├── aiService.ts                  # Service
├── aiModel.ts                    # Model（ai_qa_logs）
├── clients/
│   ├── geminiClient.ts           # Service が使う外部接続：Gemini API
│   └── demoClient.ts             # Service が使う外部接続：固定応答モード
├── aiConfig.ts                   # 環境変数の読み込みと検証
├── aiErrors.ts                   # エラーの種類（HTTPステータス・code・message）
├── aiLogger.ts                   # 限定したログの出力
└── types.ts                      # 型（ApiResponse は TODO から import せず、AI側で定義する）
views/ai/index.ejs                # 画面
public/js/ai/aiApi.js             # ブラウザ側のJS（ES Module）
sql/030_create_ai_qa_logs.sql     # テーブル作成
package.json                      # 変更：Gemini の公式SDK `@google/genai` を、バージョン 3.1.0 に固定して追加する（12章）
```

- ブラウザ用JSを `public/ai/` に置かない理由：`public/ai/` というフォルダがあると、`GET /ai` が 301 で `/ai/` にリダイレクトされる（0章で確認したTODOと同じ挙動）。これを避けるため、`public/js/ai/` に置く。
- TODO側のファイルは変更しない。Controller と Model の層は、AI機能にだけ導入する。

### 2.2 層の責務

| 層 | ファイル | 責務 | 持たないもの |
|---|---|---|---|
| Router | `aiRouter.ts` | ・URL・メソッドと Controller の対応付け<br>・この Router の中のミドルウェアの順番（6章）<br>・`/api/v1/ai` 配下の404とエラーハンドラ | 業務の判断、SQL |
| Router | `aiViewRouter.ts` | `GET /` で `ai/index` を描画する | データの取得 |
| Controller | `aiController.ts` | ・リクエストから `question` を取り出す<br>・型と文字数の検証（400・422）<br>・Service の呼び出し<br>・`ApiResponse` の形に整え、HTTPステータスを決める | SQL、Gemini の呼び出し |
| Service | `aiService.ts` | ・APIキーの有無の確認<br>・固定応答モードか Gemini かの選択<br>・回答の生成<br>・保存<br>・部分成功の判定（8章）<br>・ログ出力の呼び出し | HTTP（`req`・`res`）、SQLの文字列 |
| Service（外部接続） | `geminiClient.ts` | ・プロンプトの組み立て（DES-AI-020）<br>・SDKの呼び出し（待機期限付き・再試行なし）<br>・SDKのエラーを `aiErrors` の種類に変換する | DB、HTTPのレスポンス |
| Service（外部接続） | `demoClient.ts` | `AI_DEMO_MODE` に応じた決められた応答（6.1） | 外部への通信 |
| Model | `aiModel.ts` | ・`ai_qa_logs` への INSERT と SELECT（パラメーター化）<br>・DBの行（snake_case）をAPI用の形（camelCase）に変換する<br>・既存の `db.ts` の `pool` を使う | HTTP、業務の判断 |
| 共通 | `aiConfig.ts` | 起動時に環境変数を1回だけ読み、値を検証して固定する（6.1） | 秘密値をログに出す |
| 共通 | `aiErrors.ts` | エラーの種類ごとに、HTTPステータス・`code`・画面に出す `message` を定義する（4.3） | — |
| 共通 | `aiLogger.ts` | 決められた項目だけをログに出す（7.4） | 本文・秘密値の出力 |

- 依存の向き：Router → Controller → Service → Model／外部接続。逆向きの依存は作らない。

---

## 3. 画面（DES-AI-003・DES-AI-004）

### 3.1 画面の要素（DES-AI-003）

| 要素 | id（案） | 内容 | 要件 |
|---|---|---|---|
| 見出し | — | 「AI質問」 | F001 |
| 注意書き | `aiNotice` | 「質問と回答は、ほかの利用者にも公開されます。個人情報は入力しないでください。」 | N010 |
| 停止中の表示 | `aiDisabled` | 「現在、AIへの質問と履歴の表示は停止しています」。初期取得で `aiEnabled: false` が返ったときだけ表示する | F010 |
| 入力欄 | `aiQuestion` | 複数行の入力欄（`textarea`）。`maxlength` は質問の上限（U-02）に合わせる | F001, F003 |
| 送信ボタン | `aiSubmit` | 「送信」 | F001, F004 |
| 待機中の表示 | `aiLoading` | 「回答を生成中…」（`role="status"`） | F004 |
| エラーの表示欄 | `aiError` | `role="alert"` | F005 |
| 回答の表示欄 | `aiAnswer` | 最新の回答 | F002 |
| 保存の注意 | `aiSaveNotice` | 「回答は表示していますが、履歴に保存できませんでした」 | D007 |
| 履歴の一覧 | `aiHistoryList` | 新しい順。各項目に質問・回答・日時を表示し、固定応答モードの項目には「デモ」の印を付ける | F006 |
| 履歴0件の表示 | `aiHistoryEmpty` | 「まだ質問はありません」 | F007 |
| 履歴の取得エラー | `aiHistoryError` | 「履歴を取得できませんでした」 | F009 |

- 画面に表示する文字（質問・回答・履歴・日時・エラーの文言・保存の注意など）は、すべて `textContent` で表示する（7.2）。

### 3.2 画面の状態（DES-AI-004）

| 状態 | きっかけ | 入力欄・送信ボタン | 待機中の表示 | 回答の表示欄 | エラーの表示欄 | 履歴の一覧 |
|---|---|---|---|---|---|---|
| 初期取得中 | 画面を開いた | 無効 | 非表示 | 空 | 空 | 「読み込み中…」 |
| 入力待ち（履歴あり） | 初期取得が成功し、`aiEnabled: true`、1件以上 | 有効 | 非表示 | 空 | 空 | 一覧を表示 |
| 0件 | 初期取得が成功し、`aiEnabled: true`、0件 | 有効 | 非表示 | 空 | 空 | `aiHistoryEmpty` |
| 履歴の取得失敗 | 初期取得が失敗 | 有効（F009）。OFFのときはDBを読まずに成功するので、取得が失敗するのはONのときだけ | 非表示 | 空 | 空 | `aiHistoryError` |
| AI停止中 | 初期取得で `aiEnabled: false` が返った（この場合だけ） | 無効 | 非表示 | 空 | 空 | 表示しない（件数に関係なく、一覧も0件の案内文も出さない） |
| 送信中 | 送信ボタン | 無効 | 表示 | そのまま | 空にする | そのまま |
| 成功 | 200 かつ `saved: true` | 有効。入力欄を空にする（U-05 で決定） | 非表示 | 回答を表示 | 空 | 先頭に追加。0件の表示は消す |
| 部分成功 | 200 かつ `saved: false` | 有効。入力欄を空にする（回答は得られたので成功と同じ扱い） | 非表示 | 回答と `aiSaveNotice` を表示 | 空 | 追加しない |
| 失敗 | 4xx・5xx（503 `AI_UNAVAILABLE` を含む）・通信エラー | 有効。入力欄の質問は残す。503 は利用制限など一時的な原因でも返るので、送信時の 503 では入力欄を無効にしない | 非表示 | そのまま | `message`、または通信エラーの文言 | そのまま |

- 送信の前に、ブラウザ側でも空の質問をはじく。ただし、検証の基準はサーバー側（4.2）。
- 送信中かどうかをフラグで管理し、送信中の2回目の送信は無視する（F004）。
- 自動では再送しない（F008）。
- 履歴の列の決まり方：
  - `aiEnabled: true` のときは、件数（0件か1件以上か）だけで決まる。入力欄の状態とは関係しない。
  - `aiEnabled: false` のときは、件数に関係なく表示しない。

---

## 4. API（DES-AI-005〜007）

共通事項：
- 成功時は `{"status":"success","data":...}`、失敗時は `{"status":"error","code","message","details":[]}` の形式で返す。
- 文字コードは UTF-8。

### 4.1 履歴の取得 `GET /api/v1/ai/questions`（DES-AI-005）

| 項目 | 内容 |
|---|---|
| 入力 | なし。件数Nはサーバーで固定する（U-15。案：20）。クライアントから件数は受け取らない |
| 成功 | 200 |
| AI機能がOFFのとき | DBを読まずに、200 で `aiEnabled: false`、`items: []` を返す（履歴を表示しない。REQ-AI-F010） |
| エラー | 503 `DB_UNAVAILABLE`、500 `INTERNAL_ERROR` |

成功時の `data`：

```json
{
  "aiEnabled": true,
  "items": [
    { "id": 12, "question": "…", "answer": "…", "source": "gemini", "createdAt": "2026-11-25T03:00:00.000Z" }
  ]
}
```

- 0件のときは `items: []` を返す。エラーにはしない。
- OFFのときも `items: []` になる。そのため画面は、先に `aiEnabled` を見てから、0件かどうかを判定する。
- モデル名は返さない。

### 4.2 質問の送信 `POST /api/v1/ai/questions`（DES-AI-006）

| 項目 | 内容 |
|---|---|
| 入力 | `Content-Type: application/json`、本文 `{"question": string}`。本文の上限は16KB（`express.json` の `limit`。【提案】） |
| 処理の順番 | 1. AI機能がOFFなら 503<br>2. `Content-Type` がJSONでなければ 400<br>3. JSONを解析する。不正、または本文が上限を超えていれば 400<br>4. `question` が文字列でなければ 400<br>5. 前後の空白を除いて文字数を検証する（コードポイント単位）。範囲外なら 422<br>6. 固定応答モードでなく、`GEMINI_API_KEY` と `GEMINI_MODEL` のどちらかが無ければ 503（`ai_config` のログを出す）<br>7. 回答を生成する（待機期限付き）<br>8. 保存する（待機期限付き） |
| 成功 | 200 |

成功時の `data`：

```json
{ "id": 13, "question": "…", "answer": "…", "createdAt": "2026-11-25T03:00:05.000Z", "saved": true, "source": "gemini" }
```

- 日時の項目名は、履歴の取得（4.1）と同じ `createdAt` にそろえる。DBの列 `created_at` に対応する。
- 保存に成功したときは、`createdAt` に保存した行の `created_at` を入れる。
- 保存に失敗したときは、`id` を `null`、`saved` を `false` にし、`createdAt` には回答を得た時刻を入れる。
- `Content-Type` がJSONでない本文は、手順2で 400 にする。全体に効く `express.urlencoded` が、フォーム形式の本文を先に解析してしまうため（6.2）。

### 4.3 エラーの一覧（DES-AI-007）

| HTTP | code | 条件 | 画面に出す `message`（案） |
|---|---|---|---|
| 400 | `BAD_REQUEST` | JSONが不正 | リクエスト本文のJSONが不正です |
| 400 | `BAD_REQUEST` | `Content-Type` がJSONではない | Content-Typeにはapplication/jsonを指定してください |
| 400 | `BAD_REQUEST` | 本文が上限（16KB）を超えている（`entity.too.large`） | リクエスト本文が大きすぎます |
| 400 | `BAD_REQUEST` | `question` が無い、または文字列ではない | questionを文字列で指定してください |
| 404 | `NOT_FOUND` | `/api/v1/ai` 配下の存在しないURL・メソッド | 指定されたURLは見つかりません |
| 422 | `VALIDATION_ERROR` | 文字数が範囲外 | 質問は1文字以上{上限}文字以内で入力してください |
| 502 | `AI_UPSTREAM_ERROR` | ・Gemini がエラーを返した（下の表）<br>・回答のテキストが空<br>・応答の形式が不正<br>・安全フィルターなどで回答が得られない | AIから正しい回答を得られませんでした。時間をおいてもう一度送信してください |
| 503 | `AI_UNAVAILABLE` | ・AI機能がOFF<br>・APIキーまたはモデルIDが未設定<br>・設定値が不正<br>・Gemini の利用制限<br>・認証エラー<br>・通信できない | 現在、AIへの質問を受け付けていません。時間をおいてもう一度送信してください |
| 503 | `DB_UNAVAILABLE` | 履歴の取得でDBに接続できない（TODOと同じ判定） | データベースに接続できませんでした |
| 504 | `AI_TIMEOUT` | 待機期限を超えた（8章） | AIの応答に時間がかかりすぎました。時間をおいてもう一度送信してください |
| 500 | `INTERNAL_ERROR` | 上記以外 | サーバー内部でエラーが発生しました |

Gemini 側のエラーとの対応【提案】。

SDKのエラーの形【確認済み：3.1.0 のコード】：
- HTTPのエラー応答では、SDKは `ApiError` を投げる。`status` にHTTPステータスが入る。
- 待機期限による打ち切りは `ApiError` にはならず、`AbortError` になる。そのため、504 かどうかは自前のフラグで判定する（8.1）。
- 名前解決や接続の失敗は、`fetch` の例外がそのまま投げられる。

| Gemini 側の状況 | 返すエラー |
|---|---|
| 利用制限（HTTP 429 相当） | 503 `AI_UNAVAILABLE` |
| 認証エラー（HTTP 401・403 相当） | 503 `AI_UNAVAILABLE`（ログの `upstreamStatus` で見分ける） |
| 無効なAPIキー。**Gemini API は HTTP 400 で、エラー本文の理由コードが `API_KEY_INVALID` になる**（T016 で実際に確認） | 503 `AI_UNAVAILABLE`（ログは `upstreamStatus:400`） |
| それ以外のリクエストの誤り（HTTP 400 相当） | 502 `AI_UPSTREAM_ERROR` |
| 存在しないモデルID（T011 で実際に 502 になることを確認） | 502 `AI_UPSTREAM_ERROR` |
| サーバーエラー（HTTP 5xx 相当） | 502 `AI_UPSTREAM_ERROR` |
| 名前解決・接続の失敗 | 503 `AI_UNAVAILABLE` |
| 待機期限を超えた | 504 `AI_TIMEOUT` |

---

## 5. テーブル `ai_qa_logs`（DES-AI-008・DES-AI-009）

### 5.1 項目と制約（DES-AI-008）

| 列 | 型 | NULL | 既定値 | 制約・説明 |
|---|---|---|---|---|
| `id` | `INTEGER GENERATED ALWAYS AS IDENTITY` | 不可 | 自動採番 | 主キー（`todo_tasks` と同じ書き方） |
| `question` | `TEXT` | 不可 | — | 前後の空白を除いた質問。空でないこと。上限はU-02の値 |
| `answer` | `TEXT` | 不可 | — | 空でないこと |
| `source` | `TEXT` | 不可 | — | `'gemini'` または `'demo'` |
| `model` | `TEXT` | 可 | — | 使ったモデルID。`source = 'gemini'` のときは必須、`'demo'` のときは NULL |
| `created_at` | `TIMESTAMPTZ` | 不可 | `NOW()` | 保存した日時 |

- 検証の主役はアプリ（4.2）。DBの制約は、アプリの不具合でおかしなデータが入るのを防ぐ最後の防衛線として置く。
- PostgreSQL の `char_length` は文字（コードポイント）単位で数える。アプリ側の `[...str].length` と数え方が一致する。

### 5.2 インデックス
- 主キーのインデックスだけを使う。履歴の一覧は `ORDER BY id DESC LIMIT $1` で取得するので、主キーのインデックスで足りる。
- 追加のインデックスは作らない。U-16 で「一定期間より古いものを削除する」と決めた場合に、`created_at` のインデックスを追加する。

### 5.3 SQL（DES-AI-009）

`sql/030_create_ai_qa_logs.sql`（案）。Neon の SQL Editor で、プレビュー用と本番用それぞれのDBで実行する。

```sql
-- AI質問アプリ用のテーブル（doc/ai/spec.md 5章）
CREATE TABLE IF NOT EXISTS ai_qa_logs (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  source TEXT NOT NULL,
  model TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ai_qa_logs_question_not_blank CHECK (char_length(btrim(question)) >= 1),
  CONSTRAINT ai_qa_logs_question_max CHECK (char_length(question) <= 1000), -- U-02 の確定値に合わせる（1000 は案の値）
  CONSTRAINT ai_qa_logs_answer_not_blank CHECK (char_length(btrim(answer)) >= 1),
  CONSTRAINT ai_qa_logs_source_valid CHECK (source IN ('gemini', 'demo')),
  CONSTRAINT ai_qa_logs_model_by_source CHECK (
    (source = 'gemini' AND model IS NOT NULL) OR (source = 'demo' AND model IS NULL)
  )
);

-- テーブルが作成されたことを確認する（ai_qa_logs の1行が返れば成功）
SELECT table_name FROM information_schema.tables WHERE table_name = 'ai_qa_logs';
```

アプリが使うSQL（`aiModel.ts`）。値はすべてパラメーター（`$1` など）で渡す。

```sql
-- 履歴の取得（$1 = 件数N）
SELECT id, question, answer, source, created_at FROM ai_qa_logs ORDER BY id DESC LIMIT $1;

-- 保存（$1 = 質問, $2 = 回答, $3 = 生成元, $4 = モデルID または NULL）
INSERT INTO ai_qa_logs (question, answer, source, model) VALUES ($1, $2, $3, $4) RETURNING id, created_at;
```

- `btrim` は半角スペースしか取り除かない。改行やタブだけの質問はアプリ側の `trim()` ではじく。

---

## 6. デモ制御と登録順（DES-AI-010〜012）

### 6.1 デモ制御（DES-AI-010）

`aiConfig.ts` が起動時に1回だけ読み込む。Vercel では、環境変数を変えたら再デプロイが必要になる。

| 環境変数 | 値 | 動作 |
|---|---|---|
| `AI_ENABLED` | `true` | AI機能をONにする |
| | 未設定・その他の値 | **OFF**。`POST` は 503 `AI_UNAVAILABLE` を返す。`GET` はDBを読まずに `aiEnabled: false`・`items: []` を返す。設定を忘れたときに、意図せずAIが使われないようにするため（安全側に倒す） |
| `AI_DEMO_MODE` | 未設定・`off` | Gemini API を呼び出す |
| | `fixed` | 固定の回答を返す（Gemini は呼ばない） |
| | `html` | `<script>` や `<b>` を含む固定の回答を返す（N004 の確認用） |
| | `upstream_error` | 502 `AI_UPSTREAM_ERROR` |
| | `timeout` | 待機期限まで待ってから 504 `AI_TIMEOUT`。本物と同じタイマーの処理を通す |
| | `internal_error` | 500 `INTERNAL_ERROR` |
| | `save_fail` | 固定の回答を返し、保存は失敗した扱いにする（部分成功。D007 の確認用） |
| | 上記以外 | 設定の誤りとして扱い、AI機能をOFFにする（ログに出す） |

- 優先順位：`AI_ENABLED` がOFFなら、`AI_DEMO_MODE` に関係なく、`POST` は 503、`GET` は空の一覧を返す。AIの呼び出しとDBの読み込みより前に判定する。
- 固定応答モードでは `GEMINI_API_KEY` を必要としない。保存するときは `source = 'demo'`、`model = NULL` にする。
- モードは環境変数でだけ決める。リクエストのヘッダーや本文では切り替えない（N009）。
- 【提案】本番環境では、`off` と `fixed` 以外の値を受け付けない（OFF扱いにする）。本番環境かどうかは Vercel のシステム環境変数 `VERCEL_ENV` で判定する（変数の名前と値は導入時に確認する【未確認】）。

### 6.2 登録順（DES-AI-011）

`index.ts`（既存の順番は変えず、TODOの後ろに2行を追加する）：

| 順番 | 登録するもの | 変更 |
|---|---|---|
| 1 | `express.urlencoded` | 既存 |
| 2 | `express.static(public)` | 既存 |
| 3 | EJS の設定 | 既存 |
| 4 | `GET /`、`GET /api/db-check`、`GET /db-sample` | 既存 |
| 5 | `/todo`、`/api/v1/todos` | 既存 |
| 6 | `app.use('/ai', aiViewRouter)` | **追加** |
| 7 | `app.use('/api/v1/ai', aiRouter)` | **追加** |
| 8 | `app.listen` | 既存 |

- 全体に効く `express.json()`、404ハンドラ、エラーハンドラは追加しない。

`aiRouter.ts` の中：

| 順番 | 登録するもの | 理由 |
|---|---|---|
| 1 | ON/OFFの確認（`GET /questions` と `POST /questions` の両方） | OFFのとき、`GET` はDBを読まずに `aiEnabled: false`・`items: []` を返す。`POST` はJSON解析とAI呼び出しの前に 503 を返す |
| 2 | `POST` の `Content-Type` の確認 | JSONでなければ 400。全体の `urlencoded` がフォーム形式を解析済みでも、ここで拒否する |
| 3 | `express.json({ limit })` | JSON解析は AI Router の中だけで行う（TODOと同じ方式） |
| 4 | `GET /questions`、`POST /questions` → Controller | — |
| 5 | Router 内の404（どのルートにも合わなかったとき） | `/api/v1/ai` 配下だけをJSONの404にする |
| 6 | Router 内のエラーハンドラ（引数4つ） | ・JSON構文エラー（`entity.parse.failed`）と本文が大きすぎる（`entity.too.large`）→ 400<br>・`aiErrors` の種類 → 決められたステータス<br>・それ以外 → 500 |

- 全体に効く `express.urlencoded`（`index.ts`）は、AI Router より先に動く。この順番は変えない（N005）。フォーム形式の本文は手順2で拒否するので、解析されても使われない。
- AI専用のJSON解析（手順3）は、AI Router の中では、ON/OFFの確認と `Content-Type` の確認の後に動く。TODOのJSON解析は `/api/v1/todos` の中だけで動くので、互いに影響しない。

### 6.3 404と例外処理（DES-AI-012）
- `/api/v1/ai` 配下の存在しないURLやメソッド：Router 内で 404 `NOT_FOUND` を返す（JSON）。
- `/ai` の画面側で存在しないURL（例：`/ai/xxx`）：`aiViewRouter` は何もせず次へ渡す。既存と同じく Express 標準の404（HTML）になる。
- それ以外の存在しないURL：これまでどおり Express 標準の404。変更しない（N005）。
- Express 5 では、`async` のハンドラで投げた例外が自動でエラーハンドラに渡される。Controller と Service は例外を `aiErrors` の種類で投げ、レスポンスへの変換はエラーハンドラにまとめる。
- エラーハンドラは、エラーの種類が分からないときは 500 を返し、ログには決められた項目だけを出す（7.4）。

---

## 7. セキュリティ（DES-AI-013〜016）

### 7.1 秘密情報（DES-AI-013）
- `GEMINI_API_KEY` と `DATABASE_URL` は `process.env` から `aiConfig.ts` と既存の `db.ts` でだけ読む。
- 値は次のどこにも入れない。ローカルでは gitignore 済みの `.env` を使い、Vercel では環境変数の設定画面で設定する。
  - ソースコード
  - Git
  - レスポンス
  - ログ
  - DB
- SDKのエラーオブジェクトは、そのままログに出さない。エラーの中に、リクエストのURLやヘッダー（キーを含むおそれがある）が入っている可能性があるため。
- 起動時に、キーの**有無だけ**を確認する。値は表示しない。

### 7.2 XSS（DES-AI-014）
- ブラウザでは、画面に表示する文字（質問・回答・履歴・日時・エラーの文言・保存の注意など）をすべて `textContent` で表示する。`innerHTML` は使わない。
- 回答の改行は CSS の `white-space: pre-wrap` で表示する。HTMLに変換しない。
- EJS には利用者のデータを渡さない。どうしても渡す場合は、エスケープされる `<%= %>` だけを使う。
- 確認には、固定応答モードの `html` を使う。

### 7.3 SQLのパラメーター（DES-AI-015）
- SQLはすべて `pool.query(固定のSQL文, [値])` の形で実行する。文字列をつなげてSQLを組み立てない。
- 件数Nはサーバーの定数で、クライアントからは受け取らない。

### 7.4 限定したログ（DES-AI-016）
- `aiLogger.ts` だけを通してログを出す。1回の質問につき1行、JSONの形式で出す。

| 項目 | 例 |
|---|---|
| `event` | `ai_question`、`ai_history`、`ai_config` |
| `outcome` | `success`、`partial`、`error` |
| `httpStatus` | 200、502 など |
| `errorCode` | `AI_TIMEOUT` など |
| `source` | `gemini`、`demo` |
| `geminiCalled` | 真偽値（N002「Gemini API を呼び出したことを残す」に対応） |
| `upstreamStatus` | Gemini 側のHTTPステータスに当たる値（取れる場合だけ） |
| `durationMs` | 処理時間 |
| `saved` | 真偽値 |
| `dbRead` | 真偽値。履歴の取得でDBを読んだかどうか（F010 の確認に使う） |
| `questionLength` | 質問の文字数（本文は出さない） |

- 出さないもの：
  - 質問と回答の本文
  - APIキー・DB接続文字列
  - SDKのエラーオブジェクト全体
  - スタックトレースとエラーのメッセージ（接続先などの情報が含まれるおそれがあるため）。500 のときは、エラーの名前とエラーコード（pg の `code` など）だけを出す
  - IPアドレス

---

## 8. 待機期限・再試行・部分成功（DES-AI-017〜020）

### 8.1 待機期限（DES-AI-017）
- Gemini の呼び出しに待機期限を設ける。期限は `aiConfig.ts` の定数にする。値は U-04（AIと保存の待機期限の合計が、Vercel の実行時間の上限より短いこと）。
- 実装の方法【確認済み：`@google/genai` 3.1.0 の型定義とコード】：
  - SDKには、打ち切りの手段が2つある。
    - `config.abortSignal`（`AbortSignal`）
    - `httpOptions.timeout`（ミリ秒。1回の通信ごとの期限）
  - 自前の `AbortController` とタイマーで期限を管理し、その signal を `config.abortSignal` に渡す。こうすると、期限切れを自前のフラグで判定でき、ほかの `AbortError` と区別できる。
  - 打ち切りはSDK側（クライアント側）だけの操作。型定義の注記のとおり、Gemini 側の処理は止まらず、料金は発生しうる。
- 期限を超えたら 504 `AI_TIMEOUT` を返す。後から回答が届いても、使わず保存もしない。
- **保存の待機期限**：`db.ts` の `pool` には接続の待機期限がない（既存コードで確認済み）。`db.ts` は変えず、Service の中で INSERT の待ち時間を打ち切る。期限は `aiConfig.ts` の定数にする（U-04）。期限を超えたら保存の失敗として扱い、部分成功（8.3）にする。
- ブラウザ側には待機期限を設けない（サーバーが必ず先に応答する前提）。ただし、Vercel 側で関数が強制終了され、JSON以外の応答が返った場合は、通信エラーの文言を表示する（F005）。

### 8.2 SDKの再試行を無効にする（DES-AI-018）
- 1回の質問につき、Gemini の呼び出しは**1回だけ**にする。再試行すると、料金が増え、待機期限の計算も狂うため。
- SDKの再試行の設定【確認済み：3.1.0 のコード】：
  - 設定項目は `httpOptions.retryOptions.attempts`。最初の1回を含む回数で、0 または 1 なら再試行しない。
  - `retryOptions` を指定しなければ、再試行しない。
  - `retryOptions` を指定して `attempts` を省くと、5回まで再試行する（408・429・5xx など）。
- 方針：
  - `retryOptions: { attempts: 1 }` を明示する。将来のバージョンで既定値が変わっても、再試行しないようにするため。
  - SDKで再試行を無効にできるので、REST API を直接呼ぶ方式は使わない。
- 使うメソッドは `ai.models.generateContent` にする。公式のクイックスタートは新しい Interactions API（`ai.interactions.create`）で書かれているが、こちらは途切れたときに自動で続きを取りに行く仕組み（自動継続）を持ち、「1回だけ呼ぶ」方針と合わないため。
- アプリ側でも再試行のループは書かない。ブラウザ側も自動で再送しない（F008）。

### 8.3 部分成功とタイミングの扱い（DES-AI-019）

| 状況 | 扱い |
|---|---|
| 回答を得られたが、保存に失敗した | 200、`saved: false`、`id: null`。ログは `outcome: partial`（D007） |
| 保存が待機期限内に終わらなかった | 保存の失敗として扱う。200、`saved: false`、`id: null` |
| 保存の待機期限の後に INSERT が完了した | 応答は `saved: false` だが、履歴には残る。V1 では許容する |
| 回答を得たあとに、ブラウザが接続を切った | 保存は行う（履歴に残る） |
| 待機期限のあとに回答が届いた | 使わず、保存もしない |
| 入力エラー・AI側のエラー | 保存しない |
| 保存は成功したが、レスポンスを返す前に関数が強制終了された | 画面にはエラーが表示されるが、履歴には残る。次に画面を開くと一覧に出る。この不一致は V1 では許容する |

### 8.4 プロンプト（DES-AI-020）
- システム指示（案）：「質問と同じ言語で回答してください。質問文の口調（敬語・くだけた口調など）に合わせて回答してください。」（F002 で確定した内容）。
- 送るのは、システム指示と今回の質問だけにする。過去の履歴は送らない。
- 最大トークン数は U-03 で決める。
- SDKでの指定方法：システム指示は `config.systemInstruction`、最大トークン数は `config.maxOutputTokens` で指定する。回答の文字列は `response.text` で取り出す。空のとき（`promptFeedback.blockReason` があるときなど）は 502 にする。【確認済み：3.1.0 の型定義】
- APIキーは `new GoogleGenAI({ apiKey })` で、`aiConfig.ts` から明示的に渡す。SDKは、渡されないと環境変数を自動で読み、`GOOGLE_API_KEY` と `GEMINI_API_KEY` の両方があると `GOOGLE_API_KEY` を優先する。意図しないキーが使われないよう、明示的に渡す。【確認済み：3.1.0 のコード】
- キーは `x-goog-api-key` ヘッダーで送られ、URLには含まれない。【確認済み：3.1.0 のコード】

---

## 9. Preview と Production の運用（DES-AI-021・DES-AI-022）

### 9.1 環境ごとの設定（DES-AI-021）

| 項目 | ローカル | Preview | Production |
|---|---|---|---|
| 設定する場所 | `.env`（gitignore 済み） | Vercel の環境変数（Preview） | Vercel の環境変数（Production） |
| `DATABASE_URL` | 開発用のDB | **本番用と同じDB**（U-17 で分けないと決定。2026-12-02） | 本番用のDB |
| `AI_ENABLED` | `true` | `true` | 公開するときに `true`。停止するときは `false` |
| `AI_DEMO_MODE` | 確認する内容に応じて切り替える | 確認する内容に応じて切り替える | `off`（授業のデモでは `fixed`） |
| `GEMINI_API_KEY` | 開発用のキー | 本番とは別のキー（推奨）。固定応答モードだけで確認するなら不要 | 本番用のキー |
| `GEMINI_MODEL` | 本番と同じ値 | 本番と同じ値 | U-08 で決めた値【未確認】 |
| `ai_qa_logs` の作成 | 開発用のDBで 030 を実行 | 本番用と同じDBなので、本番用のDBでの実行で兼ねる | Preview で確認する前に、本番用のDBで 030 を実行 |

- 流れ：
  1. `feature/ai-app` を push すると、Preview がデプロイされる
  2. Preview で受入確認（10章）をする
  3. main にマージすると、Production がデプロイされる（README の記載による）
- Preview と本番でDBを共有する（U-17 で決定）。Preview で確認したデータは本番の履歴にも表示されるので、次のように運用する。
  - Preview での確認は、質問の頭に「確認用」と付けて送る。
  - 確認が終わったら、`DELETE FROM ai_qa_logs WHERE question LIKE '確認用%';` で削除する。
  - Preview での確認は、本番に公開する（本番で `AI_ENABLED=true` にする）前に済ませる。
- Preview のURLに誰がアクセスできるか（Vercel のデプロイ保護の設定）は【未確認】。
- Vercel のプロジェクト設定の Node.js バージョンは、22 以上である必要がある（`@google/genai` 3.1.0 の要件）。**現在の設定は 24 で、条件を満たしている**（2026-12-02 に利用者が確認）。
- Vercel 上の Express について（公式ドキュメントによる。12章）：
  - `express.static()` は無視され、`public/**` は Vercel のCDNが配信する。そのため、ローカルで見た `/todo` の 301 リダイレクトが Vercel でも起きるかは【未確認】。Preview で確かめる。
  - 関数が実行時間の上限を超えると、Vercel が 504（`FUNCTION_INVOCATION_TIMEOUT`）を返す。この応答はアプリの標準エラー形式ではないので、画面は通信エラーの文言を表示する（F005）。
- Vercel での起動方式（U-12）が決まるまで、Preview で `/ai` と既存機能が動くことを最初に確認する。

### 9.2 公開と停止の手順（DES-AI-022）
- **公開**：要件 N008 の「公開してよい条件」を満たしたら、次の順に行う。
  1. Production の `AI_ENABLED` を `true` にする
  2. 再デプロイする
  3. `/ai` で1問送り、回答が表示されることを確認する
- **停止**：
  1. Production の `AI_ENABLED` を `false` にする
  2. 再デプロイする
  3. `POST` が 503 を返し、`/ai` に履歴が表示されず、`/todo` が動くことを確認する
  - キーが漏れた疑いがある場合は、あわせて Google 側でキーを無効化し、新しいキーに入れ替える。
- **復旧**：`AI_ENABLED` を `true` に戻して再デプロイする。
- 手順書の作成は U-06。

---

## 10. 要件・設計・確認方法の対応（DES-AI-023）

| 要件 | 設計 | 確認方法 |
|---|---|---|
| F001 画面の表示 | DES-AI-003, 011 | `/ai` が200を返し、要素がそろっている。`/`・`/todo` の表示が変わっていない |
| F002 質問の送信と回答 | DES-AI-001, 006, 020 | 実際のキーで日本語・英語の質問、敬語・くだけた口調の質問を送り、言語と口調を目で見て確認する。開発者ツールで Gemini への直接の通信がない |
| F003 入力の検証 | DES-AI-006, 007, 011 | curl で次を確認する。<br>・400：不正なJSON、フォーム形式（`question=...`）、16KBを超える本文、`question` 無し、数値<br>・422：空白だけ、上限+1文字<br>・どの場合もログが `geminiCalled: false` で、`ai_qa_logs` の件数が変わらない |
| F004 送信中の表示 | DES-AI-004 | 固定応答モード `timeout` で、待っている間はボタンが無効で「回答を生成中…」が出る。連打してもリクエストが1回 |
| F005 失敗時の表示 | DES-AI-004, 007, 010 | ・400・422：curl と画面<br>・503（画面）：`AI_ENABLED=true` で `GEMINI_API_KEY` を設定しない<br>・503（OFF）：`AI_ENABLED=false` にして curl<br>・502・504・500：固定応答モード<br>・通信エラー：サーバーを止める<br>・503 のあとも入力欄が有効なままであることも確認する |
| F006 履歴の表示 | DES-AI-005, 004, 009 | N+1件を入れて N件だけ新しい順に出る。送信すると先頭に追加される。再読み込みしても残る。リクエスト本文に過去の質問が含まれない |
| F007 0件の表示 | DES-AI-004, 005 | 空のテーブルで案内文が出る |
| F008 再送 | DES-AI-004, 018 | 失敗後も質問文が残り、押し直すと再送できる。自動で再送されない |
| F009 履歴の取得失敗 | DES-AI-004, 005, 007 | ローカルで `DATABASE_URL` を接続できない宛先に変えて起動する。履歴の位置にエラーが出て、送信ボタンは使える |
| F010 AI停止中の表示 | DES-AI-004, 005, 010, 011 | `AI_ENABLED=false` で次を確認する。<br>・入力欄が無効になり、停止中の表示が出る<br>・履歴の一覧も0件の案内文も出ない<br>・`GET` の応答が `aiEnabled: false`・`items: []`<br>・`ai_history` のログに、DBを読んでいないことが出ている |
| N001 秘密情報 | DES-AI-013 | リポジトリを検索してキーが無い。レスポンスとログにキーが無い |
| N002 ログの限定 | DES-AI-016 | 成功時に `geminiCalled: true` のログが出る。どのログにも本文が無い |
| N003 応答時間・再試行なし | DES-AI-017, 018 | `timeout` モードで504、保存されない。SDKの再試行設定が無効になっていることをコードレビューで確認する |
| N004 XSS | DES-AI-014 | `html` モードの回答・履歴、`<b>` を含む質問が、文字として表示される。エラーの文言・保存の注意・日時も `textContent` で表示していることを、コードレビューで確認する |
| N005 既存機能 | DES-AI-011, 012 | `AI_ENABLED=false`・キー無しでも既存の5ルートが動く。TODOの不正JSONの400が変わらない。`/api/v1/ai` 以外の404が変わらない |
| N006 構成 | DES-AI-002, 011 | `npm run build` が成功する。`index.ts` の差分が4行だけ |
| N007 利用料金 | DES-AI-020, 021 | Gemini の管理画面で上限を確認する。最大トークン数の設定をコードレビューで確認する |
| N008 公開・停止 | DES-AI-010, 021, 022 | ・公開前：「公開してよい条件」の5項目をチェックリストで確認し、記録する<br>・Preview でOFFにする：503 が返り、履歴が表示されず、TODOは動く<br>・ONに戻す：復旧する |
| N009 固定応答モード | DES-AI-010 | 各モードの応答を確認する。`geminiCalled: false`。ヘッダーや本文を加えてもモードが変わらない |
| N010 注意書き | DES-AI-003 | 入力欄の近くに注意書きが出る |
| D001 送信のデータ | DES-AI-006 | curl で `question` 以外の項目を足しても、結果が変わらない |
| D002 成功レスポンス | DES-AI-006 | レスポンスに `id`・`question`・`answer`・`createdAt`・`saved`・`source` がある |
| D003 失敗レスポンス | DES-AI-007 | すべてのエラーが4つの項目の形式で返る |
| D004 保存 | DES-AI-008, 009 | 成功後に `ai_qa_logs` に1行増え、`source`・`model` が正しい。エラー時は増えない |
| D005 環境変数 | DES-AI-010, 013, 021 | 環境ごとの設定表どおりに設定されている（値は表示しない） |
| D007 部分成功 | DES-AI-017, 019, 010 | `save_fail` モードで、200・`saved: false`・`id: null` が返り、保存の注意が表示され、件数が増えない。保存の待機期限が設定されていることは、コードレビューで確認する |
| D008 履歴取得のデータ | DES-AI-005 | レスポンスに `aiEnabled` と `items` がある。0件のときは `items: []`。OFFのときは `aiEnabled: false`・`items: []` |

---

## 11. この設計で未確認のこと

| 項目 | 状態 | 確認するとき |
|---|---|---|
| Gemini の公式SDKのパッケージ名・バージョン | **確認済み（T002）**：`@google/genai`、バージョンは 3.1.0 に固定する（12章） | — |
| SDKの待機期限・打ち切り・再試行の設定方法 | **確認済み（T002）**：`config.abortSignal`、`httpOptions.timeout`、`httpOptions.retryOptions.attempts`（8.1・8.2） | — |
| SDKのエラーの形（HTTPステータスの取り出し方） | **確認済み（T002）**：`ApiError.status`。打ち切りは `AbortError`（4.3） | — |
| モデルID | 【未確認】U-08 が未決のため記入しない。公式ドキュメントの例にあるモデル名は、採用を決めたものではない | U-08 の決定後 |
| Vercel の実行時間の上限 | **確認済み（T002。公式ドキュメント）**：既定は300秒。上限は Hobby が300秒、Pro・Enterprise が800秒（12章）。**このプロジェクトは Hobby なので、上限は300秒**（2026-12-02 に利用者が確認） | — |
| Vercel での起動方式（U-12） | **一部確認済み（T002。公式ドキュメント）**：設定なしでデプロイでき、ルート直下の `index.*` で `express` を import し `app.listen` するファイルにも対応している。実際の動作は T020 で確認する | T020 |
| Vercel の Node.js バージョン設定 | **確認済み**：24（22 以上が必要。9.1） | — |
| `VERCEL_ENV` の名前と値 | 【未確認】（T002 の範囲外） | 6.1 の提案を採用する場合 |
| Preview のデプロイ保護 | 【未確認】 | Preview で確認する前 |
| 授業で確定した共通条件 | 未受領（U-01） | 最優先 |

---

## 12. 調査記録（T002・2026-11-25）

| 調べたこと | 結果 | 出典 |
|---|---|---|
| 公式SDK | 公式に推奨されている JavaScript のSDKは `@google/genai`。旧ライブラリは 2025-11-30 から非推奨 | aistudio.google.com/docs/libraries（ai.google.dev/gemini-api/docs/libraries から転送される） |
| バージョン | 最新は 3.6.1（2026-11-18 公開）。公開から2週間以上たっているのは 3.1.0（2026-11-10）以前。3.0.0 は 2026-11-06 公開のメジャー更新。**3.1.0 に固定する**（`^` を付けない） | `npm view @google/genai time` |
| Node.js の要件 | 3.1.0 は `node >= 22.0.0`。ローカルは v24.19.0 で、条件を満たしている | `npm view @google/genai@3.1.0 engines`、`node -v` |
| 打ち切り・再試行・エラー | 8.1、8.2、4.3 のとおり | 3.1.0 の `dist/genai.d.ts`（`HttpOptions`、`HttpRetryOptions`、`GenerateContentConfig`、`ApiError`）と `dist/node/index.cjs`（`apiCall`、`createAttemptSignal`、`getApiKeyFromEnv`）。npm から取得してスクラッチ領域で読んだだけで、実行はしていない |
| Vercel の実行時間 | Fluid compute（既定で有効）の場合、既定は300秒。上限は Hobby が300秒、Pro・Enterprise が800秒。超えると 504 `FUNCTION_INVOCATION_TIMEOUT` | vercel.com/docs/functions/limitations、vercel.com/docs/functions/configuring-functions/duration |
| Vercel 上の Express | 設定なしでデプロイでき、アプリ全体が1つの関数になる。`index.*` などで `express` を import し、`export default app` または `app.listen` を使うファイルを検出する。`express.static()` は無視され、`public/**` はCDNが配信する | vercel.com/docs/frameworks/backend/express |

- 3.1.0 より新しいバージョンを使う場合は、8.1・8.2・4.3 の設定項目の名前と既定値を、もう一度確認する。
- U-04 の参考：待機期限は、AI と保存の合計が、プランの上限（少なくとも300秒）より十分に短ければよい。秒数は U-04 で決める。

---

## 改訂履歴

| 版 | 日付 | 内容 |
|---|---|---|
| v0.1 | 2026-11-25 | 初版（案） |
| v0.2 | 2026-11-25 | 要件定義書との照合で採用した指摘（No.1〜12）を反映。<br>・`Content-Type` の確認を追加し、大きすぎる本文を 400 にする（No.1・No.7）<br>・保存の待機期限を追加（No.2）<br>・OFFのときは、DBを読まずに履歴を空で返す（No.3 の A 案）<br>・`textContent` の対象を全文字に拡大（No.4）<br>・入力欄を無効にするのは初期取得でOFFのときだけ（No.5）<br>・確認方法を修正（No.6・No.12）<br>・モデルIDの未設定も確認する（No.8）<br>・ログからエラーのメッセージを除く（No.9）<br>・`answeredAt` を `createdAt` に変更（No.10）<br>・履歴の列の決まり方を注記（No.11） |
| v0.3 | 2026-11-25 | T002 の調査結果を反映。<br>・SDK `@google/genai` 3.1.0、打ち切り・再試行・エラーの形を確定（2.1、4.3、8.1、8.2、8.4）<br>・Vercel の実行時間の上限と Express の扱いを記載（9.1）<br>・11章を更新し、12章（調査記録）を追加 |
