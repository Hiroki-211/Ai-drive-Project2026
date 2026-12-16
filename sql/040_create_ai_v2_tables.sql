-- AI質問アプリ V2 用のテーブル（doc/ai/v2/02_design.md DES-V2-13〜15）
-- 会話（ai_v2_conversations）と、会話の中の1往復（ai_v2_turns）を保存する。
-- 新しいテーブルを作るだけで、既存のテーブル（ai_qa_logs・todo_tasks・products）には触れない。
-- 2回実行してもエラーにならない（IF NOT EXISTS）。

-- 会話
CREATE TABLE IF NOT EXISTS ai_v2_conversations (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ai_v2_conversations_title_not_blank CHECK (char_length(btrim(title)) >= 1),
  CONSTRAINT ai_v2_conversations_title_max CHECK (char_length(title) <= 50) -- src/apps/ai/v2/aiV2Config.ts の TITLE_MAX_LENGTH と同じ値
);

-- 会話の一覧（最終更新日時の新しい順）に合わせたインデックス
CREATE INDEX IF NOT EXISTS ai_v2_conversations_updated_idx
  ON ai_v2_conversations (updated_at DESC, id DESC);

-- 1往復（質問と回答の組）
CREATE TABLE IF NOT EXISTS ai_v2_turns (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES ai_v2_conversations (id),
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  source TEXT NOT NULL,
  model TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ai_v2_turns_question_not_blank CHECK (char_length(btrim(question)) >= 1),
  CONSTRAINT ai_v2_turns_question_max CHECK (char_length(question) <= 2000), -- aiV2Config.ts の QUESTION_MAX_LENGTH と同じ値
  CONSTRAINT ai_v2_turns_answer_not_blank CHECK (char_length(btrim(answer)) >= 1),
  CONSTRAINT ai_v2_turns_source_valid CHECK (source IN ('gemini', 'demo')),
  CONSTRAINT ai_v2_turns_model_by_source CHECK (
    (source = 'gemini' AND model IS NOT NULL) OR (source = 'demo' AND model IS NULL)
  )
);

-- 会話ごとの最新N往復の取得に合わせたインデックス
CREATE INDEX IF NOT EXISTS ai_v2_turns_conversation_idx
  ON ai_v2_turns (conversation_id, id DESC);

-- テーブルが作成されたことを確認する（2行が返れば成功）
SELECT table_name FROM information_schema.tables
WHERE table_name IN ('ai_v2_conversations', 'ai_v2_turns');
