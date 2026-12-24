import type { Permission } from '../lib/permissions';

export interface User {
  id: number;
  email: string;
  username: string;
  role: 'user' | 'admin';
  /** What the admin allowed (lib/permissions.ts). Missing in a session saved before rights existed. */
  permissions?: Permission[];
  email_verified: boolean;
  hide_from_feed?: boolean;
}

/** single: one option, multiple: several options, text: «Письменный», the answer is typed. */
export type QuestionType = 'single' | 'multiple' | 'text';

export interface Test {
  id: number;
  title: string;
  university: string;
  /** null: the author's account was deleted */
  author_id: number | null;
  author_name: string | null;
  access_type: 'public' | 'private';
  /** The type of its questions, 'mixed' when they differ. */
  question_type: QuestionType | 'mixed';
  is_blocked: number;
  question_count: number;
  created_at: string;
  is_favorite?: boolean;
  /** Listed under «Скрытые»: the user hid it from the catalog. */
  is_hidden?: boolean;
  /** The user's unfinished attempt of this test (catalog list only). */
  progress?: TestProgressSummary | null;
}

export type TestMode = 'normal' | 'sprint' | 'exam' | 'mistakes';

export interface TestProgressSummary {
  mode: TestMode;
  /** Questions answered (confirmed; in exam mode, chosen). */
  answered: number;
  total: number;
  /** Index of the question the user was on. */
  current: number;
  updated_at: string;
}

export interface TestProgressItem extends TestProgressSummary {
  test_id: number;
  title: string;
  university: string;
  /** The type of its questions, 'mixed' when they differ. */
  question_type: QuestionType | 'mixed';
}

export interface Question {
  id: number;
  test_id: number;
  type: QuestionType;
  text: string;
  /** For a 'text' question: the accepted answers, the main one first. */
  options: string[];
  correct_answers: number[];
  order_num: number;
}

export interface PendingQuestion {
  id: number;
  test_id: number;
  type: QuestionType;
  text: string;
  options: string[];
  confidence: number;
  created_at: string;
}

export interface TestResult {
  id: number;
  user_id: number | null;
  test_id: number;
  score: number;
  total: number;
  time_spent: number;
  answers: UserAnswer[];
  mode: TestMode;
  created_at: string;
}

export interface UserAnswer {
  question_id: number;
  selected: number[];
  /** What was typed in a 'text' question. */
  text?: string;
  correct: boolean;
  /** The typed text doesn't match and the AI could not compare the meaning. */
  unchecked?: boolean;
}

export interface UploadResponse {
  hasImages?: boolean;
  imageWarnings?: string[];
  duplicate?: { id: number; title: string } | null;
  textPreview?: string;
  id?: number;
  confirmed?: number;
  pending?: number;
  total?: number;
  message?: string;
}

export type DocMode = 'with_answers' | 'without_answers';

export type AnswerMarker =
  | 'plus' | 'asterisk' | 'check' | 'bold' | 'underline' | 'highlight' | 'letter' | 'key' | 'written' | 'other';

export interface UploadFileReport {
  name: string;
  size: number;
  doc_mode: DocMode;
  warnings: string[];
  duplicate: { id: number; title: string } | null;
  error: string | null;
}

export interface UploadJobFile {
  name: string;
  size: number;
  doc_mode: DocMode;
  status: 'queued' | 'pictures' | 'extracting' | 'extracted' | 'done' | 'error';
  /** Pictures and pages the AI looks at; null when the file has none. */
  pictures?: { done: number; total: number; read: number } | null;
  error: string | null;
  warnings: string[];
  questions: number;
  duplicates: number;
  format: { marker: AnswerMarker | null; count: number; other: number } | null;
  answers: { file: number; other_file: number; ai: number; pending: number; existing?: number } | null;
}

/** Shown before questions from files are added to an existing test. */
export interface AppendPreview {
  new: number;
  existing: number;
  file_duplicates: number;
  found: number;
  questions: { type: QuestionType; text: string; options: string[] }[];
}

export interface UploadJob {
  id: string;
  status: 'running' | 'preview' | 'done' | 'error';
  stage: 'extract' | 'dedupe' | 'preview' | 'answers' | 'save' | 'done';
  message: string;
  title: string;
  mode?: 'create' | 'append';
  test_id?: number | null;
  preview?: AppendPreview | null;
  files: UploadJobFile[];
  counters: {
    found: number;
    duplicates: number;
    existing?: number;
    unique: number;
    from_file: number;
    from_other_file: number;
    ai: number;
    pending: number;
    answers_done: number;
    answers_total: number;
  };
  result: { test_id: number; total: number; confirmed: number; pending: number; existing?: number } | null;
  error: string | null;
}

export interface PracticeCheckResult {
  passed: number;
  total: number;
  checks: { label: string; ok: boolean }[];
  warnings: string[];
  at: number;
}

export interface PracticeProgress {
  draft: string;
  last_check: PracticeCheckResult | null;
  completed: boolean;
  hints_shown: number;
  solution_visible: boolean;
  updated_at: string | null;
}

export interface PracticeTaskSummary {
  id: number;
  code: string;
  set_code: string;
  order_num: number;
  title: string;
  topic: string;
  difficulty: string;
  statement_ru: string;
  progress: {
    completed: boolean;
    has_draft: boolean;
    passed: number | null;
    total: number | null;
    updated_at: string;
  } | null;
}

export interface PracticeTask {
  id: number;
  code: string;
  order_num: number;
  title: string;
  topic: string;
  difficulty: string;
  statement_en: string;
  statement_ru: string;
  requirements: string[];
  starter: string;
  hints_total: number;
  hints: string[];
  check_labels: string[];
  tables: string[];
  solution: string | null;
  progress: PracticeProgress;
}

export interface PracticeSchemaTable {
  table: string;
  note: string;
  columns: { name: string; type: string; note: string }[];
}

export interface PracticeSchema {
  name: string;
  tables: PracticeSchemaTable[];
}

export interface PracticeNav {
  index: number;
  total: number;
  done: number;
  prev_id: number | null;
  next_id: number | null;
}

/** A personal folder of tests in the catalog (made by dropping one card on another). */
export interface TestFolder {
  id: number;
  name: string;
  created_at: string;
  test_count: number;
  /** The first tests in the folder, for the card's mini grid. */
  preview?: { id: number; title: string }[];
  /** Everyone sees it in the catalog (read-only unless it is yours). */
  is_public?: boolean;
  is_own?: boolean;
  /** The owner, or an admin: may rename the folder. */
  can_rename?: boolean;
  owner_name?: string | null;
  /** Someone else's public folder that this user hid from the catalog. */
  is_hidden?: boolean;
}
