import type { Test, User } from '../types';

type Someone = Pick<User, 'id' | 'role'> | null | undefined;
type Owned = Pick<Test, 'author_id' | 'access_type'>;

// The server checks the same rules: backend/src/services/testAccess.js

/** Opens the admin panel (a moderator sees only a part of it). */
export const isStaff = (user: Someone) => user?.role === 'admin' || user?.role === 'moderator';

/** The author or the admin: may also delete the test and choose who sees it. */
export const isOwnerOrAdmin = (test: Owned, user: Someone) =>
  !!user && (user.id === test.author_id || user.role === 'admin');

/** A moderator edits public tests only. */
export const canEditTest = (test: Owned, user: Someone) =>
  isOwnerOrAdmin(test, user) || (user?.role === 'moderator' && test.access_type === 'public');
