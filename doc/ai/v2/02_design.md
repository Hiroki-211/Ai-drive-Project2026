# AI質問アプリ V2 設計書（案 v0.2）

- 作成日：2026-12-12（v0.2 改訂：2026-12-12）
- 根拠となる文書：
  - [01_requirements.md](./01_requirements.md)（要件定義書 v0.5。以下「REQ-V2-xx」）
  - [request.md](./request.md)（機能要望書 v0.4）
  - V1 の設計書 [../spec.md](../spec.md)（v0.3。以下「V1 DES-AI-xxx」）と、V1 のコード（`src/apps/ai/`、`views/ai/index.ejs`、`public/js/ai/aiApi.js`）
  - 2026-12-12 の設計の指示（URL・処理の順番）
- 状態：**案**。この文書は設計だけを扱う。コードと DB はまだ変更しない。
- 表記：

| 表記 | 意味 |
|---|---|
| 【確認済み】 | 既存のコード・パッケージの型定義・ファイルで確かめた内容（2026-12-12） |
| 【要確認】 | まだ確かめていない内容。実装や確認のときに確かめる（13章に一覧） |
| 【提案】 | 設計上の案 |

---

## 0. 要件定義書からの URL の変更（改訂済み）

設計の指示に合わせて、URL を要件定義書 v0.3（REQ-V2-15・U-04）から変えた。要件定義書（v0.4）と request.md（v0.3）は、この設計に合わせて改訂済み（2026-12-12）。

| 項目 | 要件定義書 v0.3（変更前） | この設計（要件定義書 v0.4） |
|---|---|---|
| 画面 | `/ai/v2` | `/ai/v2/`（`/ai/v2` でも同じ画面を返す。DES-V2-03） |
| API の入口 | `/api/v2/ai/conversations` | `/api/ai/v2/conversations` |
| 往復の API | `/api/v2/ai/conversations/:id/messages` | `/api/ai/v2/conversations/:id/turns` |

- `/api/ai/v2` は V1 の `/api/v1/ai` と重ならないので、V1 の Router の 404 処理（`/api/v1/ai` の下を全部 404 にする）の影響を受けない。要件定義書で URL を分けた理由は、この設計でも成り立つ。【確認済み】
- 保存先：設計の指示では `docs/ai/v2/design.md` だったが、要件定義書 U-01（`doc/ai/v2/` に番号つきで置く。2026-12-12 決定）に合わせて `doc/ai/v2/02_design.md` とした。

---

## 1. 前提と全体構成

### DES-V2-01 既存プロジェクトの前提と構成要素の役割
- 対応REQ：REQ-V2-16、REQ-V2-19

**既存プロジェクトの前提【確認済み】**

| 項目 | 内容 |
|---|---|
| エントリ・DB | ルート直下の `index.ts`（`app.listen(3000)`）と `db.ts`（`pg.Pool`、`max: 2`、`DATABASE_URL`） |
| 全体に効く設定 | `express.urlencoded`、`express.static(public)`、EJS（`views/`）。`express.json()` と 404・エラーハンドラは各 Router の中だけ |
| V1 のマウント | `app.use('/ai', aiViewRouter)`、`app.use('/api/v1/ai', aiRouter)` |
| V1 の `aiViewRouter` | `GET /` だけを持ち、ほかのパスは次へ渡す（全部を受け止める処理はない） |
| V1 の `aiRouter` | 最後に `/api/v1/ai` の下の未定義のパスを 404 にする |
| パッケージ | `express` 5.2、`pg` 8.23.1、`@google/genai` 3.1.0、`ejs` |
| SQL | `sql/NNN_*.sql` に置き、Neon の SQL Editor で手動で実行する |
| DB | ローカル・Preview・Production とも、同じ Neon の branch を使う（要件定義書 U-10） |

**構成要素の役割**

| 構成要素 | 役割 | やらないこと |
|---|---|---|
| ブラウザ（`/ai/v2/` の画面と `aiV2Api.js`） | 入力と表示、文字数の事前の確認、二重送信の防止、画面の状態の切り替え、テキストとしての表示 | Gemini を直接呼ぶ、APIキーを持つ、過去の往復をサーバーへ送る、自動で再送する |
| Express（`src/apps/ai/v2/`） | 停止の判定、入力の検証、会話の存在確認、文脈（最新5往復）の組み立て、Gemini の呼び出し、1往復の保存、エラーの変換、限定したログ | ブラウザから送られた履歴を使う、部分成功にする |
| Gemini API | 文脈と今回の質問から回答を作る | — |
| DB（Neon・V2 専用の2つのテーブル） | 会話と往復の保存、一覧・往復・文脈の取得 | APIキー・IPアドレス・ブラウザの情報を保存する |

---

## 2. ファイル構成

### DES-V2-02 追加・変更するファイルと責務
- 対応REQ：REQ-V2-16、REQ-V2-21、REQ-V2-22

V1 の配置（`src/apps/ai/`、`views/ai/`、`public/js/ai/`、`sql/NNN_*.sql`）に合わせ、その下に `v2/` を作る。

```
index.ts                               # 変更：import 2行と app.use 2行を追加するだけ
src/apps/ai/v2/                        # 新規（V1 のファイルは変更しない）
├── aiV2Router.ts                      # Router：API（/api/ai/v2 にマウント）
├── aiV2ViewRouter.ts                  # Router：画面（/ai/v2 にマウント）
├── aiV2Controller.ts                  # Controller：入力の取り出し・検証、レスポンスの形
├── aiV2Service.ts                     # Service：存在確認、文脈の組み立て、回答の生成、保存
├── aiV2Model.ts                       # Model：ai_v2_conversations・ai_v2_turns の操作
├── clients/
│   ├── geminiV2Client.ts              # 外部接続：往復を含めて Gemini を呼ぶ
│   └── demoV2Client.ts                # 外部接続：固定応答モード（context を含む）
├── aiV2Config.ts                      # V2 の環境変数と定数、停止の判定
├── aiV2Errors.ts                      # V2 のエラーの種類（V1 の AiError を使う）
├── aiV2Logger.ts                      # V2 の限定したログ
└── types.ts                           # V2 の型
views/ai/v2/index.ejs                  # 画面
public/js/ai/v2/aiV2Api.js             # ブラウザ側の JS（ES Module）
sql/040_create_ai_v2_tables.sql        # テーブル作成
```

**V1 から使い回すもの（V1 のファイルは変更せず import する）【確認済み：V1 のコード】**

| V1 のもの | V2 での使い方 |
|---|---|
| `aiConfig.ts` の `AI_TIMEOUT_MS`・`SAVE_TIMEOUT_MS`・`MAX_OUTPUT_TOKENS`・`getGeminiApiKey()`・`aiConfig.geminiModel` | 待機期限・最大トークン数・キー・モデルID。値は V1 と同じ（要件定義書 U-08・U-09 が決まるまで） |
| `aiErrors.ts` の `AiError` クラスと `toErrorBody()` | V2 のエラーも同じクラス・同じ形式で返す |
| `types.ts` の `ApiResponse`・`AiSource` | レスポンスの形と、回答の生成元 |
| `clients/demoClient.ts` の `DEMO_FIXED_ANSWER`・`DEMO_HTML_ANSWER` | 固定応答モードの文言 |

