const { getDB } = require('../db/init');
const { countedAttempt } = require('./countedAttempts');

// Public «just finished» ticker: who finished which public test in the last 24 h.
// Only the nickname is exposed (never email), only public, unblocked tests,
// and never users who turned on «Не показывать меня в ленте».
const LIMIT = 20;
const CACHE_MS = 15 * 1000;

let cache = null; // { at, items }

function load() {
  const rows = getDB()
    .prepare(
      `SELECT r.id, r.score, r.total, r.mode, r.created_at, r.user_id, r.test_id,
              u.username, t.title
         FROM test_results r
         JOIN users u ON u.id = r.user_id
         JOIN tests t ON t.id = r.test_id
        WHERE r.created_at >= datetime('now', '-1 day')
          AND r.total > 0
          AND ${countedAttempt('r')}
          AND u.is_blocked = 0
          AND COALESCE(u.hide_from_feed, 0) = 0
          AND t.is_blocked = 0
          AND t.access_type = 'public'
        ORDER BY r.id DESC
        LIMIT 200`
    )
    .all();

  // One line per user + test: the latest attempt wins, so retries don't flood the ticker
  const seen = new Set();
  const items = [];
  for (const r of rows) {
    const key = `${r.user_id}:${r.test_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      id: r.id,
      username: r.username,
      test_id: r.test_id,
      title: r.title,
      pct: Math.round((r.score / r.total) * 100),
      mode: r.mode || 'normal',
      // SQLite CURRENT_TIMESTAMP is UTC without a zone
      finished_at: `${String(r.created_at).replace(' ', 'T')}Z`,
    });
    if (items.length >= LIMIT) break;
  }
  return items;
}

function recentFinishes() {
  const now = Date.now();
  if (!cache || now - cache.at > CACHE_MS) cache = { at: now, items: load() };
  return cache.items;
}

function invalidate() {
  cache = null;
}

module.exports = { recentFinishes, invalidate };
