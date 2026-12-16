# AI質問アプリ V2 実装手順書（v0.2）

- 作成日：2026-12-12（v0.2：2026-12-16。実装と確認で分かったことを反映）
- 根拠となる文書：
  - [01_requirements.md](./01_requirements.md)（要件定義書 v0.5。以下「REQ-V2-xx」）
  - [02_design.md](./02_design.md)（設計書 v0.2。以下「DES-V2-xx」）
  - V1 の実装計画 [../tasks.md](../tasks.md) と、V1 のリポジトリ構成
- この文書は手順だけを書く。作成した時点では、実装・DB の変更・デプロイはしていない。
- 保存先：指示では `docs/ai/v2/implementation-plan.md` だったが、要件定義書 U-01（`doc/ai/v2/` に番号つきで置く）に合わせて `doc/ai/v2/03_implementation_plan.md` とした。

---

## 0. この手順書の使い方

### 0.1 進め方
- TASK-V2-01 から順に進める。各 TASK の「次へ進む条件」をすべて満たしてから、次の TASK に進む。
- 各 TASK の「記録」の表は、**実行した後に自分で記入する**。「実測」には実際に見た値（HTTP ステータス・件数・画面の表示など）、「判定」には OK か NG を書く。NG のときは、直してからやり直し、やり直した結果も書く。
- 記録は、最後に [04_test_results.md](./04_test_results.md) にまとめる（TASK-V2-26）。

### 0.2 表記
| 表記 | 意味 |
|---|---|
| 【確認済み】 | この手順書を作るときに、存在や動作を確かめたもの（2026-12-12） |
| 【要確認】 | 存在や動作をまだ確かめていないもの。その TASK で確かめてから使う |

### 0.3 作業環境【確認済み】
| 項目 | 状態 |
|---|---|
| OS | Windows 11 |
| Node.js・npm | v24.19.0・11.17.0 |
| ブランチ | `feature/ai-app-v2`（作成済み。`main` から進んでいない） |
| npm のスクリプト | `npm run dev`（`tsx watch ./index.ts`）、`npm run build`（`tsc`）、`npm start` の3つだけ。**`npm test` はない** |
| curl | Git Bash に curl 8.18.0 がある |
| `psql`・`jq` | **ない**。SQL は Neon の SQL Editor で実行し、JSON は目で読む |
| DB の接続先 | `.env` の `DATABASE_URL` は Neon の接続プーラー（ホスト名に `-pooler`）。ローカル・Preview・Production で同じ branch（要件定義書 U-10） |

### 0.4 コマンドを実行する場所
- **curl のコマンドは Git Bash で実行する。** Windows PowerShell 5.1 では `curl` が別のコマンド（`Invoke-WebRequest`）の別名になっていて、この手順書の書き方では動かない。PowerShell を使う場合は `curl.exe` と書く必要があり、引用符の扱いも変わる。
- この手順書では、Git Bash で最初に次を実行しておく前提で書く。

```bash
B=http://localhost:3000
J='Content-Type: application/json'
```

- 長い本文や絵文字を含む本文は、Node でファイルに書き出して `--data-binary @ファイル名` で送る。作業用のフォルダーは、リポジトリの外の `/tmp/v2test` を使う（Git に入れないため）。Node に渡すパスは、フォルダーに移動してから相対パスで書く。Node のコードの中の日本語や絵文字は、`'\u3042'`（あ）・`'\u{1F600}'`（😀）のようにエスケープで書く。

```bash
mkdir -p /tmp/v2test && cd /tmp/v2test
```

#### 日本語を curl で送るときの注意【確認済み：2026-12-16】
- 実装の確認では、コマンドラインに書いた日本語（`-d '{"title":"架空旅行の計画"}'`）が UTF-8 以外の文字コードで送られ、**会話名が文字化けして DB に保存された**（会話 ID 1・2）。サーバー側の不具合ではなく、送る側の問題。UTF-8 のファイルから送ったときは、正しく保存された。
- そのため、**日本語を含む本文は、UTF-8 で保存したファイルから送る**。VS Code で `/tmp/v2test` に JSON ファイルを作り（右下の表示が `UTF-8` であることを確かめる）、`--data-binary @ファイル名` で送る。

```bash
# 例：VS Code で /tmp/v2test/title1.json に {"title":"架空旅行の計画"} と書いて保存してから
curl -s -i -X POST $B/api/ai/v2/conversations -H "$J" --data-binary @title1.json
```

- 自分の Git Bash で `-d` に日本語を書いても文字化けしないかは、最初に1件だけ送り、返った `title` と Neon の SQL Editor の表示で確かめてから使う。文字化けした場合は、上のファイルの方法に切り替える。
- この手順書の `-d` に日本語を書いた例は、どちらの方法で送ってもよい。

### 0.5 環境変数（`.env` に足すもの）
| 変数 | 値 | 使う場面 |
|---|---|---|
| `AI_V2_ENABLED` | `true` | V2 を動かすとき。停止の確認（TASK-V2-24）では行ごと消す |
| `AI_V2_DEMO_MODE` | `fixed`・`context`・`html`・`upstream_error`・`timeout`・`internal_error`・`save_fail`・`off` | 固定応答モード。Gemini を使うときは `off` にするか行ごと消す |

- `.env` を変えたら、`npm run dev` を止めて（Ctrl+C）起動し直す。`tsx watch` は `.env` の変更では再起動しない。【要確認：保存しただけで反映されないことを、最初に変えたときに確かめる】
- `.env` は Git に入れない（`.gitignore` 済み。【確認済み】）。Vercel の環境変数には `AI_V2_ENABLED`・`AI_V2_DEMO_MODE` を**設定しない**（REQ-V2-17）。

---

## 1. V1 の疎通確認とブランチ

### TASK-V2-01 作業環境とブランチの確認
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-16 ／ DES-V2-01 |
| 変更ファイル・確認先 | なし（確認だけ）。`package.json`、`.gitignore`、Git |

**操作**
1. Git Bash でリポジトリに移動し、`git branch --show-current` と `git status --short` を実行する。
2. `git log --oneline -1 main` と `git log --oneline -1` を比べる。
3. `node --version`、`npm --version`、`curl --version` を実行する。
4. `npm install` を実行する（`package-lock.json` どおりに入れる）。

**期待する結果**
- ブランチが `feature/ai-app-v2` で、`main` と同じコミット（`cce1f6a`）を指している。
- 未コミットのものは `doc/ai/v2/` だけ。
- Node 22 以上（`@google/genai` 3.1.0 の条件。V1 の設計書 9.1）。

**次へ進む条件**
- 上の3つを満たしている。ブランチが違う場合は `git switch feature/ai-app-v2` で切り替える。ブランチがない場合だけ `git switch -c feature/ai-app-v2 main` で作る。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| 今のブランチ名 | | |
| `main` と HEAD のコミット | | |
| 未コミットのファイル | | |
| Node・npm・curl のバージョン | | |
| `npm install` の結果 | | |

### TASK-V2-02 V1・TOP・TODO の疎通確認（変更前の記録）
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-16 ／ DES-V2-01、DES-V2-20 |
| 変更ファイル・確認先 | なし。ブラウザ、curl、Neon の SQL Editor |

