-- リアルタイムチャット用のテーブル（doc/chat/03_design.md DES-CHAT-010）
-- ルーム（chat_rooms）、投稿（chat_messages）、席・参加状態（chat_seats）を作る。
-- 新しいテーブルを作るだけで、既存のテーブル（products・todo_tasks・ai_qa_logs・ai_v2_*）には触れない。
-- 2回実行してもエラーにならない（IF NOT EXISTS・ON CONFLICT DO NOTHING）。
-- 上限の値は src/apps/chat/chatConfig.ts と同じにする。

-- ルーム（定員の確認のときに、この行をロックする）
CREATE TABLE IF NOT EXISTS chat_rooms (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_rooms_id_format CHECK (id ~ '^[a-z0-9_-]{1,32}$')
);

-- 投稿
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES chat_rooms (id),
  client_message_id UUID NOT NULL UNIQUE, -- 再送の重複を防ぐ
  user_name TEXT NOT NULL,
  comment TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_messages_user_name_not_blank CHECK (char_length(btrim(user_name)) >= 1),
  CONSTRAINT chat_messages_user_name_max CHECK (char_length(user_name) <= 20), -- chatConfig.ts の USER_NAME_MAX_LENGTH
  CONSTRAINT chat_messages_user_name_no_newline CHECK (user_name !~ '[\r\n]'),
  CONSTRAINT chat_messages_comment_not_blank CHECK (char_length(btrim(comment)) >= 1),
  CONSTRAINT chat_messages_comment_max CHECK (char_length(comment) <= 500) -- chatConfig.ts の COMMENT_MAX_LENGTH
);

-- ルームごとの最新20件と、同期（投稿IDより新しいもの）の取得に合わせたインデックス
CREATE INDEX IF NOT EXISTS chat_messages_room_id_idx
  ON chat_messages (room_id, id DESC);

-- 席（参加状態）。期限は DB の時刻（NOW()）だけで判定する
CREATE TABLE IF NOT EXISTS chat_seats (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES chat_rooms (id),
  seat_token UUID NOT NULL UNIQUE, -- 入室のたびに新しい値にする
  socket_id TEXT NOT NULL,
  instance_id TEXT NOT NULL, -- どのインスタンスが持つ席か（2台の確認に使う）
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ルームごとの期限内の席を数えるためのインデックス
CREATE INDEX IF NOT EXISTS chat_seats_room_expires_idx
  ON chat_seats (room_id, expires_at);

-- 固定の1ルーム
INSERT INTO chat_rooms (id) VALUES ('main') ON CONFLICT (id) DO NOTHING;

-- テーブルが作成されたことを確認する（3行が返れば成功）
SELECT table_name FROM information_schema.tables
WHERE table_name IN ('chat_rooms', 'chat_messages', 'chat_seats');
