/** Where to go after login or registration: carried in the address as /login?next=<path>. */

/** Only a page of this site; anything else in ?next= is ignored. */
function safePath(path: string | null): string {
  if (!path || !/^\/(?![/\\])/.test(path)) return '/';
  if (/^\/(login|register)(?=[/?#]|$)/.test(path)) return '/';
  return path;
}

export const nextPath = (search: string) => safePath(new URLSearchParams(search).get('next'));

/** Address of the login (or registration) page that brings the person back to `path`. */
export function authUrl(path: string, page: 'login' | 'register' = 'login') {
  const next = safePath(path);
  return next === '/' ? `/${page}` : `/${page}?next=${encodeURIComponent(next)}`;
}

/** The page open right now, or, on the login and registration pages, the one they lead back to. */
export function currentPath() {
  const { pathname, search } = window.location;
  return pathname === '/login' || pathname === '/register' ? nextPath(search) : pathname + search;
}
