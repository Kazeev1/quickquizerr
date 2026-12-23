// How a folder looks to a viewer, and the folders shown in the catalog.

const { can, isAdmin } = require('./permissions');

/** Someone else's folder: any for the admin, a public one for a person with the right. */
const canRenameFolder = (folder, user) => isAdmin(user) || (!!folder.is_public && can(user, 'folders'));

// Which of the folder's tests a viewer sees: the owner all of them; anyone else only
// public tests (and their own), so a public folder never reveals a private test.
function visibleItemsSql(folder, viewerId) {
  if (viewerId != null && folder.user_id === viewerId) return { sql: 't.is_blocked = 0', params: [] };
  return { sql: `t.is_blocked = 0 AND (t.access_type = 'public' OR t.author_id = ?)`, params: [viewerId ?? -1] };
}

function folderView(db, folder, viewer) {
  const viewerId = viewer ? viewer.id : null;
  const vis = visibleItemsSql(folder, viewerId);
  const preview = db
    .prepare(
      `SELECT t.id, t.title FROM test_folder_items fi JOIN tests t ON t.id = fi.test_id
       WHERE fi.folder_id = ? AND ${vis.sql} ORDER BY fi.added_at, fi.rowid LIMIT 4`
    )
    .all(folder.id, ...vis.params);
  const { cnt, newest } = db
    .prepare(
      `SELECT COUNT(*) AS cnt, MAX(t.created_at) AS newest FROM test_folder_items fi JOIN tests t ON t.id = fi.test_id
       WHERE fi.folder_id = ? AND ${vis.sql}`
    )
    .get(folder.id, ...vis.params);
  const isOwn = viewerId != null && folder.user_id === viewerId;
  return {
    id: folder.id,
    name: folder.name,
    created_at: folder.created_at,
    is_public: !!folder.is_public,
    is_own: isOwn,
    can_rename: isOwn || canRenameFolder(folder, viewer),
    owner_name: folder.owner_name ?? null,
    test_count: cnt,
    // Its place in the catalog when sorted by date: the newest test the viewer sees in it.
    newest_test_at: newest ?? folder.created_at,
    preview,
  };
}

// The user's own folders and other people's public ones they did not hide. Guests get
// public folders only.
function catalogFolders(db, user) {
  const uid = user ? user.id : null;
  const rows = db
    .prepare(
      `SELECT f.*, u.username AS owner_name FROM test_folders f LEFT JOIN users u ON u.id = f.user_id
       WHERE f.user_id = ?
          OR (f.is_public = 1 AND NOT EXISTS (SELECT 1 FROM test_folder_hidden h WHERE h.folder_id = f.id AND h.user_id = ?))
       ORDER BY (f.user_id = ?) DESC, f.created_at, f.id`
    )
    .all(uid ?? -1, uid ?? -1, uid ?? -1);
  return rows.map((f) => folderView(db, f, user)).filter((f) => f.test_count > 0);
}

// Other people's public folders this user hid from their catalog.
function hiddenFolders(db, user) {
  const rows = db
    .prepare(
      `SELECT f.*, u.username AS owner_name FROM test_folder_hidden h
       JOIN test_folders f ON f.id = h.folder_id LEFT JOIN users u ON u.id = f.user_id
       WHERE h.user_id = ? AND f.is_public = 1 AND f.user_id != ? ORDER BY h.created_at DESC`
    )
    .all(user.id, user.id);
  return rows.map((f) => folderView(db, f, user));
}

module.exports = { canRenameFolder, visibleItemsSql, folderView, catalogFolders, hiddenFolders };