**V2 で新しく作るもの（V1 を変えないため）**

| 理由 | V2 のファイル |
|---|---|
| V1 の `QUESTION_MAX_LENGTH` は 1000、`aiConfig.enabled` は V2 の停止の条件を含まない。V1 の `AiDemoMode` に `context` がない。V1 と V2 の固定応答モードを別々に切り替えるため、V2 は `AI_V2_DEMO_MODE` を読む | `aiV2Config.ts` |
| V1 の `aiErrors` に、会話名・会話が見つからない・V2 停止中の文言がない | `aiV2Errors.ts` |
| V1 の `aiLogger` は出してよい項目が固定されていて、会話ID・文脈の往復数を出せない | `aiV2Logger.ts` |
| V1 の `generateGeminiAnswer` は質問1つ（文字列）だけを受け取り、SDK のエラーの変換関数を export していない | `geminiV2Client.ts`（クライアントの作り方とエラーの変換は V1 と同じ内容を V2 側に書く） |
| V1 の `isDbUnavailable` は `aiService.ts` の中にあり、export されていない | `aiV2Service.ts` の中に同じ判定を書く |

- ブラウザ用 JS を `public/ai/v2/` に置かない理由：`public/ai/` というフォルダーがあると、`GET /ai` が `/ai/` にリダイレクトされ、V1 の動作が変わる（V1 DES-AI-002 と同じ理由）。
- 依存の向きは Router → Controller → Service → Model・外部接続。逆向きの依存は作らない（V1 と同じ）。

**層の責務**

| 層 | ファイル | 責務 | 持たないもの |
|---|---|---|---|
| Router | `aiV2Router.ts` | URL・メソッドと Controller の対応、Router の中の登録順（DES-V2-18）、停止の判定、404、エラーハンドラ | 業務の判断、SQL |
| Router | `aiV2ViewRouter.ts` | `GET /` で `ai/v2/index` を描画する | データの取得 |
| Controller | `aiV2Controller.ts` | 会話IDの解釈、`title`・`question` の型と文字数の検証（400・404・422）、Service の呼び出し、`ApiResponse` の形と HTTP ステータス（200・201） | SQL、Gemini |
| Service | `aiV2Service.ts` | 会話の存在確認、文脈の取得と組み立て、固定応答モードか Gemini かの選択、保存、DB エラーの振り分け、ログ | `req`・`res`、SQL の文字列 |
| 外部接続 | `geminiV2Client.ts` | `contents` を受け取って SDK を呼ぶ（待機期限つき・再試行なし）、SDK のエラーを `AiError` に変換 | DB |
| 外部接続 | `demoV2Client.ts` | `AI_V2_DEMO_MODE` に応じた決められた応答 | 外部への通信 |
| Model | `aiV2Model.ts` | 2つのテーブルの SELECT・INSERT・UPDATE（パラメーター化）、行（snake_case）から API の形（camelCase）への変換 | HTTP、業務の判断 |

---

## 3. URL とマウント

### DES-V2-03 URL と `index.ts` への登録
- 対応REQ：REQ-V2-01、REQ-V2-15、REQ-V2-16

| 種類 | メソッドと URL | 担当 |
|---|---|---|
| 画面 | `GET /ai/v2/`（`GET /ai/v2` も同じ） | `aiV2ViewRouter` |
| API | `GET /api/ai/v2/conversations` | `aiV2Router` |
| API | `POST /api/ai/v2/conversations` | `aiV2Router` |
| API | `GET /api/ai/v2/conversations/:id/turns` | `aiV2Router` |
| API | `POST /api/ai/v2/conversations/:id/turns` | `aiV2Router` |

`index.ts` の登録順（既存の順番は変えず、V1 の後ろに2行を足す）：

| 順番 | 登録するもの | 変更 |
|---|---|---|
| 1〜3 | `express.urlencoded`、`express.static(public)`、EJS の設定 | 既存 |
| 4 | `GET /`、`GET /api/db-check`、`GET /db-sample` | 既存 |
| 5 | `/todo`、`/api/v1/todos` | 既存 |
| 6 | `/ai`（V1 画面）、`/api/v1/ai`（V1 API） | 既存 |
| 7 | `app.use('/ai/v2', aiV2ViewRouter)` | **追加** |
| 8 | `app.use('/api/ai/v2', aiV2Router)` | **追加** |
| 9 | `app.listen` | 既存 |

- `GET /ai/v2/` は、先に V1 の `aiViewRouter`（`/ai` にマウント）に入るが、V1 は `GET /` しか持たないので次へ渡り、7 の V2 に届く。【確認済み：V1 のコード】
- Express 5 は既定で末尾の `/` を区別しない（`strict` が無効）ので、`/ai/v2` と `/ai/v2/` は同じ画面になる。リダイレクトはしない。【要確認：ローカルと Vercel で両方の URL を開いて確かめる】
- 画面から読み込む JS と CSS は、絶対パス（`/js/ai/v2/aiV2Api.js`、`/css/style.css`）で書く。末尾の `/` の有無で相対パスの基準が変わらないようにするため。
- 全体に効く `express.json()`、404 ハンドラ、エラーハンドラは追加しない（REQ-V2-16）。

---

## 4. 画面

### DES-V2-04 画面の要素
- 対応REQ：REQ-V2-01、REQ-V2-02、REQ-V2-04、REQ-V2-06、REQ-V2-08、REQ-V2-11、REQ-V2-20

V1 の画面（`views/ai/index.ejs`）と同じく、`/css/style.css` を読み込み、画面だけで使う CSS は `<style>` に書く。左に会話の一覧、右に選んだ会話を置く2列の構成にする（幅が狭いときは縦に並べる）。【提案】

| 位置 | 要素 | id（案） | 内容 | REQ |
|---|---|---|---|---|
| 上 | 見出し | — | 「AI会話（V2）」 | 01 |
| 上 | 注意書き | `v2Notice` | 「会話は、この環境を使うほかの人にも表示されます。実在の個人情報は入力せず、架空の内容で試してください。」 | 01, 18 |
| 上 | 停止中の表示 | `v2Disabled` | 「現在、AI会話機能（V2）は停止しています」（停止中だけ表示） | 11 |
| 上 | エラーの表示欄 | `v2Error` | `role="alert"`。API の `message`、または通信エラーの文言 | 09, 10 |
| 左 | 会話名の入力欄 | `v2Title` | 1行の入力欄。「会話名（50文字以内）」 | 02, 07 |
| 左 | 新しい会話ボタン | `v2NewSubmit` | 「新しい会話」 | 02 |
| 左 | 会話の一覧 | `v2ConversationList` | 最終更新日時の新しい順に最大20件。各項目はボタンで、会話名と最終更新日時を表示する。選んでいる会話には `aria-current="true"` を付ける | 04 |
| 左 | 一覧の状態 | `v2ListLoading`・`v2ListEmpty`・`v2ListError` | 「読み込み中…」・「まだ会話はありません」・「会話の一覧を取得できませんでした」 | 01, 10 |
| 右 | 選んでいる会話名 | `v2CurrentTitle` | 選んでいる会話の会話名 | 04 |
| 右 | 古い往復の注意 | `v2OlderNotice` | 「古いやり取りは表示していません」（21往復以上あるときだけ） | 06 |
| 右 | 往復の一覧 | `v2TurnList` | 最新20往復を古い順（上が古い）。各往復に質問・回答・日時を表示し、固定応答モードの往復には「デモ」の印を付ける | 03, 06 |
| 右 | 往復の状態 | `v2NoSelection`・`v2TurnsLoading`・`v2TurnsEmpty`・`v2TurnsError` | 「会話を選ぶか、新しい会話を作ってください」・「読み込み中…」・「まだ質問はありません」・「やり取りを取得できませんでした」 | 04, 10 |
| 右 | 質問の入力欄 | `v2Question` | 複数行の入力欄（`textarea`） | 03, 07 |
| 右 | 文字数の表示 | `v2QuestionCount` | 「120 / 2000」のように、コードポイントで数えた文字数を表示する | 07 |
| 右 | 送信ボタン | `v2QuestionSubmit` | 「送信」 | 03, 08 |
| 右 | 待機中の表示 | `v2Loading` | 「回答を生成中…」（`role="status"`） | 08 |

