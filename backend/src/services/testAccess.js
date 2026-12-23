/**
 * Who may do what with someone else's test.
 *
 * A moderator works only with public tests: a test «По ссылке» belongs to its author.
 * Deleting is left to the author and the admin, because it also deletes everyone's results.
 */

const PUBLIC = 'public';

const isOwnerOrAdmin = (test, user) => test.author_id === user.id || user.role === 'admin';

/** `test` needs author_id and access_type. */
const canEditTest = (test, user) =>
  isOwnerOrAdmin(test, user) || (user.role === 'moderator' && test.access_type === PUBLIC);

module.exports = { isOwnerOrAdmin, canEditTest };