V2 を足した後に「変わっていない」と判定するための、**変更前の記録**を取る。

**操作**
1. `npm run build` を実行する。
2. `npm run dev` で起動する。
3. ブラウザで `/`、`/todo`、`/db-sample`、`/ai` を開く。
4. curl で次を実行し、HTTP ステータスと本文を記録する。

```bash
curl -s -i $B/api/db-check
curl -s -i $B/api/v1/todos
curl -s -i -X POST $B/api/v1/todos -H "$J" -d '{bad json'
curl -s -i $B/api/v1/ai/questions
curl -s -i $B/api/v1/ai/nothing
curl -s -i $B/nothing-at-all
```

5. `/ai` で架空の質問（例：「架空の果物ポルンの色を考えてください」）を1つ送り、回答が表示されることを確かめる。
6. Neon の SQL Editor で `SELECT count(*) FROM ai_qa_logs;` と `SELECT count(*) FROM todo_tasks;` を実行する。

**期待する結果**
- `npm run build` が成功する。
- `/`・`/todo`・`/ai` が表示され、`/ai` の質問に回答が返る。
- TODO の不正な JSON は 400 で、標準エラー形式の本文になる。
- `/api/v1/ai/nothing` は JSON の 404、`/nothing-at-all` は Express 標準の 404（HTML）になる。
- `/db-sample` は、`products` テーブルがあれば一覧、なければ 503。【要確認：`products` テーブルは第2回の演習をした人だけにある。どちらになるかを記録する】

**次へ進む条件**
- `npm run build` が成功し、`/`・`/todo`・`/ai` が動いている。動かない場合は、V2 に進まずに先に原因を調べる。
- 記録の表をすべて埋めた。

**記録**（TASK-V2-23 で同じ確認をして比べる）
| 確認項目 | 実測（ステータス・本文の要点） | 判定 |
|---|---|---|
| `npm run build` | | |
| `GET /` | | |
| `GET /todo`（リダイレクトの有無も） | | |
| `GET /db-sample` | | |
| `GET /api/db-check` | | |
| `GET /api/v1/todos` | | |
| `POST /api/v1/todos`（不正な JSON） | | |
| `GET /ai` と質問の送信 | | |
| `GET /api/v1/ai/questions` | | |
| `GET /api/v1/ai/nothing` | | |
| `GET /nothing-at-all` | | |
| `ai_qa_logs` の件数 | | |
| `todo_tasks` の件数 | | |

### TASK-V2-03 設計文書のコミット
| 項目 | 内容 |
|---|---|
| 対応 | — ／ — |
| 変更ファイル・確認先 | `doc/ai/v2/request.md`、`01_requirements.md`、`02_design.md`、`03_implementation_plan.md` |

**操作**
1. `git add doc/ai/v2` を実行する。
2. `git commit -m "docs: AI質問アプリV2の要望書・要件定義書・設計書・実装手順書を追加"` を実行する。

**期待する結果**
- `git status --short` に何も出ない。

**次へ進む条件**
- 文書がコミットされ、実装の変更と分かれている。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| コミットのハッシュ | | |

---

## 2. V2 のテーブル・会話の作成・一覧・往復の取得 API

### TASK-V2-04 V2 のテーブルの作成
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-12、REQ-V2-22 ／ DES-V2-13、14、15、25 |
| 変更ファイル・確認先 | 新規 `sql/040_create_ai_v2_tables.sql`。Neon の SQL Editor |

**操作**
1. `sql/` に `040` の番号が使われていないことを確かめる（今は `000`・`010`・`020`・`030` だけ。【確認済み】）。
2. DES-V2-15 の SQL を `sql/040_create_ai_v2_tables.sql` に書く。
3. Neon の SQL Editor で `SHOW server_encoding;` を実行する。
4. 040 の SQL を Neon の SQL Editor に貼り付けて実行する。
5. もう一度同じ SQL を実行する。
6. 次で、制約が効くことを確かめる（確かめた後、作った行は消す）。

```sql
-- 51文字の会話名はエラーになる
INSERT INTO ai_v2_conversations (title) VALUES (repeat('あ', 51));
-- 存在しない会話の往復はエラーになる
INSERT INTO ai_v2_turns (conversation_id, question, answer, source, model)
VALUES (999999, 'q', 'a', 'demo', NULL);
```

**期待する結果**
- `server_encoding` が `UTF8`（`char_length` がコードポイントで数えるため）。
- 1回目も2回目もエラーなく終わり、最後の SELECT で2行（`ai_v2_conversations`・`ai_v2_turns`）が返る。
- 51文字は CHECK 制約、存在しない会話は外部キーの制約でエラーになる。
- `ai_qa_logs`・`todo_tasks` の件数が TASK-V2-02 と同じ。

**次へ進む条件**
- 2つのテーブルがあり、制約が効いている。既存のテーブルが変わっていない。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| `server_encoding` | | |
| 1回目の実行と、返った行 | | |
| 2回目の実行 | | |
| 51文字の会話名の INSERT | | |
| 存在しない会話の往復の INSERT | | |
| `ai_qa_logs`・`todo_tasks` の件数 | | |

### TASK-V2-05 V2 の土台（設定・エラー・ログ・型）
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-07、REQ-V2-17、REQ-V2-19、REQ-V2-21 ／ DES-V2-02、12、17、23 |
| 変更ファイル・確認先 | 新規 `src/apps/ai/v2/aiV2Config.ts`、`aiV2Errors.ts`、`aiV2Logger.ts`、`types.ts` |

**操作**
1. `aiV2Config.ts`：DES-V2-17 の表どおりに、`AI_ENABLED`・`AI_V2_ENABLED`・`AI_V2_DEMO_MODE` を起動時に1回だけ読み、V2 が有効かどうかを決める。定数（50・2000・`'16kb'`・20・20・5・`SAVE_WAIT_MS`）を置く。Gemini のキーとモデルID、待機期限は V1 の `aiConfig.ts` から import する。
2. `aiV2Errors.ts`：DES-V2-12 の表のうち「V2」と書いた4種類（`title` の型、会話がない、会話名の文字数、V2 の停止中）を、V1 の `AiError` を使って作る。
3. `aiV2Logger.ts`：DES-V2-23 の項目だけを出す。
4. `types.ts`：DB の行と API の形の型を書く。`ApiResponse`・`AiSource` は V1 の `types.ts` から import する。
5. `npm run build` を実行する。

**期待する結果**
- ビルドが成功する。
- `git diff --stat` で、`src/apps/ai/` の V1 のファイルが変わっていない。

**次へ進む条件**
- ビルドが成功し、V1 のファイルに差分がない。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| `npm run build` | | |
| V1 のファイル（`src/apps/ai/*.ts`）の差分 | | |

### TASK-V2-06 Router の骨組み・停止の判定・`index.ts` へのマウント
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-15、REQ-V2-16、REQ-V2-17 ／ DES-V2-03、06、18、20 |
| 変更ファイル・確認先 | 新規 `src/apps/ai/v2/aiV2Router.ts`、`aiV2ViewRouter.ts`（この時点では空の画面でよい）、`views/ai/v2/index.ejs`（仮）。変更 `index.ts` |