- 入力欄に `maxlength` 属性は付けない。`maxlength` は UTF-16 の単位で数えるため、絵文字が2文字と数えられ、「絵文字50個の会話名は 201」（REQ-V2-07）を画面から送れなくなる。上限はブラウザの JS でコードポイントを数えて確かめる（`[...value.trim()].length`）。検証の基準はサーバー側。
- 画面に表示する文字は、すべて `textContent` で表示する（DES-V2-22）。EJS には利用者のデータを渡さない。上限の値（50・2000）だけを渡す。

### DES-V2-05 画面の状態と操作
- 対応REQ：REQ-V2-01〜06、REQ-V2-08〜11

| 状態 | きっかけ | 一覧 | 往復 | 入力欄・ボタン | 表示 |
|---|---|---|---|---|---|
| 初期取得中 | 画面を開いた | `v2ListLoading` | `v2NoSelection` | すべて無効 | — |
| 停止中 | 一覧の取得で 503 `AI_UNAVAILABLE` が返った | 表示しない | 表示しない | すべて無効のまま | `v2Disabled` |
| 一覧の取得失敗 | 一覧の取得で、上以外のエラー・通信エラー | `v2ListError` | `v2NoSelection` | 会話名と「新しい会話」は有効、質問は無効 | — |
| 未選択 | 一覧の取得に成功した直後（再読み込みの後も、どの会話も選ばない） | 一覧、または `v2ListEmpty` | `v2NoSelection` | 会話名と「新しい会話」は有効、質問は無効 | — |
| 往復の取得中 | 一覧で会話を選んだ | 選んだ項目に印 | `v2TurnsLoading` | すべて無効 | — |
| 選択中 | 往復の取得に成功した | 選んだ項目に印 | 往復の一覧、または `v2TurnsEmpty`。21往復以上なら `v2OlderNotice` | すべて有効 | `v2CurrentTitle` |
| 往復の取得失敗 | 往復の取得でエラー（404 を除く） | そのまま | `v2TurnsError` | 会話名・「新しい会話」・一覧は有効、質問は無効 | — |
| 会話が見つからない | 往復の取得・質問の送信で 404 | そのまま | `v2NoSelection` に戻す | 会話名・「新しい会話」・一覧は有効、質問は無効 | `v2Error` に `message` |
| 作成中 | 「新しい会話」 | そのまま | そのまま | すべて無効 | — |
| 作成の成功 | 201 | 先頭に追加し、選んだ状態にする。21件になったら最後の1件を外す | `v2TurnsEmpty` | すべて有効。会話名の入力欄を空にする | `v2CurrentTitle` |
| 送信中 | 「送信」 | 切り替えを無効にする | そのまま | すべて無効 | `v2Loading` |
| 送信の成功 | 201 | その会話を先頭に移し、最終更新日時を更新する | 末尾に追加する。表示が21往復になったら、いちばん古い往復を画面から外し、`v2OlderNotice` を出す | すべて有効。質問の入力欄を空にする | — |
| 作成・送信の失敗 | 4xx・5xx・通信エラー（上の 404 を除く） | そのまま | そのまま | すべて有効に戻す。入力した会話名・質問は残す | `v2Error` に `message` |

- ブラウザの事前の確認：前後の空白を除いて、会話名が0文字・51文字以上、質問が0文字・2,001文字以上なら送信せず、`v2Error` に文言を出す。
- 送信中・作成中は、フラグで2回目の送信を無視する（REQ-V2-08）。自動では再送しない（REQ-V2-09）。
- ブラウザからは、過去の往復を送らない。質問の送信で送るのは `{"question": ...}` だけ（REQ-V2-14）。
- 送信の結果は、送信したときの会話IDに対してだけ画面に反映する（送信中は会話を切り替えられないので、ずれない）。

---

## 5. API

### DES-V2-06 API の共通事項
- 対応REQ：REQ-V2-07、REQ-V2-10、REQ-V2-15

- 成功は `{"status":"success","data":...}`、失敗は `{"status":"error","code","message","details":[]}`（V1・TODO と同じ）。日時は ISO 8601 の文字列（UTC）。
- 本文を送る API（2つの POST）は `Content-Type: application/json` だけを受け付け、本文は 16 KiB（`express.json({ limit: '16kb' })`。16,384 バイト）まで。V1 の `BODY_LIMIT` と同じ値。【要確認：16,384 バイトちょうどは受け付け、16,385 バイトは 400 になることを curl で確かめる】
- 文字数は、前後の空白を除いた（JavaScript の `trim()`）後に、コードポイントで数える（`[...s].length`）。

| 項目 | 範囲 | 範囲外 | 型が違う・ない |
|---|---|---|---|
| `title` | 1〜50 | 422 `VALIDATION_ERROR` | 400 `BAD_REQUEST` |
| `question` | 1〜2,000 | 422 `VALIDATION_ERROR` | 400 `BAD_REQUEST` |

- **会話ID（`:id`）**：`/^[1-9]\d*$/` に合い、2,147,483,647（`INTEGER` の上限）以下のときだけ数値として扱う。合わないときは 404 `NOT_FOUND`（DB を読まない）。TODO の `parseId` と同じ考え方。【確認済み：`todoRouter.ts`】
- 本文の `title`・`question` 以外の項目は読まない。

### DES-V2-07 会話の一覧 `GET /api/ai/v2/conversations`
- 対応REQ：REQ-V2-04、REQ-V2-05、REQ-V2-15

- 入力：なし（件数はサーバーの定数 20。クライアントからは受け取らない）。
- 処理：`ai_v2_conversations` を最終更新日時の新しい順に20件読む（DES-V2-15 の Q1）。
- 応答 200：

```json
{ "status": "success", "data": { "conversations": [
  { "id": 3, "title": "架空旅行の計画", "createdAt": "2026-12-12T01:00:00.000Z", "updatedAt": "2026-12-12T01:05:00.000Z" }
] } }
```

- 0件のときは `conversations: []`。

### DES-V2-08 会話の作成 `POST /api/ai/v2/conversations`
- 対応REQ：REQ-V2-02、REQ-V2-07、REQ-V2-12、REQ-V2-15

