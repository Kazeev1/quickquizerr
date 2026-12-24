import { useEffect, useState } from 'react';
import api from '../api/client';
import type { DuplicateGroup, SourceStat } from '../components/CompareReport';

/** Background comparisons («Сравнить»): types, and the state shown in the header. */

export interface CompareSource {
  kind: 'file' | 'test';
  id?: number;
  name: string;
  size?: number;
  status: 'queued' | 'pictures' | 'extracting' | 'done' | 'error';
  /** Pictures the AI could not read. */
  pictures_missed?: number;
  questions: number;
  /** Only the first part of a very large file was read. */
  truncated?: boolean;
  error?: string;
}

export interface CompareSummary {
  unique_count: number;
  total_count: number;
  duplicate_count: number;
  /** Unique file questions the selected tests don't have; null when no test was selected. */
  new_count: number | null;
}

export interface UniqueQuestion {
  text: string;
  options: string[];
  correct_answers: number[];
  confidence: number;
  source: string;
  source_kind: 'file' | 'test';
  /** Index (in files) of the source it was taken from, and every source it occurs in. */
  source_index: number;
  sources: number[];
}

export interface CompareResult extends CompareSummary {
  files: SourceStat[];
  /** Questions that occur more than once (across sources or inside one). */
  duplicates: DuplicateGroup[];
  unique_questions: UniqueQuestion[];
}

export interface CompareJob {
  id: string;
  status: 'running' | 'done' | 'error';
  sources: CompareSource[];
  summary: CompareSummary | null;
  error: string | null;
  seen: boolean;
  created_at: string;
  finished_at: string | null;
  created_test_id: number | null;
  /** Questions of the created test waiting for the author's review. */
  created_pending: number;
}

/** Questions of the report being saved: the AI finds answers that no source has. */
export interface TestCreation {
  /** A new test, or missing questions added to a compared one. */
  kind: 'create' | 'append';
  status: 'running' | 'done' | 'error';
  test_id: number | null;
  /** Title of the test being added to. */
  title: string | null;
  done: number;
  total: number;
  /** After adding: how many questions, and how many of them wait for review. */
  added: number;
  pending: number;
  error: string | null;
}

/** A compared test the user may edit, and how many questions of the report it lacks. */
export interface AppendTarget {
  id: number;
  title: string;
  missing: number;
}

/** GET /compare/:id */
export interface OpenedCompareJob extends CompareJob {
  result: CompareResult | null;
  creating: TestCreation | null;
  append_targets: AppendTarget[];
}

export interface CompareStatus {
  running: number;
  /** Finished, not opened yet. */
  ready: number;
  failed: number;
}

/** Rough share of the work done, 0–100. */
export function comparePercent(job: CompareJob): number {
  const files = job.sources.filter((s) => s.kind === 'file');
  if (job.status !== 'running' || files.length === 0) return 100;
  const done = files.reduce((sum, f) => {
    if (f.status === 'done' || f.status === 'error') return sum + 1;
    if (f.status === 'pictures') return sum + 0.15;
    if (f.status === 'extracting') return sum + 0.4;
    return sum;
  }, 0);
  return Math.min(99, Math.round((done / files.length) * 100));
}

const CHANGED = 'atlas:compare-changed';

/** Tell the header that a comparison was started, opened or deleted. */
export function compareChanged() {
  window.dispatchEvent(new Event(CHANGED));
}

const POLL_MS = 5000;

/** Asks once, then keeps asking only while something is running and the tab is visible. */
export function useCompareStatus(userId?: number): CompareStatus | null {
  const [status, setStatus] = useState<CompareStatus | null>(null);

  useEffect(() => {
    setStatus(null);
    if (!userId) return;
    let cancelled = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout>;

    const load = async () => {
      clearTimeout(timer);
      try {
        const { data } = await api.get<CompareStatus>('/compare/status');
        if (cancelled) return;
        running = data.running > 0;
        setStatus(data);
      } catch { /* offline or restarting: keep the last state */ }
      clearTimeout(timer);
      if (!cancelled && running && document.visibilityState === 'visible') timer = setTimeout(load, POLL_MS);
    };
    const onVisible = () => {
      if (running && document.visibilityState === 'visible') load();
    };

    load();
    window.addEventListener(CHANGED, load);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener(CHANGED, load);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId]);

  return status;
}