**操作**
1. `aiV2Router.ts` に、DES-V2-18 の順番で、停止の判定 → `Content-Type` の確認 → `express.json({ limit: '16kb' })` → （ルートはまだ書かない）→ 404 → エラーハンドラを書く。
2. `aiV2ViewRouter.ts` に `GET /` を書き、仮の画面を返す。
3. `index.ts` に、V1 の2行の後ろに import 2行と `app.use` 2行を足す（DES-V2-03）。
4. `.env` に `AI_V2_ENABLED=true` を足し、`npm run dev` で起動し直す。
5. 次を実行する。

```bash
curl -s -i $B/ai/v2/
curl -s -i $B/ai/v2
curl -s -i $B/api/ai/v2/nothing
curl -s -i $B/api/ai/v2/conversations
```

6. `.env` から `AI_V2_ENABLED` の行を消して起動し直し、`curl -s -i $B/api/ai/v2/conversations` を実行する。終わったら行を戻して起動し直す。
7. `git diff index.ts` を見る。

**期待する結果**
- `/ai/v2/` と `/ai/v2` がどちらも 200 で仮の画面を返す（リダイレクトしない）。【要確認：DES-V2-03 の要確認。結果を記録する】
- `/api/ai/v2/nothing` と、まだルートのない `/api/ai/v2/conversations` は JSON の 404。
- `AI_V2_ENABLED` を消すと、`/api/ai/v2/conversations` が 503 `AI_UNAVAILABLE`。
- `index.ts` の差分が、import 2行と `app.use` 2行だけ。

**次へ進む条件**
- 上の4つを満たす。`/ai`・`/todo` が今までどおり開ける。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| `GET /ai/v2/` | | |
| `GET /ai/v2` | | |
| `GET /api/ai/v2/nothing` | | |
| 停止中の `GET /api/ai/v2/conversations` | | |
| `index.ts` の差分の行数 | | |
| `/ai`・`/todo` の表示 | | |

### TASK-V2-07 Model（会話と往復の読み書き）
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-12、REQ-V2-13 ／ DES-V2-15、16 |
| 変更ファイル・確認先 | 新規 `src/apps/ai/v2/aiV2Model.ts` |

**操作**
1. DES-V2-15 の Q1〜Q5 を、固定の SQL とパラメーターで書く。行（snake_case）を API の形（camelCase）に変換する。
2. Q6（1往復の保存）は、DES-V2-16 の手順（`pool.connect()` → `BEGIN` → `set_config('statement_timeout', …, true)` → CTE の文 → `COMMIT`、失敗したら `ROLLBACK`、最後に必ず `release`）で書く。
3. `npm run build` を実行する。

**期待する結果**
- ビルドが成功する。SQL の文字列に、値を文字列としてつなげている箇所がない（コードを見て確かめる）。

**次へ進む条件**
- ビルドが成功する。Q1〜Q6 が設計の表と一致していることを、設計書と見比べて確かめた。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| `npm run build` | | |
| Q1〜Q6 と設計の一致（見比べた結果） | | |
| 文字列をつなげた SQL がないこと | | |

### TASK-V2-08 会話の作成 `POST /api/ai/v2/conversations`
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-02、REQ-V2-07、REQ-V2-15 ／ DES-V2-06、08、12 |
| 変更ファイル・確認先 | 新規 `aiV2Controller.ts`、`aiV2Service.ts`。変更 `aiV2Router.ts` |

**操作**
1. Controller に `title` の型と文字数の検証、Service に作成、Router にルートを書く。
2. 起動し直して、次を実行する。

```bash
cd /tmp/v2test
node -e "const fs=require('fs');fs.writeFileSync('t50e.json',JSON.stringify({title:'\u{1F600}'.repeat(50)}));fs.writeFileSync('t51.json',JSON.stringify({title:'\u3042'.repeat(51)}))"
curl -s -i -X POST $B/api/ai/v2/conversations -H "$J" -d '{"title":"架空旅行の計画"}'
curl -s -i -X POST $B/api/ai/v2/conversations -H "$J" -d '{"title":"  架空旅行の計画  "}'
curl -s -i -X POST $B/api/ai/v2/conversations -H "$J" --data-binary @t50e.json
curl -s -i -X POST $B/api/ai/v2/conversations -H "$J" --data-binary @t51.json
curl -s -i -X POST $B/api/ai/v2/conversations -H "$J" -d '{"title":"   "}'
curl -s -i -X POST $B/api/ai/v2/conversations -H "$J" -d '{"title":123}'
curl -s -i -X POST $B/api/ai/v2/conversations -H "$J" -d '{bad json'
curl -s -i -X POST $B/api/ai/v2/conversations -d 'title=x'
```

**期待する結果**
| 送ったもの | 期待 |
|---|---|
| 「架空旅行の計画」 | 201。`title` がそのまま |
| 前後に空白 | 201。`title` は空白を除いたもの |
| 絵文字50個 | 201 |
| 51文字 | 422 `VALIDATION_ERROR` |
| 空白だけ | 422 |
| 数値 | 400 `BAD_REQUEST` |
| 不正な JSON | 400 |
| フォーム形式 | 400（Content-Type） |

- Neon の SQL Editor で `SELECT id, title FROM ai_v2_conversations ORDER BY id;` を実行すると、201 の3件だけが入っている。

**次へ進む条件**
- 表のとおりになる。日本語が文字化けして保存されていない。文字化けした場合は、0.4 の「日本語を curl で送るときの注意」のとおり、UTF-8 のファイルから送り直す（文字化けした会話は、評価の後に実習データとして削除する）。

**記録**
| 送ったもの | 実測（ステータス・code） | 判定 |
|---|---|---|
| 「架空旅行の計画」 | | |
| 前後に空白 | | |
| 絵文字50個 | | |
| 51文字 | | |
| 空白だけ | | |
| 数値 | | |
| 不正な JSON | | |
| フォーム形式 | | |
| DB の行数 | | |

### TASK-V2-09 会話の一覧 `GET /api/ai/v2/conversations`
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-04、REQ-V2-15 ／ DES-V2-07、15 |
| 変更ファイル・確認先 | `aiV2Controller.ts`、`aiV2Service.ts`、`aiV2Router.ts` |

**操作**
1. ルートを書き、起動し直して `curl -s -i $B/api/ai/v2/conversations` を実行する。
2. 会話を合計22件以上になるまで作る（例：`for i in $(seq 1 20); do curl -s -o /dev/null -X POST $B/api/ai/v2/conversations -H "$J" -d "{\"title\":\"架空テスト$i\"}"; done`）。
3. もう一度一覧を取得する。

**期待する結果**
- 200 で、`conversations` が最終更新日時の新しい順に並ぶ。
- 22件以上あっても20件だけが返り、最後に作った会話が先頭にある。

**次へ進む条件**
- 件数と並び順が期待どおり。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| 返った件数（DB の件数） | | |
| 先頭の会話の id・title | | |

### TASK-V2-10 往復の取得 `GET /api/ai/v2/conversations/:id/turns`
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-05、REQ-V2-06、REQ-V2-10、REQ-V2-15 ／ DES-V2-06、09、15 |
| 変更ファイル・確認先 | `aiV2Controller.ts`、`aiV2Service.ts`、`aiV2Router.ts` |