- 入力：`{"title": "架空旅行の計画"}`
- 処理：検証（DES-V2-06）→ 前後の空白を除いた会話名で INSERT（Q2）。Gemini は呼ばない。
- 応答 **201**：作った会話（`id`・`title`・`createdAt`・`updatedAt`）。`createdAt` と `updatedAt` は同じ値。

```json
{ "status": "success", "data": { "conversation": { "id": 4, "title": "架空旅行の計画", "createdAt": "…", "updatedAt": "…" } } }
```

### DES-V2-09 往復の取得 `GET /api/ai/v2/conversations/:id/turns`
- 対応REQ：REQ-V2-04、REQ-V2-05、REQ-V2-06、REQ-V2-10、REQ-V2-15

- 入力：会話ID（パス）。
- 処理：会話を読み（Q3）、なければ 404。あれば最新21往復を新しい順に読み（Q4）、21件目があれば `hasOlder: true` とし、20件を古い順に並べ直して返す。
- 応答 200：

```json
{ "status": "success", "data": {
  "conversation": { "id": 4, "title": "架空旅行の計画", "createdAt": "…", "updatedAt": "…" },
  "turns": [
    { "id": 10, "question": "…", "answer": "…", "source": "gemini", "createdAt": "…" }
  ],
  "hasOlder": false
} }
```

### DES-V2-10 質問の送信 `POST /api/ai/v2/conversations/:id/turns`
- 対応REQ：REQ-V2-03、REQ-V2-07、REQ-V2-09、REQ-V2-12〜15

- 入力：会話ID（パス）と `{"question": "ルミナの首都はどこですか？"}`
- 処理の順番（Router の手順 1〜3 は DES-V2-18）：

| 手順 | 処理 | 失敗したとき |
|---|---|---|
| 1 | 停止の判定 | 503 `AI_UNAVAILABLE`（DB も Gemini も使わない） |
| 2 | `Content-Type` の確認と JSON の解析（16 KiB まで） | 400 `BAD_REQUEST` |
| 3 | **入力の確認**：会話IDの形式 → `question` の型 → 文字数 | 404 → 400 → 422（DB も Gemini も使わない） |
| 4 | **会話の存在確認**：`ai_v2_conversations` を会話IDで読む（Q3） | ない：404 `NOT_FOUND`。DB に接続できない：503 `DB_UNAVAILABLE`（Gemini は呼ばない） |
| 5 | **同じ会話の履歴の取得**：`ai_v2_turns` から、その会話IDの保存済み最新5往復を読む（Q5） | 503 `DB_UNAVAILABLE` または 500（Gemini は呼ばない） |
| 6 | **contents の組み立て**：過去の質問を `user`、過去の回答を `model` として古い順に並べ、今回の質問を最後の `user` にする（DES-V2-11） | — |
| 7 | **Gemini の呼び出し**（固定応答モードなら `demoV2Client`） | 502・503・504（何も保存しない） |
| 8 | **1往復の保存**：往復の INSERT と、会話の最終更新日時の UPDATE を1つの SQL 文で行う（DES-V2-16） | 503 `DB_UNAVAILABLE`（接続できない・待機期限切れ）、500（それ以外）。回答は返さない |
| 9 | **201** を返す | — |

- 応答 **201**：保存した往復と、更新後の会話の最終更新日時。

```json
{ "status": "success", "data": {
  "turn": { "id": 11, "conversationId": 4, "question": "…", "answer": "…", "source": "gemini", "createdAt": "…" },
  "conversation": { "id": 4, "updatedAt": "…" }
} }
```

- V1 の `saved` の項目は使わない（201 なら必ず保存済み。部分成功はない）。

### DES-V2-11 Gemini に渡す contents の組み立て
- 対応REQ：REQ-V2-03、REQ-V2-13、REQ-V2-14

- 手順5で読んだ最新5往復（新しい順に5件）を古い順に並べ直し、次の形にする。往復が0件（新しい会話の最初の質問）なら、今回の質問の1件だけになる。

```ts
contents = [
  { role: 'user',  parts: [{ text: 過去の質問（いちばん古い往復） }] },
  { role: 'model', parts: [{ text: 過去の回答（いちばん古い往復） }] },
  // … 最大5往復ぶん（10件）…
  { role: 'user',  parts: [{ text: 今回の質問 }] },   // 必ず最後
]
```

- `ai.models.generateContent({ model, contents, config: { systemInstruction, maxOutputTokens, abortSignal } })` で呼ぶ。システム指示は V1 と同じ文（言語・口調を質問に合わせる）。
- SDK の `contents` は `Content[]` を受け付け、`Content.role` は `'user'` または `'model'`。【確認済み：`@google/genai` 3.1.0 の型定義 `genai.d.ts`】
- 文脈は、手順4で確かめた会話IDで DB から読んだ往復だけから作る。リクエストの本文から履歴を受け取らない。
- 渡した往復数（0〜5）を `contextTurns` としてログに出す（DES-V2-23）。
- 往復の件数は `CONTEXT_TURNS = 5`（Gemini 用）、表示の件数は `DISPLAY_TURNS = 20`（画面用）として、`aiV2Config.ts` に別々の定数で置く。

### DES-V2-12 エラーの一覧
- 対応REQ：REQ-V2-07、REQ-V2-09、REQ-V2-10、REQ-V2-15、REQ-V2-17

| HTTP | code | 起きる場所 | message（画面にそのまま出す） | 生成 |
|---|---|---|---|---|
| 400 | `BAD_REQUEST` | JSON が不正 | 「リクエスト本文のJSONが不正です」 | V1 `aiErrors.invalidJson` |
| 400 | `BAD_REQUEST` | `Content-Type` が JSON ではない | 「Content-Typeにはapplication/jsonを指定してください」 | V1 `aiErrors.unsupportedContentType` |
| 400 | `BAD_REQUEST` | 本文が 16 KiB を超える | 「リクエスト本文が大きすぎます」 | V1 `aiErrors.payloadTooLarge` |
| 400 | `BAD_REQUEST` | `title` がない・文字列ではない | 「titleを文字列で指定してください」 | V2 |
| 400 | `BAD_REQUEST` | `question` がない・文字列ではない | 「questionを文字列で指定してください」 | V1 `aiErrors.invalidQuestion` |
| 404 | `NOT_FOUND` | 会話IDの形式が不正・会話が存在しない | 「指定された会話が見つかりません」 | V2 |
| 404 | `NOT_FOUND` | `/api/ai/v2` の下の存在しない URL・メソッド | 「指定されたURLは見つかりません」 | V1 `aiErrors.notFound` |
| 422 | `VALIDATION_ERROR` | 会話名の文字数 | 「会話名は1文字以上50文字以内で入力してください」 | V2 |
| 422 | `VALIDATION_ERROR` | 質問の文字数 | 「質問は1文字以上2000文字以内で入力してください」 | V1 `aiErrors.validation(2000)` |
| 502 | `AI_UPSTREAM_ERROR` | Gemini のエラー・空の回答 | V1 と同じ | V1 `aiErrors.upstream` |
| 503 | `AI_UNAVAILABLE` | **V2 の停止中**（すべての API） | 「現在、AI会話機能（V2）は停止しています」 | V2 |
| 503 | `AI_UNAVAILABLE` | キー・モデルIDがない、利用制限、認証エラー | V1 と同じ | V1 `aiErrors.unavailable` |
| 503 | `DB_UNAVAILABLE` | DB に接続できない（読み込み・保存）、保存の待機期限切れ | 「データベースに接続できませんでした」 | V1 `aiErrors.dbUnavailable` |
| 504 | `AI_TIMEOUT` | Gemini の待機期限切れ | V1 と同じ | V1 `aiErrors.timeout` |
| 500 | `INTERNAL_ERROR` | 上記以外（保存での予期しないエラーを含む） | 「サーバー内部でエラーが発生しました」 | V1 `aiErrors.internal` |

