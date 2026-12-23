const { isAdmin, can } = require('./permissions');

/**
 * Who may do what with a test. The author and the admin may do everything. Others need the right
 * from the admin (services/permissions.js), and for a test «По ссылке» also 'tests.private'.
 * `test` needs author_id and access_type.
 */

const isOwnerOrAdmin = (test, user) => test.author_id === user.id || isAdmin(user);

const allowed = (test, user, key) => can(user, key) && (test.access_type === 'public' || can(user, 'tests.private'));

const canEditTest = (test, user) => isOwnerOrAdmin(test, user) || allowed(test, user, 'tests.edit');
const canDeleteTest = (test, user) => isOwnerOrAdmin(test, user) || allowed(test, user, 'tests.delete');
/** Blocking is not for authors: they would lift a block from their own test. */
const canBlockTest = (test, user) => allowed(test, user, 'tests.block');
/** Public or «По ссылке» */
const canChangeAccess = (test, user) =>
  isOwnerOrAdmin(test, user) || (can(user, 'tests.edit') && can(user, 'tests.private'));

module.exports = { isOwnerOrAdmin, canEditTest, canDeleteTest, canBlockTest, canChangeAccess };