**操作**
1. 会話IDの形式の確認（DES-V2-06）と、ルートを書く。
2. 起動し直して、TASK-V2-08 で作った会話の id（例：1）で次を実行する。

```bash
curl -s -i $B/api/ai/v2/conversations/1/turns
curl -s -i $B/api/ai/v2/conversations/999999/turns
curl -s -i $B/api/ai/v2/conversations/abc/turns
curl -s -i $B/api/ai/v2/conversations/0/turns
curl -s -i $B/api/ai/v2/conversations/2147483648/turns
```

**期待する結果**
- 存在する会話：200、`turns: []`、`hasOlder: false`、`conversation` に会話名がある。
- 999999・`abc`・`0`・`2147483648`：404 `NOT_FOUND`「指定された会話が見つかりません」。

**次へ進む条件**
- 表のとおりになる。21往復以上の確認は TASK-V2-17 の後（TASK-V2-20）で行う。

**記録**
| 送ったもの | 実測 | 判定 |
|---|---|---|
| 存在する会話 | | |
| 999999 | | |
| `abc` | | |
| `0` | | |
| `2147483648` | | |

---

## 3. 文脈付きの送信と保存

### TASK-V2-11 質問の送信：入力の確認と会話の存在確認
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-07、REQ-V2-10、REQ-V2-14 ／ DES-V2-06、10（手順1〜4）、12 |
| 変更ファイル・確認先 | `aiV2Controller.ts`、`aiV2Service.ts`、`aiV2Router.ts` |

**操作**
1. `POST /conversations/:id/turns` のルートと、DES-V2-10 の手順3（会話IDの形式 → `question` の型 → 文字数）と手順4（存在確認）を書く。手順5以降はまだ書かず、存在確認の後は仮に 500 を返してよい。
2. 起動し直して、次を実行する。

```bash
cd /tmp/v2test
node -e "const fs=require('fs');fs.writeFileSync('q2001.json',JSON.stringify({question:'\u3042'.repeat(2001)}))"
curl -s -i -X POST $B/api/ai/v2/conversations/1/turns -H "$J" -d '{"question":"   "}'
curl -s -i -X POST $B/api/ai/v2/conversations/1/turns -H "$J" --data-binary @q2001.json
curl -s -i -X POST $B/api/ai/v2/conversations/1/turns -H "$J" -d '{"question":1}'
curl -s -i -X POST $B/api/ai/v2/conversations/999999/turns -H "$J" -d '{"question":"架空の質問"}'
curl -s -i -X POST $B/api/ai/v2/conversations/abc/turns -H "$J" -d '{"question":"架空の質問"}'
```

3. サーバーのログを見る。

**期待する結果**
- 空白だけ・2,001文字は 422、数値は 400、999999 と `abc` は 404。
- どれもログに `geminiCalled: false` が出て（または Gemini を呼んだ記録がなく）、`ai_v2_turns` の件数が増えない。

**次へ進む条件**
- 上のとおりになる。

**記録**
| 送ったもの | 実測 | 判定 |
|---|---|---|
| 空白だけ | | |
| 2,001文字 | | |
| 数値 | | |
| 999999 | | |
| `abc` | | |
| ログに Gemini の呼び出しがないこと | | |
| `ai_v2_turns` の件数 | | |

### TASK-V2-12 固定応答モードでの回答・文脈の組み立て・1往復の保存
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-03、REQ-V2-12、REQ-V2-13、REQ-V2-21 ／ DES-V2-10（手順5〜9）、11、16、21 |
| 変更ファイル・確認先 | 新規 `clients/demoV2Client.ts`。変更 `aiV2Service.ts` |

**操作**
1. 手順5（最新5往復の取得）、手順6（`user`・`model` の組み立て）、手順7（固定応答モード）、手順8（Q6 の保存）、手順9（201）を書く。`demoV2Client.ts` に `fixed`・`html`・`context` と異常系のモードを書く。
2. `.env` に `AI_V2_DEMO_MODE=context` を足して起動し直す。
3. 新しい会話を作り、その id（例：30）に1問ずつ8問送る。

```bash
for i in $(seq 1 8); do curl -s -X POST $B/api/ai/v2/conversations/30/turns -H "$J" -d "{\"question\":\"架空の質問$i\"}"; echo; done
```

4. Neon の SQL Editor で `SELECT id, question, source, model FROM ai_v2_turns WHERE conversation_id = 30 ORDER BY id;` と、その会話の `updated_at` を見る。

**期待する結果**
- すべて 201。1問目の回答は「文脈の往復数：0」、3問目は「2」、6問目以降は「5」。
- 8問目の回答は、最も古い文脈が「架空の質問3」、最も新しい文脈が「架空の質問7」。
- DB に8行あり、どの行も質問と回答の両方が入り、`source = 'demo'`、`model` は NULL。
- 会話の `updated_at` が、8問目の往復の `created_at` と同じ。
- ログの `contextTurns` が 0・1・2・3・4・5・5・5。

**次へ進む条件**
- 上のとおりになる。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| 8問のステータス | | |
| 1・3・6・8問目の「文脈の往復数」 | | |
| 8問目の最も古い・最も新しい文脈 | | |
| DB の行数と `source`・`model` | | |
| 会話の `updated_at` | | |
| ログの `contextTurns` | | |

### TASK-V2-13 Gemini での文脈付きの回答
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-03、REQ-V2-13、REQ-V2-19 ／ DES-V2-11、22、24 |
| 変更ファイル・確認先 | 新規 `clients/geminiV2Client.ts`。変更 `aiV2Service.ts` |

**操作**
1. `geminiV2Client.ts` に、`contents`（`user`・`model` の配列）を受け取って `generateContent` を呼ぶ処理を書く。待機期限・再試行なし・エラーの変換・キーの渡し方は V1 の `geminiClient.ts` と同じにする（DES-V2-24）。
2. `.env` の `AI_V2_DEMO_MODE` を `off` にして起動し直す。
3. 新しい会話を作り、「架空の国ルミナの首都はセレスです。覚えてください。」を送る。続けて同じ会話で「ルミナの首都はどこですか？」を送る。
4. 回答までの時間を、ログの `durationMs` で記録する。

**期待する結果**
- どちらも 201。2問目の回答に「セレス」が含まれる。
- ログに `geminiCalled: true`、2問目は `contextTurns: 1`。ログに質問・回答の本文が出ていない。
- DB の行は `source = 'gemini'` で、`model` にモデルIDが入っている。

**次へ進む条件**
- 上のとおりになる。応答時間が待機期限（V1 の値 25 秒）に近い場合は、要件定義書 U-08 で待機期限を見直す。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| 2問目の回答に「セレス」が含まれるか | | |
| ログの `geminiCalled`・`contextTurns` | | |
| 応答時間（1問目・2問目） | | |
| DB の `source`・`model` | | |

### TASK-V2-14 失敗時の動作（サーバー側）
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-09、REQ-V2-10、REQ-V2-21 ／ DES-V2-12、16、19、21、24 |
| 変更ファイル・確認先 | `aiV2Service.ts`、`clients/demoV2Client.ts`。Neon の SQL Editor |