- 「DB に接続できない」の判定は V1 と同じ：pg のエラーの `code` が `ECONNREFUSED`・`ECONNRESET`・`ENOTFOUND`・`ETIMEDOUT`・`EAI_AGAIN`、`08` で始まる、`57P01`。【確認済み：`aiService.ts`・`todoRouter.ts`】
- 画面は、一覧の取得で 503 `AI_UNAVAILABLE` が返ったら停止中と判断する。一覧の取得では、停止中以外に `AI_UNAVAILABLE` は返らない（キーの確認は質問の送信でだけ行うため）。そのため、ブラウザの JS は失敗のときに `message` だけでなく HTTP ステータスと `code` も受け取る（V1 の `aiApi.js` は `message` だけを持つ Error を投げるので、V2 では `status`・`code` も持たせる）。

---

## 6. DB

### DES-V2-13 テーブル `ai_v2_conversations`（会話）
- 対応REQ：REQ-V2-02、REQ-V2-04、REQ-V2-12

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| `id` | `INTEGER GENERATED ALWAYS AS IDENTITY` | **主キー** | 会話ID |
| `title` | `TEXT` | `NOT NULL`、空白だけは不可、50文字以内 | 会話名（前後の空白を除いたもの） |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | 作成日時 |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | 最終更新日時。作成時は `created_at` と同じ。往復を保存するたびに、その往復の `created_at` にする |

- インデックス：`(updated_at DESC, id DESC)`（一覧の並び順に合わせる）。
- 同じ会話名を許す（一意の制約は付けない。会話IDで区別する）。

### DES-V2-14 テーブル `ai_v2_turns`（往復）
- 対応REQ：REQ-V2-03、REQ-V2-06、REQ-V2-12、REQ-V2-13

| 列 | 型 | 制約 | 内容 |
|---|---|---|---|
| `id` | `INTEGER GENERATED ALWAYS AS IDENTITY` | **主キー** | 往復ID。保存した順に大きくなる |
| `conversation_id` | `INTEGER` | `NOT NULL`、**外部キー** → `ai_v2_conversations(id)` | どの会話の往復か |
| `question` | `TEXT` | `NOT NULL`、空白だけは不可、2,000文字以内 | 質問（前後の空白を除いたもの） |
| `answer` | `TEXT` | `NOT NULL`、空白だけは不可 | 回答 |
| `source` | `TEXT` | `NOT NULL`、`'gemini'` か `'demo'` | 回答の生成元 |
| `model` | `TEXT` | `source = 'gemini'` なら `NOT NULL`、`'demo'` なら `NULL` | 使ったモデルID |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | 保存した日時 |

- 1行が1往復（質問と回答の組）。質問だけ・回答だけの行は作らない。
- インデックス：`(conversation_id, id DESC)`（会話ごとの最新N往復の取得に合わせる）。
- 外部キーの削除時の動作は指定しない（既定の `NO ACTION`）。会話の削除は発展課題（EXT-V2-03）なので、そのときに決める。
- 往復の件数に上限は設けない。

### DES-V2-15 SQL と並び順
- 対応REQ：REQ-V2-04、REQ-V2-06、REQ-V2-12、REQ-V2-13、REQ-V2-22

**テーブル作成（`sql/040_create_ai_v2_tables.sql`）** V1 の `030` と同じ書き方にする。

```sql
CREATE TABLE IF NOT EXISTS ai_v2_conversations (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ai_v2_conversations_title_not_blank CHECK (char_length(btrim(title)) >= 1),
  CONSTRAINT ai_v2_conversations_title_max CHECK (char_length(title) <= 50)
);
CREATE INDEX IF NOT EXISTS ai_v2_conversations_updated_idx
  ON ai_v2_conversations (updated_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS ai_v2_turns (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES ai_v2_conversations (id),
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  source TEXT NOT NULL,
  model TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ai_v2_turns_question_not_blank CHECK (char_length(btrim(question)) >= 1),
  CONSTRAINT ai_v2_turns_question_max CHECK (char_length(question) <= 2000),
  CONSTRAINT ai_v2_turns_answer_not_blank CHECK (char_length(btrim(answer)) >= 1),
  CONSTRAINT ai_v2_turns_source_valid CHECK (source IN ('gemini', 'demo')),
  CONSTRAINT ai_v2_turns_model_by_source CHECK (
    (source = 'gemini' AND model IS NOT NULL) OR (source = 'demo' AND model IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS ai_v2_turns_conversation_idx
  ON ai_v2_turns (conversation_id, id DESC);

-- 確認：2行が返れば成功
SELECT table_name FROM information_schema.tables
WHERE table_name IN ('ai_v2_conversations', 'ai_v2_turns');
```

- `ALTER`・`DROP`・`DELETE` は含めない。2回実行してもエラーにならない（REQ-V2-22）。
- `char_length` は文字（コードポイント）で数える。DB の文字コードが UTF-8 であることが前提。【要確認：Neon の DB の文字コードを `SHOW server_encoding;` で確かめる】
- JavaScript の `trim()` は全角空白や改行も除くが、PostgreSQL の `btrim()` は半角空白だけを除く。DB の制約は最後の防御で、検証の基準はサーバー（Controller）とする。

**アプリが使う SQL（すべて固定の文とパラメーター）**

| ID | 用途 | SQL | 並び順 |
|---|---|---|---|
| Q1 | 会話の一覧 | `SELECT id, title, created_at, updated_at FROM ai_v2_conversations ORDER BY updated_at DESC, id DESC LIMIT $1`（$1 = 20） | 最終更新日時の新しい順。同じ時刻なら会話IDの大きい順 |
| Q2 | 会話の作成 | `INSERT INTO ai_v2_conversations (title) VALUES ($1) RETURNING id, title, created_at, updated_at` | — |
| Q3 | 会話の存在確認 | `SELECT id, title, created_at, updated_at FROM ai_v2_conversations WHERE id = $1` | — |
| Q4 | 表示用の往復 | `SELECT id, question, answer, source, created_at FROM ai_v2_turns WHERE conversation_id = $1 ORDER BY id DESC LIMIT $2`（$2 = 21） | 新しい順に読み、アプリで古い順に並べ直す。21件目は `hasOlder` の判定だけに使う |
| Q5 | 文脈の往復 | `SELECT question, answer FROM ai_v2_turns WHERE conversation_id = $1 ORDER BY id DESC LIMIT $2`（$2 = 5） | 新しい順に読み、アプリで古い順に並べ直す |
| Q6 | 1往復の保存 | DES-V2-16 | — |

- 往復の並び順は `created_at` ではなく `id` を使う。`id` は保存した順に必ず大きくなり、同じ時刻の往復があっても順番が決まるため。

