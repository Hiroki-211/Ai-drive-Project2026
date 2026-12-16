// AI質問アプリ V2 で使う型（doc/ai/v2/02_design.md DES-V2-06〜15）
// レスポンスの形と回答の生成元は V1 の型をそのまま使う（V1 のファイルは変更しない）
import type { AiSource } from '../types';

export type { ApiResponse, AiSource } from '../types';

// 固定応答モード（AI_V2_DEMO_MODE）の値（DES-V2-17・21）。context は V2 だけのモード
export type AiV2DemoMode =
  | 'off'
  | 'fixed'
  | 'html'
  | 'upstream_error'
  | 'timeout'
  | 'internal_error'
  | 'save_fail'
  | 'context';


// ------------------------------
// DB の行（snake_case）
// ------------------------------

export interface DbConversationRow {
  id: number;
  title: string;
  created_at: Date;
  updated_at: Date;
}

export interface DbTurnRow {
  id: number;
  conversation_id: number;
  question: string;
  answer: string;
  source: AiSource;
  created_at: Date;
}


// ------------------------------
// API / JSON で扱う形（camelCase）
// ------------------------------

export interface Conversation {
  id: number;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface Turn {
  id: number;
  conversationId: number;
  question: string;
  answer: string;
  source: AiSource;
  createdAt: string;
}

// Gemini に渡す文脈の1往復（保存済みのもの）
export interface ContextTurn {
  question: string;
  answer: string;
}

// GET /api/ai/v2/conversations の data（DES-V2-07）
export interface ConversationListData {
  conversations: Conversation[];
}

// POST /api/ai/v2/conversations の data（DES-V2-08）
export interface ConversationCreatedData {
  conversation: Conversation;
}

// GET /api/ai/v2/conversations/:id/turns の data（DES-V2-09）
export interface TurnListData {
  conversation: Conversation;
  turns: Turn[];
  hasOlder: boolean;
}

// POST /api/ai/v2/conversations/:id/turns の data（DES-V2-10）
export interface TurnCreatedData {
  turn: Turn;
  conversation: { id: number; updatedAt: string };
}

// 1回のリクエストの途中経過（ログ用。DES-V2-23）
// Controller が作り、Service が書き込み、成功時は Controller、失敗時は Router のエラーハンドラがログに出す
export interface AiV2Trace {
  conversationId?: number;
  contextTurns?: number;
  questionLength?: number;
  titleLength?: number;
  source?: AiSource;
  geminiCalled?: boolean;
  dbRead?: boolean;
  errorName?: string;
  dbErrorCode?: string;
}