**操作**
1. `AI_V2_DEMO_MODE` を `upstream_error`・`timeout`・`internal_error`・`save_fail` に順に変えて起動し直し、そのたびに会話30（TASK-V2-12）に1問送る。送る前と後に `SELECT count(*) FROM ai_v2_turns WHERE conversation_id = 30;` と会話の `updated_at` を記録する。
2. **DB 側での保存の取り消し**を確かめる。`AI_V2_DEMO_MODE=fixed` で起動し直し、Neon の SQL Editor で次の4行を**全部選んでまとめて**実行する。実行している15秒の間に、Git Bash から会話30に1問送る。

```sql
BEGIN;
LOCK TABLE ai_v2_turns IN EXCLUSIVE MODE;  -- 読み込みは止めず、往復の保存だけを止める
SELECT pg_sleep(15);
COMMIT;
```

3. **接続できない DB** を確かめる。`.env` は書き換えず、Git Bash で次のように起動する。起動時に環境変数を渡すと、`.env` の `DATABASE_URL` より優先される（`dotenv` は、すでにある環境変数を上書きしない）。確認が終わったら Ctrl+C で止め、いつもの `npm run dev` で起動し直す。

```bash
AI_V2_DEMO_MODE=fixed DATABASE_URL=postgresql://nobody:nothing@127.0.0.1:1/none npx tsx ./index.ts
```

その状態で、4つの API（一覧・作成・往復の取得・送信）を1回ずつ呼ぶ。`/` も開き、TOP が動くことを確かめる。【確認済み：`db.ts` は起動時に接続しないので、この設定でも起動できる】

**期待する結果**
| 失敗 | 期待 |
|---|---|
| `upstream_error` | 502 `AI_UPSTREAM_ERROR` |
| `timeout` | 約25秒待って 504 `AI_TIMEOUT` |
| `internal_error` | 500 `INTERNAL_ERROR` |
| `save_fail` | 503 `DB_UNAVAILABLE`。回答は返らない |
| 保存中のロック | 約5〜6秒で 503 `DB_UNAVAILABLE`。ログの `dbErrorCode` が `57014` |
| 接続できない DB | 4つの API とも 503 `DB_UNAVAILABLE`。Gemini は呼ばれない（`geminiCalled: false`）。`/` は 200 |

- どの場合も、会話30の往復の件数と `updated_at` が送る前と同じ。
- 保存中のロックの場合は、15秒たってロックが外れた後も件数が増えない（DB 側で取り消されている）。

**次へ進む条件**
- 表のとおりになり、どの失敗でも往復が保存されていない。
- 保存中のロックの確認は、Neon の SQL Editor が複数の文を1つの接続で続けて実行することが前提。【確認済み：4行をまとめて実行すると、15秒間ロックが保たれた（2026-12-16）。1行ずつ実行するとロックがすぐ外れ、201 になってしまうので注意】

**記録**
| 失敗 | 実測（ステータス・code） | 件数・`updated_at` の変化 | 判定 |
|---|---|---|---|
| `upstream_error` | | | |
| `timeout` | | | |
| `internal_error` | | | |
| `save_fail` | | | |
| 保存中のロック（`dbErrorCode` も） | | | |
| 接続できない DB | | | |

---

## 4. 画面

### TASK-V2-15 画面の骨組みと初期取得
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-01、REQ-V2-04、REQ-V2-10、REQ-V2-11、REQ-V2-20 ／ DES-V2-04、05、12 |
| 変更ファイル・確認先 | `views/ai/v2/index.ejs`、新規 `public/js/ai/v2/aiV2Api.js`、`aiV2ViewRouter.ts` |

**操作**
1. DES-V2-04 の要素を EJS に置く。上限（50・2000）だけを EJS に渡す。
2. `aiV2Api.js` に、API を呼ぶ部分（失敗のときに `status`・`code`・`message` を持つ）と、初期取得（一覧の取得）の表示を書く。文字はすべて `textContent` で表示する。
3. ブラウザで `/ai/v2/` を開く。会話の一覧が表示されることを確かめる。
4. `AI_V2_ENABLED` を消して起動し直し、`/ai/v2/` を開く。終わったら戻す。
5. `DATABASE_URL` を接続できない宛先にして起動し直し、`/ai/v2/` を開く。終わったら戻す。

**期待する結果**
- 通常：一覧が最終更新日時の新しい順に最大20件表示され、「会話を選ぶか、新しい会話を作ってください」が出る。
- 停止中：「現在、AI会話機能（V2）は停止しています」が出て、入力欄とボタンが無効、一覧は出ない。
- DB に接続できない：一覧の位置に「会話の一覧を取得できませんでした」。会話名と「新しい会話」は使える。
- 開発者ツールの Console にエラーがない。

**次へ進む条件**
- 3つの状態が期待どおりに表示される。

**記録**
| 状態 | 実測（画面の表示） | 判定 |
|---|---|---|
| 通常 | | |
| 停止中 | | |
| DB に接続できない | | |
| Console のエラー | | |

### TASK-V2-16 会話の作成・切り替え・往復の表示
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-02、REQ-V2-04、REQ-V2-05、REQ-V2-06 ／ DES-V2-04、05 |
| 変更ファイル・確認先 | `public/js/ai/v2/aiV2Api.js` |

**操作**
1. 会話名の入力と「新しい会話」、一覧の選択、往復の表示を書く。
2. 画面で会話名「架空旅行の計画」を作る。空白だけ、51文字、絵文字50個も試す。
3. 一覧で TASK-V2-12 の会話30を選び、別の会話を選び、また会話30を選ぶ。

**期待する結果**
- 作成：一覧の先頭に追加されて選ばれ、「まだ質問はありません」が出て、会話名の入力欄が空になる。
- 空白だけ・51文字：送信されず（Network にリクエストがない）、エラーの文言が出て、入力が残る。絵文字50個は作れる。
- 切り替え：選んだ会話の往復だけが古い順に表示され、選んだ会話に印が付く。

**次へ進む条件**
- 上のとおりになる。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| 会話の作成 | | |
| 空白だけ・51文字 | | |
| 絵文字50個 | | |
| 切り替えと往復の表示 | | |

### TASK-V2-17 質問の送信・送信中・失敗の表示
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-03、REQ-V2-06、REQ-V2-07、REQ-V2-08、REQ-V2-09 ／ DES-V2-04、05、19 |
| 変更ファイル・確認先 | `public/js/ai/v2/aiV2Api.js` |

**操作**
1. 質問の送信、文字数の表示、送信中の表示と無効化、成功・失敗の表示を書く。
2. `AI_V2_DEMO_MODE=timeout` で起動し直し、質問を送って、待っている間に送信ボタンを何度も押し、会話の切り替えも試す。
3. `AI_V2_DEMO_MODE=fixed` で起動し直し、質問を送る。
4. 画面から絵文字2,000文字の質問を送る（Node で作った文字列を貼り付ける）。開発者ツールの Network で、リクエストの大きさを見る。

**期待する結果**
- 送信中：送信ボタン・「新しい会話」・一覧の切り替えが無効で、「回答を生成中…」が出る。Network のリクエストは1回だけ。504 の後はすべて使える状態に戻り、質問が入力欄に残る。
- 成功：往復が末尾に追加され、入力欄が空になり、その会話が一覧の先頭に移る。
- 絵文字2,000文字：201。リクエストの大きさが 16 KiB（16,384 バイト）以内。