### DES-V2-16 1往復の保存
- 対応REQ：REQ-V2-09、REQ-V2-12

往復の INSERT と、会話の最終更新日時の UPDATE を、データを変更する CTE（`WITH`）を使った**1つの SQL 文**で行う。1つの文なので、両方が成功するか、両方とも行われないかのどちらかになる。
この文を、DB 側の待機期限（`statement_timeout`）を設定したトランザクションの中で実行する（下の「保存の待機期限」）。

```sql
WITH inserted AS (
  INSERT INTO ai_v2_turns (conversation_id, question, answer, source, model)
  VALUES ($1, $2, $3, $4, $5)
  RETURNING id, conversation_id, question, answer, source, created_at
), touched AS (
  UPDATE ai_v2_conversations c
  SET updated_at = inserted.created_at
  FROM inserted
  WHERE c.id = inserted.conversation_id
  RETURNING c.updated_at
)
SELECT inserted.*, touched.updated_at AS conversation_updated_at
FROM inserted, touched;
```

- **保存の待機期限（2026-12-12 決定：DB 側でも止める）**：アプリが待つのをやめた後に DB 側で保存が完了すると、「エラーなのに往復が保存されている」状態になり、REQ-V2-09（失敗したときは往復を保存しない）を満たせない。送り直すと同じ往復が2つできる。これを防ぐため、DB 側の待機期限で保存そのものを取り消す。
  - pg 8.23.1 の `query_timeout` はクライアント側で待つのをやめるだけで、DB 側の処理は止めない。【確認済み：`node_modules/pg/lib/client.js`】そのため `statement_timeout` を使う。
  - `db.ts` は変えず、保存のときだけ `pool.connect()` で接続を1つ借りて、次の順に実行する。

| 順番 | SQL | 内容 |
|---|---|---|
| 1 | `BEGIN` | トランザクションを始める |
| 2 | `SELECT set_config('statement_timeout', $1, true)`（$1 = `'5000'`） | このトランザクションの中だけ、1つの文の待機期限を `SAVE_TIMEOUT_MS`（V1 の値。5秒）にする。値はパラメーターで渡す |
| 3 | 上の CTE の文（Q6） | 1往復の保存と、会話の最終更新日時の更新 |
| 4 | `COMMIT` | 確定する。ここまで成功したら 201 |
| — | 失敗したら `ROLLBACK` | 何も保存されない |
| — | 最後に必ず接続を返す（`release`） | 接続が壊れているときは、壊れた接続として返す（`release(true)`） |

  - DB 側で待機期限を超えると、PostgreSQL がその文を取り消し、エラーコード `57014`（query_canceled）を返す。このときは ROLLBACK して 503 `DB_UNAVAILABLE` を返す。V1 の「DB に接続できない」の判定には `57014` が入っていないので、V2 の判定に足す。
  - アプリ側でも、接続を借りるところから COMMIT までの全体に待機期限 `SAVE_WAIT_MS`（`SAVE_TIMEOUT_MS` + 2秒。【提案】）を設ける。`db.ts` の `pool` には接続の待機期限がなく（V1 DES-AI-017 で確認済み）、Neon に届かないときに永久に待たないようにするため。超えたら 503 `DB_UNAVAILABLE`。待つのをやめた後で接続が借りられたら、何もせずに返す。
  - アプリ側の待機期限を DB 側より2秒長くするのは、DB 側の取り消しの結果（成功か `57014` か）を先に受け取れるようにするため。
  - **残る制約**：COMMIT を送った後に通信が切れた場合だけは、保存されたかどうかをアプリが知る方法がない。ネットワークの障害のときに限られるので、必須の範囲では許容する。
  - 接続を1つ借りている間も、`pool` の残り1つの接続で、ほかの読み込みは動く（`max: 2`）。

---

## 7. 設定・停止・失敗時

### DES-V2-17 環境変数と定数、停止の判定
- 対応REQ：REQ-V2-11、REQ-V2-17、REQ-V2-21

`aiV2Config.ts` が起動時に1回だけ読む（V1 の `aiConfig.ts` と同じ方式）。

| 環境変数 | 値 | V2 での扱い |
|---|---|---|
| `AI_ENABLED` | `true` 以外 | V2 も停止 |
| `AI_V2_ENABLED` | `true` 以外（未設定・空を含む） | V2 は停止 |
| `AI_V2_DEMO_MODE` | 未設定・`off` | Gemini を呼ぶ |
| | `fixed`・`html`・`upstream_error`・`timeout`・`internal_error`・`save_fail` | 固定応答モード（DES-V2-21） |
| | `context` | 固定応答モード（V2 だけ） |
| | 上記以外 | 設定の誤りとして V2 を停止し、起動時に1回だけログに出す |
| `GEMINI_API_KEY`・`GEMINI_MODEL` | — | V1 の `aiConfig.ts` から取り出す（`getGeminiApiKey()`・`aiConfig.geminiModel`） |

- **V2 が有効になる条件**：`AI_ENABLED === 'true'` かつ `AI_V2_ENABLED === 'true'` かつ `AI_V2_DEMO_MODE` が上の表で使える値。それ以外はすべて停止（安全側）。
- V2 は V1 の `AI_DEMO_MODE` を読まない。V1 は `AI_V2_DEMO_MODE` を読まない（V1 のコードは変えないので、もともと読まない）。
- 環境変数を変えたら、ローカルではサーバーの再起動、Vercel では再デプロイが必要。

| 定数 | 値 | 根拠 |
|---|---|---|
| `TITLE_MAX_LENGTH` | 50 | C-03 |
| `QUESTION_MAX_LENGTH` | 2000 | C-04（V1 の 1000 とは別の定数） |
| `BODY_LIMIT` | `'16kb'` | C-05 |
| `LIST_LIMIT` | 20 | 要件定義書 U-05 |
| `DISPLAY_TURNS` | 20 | C-06 |
| `CONTEXT_TURNS` | 5 | C-07 |
| Gemini・保存の待機期限、最大トークン数 | V1 の `AI_TIMEOUT_MS`・`SAVE_TIMEOUT_MS`・`MAX_OUTPUT_TOKENS` | 要件定義書 U-08・U-09（未決） |
| `SAVE_WAIT_MS` | `SAVE_TIMEOUT_MS` + 2000 | DES-V2-16（アプリ側の保存の待機期限） |

- **V2 の固定応答モードを `AI_V2_DEMO_MODE` に分けた理由（2026-12-12 決定）**：V1 の `aiConfig.ts` は、知らない `AI_DEMO_MODE` の値を設定の誤りとして V1 を停止する（【確認済み】）。V1 と同じ `AI_DEMO_MODE` に `context` を設定すると、その間 V1 の `/ai` が止まり、`context` での確認と V1 の動作の確認（REQ-V2-16）を同じ起動で行えない。V2 専用の変数にすれば、V1 の設定と動作に一切影響しない。
- **【要確認】二重の安全策（提案）**：Vercel の上では、`AI_V2_ENABLED` の値に関係なく V2 を停止する。Vercel が自動で設定するシステム環境変数（`VERCEL`）があるかで判定する。設定の誤りで公開環境の V2 が動くのを防ぐため。変数の名前と値は、Vercel の公式ドキュメントと Preview で確かめる。

