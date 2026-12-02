// AI質問アプリで使う型（doc/ai/spec.md 4章・5章）
// TODOの型には依存せず、AI側で定義する（spec.md 2.1）

// APIのレスポンス形式（成功時: status + data / 失敗時: status + code + message + details）
export interface ApiResponse<T = unknown> {
  status: 'success' | 'error';
  data?: T;
  code?: string;
  message?: string;
  details?: unknown[];
}

// 回答の生成元（ai_qa_logs.source）
export type AiSource = 'gemini' | 'demo';

// 固定応答モード（AI_DEMO_MODE）の値（spec.md 6.1）
export type AiDemoMode =
  | 'off'
  | 'fixed'
  | 'html'
  | 'upstream_error'
  | 'timeout'
  | 'internal_error'
  | 'save_fail';

// DB（ai_qa_logs）から取得する行（snake_case）
export interface DbAiQaLogRow {
  id: number;
  question: string;
  answer: string;
  source: AiSource;
  created_at: Date;
}

// API / JSONで扱う履歴の1件（camelCase）
export interface AiQaLog {
  id: number;
  question: string;
  answer: string;
  source: AiSource;
  createdAt: string;
}

// GET /api/v1/ai/questions の data（spec.md 4.1）
export interface AiHistoryData {
  aiEnabled: boolean;
  items: AiQaLog[];
}

// POST /api/v1/ai/questions の data（spec.md 4.2）
export interface AiQuestionResult {
  id: number | null;
  question: string;
  answer: string;
  createdAt: string;
  saved: boolean;
  source: AiSource;
}