**次へ進む条件**
- 上のとおりになる。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| 送信中の表示と無効化 | | |
| 連打したときのリクエストの回数 | | |
| 504 の後の状態（入力が残るか） | | |
| 成功の後の状態 | | |
| 絵文字2,000文字（ステータス・バイト数） | | |

---

## 5. テストと提出

この章は、REQ-V2-01〜22 の受入条件を確かめる。確認はすべてローカルで行い、入力にはすべて架空の内容を使う（REQ-V2-18）。TASK-V2-24 の後半だけ、公開環境を確かめる。

### TASK-V2-18 同じ会話での追加質問
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-03、REQ-V2-13 ／ DES-V2-10、11、21 |
| 変更ファイル・確認先 | なし。画面、ログ、DB |

**操作**
1. `AI_V2_DEMO_MODE` を消して（Gemini を使う）起動し直す。画面で新しい会話を作り、「架空の国ルミナの首都はセレスです。覚えてください。」→「ルミナの首都はどこですか？」の順に送る。
2. `AI_V2_DEMO_MODE=context` で起動し直す。画面で新しい会話を作り、7問送ってから8問目を送る。

**期待する結果**
- 1：2問目の回答に「セレス」が含まれる。
- 2：8問目の回答が「文脈の往復数：5」で、最も古い文脈が3問目、最も新しい文脈が7問目。

**次へ進む条件**
- どちらも期待どおり。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| Gemini：2問目の回答 | | |
| context：8問目の回答 | | |

### TASK-V2-19 別の会話への文脈の混入防止
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-04、REQ-V2-14 ／ DES-V2-05、11、22 |
| 変更ファイル・確認先 | なし。画面、curl、DB |

**操作**
1. Gemini を使う設定で、会話Aで「架空の国ルミナの首都はセレスです。」、会話Bで「架空の国ノルドの首都はヴァルです。」を送る。会話Aで「ノルドの首都はどこですか？」と送る。
2. `AI_V2_DEMO_MODE=context` で、新しい会話Cに3問、新しい会話Dに1問送り、Dでもう1問送る。
3. curl で、会話Dに余計な項目を加えて送る（`history` に会話Cの内容を入れ、`conversationId` に会話Cの id を入れる）。

```bash
curl -s -i -X POST $B/api/ai/v2/conversations/<Dのid>/turns -H "$J" \
  -d '{"question":"架空の追加質問","history":[{"question":"Cの質問","answer":"Cの回答"}],"conversationId":<Cのid>}'
```

**期待する結果**
- 1：回答に「ヴァル」が含まれない。
- 2：Dの2問目の回答が「文脈の往復数：1」。
- 3：201 で「文脈の往復数：2」。保存先は D（DB で `conversation_id` を確かめる）。C の往復の件数は変わらない。

**次へ進む条件**
- 3つとも期待どおり。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| Gemini：会話Aの回答に「ヴァル」がないこと | | |
| context：会話Dの往復数 | | |
| 余計な項目を加えた送信（往復数・保存先・C の件数） | | |

### TASK-V2-20 再読み込み後の再開と、最新20往復の表示
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-05、REQ-V2-06 ／ DES-V2-05、09、15 |
| 変更ファイル・確認先 | なし。画面、DB |

**操作**
1. `AI_V2_DEMO_MODE=context` で、新しい会話に2問送る。ブラウザで再読み込み（F5）し、一覧からその会話を選び、3問目を送る。
2. ブラウザを閉じて開き直し、同じ確認をする。`npm run dev` を止めて起動し直し、同じ確認をする。
3. `AI_V2_DEMO_MODE=fixed` で、新しい会話に22問送る（curl の繰り返しでよい）。画面を再読み込みしてその会話を選ぶ。
4. 別の会話で、ちょうど20問送ってから選ぶ。

**期待する結果**
- 1・2：再読み込み・ブラウザの再起動・サーバーの再起動のどれでも、会話が一覧にあり、選ぶと往復が表示され、次の質問が「文脈の往復数：2」（以降は保存済みの往復の数）になる。
- 3：3〜22往復目の20往復が古い順に表示され、「古いやり取りは表示していません」が出る。DB にはその会話の往復が22行ある。
- 4：20往復すべてが表示され、上の文言は出ない。

**次へ進む条件**
- すべて期待どおり。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| 再読み込みの後 | | |
| ブラウザの再起動の後 | | |
| サーバーの再起動の後 | | |
| 22往復の会話の表示（最初の往復は何番目か） | | |
| 22往復の会話の DB の行数 | | |
| 20往復の会話の表示 | | |

### TASK-V2-21 不正な ID・存在しない ID・入力の境界
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-07、REQ-V2-10、REQ-V2-15 ／ DES-V2-06、12、18 |
| 変更ファイル・確認先 | なし。curl、画面 |

**操作**
1. TASK-V2-08・10・11 の curl をもう一度実行し、結果が同じことを確かめる。
2. 次の本文を作って送る。

```bash
cd /tmp/v2test
node -e "const fs=require('fs');fs.writeFileSync('q2000.json',JSON.stringify({question:'\u3042'.repeat(2000)}));fs.writeFileSync('big.json',JSON.stringify({question:'a'.repeat(17000)}));fs.writeFileSync('esc.json','{\"question\":\"'+'\\\\ud83d\\\\ude00'.repeat(2000)+'\"}')"
ls -l q2000.json big.json esc.json
curl -s -i -X POST $B/api/ai/v2/conversations/<id>/turns -H "$J" --data-binary @q2000.json
curl -s -i -X POST $B/api/ai/v2/conversations/<id>/turns -H "$J" --data-binary @big.json
curl -s -i -X POST $B/api/ai/v2/conversations/<id>/turns -H "$J" --data-binary @esc.json
```

3. 画面で、一覧の会話を選んだ後に、Neon の SQL Editor でその会話が消えたのと同じ状況は作れない（削除の機能がない）ため、存在しない会話の画面での表示は、開発者ツールの Console から `fetch('/api/ai/v2/conversations/999999/turns')` の結果で代わりに確かめる。【要確認：画面で 404 を表示させる方法がほかにあれば、それで確かめる】

**期待する結果**
- 2,000文字：201。17,000バイトの本文：400 `BAD_REQUEST`（文字数の 422 より先）。`\uXXXX` 形式の本文（約24,000バイト）：400。
- `ls -l` で、`big.json`・`esc.json` が 16,384 バイトより大きく、`q2000.json` が小さい。

**次へ進む条件**
- すべて期待どおり。

**記録**
| 確認項目 | 実測（バイト数・ステータス） | 判定 |
|---|---|---|
| 2,000文字 | | |
| 17,000バイトの本文 | | |
| `\uXXXX` 形式の本文 | | |
| TASK-V2-08・10・11 の再確認 | | |
| 存在しない会話の 404 | | |

### TASK-V2-22 AI の失敗・DB の保存の失敗（画面）
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-09、REQ-V2-10 ／ DES-V2-05、16、19 |
| 変更ファイル・確認先 | なし。画面、DB |