### DES-V2-18 `aiV2Router.ts` の中の登録順
- 対応REQ：REQ-V2-07、REQ-V2-15、REQ-V2-16、REQ-V2-17

| 順番 | 登録するもの | 理由 |
|---|---|---|
| 1 | **停止の判定**（すべてのメソッド・パス） | 停止中は、JSON の解析・DB・Gemini より前に 503 `AI_UNAVAILABLE` を返す |
| 2 | POST の `Content-Type` の確認 | JSON でなければ 400。全体の `express.urlencoded` が解析済みでも、ここで拒否する（V1 と同じ） |
| 3 | `express.json({ limit: '16kb' })` | JSON の解析は V2 の Router の中だけで行う |
| 4 | `GET /conversations`、`POST /conversations`、`GET /conversations/:id/turns`、`POST /conversations/:id/turns` → Controller | — |
| 5 | Router の中の 404 | `/api/ai/v2` の下だけを JSON の 404 にする |
| 6 | Router の中のエラーハンドラ（引数4つ） | `entity.parse.failed`・`entity.too.large` → 400、`AiError` → 決められたステータス、それ以外 → 500。ログは DES-V2-23 |

- `aiV2ViewRouter` は停止中も画面を返す。停止中かどうかは、画面の JS が一覧の取得の 503 で判断する（DES-V2-05）。

### DES-V2-19 失敗時の動作
- 対応REQ：REQ-V2-08、REQ-V2-09、REQ-V2-10

| 失敗 | サーバーの応答 | DB | Gemini | 画面 |
|---|---|---|---|---|
| 入力の誤り（400・422） | 400／422 | 読まない・書かない | 呼ばない | `message` を表示。入力を残す |
| 会話がない（404） | 404 | 会話だけ読む | 呼ばない | `message` を表示し、未選択に戻す |
| 履歴の取得で DB に接続できない | 503 `DB_UNAVAILABLE` | 書かない | 呼ばない | `message` を表示。入力を残す |
| Gemini の失敗 | 502／503／504 | 書かない | 呼んだ | `message` を表示。入力を残す |
| 保存の失敗・保存の待機期限切れ | 503 `DB_UNAVAILABLE`／500 | 書かない（1文なので途中までの保存はない。待機期限切れのときは DB 側でも取り消す。DES-V2-16） | 呼んだ（料金はかかる） | `message` を表示。回答は表示しない。入力を残す |
| 予期しないエラー | 500 | 書かない | 状況による | `message` を表示。入力を残す |
| 通信の失敗、JSON 以外の応答 | — | — | — | 「通信に失敗しました。時間をおいてもう一度送信してください。」（V1 と同じ文言）。入力を残す |
| 一覧の取得の失敗 | 503／500 | — | — | 一覧の位置に `v2ListError`。新しい会話は作れる |
| 往復の取得の失敗 | 503／500 | — | — | 往復の位置に `v2TurnsError`。その会話には送れない |

- どの失敗でも、ボタンを使える状態に戻す。サーバーもブラウザも自動で再送しない（SDK の再試行も無効。DES-V2-24）。
- 失敗した質問は保存されないので、次の質問の文脈（Q5）に入らない。

### DES-V2-20 公開停止時の動作
- 対応REQ：REQ-V2-11、REQ-V2-16、REQ-V2-17

| 環境 | `AI_ENABLED` | `AI_V2_ENABLED` | V2 | V1 |
|---|---|---|---|---|
| ローカル（評価） | `true` | `true` | 有効 | 有効 |
| ローカル（停止の確認） | `true` | 設定しない | 停止 | 有効 |
| Vercel Preview | 今の設定のまま | **設定しない** | 停止 | 今のまま |
| Vercel Production | 今の設定のまま | **設定しない** | 停止 | 今のまま |

- 停止中の V2：4つの API がすべて 503 `AI_UNAVAILABLE`（DB・Gemini を使わない）。`/ai/v2/` の画面は返し、停止中の表示にする。
- 停止しても V1・TOP・TODO の動作は変わらない（V2 の判定は V2 の Router の中だけで行う）。
- **確認の手順**：
  1. ローカルで `AI_V2_ENABLED` を外して起動し、4つの API の 503、`/ai/v2/` の停止中の表示、V1・TOP・TODO の動作を確かめる。
  2. Vercel の Environment Variables（Production・Preview）に `AI_V2_ENABLED` がないことを確かめる。
  3. V2 を含む版をデプロイした後、Preview と Production の URL で、4つの API の 503 と、`/`・`/todo` の動作を確かめる。
- APIキーの漏れの疑いなどでローカルでも止めるときは、`AI_V2_ENABLED` を外して再起動する。

---

## 8. 固定応答モード・セキュリティ・ログ・待機期限

### DES-V2-21 固定応答モード
- 対応REQ：REQ-V2-03、REQ-V2-05、REQ-V2-09、REQ-V2-13、REQ-V2-14、REQ-V2-21

`demoV2Client.ts` が、手順7（DES-V2-10）で Gemini の代わりに応答する。モードは `AI_V2_DEMO_MODE` で決める（V1 の `AI_DEMO_MODE` とは別。DES-V2-17）。Gemini は呼ばず、キーも使わない。保存するときは `source = 'demo'`、`model = NULL`。

| `AI_V2_DEMO_MODE` | V2 での応答 |
|---|---|
| `fixed` | V1 と同じ固定の回答（V1 の `DEMO_FIXED_ANSWER`） |
| `html` | `<script>`・`<b>` を含む回答（V1 の `DEMO_HTML_ANSWER`） |
| `upstream_error` | 502 |
| `timeout` | 待機期限まで待ってから 504 |
| `internal_error` | 500 |
| `save_fail` | 固定の回答を作った後、保存をせずに保存の失敗として 503 `DB_UNAVAILABLE` を返す（V2 では部分成功にしない） |
| `context` | 回答として、手順6で組み立てた文脈を説明する文を返す（下の形） |

`context` の回答の形：

```
【固定応答モード context】文脈の往復数：5
最も古い文脈の質問：（3往復目の質問）
最も新しい文脈の質問：（7往復目の質問）
```

- 往復数が0のときは「文脈の往復数：0」の1行だけ。
- `context` の回答も1往復として保存する（次の質問の文脈にも入る）。
- モードは環境変数だけで決める。リクエストの内容では切り替えない。

### DES-V2-22 セキュリティ
- 対応REQ：REQ-V2-14、REQ-V2-19、REQ-V2-20

- **秘密情報**：`GEMINI_API_KEY` と `DATABASE_URL` は、V1 の `aiConfig.ts` と既存の `db.ts` からだけ読む。キーは `new GoogleGenAI({ apiKey })` で明示的に渡す（V1 と同じ理由）。SDK のエラーオブジェクトをログやレスポンスに出さない。
- **XSS**：ブラウザでは、会話名・質問・回答・日時・エラーの文言・注意書きを、すべて `textContent` で表示する。`innerHTML` は使わない。回答の改行は CSS の `white-space: pre-wrap` で表示する。
- **SQL**：すべて `pool.query(固定の文, [値])`。件数（20・21・5）はサーバーの定数で、クライアントから受け取らない。
- **混入防止**：文脈は、URL の会話IDで DB から読んだ往復だけから作る。本文の `question` 以外の項目（`history`・`conversationId` など）は読まない。

