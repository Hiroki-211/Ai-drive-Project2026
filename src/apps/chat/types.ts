// リアルタイムチャットの型（doc/chat/03_design.md DES-CHAT-008・010）

// 画面・Socket.IO のイベントで扱う投稿（camelCase）。ルームID・クライアント投稿ID・席の情報は含めない
export interface ChatMessage {
  id: number;
  userName: string;
  comment: string;
  createdAt: string; // ISO 8601
}

// DB（chat_messages）から取得する行（snake_case）
export interface DbChatMessageRow {
  id: number;
  user_name: string;
  comment: string;
  created_at: Date;
}

// 保存する投稿（検証・前処理の後の値）
export interface NewChatMessage {
  clientMessageId: string; // UUID。再送の重複を防ぐ
  userName: string;
  comment: string;
}