**操作**
1. TASK-V2-14 の6つの失敗を、今度は**画面から**起こす。それぞれ、送る前と後に、画面の往復の数・一覧の並び・DB の件数を記録する。
2. 失敗した後に、`AI_V2_DEMO_MODE=context` に変えて起動し直し、同じ会話で送る。
3. サーバーを止めた状態で画面から送る。

**期待する結果**
- 各失敗で、エラーの文言（`message`）が出て、回答は表示されない。質問が入力欄に残り、送信ボタンが使える。押し直すまでリクエストは送られない（Network で確認）。
- 往復の数・一覧の並び・DB の件数が変わらない。
- 2：失敗した質問は、文脈の往復数に数えられていない。
- 3：「通信に失敗しました。時間をおいてもう一度送信してください。」が出る。

**次へ進む条件**
- すべて期待どおり。

**記録**
| 失敗 | 画面の表示 | 入力が残るか | 件数・並びの変化 | 判定 |
|---|---|---|---|---|
| `upstream_error` | | | | |
| `timeout` | | | | |
| `internal_error` | | | | |
| `save_fail` | | | | |
| 保存中のロック | | | | |
| 接続できない DB | | | | |
| 失敗の後の文脈の往復数 | | | | |
| サーバー停止中の送信 | | | | |

### TASK-V2-23 V1・TOP・TODO への影響
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-16 ／ DES-V2-01、02、03、18、20 |
| 変更ファイル・確認先 | なし。TASK-V2-02 の記録、Git |

**操作**
1. `AI_V2_ENABLED=true`、`AI_V2_DEMO_MODE=context` で起動し、TASK-V2-02 と同じ確認をすべて行い、記録を比べる。
2. `/ai` で架空の質問を送り、回答が表示され、`ai_qa_logs` に1行増え、履歴に表示されることを確かめる。
3. V2 で質問を送った前後で `ai_qa_logs` の件数を比べる。V1 で送った前後で V2 の一覧を比べる。
4. `AI_V2_ENABLED` を消して起動し直し、1 をもう一度行う。
5. `git diff main --stat` と `git diff main -- index.ts package.json src/apps/ai/*.ts src/apps/todo` を見る。

**期待する結果**
- TASK-V2-02 の記録とすべて同じ（`ai_qa_logs` は、2 で増やした1件の分だけ違う）。
- `AI_V2_DEMO_MODE=context` でも、V1 の `/ai` は止まらない。
- V2 で送っても `ai_qa_logs` は増えない。V1 で送っても V2 の一覧は変わらない。
- `index.ts` の差分は import 2行と `app.use` 2行だけ。`package.json`、V1 の `src/apps/ai/*.ts`、`src/apps/todo` に差分がない。

**次へ進む条件**
- すべて期待どおり。

**記録**
| 確認項目 | 実測 | TASK-V2-02 と同じか | 判定 |
|---|---|---|---|
| `npm run build` | | | |
| `GET /` | | | |
| `GET /todo` | | | |
| `GET /db-sample` | | | |
| `GET /api/db-check` | | | |
| `GET /api/v1/todos` | | | |
| `POST /api/v1/todos`（不正な JSON） | | | |
| `/ai` の質問と保存 | | | |
| `GET /api/v1/ai/questions` | | | |
| `GET /api/v1/ai/nothing` | | | |
| `GET /nothing-at-all` | | | |
| V2 の送信で `ai_qa_logs` が増えないこと | | | |
| V2 停止中の V1・TOP・TODO | | | |
| `git diff main` の範囲 | | | |

### TASK-V2-24 V2 API の停止時の動作
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-11、REQ-V2-17 ／ DES-V2-17、18、20 |
| 変更ファイル・確認先 | なし。curl、画面、ログ、Vercel の設定画面 |

**操作（ローカル）**
1. `.env` から `AI_V2_ENABLED` の行を消して起動し直し、次を実行する。

```bash
curl -s -i $B/api/ai/v2/conversations
curl -s -i -X POST $B/api/ai/v2/conversations -H "$J" -d '{"title":"架空"}'
curl -s -i $B/api/ai/v2/conversations/1/turns
curl -s -i -X POST $B/api/ai/v2/conversations/1/turns -H "$J" -d '{"question":"架空"}'
```

2. `/ai/v2/` を開く。ログで `dbRead`・`geminiCalled` を見る。
3. `AI_V2_ENABLED=false`、`AI_V2_ENABLED=TRUE` でも 1 を行う。`AI_ENABLED=false`（`AI_V2_ENABLED=true`）でも 1 を行う。
4. `AI_V2_ENABLED=true` に戻して起動し直し、V2 が使えることを確かめる。

**操作（公開環境）**
5. Vercel のプロジェクトの Environment Variables を開き、Production と Preview のどちらにも `AI_V2_ENABLED`・`AI_V2_DEMO_MODE` がないことを確かめる。
6. ブランチを push すると Preview がデプロイされる。Preview の URL で、1 の4つの API と `/ai/v2/`、`/`、`/todo` を確かめる。【要確認：push で Preview が自動でデプロイされることは README と V1 の作業報告に書かれているが、V2 のブランチではまだ確かめていない】
7. Production は、`main` にマージされた後に同じ確認をする（TASK-V2-26）。

**期待する結果**
- ローカル：4つの API がすべて 503 `AI_UNAVAILABLE`「現在、AI会話機能（V2）は停止しています」。ログは `dbRead: false`、`geminiCalled: false`。`/ai/v2/` は停止中の表示。
- `false`・`TRUE`・`AI_ENABLED=false` のどれでも停止する。
- 公開環境：Preview で4つの API が 503、`/ai/v2/` が停止中の表示、`/` と `/todo` は動く。

**次へ進む条件**
- ローカルと Preview の確認が期待どおり。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| ローカル：4つの API | | |
| ローカル：ログの `dbRead`・`geminiCalled` | | |
| ローカル：`/ai/v2/` の表示 | | |
| `AI_V2_ENABLED=false`・`TRUE`、`AI_ENABLED=false` | | |
| 戻した後に V2 が使えること | | |
| Vercel の環境変数（Production・Preview） | | |
| Preview：4つの API・`/ai/v2/`・`/`・`/todo` | | |

### TASK-V2-25 秘密情報・ログ・表示の安全性の点検
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-19、REQ-V2-20 ／ DES-V2-22、23 |
| 変更ファイル・確認先 | なし。Git、画面、ログ |

**操作**
1. `git grep -n "AIza"` と、`.env` の `GEMINI_API_KEY` の値の先頭10文字で `git grep` を実行する（値そのものは記録に書かない）。
2. 画面の HTML・`aiV2Api.js`・API のレスポンス・サーバーのログで、キーと接続文字列が見えないことを確かめる。
3. ログに、会話名・質問・回答の本文が出ていないことを確かめる。
4. `AI_V2_DEMO_MODE=html` で質問を送り、再読み込みして表示し直す。会話名 `<b>架空</b>` の会話を作る。
5. `aiV2Api.js` で `innerHTML` を使っていないことを確かめる（`git grep -n innerHTML public/js/ai/v2`）。

