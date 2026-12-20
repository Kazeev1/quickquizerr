const { getDB } = require('../db/init');

/**
 * Event journal (table user_logs) and user activity tracking for the admin panel.
 *
 * logEvent never throws: a failed log write must not break the request that caused it.
 * Details are kept small: secrets are dropped by key name and long strings are cut.
 */

const SECRET_KEY = /pass|token|secret|authorization|hash/i;
const MAX_STRING = 200;

function sanitize(value, depth = 0) {
  if (value == null) return value;
  if (typeof value === 'string') return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (typeof value !== 'object') return value;
  if (depth > 3) return undefined;
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => sanitize(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SECRET_KEY.test(k)) continue;
    const s = sanitize(v, depth + 1);
    if (s !== undefined) out[k] = s;
  }
  return out;
}

function toId(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * @param {object} e
 * @param {number|null} [e.userId]
 * @param {string} e.action      e.g. 'test.start'
 * @param {number|null} [e.testId]
 * @param {object} [e.details]
 * @param {string|null} [e.ip]
 */
function logEvent({ userId = null, action, testId = null, details = {}, ip = null }) {
  try {
    const clean = sanitize(details || {});
    const tid = toId(testId ?? clean.test_id);
    if (tid) clean.test_id = tid;
    getDB()
      .prepare('INSERT INTO user_logs (user_id, action, test_id, details, ip) VALUES (?, ?, ?, ?, ?)')
      .run(userId || null, action, tid, JSON.stringify(clean), ip || null);
  } catch (err) {
    console.error('[eventLog] failed to log', action, err.message);
  }
}

/** Log from a request: user and IP come from req. */
function logRequest(req, action, details = {}, testId = null) {
  logEvent({ userId: req.user ? req.user.id : null, action, testId, details, ip: req.ip });
}

// ---- Activity (DAU/WAU/MAU) ------------------------------------------------------
// One row per user per UTC hour they made an authenticated request. Hours (not days) so the
// admin panel can group by days in its own time zone. Writes are deduplicated in memory,
// so a user costs at most one INSERT per hour per process.
const seen = new Set();
let seenHour = '';

function utcHour(d = new Date()) {
  return d.toISOString().slice(0, 13).replace('T', ' '); // 'YYYY-MM-DD HH'
}

function touchActivity(userId) {
  if (!userId) return;
  const hour = utcHour();
  if (hour !== seenHour) {
    seen.clear();
    seenHour = hour;
  }
  const key = `${userId}`;
  if (seen.has(key)) return;
  seen.add(key);
  try {
    const db = getDB();
    db.prepare('INSERT OR IGNORE INTO user_activity (user_id, hour) VALUES (?, ?)').run(userId, hour);
    db.prepare('UPDATE users SET last_seen_at = CURRENT_TIMESTAMP WHERE id = ?').run(userId);
  } catch (err) {
    seen.delete(key);
    console.error('[eventLog] failed to record activity', err.message);
  }
}

module.exports = { logEvent, logRequest, touchActivity, sanitize };
