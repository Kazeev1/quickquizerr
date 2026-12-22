import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { isAttemptSafe, markQuietResume } from '../lib/testProgress';

/**
 * Quietly moves open tabs to a new deploy. No banner, no toast (Danil's call): when the server
 * reports another build than the one running here, the page reloads itself at a safe moment.
 *
 * - Any page change inside the app reloads straight into the page that was opened.
 * - Ordinary pages: also when the tab goes to the background, when it comes back, or after a
 *   few minutes without input.
 * - Taking a test: as soon as the attempt is saved on the server and the person is on a fresh
 *   question (TakeTest reports this), straight back into the same attempt (resume=1). Also on
 *   leaving the test, or on coming back after a long break.
 * - Pages with unsaved work (creating, editing, appending, compare, practice task): only when
 *   the person leaves the page.
 */

const CHECK_EVERY_MS = 5 * 60 * 1000;
const CHECK_ON_NAVIGATE_MS = 30 * 1000;
const IDLE_MS = 3 * 60 * 1000;
const TEST_BREAK_MS = 30 * 60 * 1000;
const GUARD_KEY = 'atlas:reloadedFor';

type PageKind = 'safe' | 'test' | 'busy';

function pageKind(pathname: string): PageKind {
  if (/^\/tests\/[^/]+\/take/.test(pathname)) return 'test';
  if (
    pathname === '/create' ||
    /^\/compare(\/|$)/.test(pathname) ||
    /^\/tests\/[^/]+\/(edit|append)/.test(pathname) ||
    /^\/practice\/[^/]+/.test(pathname)
  ) return 'busy';
  return 'safe';
}

export default function AutoUpdate() {
  const { pathname } = useLocation();
  const latest = useRef<string | null>(null);
  const lastInput = useRef(Date.now());
  const hiddenAt = useRef<number | null>(null);
  const firstPath = useRef(true);
  const lastCheck = useRef(0);

  const pending = () => latest.current !== null && latest.current !== __BUILD_ID__;

  const reload = (url?: string, quietResume = false) => {
    if (!navigator.onLine) return;
    // If a reload for this build already happened in this tab and we are still on the old one,
    // something in between serves stale files: stop instead of reloading in a loop.
    try {
      if (sessionStorage.getItem(GUARD_KEY) === latest.current) return;
      sessionStorage.setItem(GUARD_KEY, latest.current!);
    } catch { /* private mode: no guard, still fine */ }
    if (quietResume) markQuietResume();
    if (url) window.location.replace(url);
    else window.location.reload();
  };

  /** Reload now if this is a safe moment for the current page. */
  const tryReload = (moment: 'navigate' | 'hidden' | 'back' | 'idle' | 'detected') => {
    if (!pending()) return;
    if (moment === 'navigate') { reload(); return; }
    const kind = pageKind(window.location.pathname);
    const hidden = document.visibilityState === 'hidden';
    if (kind === 'safe') {
      if (moment === 'detected' && !hidden && Date.now() - lastInput.current < IDLE_MS) return;
      reload();
    } else if (kind === 'test') {
      const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
      const longBreak = moment === 'back' && hiddenAt.current !== null && Date.now() - hiddenAt.current >= TEST_BREAK_MS;
      // Everything is saved and nothing is half-done on screen, or back after a long break
      // (progress was saved when the tab was hidden): reopen the same attempt on the new version.
      if ((isAttemptSafe() && !typing) || longBreak) {
        const url = new URL(window.location.href);
        url.searchParams.set('resume', '1');
        reload(url.pathname + url.search, true);
      }
    }
    // 'busy' pages wait for the person to leave them (handled by the navigate effect).
  };

  const check = async (moment: 'detected' | 'back' | 'navigate' | 'hidden' = 'detected') => {
    lastCheck.current = Date.now();
    try {
      const res = await fetch('/api/version', { cache: 'no-store' });
      if (!res.ok) return;
      const { build } = await res.json();
      if (typeof build !== 'string' || !build) return;
      latest.current = build;
      if (build === __BUILD_ID__) {
        try { sessionStorage.removeItem(GUARD_KEY); } catch { /* ignore */ }
        return;
      }
      tryReload(moment);
    } catch { /* offline or server restarting: try again later */ }
  };

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    check();
    const timer = setInterval(() => check(), CHECK_EVERY_MS);
    const idle = setInterval(() => tryReload('detected'), 30 * 1000);

    const onInput = () => { lastInput.current = Date.now(); };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt.current = Date.now();
        // Going to the background is the best moment for ordinary pages: ask the server now.
        // (Test pages save their progress in their own handler and are not reloaded here.)
        if (pending()) tryReload('hidden');
        else check('hidden');
      } else {
        check('back').finally(() => { hiddenAt.current = null; });
      }
    };
    // A lazy chunk of the old build is gone from the server after a deploy.
    const onPreloadError = (e: Event) => {
      e.preventDefault();
      check();
    };
    const onAttemptSafe = () => tryReload('detected');

    const inputs = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    inputs.forEach((t) => window.addEventListener(t, onInput, { passive: true }));
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('vite:preloadError', onPreloadError);
    window.addEventListener('atlas:attempt-safe', onAttemptSafe);
    return () => {
      window.removeEventListener('atlas:attempt-safe', onAttemptSafe);
      clearInterval(timer);
      clearInterval(idle);
      inputs.forEach((t) => window.removeEventListener(t, onInput));
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('vite:preloadError', onPreloadError);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Page change inside the app is always a safe moment: the page being left has saved what it
  // keeps (a test saves on unmount) and the new one has nothing typed yet. The new URL is already
  // in the address bar, so the reload opens the page the person asked for, on the new version.
  useEffect(() => {
    if (firstPath.current) { firstPath.current = false; return; }
    if (!import.meta.env.PROD) return;
    if (pending()) tryReload('navigate');
    // Not known yet: ask the server, but not more than twice a minute while clicking around.
    else if (Date.now() - lastCheck.current > CHECK_ON_NAVIGATE_MS) check('navigate');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return null;
}