### DES-V2-23 ログ
- 対応REQ：REQ-V2-13、REQ-V2-17、REQ-V2-19

`aiV2Logger.ts` から、決められた項目だけを1行の JSON で出す（V1 と同じ方式で、項目だけ V2 用にする）。

| 項目 | 内容 |
|---|---|
| `event` | `ai_v2_list`、`ai_v2_create`、`ai_v2_turns`、`ai_v2_question`、`ai_v2_config` |
| `outcome` | `success`、`error`（部分成功はない） |
| `httpStatus`・`errorCode`・`upstreamStatus`・`durationMs` | V1 と同じ |
| `conversationId` | 会話ID |
| `contextTurns` | Gemini（または固定応答モード）に渡した往復数（0〜5） |
| `questionLength`・`titleLength` | 文字数（本文は出さない） |
| `source`・`geminiCalled` | 回答の生成元、Gemini を呼んだか |
| `dbRead` | DB を読んだか（停止中は `false`） |
| `errorName`・`dbErrorCode` | 予期しないエラーのときだけ。名前とコードだけ |

- 出さないもの：会話名・質問・回答の本文、文脈として渡した往復の本文、キー、接続文字列、エラーのメッセージ、スタックトレース、IPアドレス。

### DES-V2-24 待機期限と再試行
- 対応REQ：REQ-V2-09

- Gemini：V1 と同じく、自前の `AbortController` とタイマーで `AI_TIMEOUT_MS` を管理し、`config.abortSignal` に渡す。期限を過ぎたら 504。後から回答が届いても使わず、保存もしない。
- SDK の再試行は `httpOptions: { retryOptions: { attempts: 1 } }` で無効にする（V1 と同じ）。1回の質問で Gemini を呼ぶのは1回だけ。
- 文脈を送るぶん、V1 より応答が遅くなる可能性がある。待機期限の値は、ローカルで5往復の文脈つきの応答時間を測って決める（要件定義書 U-08）。

---

## 9. 運用

### DES-V2-25 DB の準備と実習データ
- 対応REQ：REQ-V2-18、REQ-V2-22

- `sql/040_create_ai_v2_tables.sql` を、Neon の SQL Editor で実行する。ローカルと Vercel が同じ branch なので、1回の実行で全環境にテーブルができる（公開環境では V2 が停止しているので使われない）。
- 確認には架空の会話名・質問だけを使う（REQ-V2-18）。
- 評価が終わった後の削除の方法は要件定義書 U-13（未決）。削除するときは、外部キーがあるので `ai_v2_turns` を先に、`ai_v2_conversations` を後に削除する。V1 の `ai_qa_logs` と既存のテーブルには触れない。

---

## 10. 要件と設計の対応

### DES-V2-26 対応表

| REQ | 設計 |
|---|---|
| REQ-V2-01 会話画面の表示 | DES-V2-03, 04, 05 |
| REQ-V2-02 新しい会話の作成 | DES-V2-04, 05, 08, 13 |
| REQ-V2-03 同じ会話での追加質問 | DES-V2-05, 10, 11, 21 |
| REQ-V2-04 会話の一覧と切り替え | DES-V2-04, 05, 07, 09, 15 |
| REQ-V2-05 再読み込み後の再開 | DES-V2-05, 07, 09, 15 |
| REQ-V2-06 最新20往復の表示 | DES-V2-04, 05, 09, 15 |
| REQ-V2-07 入力の検証 | DES-V2-04, 06, 12, 18 |
| REQ-V2-08 送信中の表示と二重送信の防止 | DES-V2-04, 05 |
| REQ-V2-09 失敗時の扱い | DES-V2-10, 12, 16, 19, 24 |
| REQ-V2-10 読み込みの失敗と存在しない会話 | DES-V2-05, 06, 09, 12, 19 |
| REQ-V2-11 停止中の画面表示 | DES-V2-05, 17, 20 |
| REQ-V2-12 保存するデータ | DES-V2-13, 14, 15, 16 |
| REQ-V2-13 Gemini に渡すデータ（最新5往復） | DES-V2-10, 11, 15, 23 |
| REQ-V2-14 別の会話への混入防止 | DES-V2-05, 10, 11, 22 |
| REQ-V2-15 API の入出力 | DES-V2-03, 06〜12 |
| REQ-V2-16 V1 と既存機能の維持 | DES-V2-01, 02, 03, 17, 18, 20 |
| REQ-V2-17 公開環境での V2 の API の停止 | DES-V2-17, 18, 20 |
| REQ-V2-18 評価の環境と実習データ | DES-V2-04, 25 |
| REQ-V2-19 秘密情報とログ | DES-V2-22, 23 |
| REQ-V2-20 表示の安全性 | DES-V2-04, 22 |
| REQ-V2-21 固定応答モード | DES-V2-17, 21 |
| REQ-V2-22 DB の扱い | DES-V2-15, 25 |

---

## 11. 要確認の一覧

| 項目 | 確認の方法 | 確認するとき |
|---|---|---|
| `/ai/v2` と `/ai/v2/` がどちらも同じ画面になり、リダイレクトしないこと（ローカルと Vercel） | ブラウザと curl で両方を開く | 実装の後 |
| `express.json({ limit: '16kb' })` で、16,384 バイトまで受け付け、16,385 バイトで 400 になること | curl | 実装の後 |
| Neon の DB の文字コードが UTF-8 であること（`char_length` がコードポイントで数えるため） | `SHOW server_encoding;` | SQL を実行する前 |
| `DATABASE_URL` が Neon の接続プーラー（ホスト名に `-pooler` が付く）を使っている場合も、トランザクションの中の `set_config(..., true)` が効くこと（DES-V2-16） | `.env` のホスト名を見る。固定応答モードで、保存の待機期限を短くして `57014` で取り消されることを確かめる | 実装の後 |
| 保存の待機期限切れで、往復が保存されず 503 になること（DES-V2-16） | 上と同じ確認で、DB の件数が増えていないことを見る | 実装の後 |
| Vercel の上で V2 を強制的に止める二重の安全策を入れるか、使うシステム環境変数の名前と値（DES-V2-17） | Vercel の公式ドキュメント、Preview | 実装の前 |
| 待機期限と最大トークン数（要件定義書 U-08・U-09） | ローカルでの計測 | 実装の前 |
| Vercel が `public/js/ai/v2/` の JS を配信すること | Preview で `/ai/v2/` を開き、停止中の表示になることで確かめる | デプロイの後 |

---

## 改訂履歴

| 版 | 日付 | 内容 |
|---|---|---|
| v0.2 | 2026-12-12 | 要確認の2件を決定して反映。<br>・V2 の固定応答モードを V2 専用の `AI_V2_DEMO_MODE` で切り替える（DES-V2-02・17・21）<br>・保存は `statement_timeout` を設定したトランザクションの中で行い、待機期限切れのときは DB 側でも取り消す（DES-V2-16・17・19）<br>・要件定義書 v0.5・request.md v0.4 に合わせて参照を更新 |
| v0.1 | 2026-12-12 | 初版（案）。要件定義書 v0.3 と設計の指示をもとに作成。URL を `/ai/v2/`・`/api/ai/v2/conversations`・`/turns` に変更（0章） |
