import { useEffect } from 'react';

export const SITE_TITLE = 'Atlas — Платформа для подготовки к экзаменам';

/** Browser tab title: «<name> — Atlas». Nothing changes while the name is still loading. */
export function usePageTitle(name: string | null | undefined) {
  useEffect(() => {
    if (name) document.title = `${name} — Atlas`;
  }, [name]);
}