**期待する結果**
- キーの値がどこにも見つからない。
- ログに本文がない。
- `<script>` と `<b>` が、回答・一覧の会話名とも文字のまま表示され、実行も装飾もされない。
- `innerHTML` が見つからない。

**次へ進む条件**
- すべて期待どおり。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| リポジトリのキーの検索 | | |
| 画面・レスポンス・ログのキー | | |
| ログの本文 | | |
| `html` モードの回答（再読み込みの後も） | | |
| `<b>架空</b>` の会話名 | | |
| `innerHTML` の検索 | | |

### TASK-V2-26 ビルド・記録・提出
| 項目 | 内容 |
|---|---|
| 対応 | REQ-V2-16、REQ-V2-18、REQ-V2-22 ／ DES-V2-25 |
| 変更ファイル・確認先 | 新規 `doc/ai/v2/04_test_results.md`。Git、GitHub |

**操作**
1. `npm run build` を実行する。
2. TASK-V2-01〜25 の記録を `04_test_results.md` にまとめる。各確認をした環境（ローカル・Preview）、日付、NG があった場合の直した内容を書く。
3. V2 のテーブルに、実在の個人情報を含む会話がないことを、Neon の SQL Editor で会話名と質問を見て確かめる。
4. 実装を意味のある単位でコミットし、`feature/ai-app-v2` を push する。
5. GitHub で `main` への Pull Request を作る。説明には、変更の概要と `04_test_results.md` へのリンクを書く。
6. `main` にマージされた後、Production の URL で TASK-V2-24 の公開環境の確認をする。【要確認：提出のためにマージまで行うか、Pull Request の作成までにするかは、授業の提出ルールで確かめる】
7. 評価が終わった後の実習データの削除は、要件定義書 U-13 が決まってから行う（`ai_v2_turns` を先に、`ai_v2_conversations` を後に削除する）。

**期待する結果**
- ビルドが成功する。
- `04_test_results.md` に、すべての TASK の記録がある。
- Pull Request が作られ、差分に `.env` や `/tmp/v2test` のファイルが含まれていない。

**次へ進む条件（提出の条件）**
- すべての記録の判定が OK。NG が残っている場合は、理由と今後の対応を `04_test_results.md` に書く。

**記録**
| 確認項目 | 実測 | 判定 |
|---|---|---|
| `npm run build` | | |
| `04_test_results.md` の作成 | | |
| 実習データに個人情報がないこと | | |
| Pull Request の URL | | |
| Production の確認（マージした場合） | | |

---

## 6. 作業と要件・設計の対応

| TASK | 内容 | REQ | DES |
|---|---|---|---|
| 01 | 作業環境とブランチ | 16 | 01 |
| 02 | V1・TOP・TODO の疎通（変更前の記録） | 16 | 01, 20 |
| 03 | 設計文書のコミット | — | — |
| 04 | V2 のテーブル | 12, 22 | 13, 14, 15, 25 |
| 05 | 設定・エラー・ログ・型 | 07, 17, 19, 21 | 02, 12, 17, 23 |
| 06 | Router・停止・マウント | 15, 16, 17 | 03, 06, 18, 20 |
| 07 | Model | 12, 13 | 15, 16 |
| 08 | 会話の作成 | 02, 07, 15 | 06, 08, 12 |
| 09 | 会話の一覧 | 04, 15 | 07, 15 |
| 10 | 往復の取得 | 05, 06, 10, 15 | 06, 09, 15 |
| 11 | 送信の入力確認・存在確認 | 07, 10, 14 | 06, 10, 12 |
| 12 | 固定応答・文脈・保存 | 03, 12, 13, 21 | 10, 11, 16, 21 |
| 13 | Gemini | 03, 13, 19 | 11, 22, 24 |
| 14 | 失敗時（サーバー） | 09, 10, 21 | 12, 16, 19, 21, 24 |
| 15 | 画面の骨組みと初期取得 | 01, 04, 10, 11, 20 | 04, 05, 12 |
| 16 | 会話の作成・切り替え | 02, 04, 05, 06 | 04, 05 |
| 17 | 送信・送信中・失敗の表示 | 03, 06, 07, 08, 09 | 04, 05, 19 |
| 18 | テスト：同じ会話での追加質問 | 03, 13 | 10, 11, 21 |
| 19 | テスト：混入防止 | 04, 14 | 05, 11, 22 |
| 20 | テスト：再読み込み後の再開・20往復 | 05, 06 | 05, 09, 15 |
| 21 | テスト：不正・存在しない ID、境界 | 07, 10, 15 | 06, 12, 18 |
| 22 | テスト：AI の失敗・保存の失敗 | 09, 10 | 05, 16, 19 |
| 23 | テスト：V1・TOP・TODO への影響 | 16 | 01, 02, 03, 18, 20 |
| 24 | テスト：V2 API の停止 | 11, 17 | 17, 18, 20 |
| 25 | 点検：秘密情報・ログ・XSS | 19, 20 | 22, 23 |
| 26 | ビルド・記録・提出 | 16, 18, 22 | 25 |

- REQ-V2-01〜22 のすべてが、少なくとも1つの TASK に対応している。

---

## 7. 要確認の一覧

| 項目 | 確かめる TASK | 状態（2026-12-16） |
|---|---|---|
| `.env` を変えたときに `npm run dev` を起動し直す必要があること | TASK-V2-06 | 未確認。起動し直せば反映されることは確認済み |
| `products` テーブルの有無（`/db-sample` の結果） | TASK-V2-02 | **解決**：テーブルがあり、200 |
| `/ai/v2` と `/ai/v2/` が同じ画面になり、リダイレクトしないこと | TASK-V2-06 | **解決**：どちらも 200、リダイレクトなし |
| Git Bash の curl の `-d` で日本語が文字化けしないこと | TASK-V2-08 | **文字化けした**（Claude の実行環境）。0.4 のとおり、日本語は UTF-8 のファイルから送る |
| `DATABASE_URL` を接続できない宛先にしても起動できること | TASK-V2-14 | **解決**：起動でき、V2 の API は 503 |
| Neon の SQL Editor でロックを15秒保てること（保存の取り消しの確認） | TASK-V2-14 | **解決**：4行をまとめて実行すれば保てる |
| Neon の接続プーラーを使っていても `set_config(..., true)` が効くこと | TASK-V2-14 | **解決**：効く（`57014` で取り消された） |
| 画面で存在しない会話の 404 を表示させる方法 | TASK-V2-21 | 未確認 |
| V2 のブランチの push で Preview が自動でデプロイされること | TASK-V2-24 | 未確認（まだ push していない） |
| 提出でマージまで行うか | TASK-V2-26 | 未確認（授業の提出ルールで確かめる） |

---

## 改訂履歴

| 版 | 日付 | 内容 |
|---|---|---|
| v0.1 | 2026-12-12 | 初版（案）。要件定義書 v0.5・設計書 v0.2 をもとに作成 |
| v0.2 | 2026-12-16 | 実装と確認の結果を反映。日本語を curl で送るときの注意（0.4）を追加。Node のコードの日本語・絵文字をエスケープに変更。TASK-V2-14 のロックの対象を `ai_v2_turns` に、接続できない DB の確認を `.env` を書き換えない方法に変更。7章に状態の列を追加 |
