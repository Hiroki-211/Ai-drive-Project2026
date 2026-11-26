-- AI質問アプリ用のテーブル（doc/ai/spec.md 5章 / DES-AI-008・009）
-- 回答を得られた質問と回答だけを保存する。APIキー・IPアドレス・ブラウザの情報は保存しない。
CREATE TABLE IF NOT EXISTS ai_qa_logs (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  source TEXT NOT NULL,
  model TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ai_qa_logs_question_not_blank CHECK (char_length(btrim(question)) >= 1),
  CONSTRAINT ai_qa_logs_question_max CHECK (char_length(question) <= 1000), -- 【仮の値】U-02 の確定値に合わせる（src/apps/ai/aiConfig.ts の QUESTION_MAX_LENGTH と同じ値にする）
  CONSTRAINT ai_qa_logs_answer_not_blank CHECK (char_length(btrim(answer)) >= 1),
  CONSTRAINT ai_qa_logs_source_valid CHECK (source IN ('gemini', 'demo')),
  CONSTRAINT ai_qa_logs_model_by_source CHECK (
    (source = 'gemini' AND model IS NOT NULL) OR (source = 'demo' AND model IS NULL)
  )
);

-- テーブルが作成されたことを確認する（ai_qa_logs の1行が返れば成功）
SELECT table_name FROM information_schema.tables WHERE table_name = 'ai_qa_logs';
