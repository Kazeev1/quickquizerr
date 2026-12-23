/**
 * What the admin allowed a person to do (users.permissions, a JSON array of keys).
 *
 * The admin has every right and is the only one who hands them out. Anyone with at least one
 * right is shown as a moderator. Keys and their texts for the panel: frontend/src/lib/permissions.ts.
 */
const PERMISSIONS = [
  'tests.block', 'tests.edit', 'tests.delete',
  'tests.private', // the rights above also cover tests «По ссылке», and with tests.edit who sees a test
  'users.view', 'users.block', 'users.delete',
  'overview', 'ai', 'events', 'universities', 'patch_notes', 'folders',
];

// A right that makes no sense without another one
const IMPLIES = { 'users.block': 'users.view', 'users.delete': 'users.view' };

/** Known keys only, without repeats, in the order of PERMISSIONS. */
function cleanPermissions(list) {
  const set = new Set(Array.isArray(list) ? list : []);
  for (const key of [...set]) if (Object.hasOwn(IMPLIES, key)) set.add(IMPLIES[key]);
  return PERMISSIONS.filter((p) => set.has(p));
}

/** From the database column. Broken data gives no rights. */
function readPermissions(json) {
  try {
    return cleanPermissions(JSON.parse(json || '[]'));
  } catch {
    return [];
  }
}

const isAdmin = (user) => !!user && user.role === 'admin';

/** `user.permissions` is an array, as in req.user. */
const can = (user, key) => isAdmin(user) || !!user?.permissions?.includes(key);

/** Has at least one right but is not the admin. */
const isModerator = (user) => !!user && !isAdmin(user) && user.permissions?.length > 0;

const canAny = (user, keys) => keys.some((k) => can(user, k));

module.exports = { PERMISSIONS, cleanPermissions, readPermissions, isAdmin, isModerator, can, canAny };
