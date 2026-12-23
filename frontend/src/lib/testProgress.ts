import api from '../api/client';
import type { TestMode, TestProgressSummary } from '../types';

/** Result of checking a typed answer. unchecked: the AI was unavailable, only the text was compared. */
export interface Verdict { correct: boolean; unchecked?: boolean }

/** What is stored for an unfinished attempt: enough to rebuild exactly the same screen. */
export interface SavedAttempt {
  mode: TestMode;
  keep_order: boolean;
  /** Questions in the order they were shown; order[i] = original index of the i-th shown option. */
  questions: { id: number; order: number[] }[];
  answers: Record<number, number[]>;
  /** Typed answers of 'text' questions, and whether they were right once checked. */
  typed?: Record<number, string>;
  verdicts?: Record<number, Verdict>;
  confirmed: Record<number, boolean>;
  current: number;
  /** Seconds spent so far. */
  elapsed: number;
}

export const MODE_LABEL: Record<TestMode, string> = {
  normal: 'Полный тест',
  sprint: 'Быстрый тест',
  exam: 'Экзамен',
  mistakes: 'Работа над ошибками',
};

export function resumeUrl(testId: number | string, mode: TestMode) {
  return `/tests/${testId}/take?mode=${mode}&resume=1`;
}

export function progressPercent(p: Pick<TestProgressSummary, 'answered' | 'total'>) {
  return p.total > 0 ? Math.round((p.answered / p.total) * 100) : 0;
}

/** SQLite CURRENT_TIMESTAMP is UTC without a zone ("2026-12-20 09:30:00"). */
export function parseServerTime(s: string): number {
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(' ', 'T')}Z`);
  return Number.isNaN(t) ? 0 : t;
}

export function timeAgo(s: string): string {
  const diff = Math.max(0, Date.now() - parseServerTime(s));
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'только что';
  if (min < 60) return `${min} мин назад`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} ч назад`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'вчера';
  if (d < 7) return `${d} дн назад`;
  return new Date(parseServerTime(s)).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

// ---- Local copy -------------------------------------------------------------
// Written on every answer, so nothing is lost if the tab closes before the server save.

const localKey = (userId: number, testId: number | string) => `testProgress:${userId}:${testId}`;

export function readLocal(userId: number, testId: number | string): { savedAt: number; data: SavedAttempt } | null {
  try {
    const raw = localStorage.getItem(localKey(userId, testId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeLocal(userId: number, testId: number | string, data: SavedAttempt) {
  try {
    localStorage.setItem(localKey(userId, testId), JSON.stringify({ savedAt: Date.now(), data }));
  } catch { /* storage full or disabled */ }
}

export function clearLocal(userId: number, testId: number | string) {
  try { localStorage.removeItem(localKey(userId, testId)); } catch { /* ignore */ }
}

// ---- Server ------------------------------------------------------------------

export async function loadAttempt(userId: number, testId: number | string): Promise<SavedAttempt | null> {
  const local = readLocal(userId, testId);
  try {
    const { data } = await api.get(`/tests/${testId}/progress`);
    const server = data.progress as (TestProgressSummary & { data: SavedAttempt }) | null;
    // No attempt on the server: it was finished or dropped, maybe on another device.
    if (!server) {
      clearLocal(userId, testId);
      return null;
    }
    // Same device usually has the newer copy (the server save is debounced).
    if (local && local.savedAt > parseServerTime(server.updated_at)) return local.data;
    return server.data;
  } catch {
    return local?.data ?? null;
  }
}

export function saveAttempt(testId: number | string, data: SavedAttempt) {
  return api.put(`/tests/${testId}/progress`, data);
}

/** Last-chance save when the page is being closed: fetch with keepalive outlives the page. */
export function saveAttemptOnExit(testId: number | string, data: SavedAttempt) {
  const token = localStorage.getItem('token');
  if (!token) return;
  try {
    fetch(`/api/tests/${testId}/progress`, {
      method: 'PUT',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(data),
    }).catch(() => { /* ignore */ });
  } catch { /* ignore */ }
}

export function dropAttempt(userId: number, testId: number | string) {
  clearLocal(userId, testId);
  return api.delete(`/tests/${testId}/progress`);
}

// ---- Safe moment for a quiet update ----------------------------------------
// TakeTest says when reloading would lose nothing: the attempt is saved on the server and the
// person is on a fresh question (no choice made yet, no answer editing, nothing being sent).
// components/AutoUpdate.tsx reloads into the same attempt (resume=1) at that moment.

let attemptSafe = false;

export function setAttemptSafe(safe: boolean) {
  if (safe === attemptSafe) return;
  attemptSafe = safe;
  if (safe) window.dispatchEvent(new Event('atlas:attempt-safe'));
}

export function isAttemptSafe() {
  return attemptSafe;
}

const QUIET_RESUME_KEY = 'atlas:quietResume';

/** Set right before a quiet update reload, so the test reopens without the «Продолжаем…» note. */
export function markQuietResume() {
  try { sessionStorage.setItem(QUIET_RESUME_KEY, '1'); } catch { /* ignore */ }
}

export function consumeQuietResume(): boolean {
  try {
    const quiet = sessionStorage.getItem(QUIET_RESUME_KEY) === '1';
    sessionStorage.removeItem(QUIET_RESUME_KEY);
    return quiet;
  } catch {
    return false;
  }
}
