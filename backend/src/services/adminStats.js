/**
 * Numbers for the admin «Обзор» and the event journal.
 *
 * All timestamps in the DB are UTC ('YYYY-MM-DD HH:MM:SS'). The admin's browser sends its UTC offset
 * (tz, minutes to add to UTC), so days are the admin's local days.
 * Admin accounts are left out of user statistics.
 * «Работа над ошибками» is left out of every count of attempts (countedAttempts.js), but stays in the journal.
 */

const { costStats } = require('./aiUsage');
const { countedAttempt, countedEvent } = require('./countedAttempts');

// Event types grouped for the journal filter
const EVENT_GROUPS = {
  tests: ['test.start', 'test.resume', 'test.finish', 'anon_take_test', 'test.export', 'anon_export'],
  auth: ['register', 'login', 'login_failed', 'login_blocked', 'email_verified'],
  content: [
    'create_test', 'upload.start', 'upload_test', 'upload.error', 'append_test', 'compare.run',
    'compare.error', 'compare_create_test', 'test.update', 'test.delete', 'question.add', 'question.edit', 'question.delete',
  ],
  ai: [
    'explain.request', 'anon_explain_ai', 'question.ask', 'anon_question_ask',
    'translate.request', 'anon_translate', 'ai.error',
  ],
  personal: [
    'favorite.add', 'favorite.remove', 'folder.create', 'folder.rename', 'folder.public', 'folder.private',
    'practice.check', 'practice.complete',
  ],
};

const AI_ACTIONS = {
  explain: ['explain.request', 'anon_explain_ai'],
  ask: ['question.ask', 'anon_question_ask'],
  translate: ['translate.request', 'anon_translate'],
};

// Second filter level inside the «ИИ» group of the journal
const AI_KINDS = { ...AI_ACTIONS, error: ['ai.error'] };

// Not a sign that the person used the app
const NOT_ACTIVITY = ['login_failed', 'login_blocked'];

function parseTz(v) {
  const n = parseInt(v, 10);
  return Number.isInteger(n) && Math.abs(n) <= 14 * 60 ? n : 0;
}

function tzModifier(tz) {
  return `${tz >= 0 ? '+' : ''}${tz} minutes`;
}

function sqlTime(ms) {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

/** Local midnight `daysAgo` days before today, as a UTC timestamp in ms. */
function localMidnightUtc(tz, daysAgo = 0, now = Date.now()) {
  const local = new Date(now + tz * 60000);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - daysAgo);
  return midnight - tz * 60000;
}

function localDayKey(utcMs, tz) {
  return new Date(utcMs + tz * 60000).toISOString().slice(0, 10);
}

/** Local date 'YYYY-MM-DD' → UTC bound for SQL. end=true gives the start of the next day. */
function localDateBound(date, tz, end = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return null;
  const [y, m, d] = date.split('-').map(Number);
  const ms = Date.UTC(y, m - 1, d + (end ? 1 : 0)) - tz * 60000;
  return Number.isNaN(ms) ? null : sqlTime(ms);
}

const placeholders = (list) => list.map(() => '?').join(',');

/** Active users per local day since `fromMs`, as Map<day, count>; plus distinct counts for windows. */
function activitySource(fromSql) {
  // user_activity: hourly marks from authenticated requests (since this feature shipped);
  // user_logs and test_results: older history, so DAU has data from before.
  return {
    sql: `
      SELECT user_id AS uid, hour || ':00:00' AS ts FROM user_activity WHERE hour >= substr(?, 1, 13)
      UNION ALL
      SELECT user_id, created_at FROM user_logs
        WHERE user_id IS NOT NULL AND created_at >= ? AND action NOT IN (${placeholders(NOT_ACTIVITY)})
      UNION ALL
      SELECT user_id, created_at FROM test_results WHERE user_id IS NOT NULL AND created_at >= ?`,
    params: [fromSql, fromSql, ...NOT_ACTIVITY, fromSql],
  };
}

function overview(db, { days, tz, now = Date.now() }) {
  const mod = tzModifier(tz);
  const todayStart = localMidnightUtc(tz, 0, now);
  const periodStart = localMidnightUtc(tz, days - 1, now);
  const prevStart = localMidnightUtc(tz, 2 * days - 1, now);
  const HEAT_DAYS = 371; // 53 weeks for the activity grid
  const historyStart = Math.min(prevStart, localMidnightUtc(tz, Math.max(HEAT_DAYS, 60) - 1, now));
  const P = sqlTime(periodStart);
  const PP = sqlTime(prevStart);

  // ---- Active users ---------------------------------------------------------------
  const src = activitySource(sqlTime(historyStart));
  const actRows = db
    .prepare(
      `WITH act AS (${src.sql})
       SELECT date(a.ts, ?) AS day, a.uid AS uid
       FROM act a JOIN users u ON u.id = a.uid AND u.role != 'admin'
       GROUP BY day, uid`
    )
    .all(...src.params, mod);

  const usersByDay = new Map();
  for (const r of actRows) {
    if (!usersByDay.has(r.day)) usersByDay.set(r.day, new Set());
    usersByDay.get(r.day).add(r.uid);
  }
  const dayKeyAgo = (i) => localDayKey(localMidnightUtc(tz, i, now) + 12 * 3600000, tz);
  const distinctBetween = (fromDaysAgo, toDaysAgo) => {
    const set = new Set();
    for (let i = toDaysAgo; i <= fromDaysAgo; i++) {
      const s = usersByDay.get(dayKeyAgo(i));
      if (s) for (const u of s) set.add(u);
    }
    return set.size;
  };

  const active = {
    dau: distinctBetween(0, 0),
    dau_prev: distinctBetween(1, 1),
    wau: distinctBetween(6, 0),
    wau_prev: distinctBetween(13, 7),
    mau: distinctBetween(29, 0),
    mau_prev: distinctBetween(59, 30),
    period: distinctBetween(days - 1, 0),
  };

  // ---- Per-day series ------------------------------------------------------------
  const perDay = (sql, params) => {
    const m = new Map();
    for (const r of db.prepare(sql).all(...params)) m.set(r.day, r);
    return m;
  };
  const H = sqlTime(historyStart);
  const newUsers = perDay(
    `SELECT date(created_at, ?) AS day, COUNT(*) AS n FROM users
     WHERE role != 'admin' AND created_at >= ? GROUP BY day`,
    [mod, H]
  );
  const attempts = perDay(
    `SELECT date(created_at, ?) AS day, COUNT(*) AS n,
            AVG(CASE WHEN total > 0 THEN score * 100.0 / total END) AS pct
     FROM test_results WHERE created_at >= ? AND ${countedAttempt()} GROUP BY day`,
    [mod, H]
  );
  const allAi = [...AI_ACTIONS.explain, ...AI_ACTIONS.ask, ...AI_ACTIONS.translate];
  const ai = perDay(
    `SELECT date(created_at, ?) AS day, COUNT(*) AS n FROM user_logs
     WHERE created_at >= ? AND action IN (${placeholders(allAi)}) GROUP BY day`,
    [mod, H, ...allAi]
  );
  const starts = perDay(
    `SELECT date(created_at, ?) AS day, COUNT(*) AS n FROM user_logs
     WHERE created_at >= ? AND action = 'test.start' AND ${countedEvent()} GROUP BY day`,
    [mod, H]
  );

  const seriesFor = (count) => {
    const out = [];
    for (let i = count - 1; i >= 0; i--) {
      const day = dayKeyAgo(i);
      const a = attempts.get(day);
      out.push({
        day,
        active: usersByDay.get(day)?.size || 0,
        new_users: newUsers.get(day)?.n || 0,
        attempts: a?.n || 0,
        avg_pct: a?.pct != null ? Math.round(a.pct) : null,
        starts: starts.get(day)?.n || 0,
        ai: ai.get(day)?.n || 0,
      });
    }
    return out;
  };
  const series = seriesFor(days);
  const heat = seriesFor(HEAT_DAYS).map(({ day, active: n, attempts: a }) => ({ day, active: n, attempts: a }));

  // ---- Totals with real deltas ---------------------------------------------------
  const one = (sql, ...params) => db.prepare(sql).get(...params);
  const users = one(
    `SELECT COUNT(*) AS total,
            SUM(email_verified = 1) AS verified,
            SUM(is_blocked = 1) AS blocked,
            SUM(created_at >= ?) AS new_period,
            SUM(created_at >= ? AND created_at < ?) AS new_prev
     FROM users WHERE role != 'admin'`,
    P, PP, P
  );
  const tests = one(
    `SELECT COUNT(*) AS total, SUM(created_at >= ?) AS new_period, SUM(created_at >= ? AND created_at < ?) AS new_prev,
            SUM(is_blocked = 1) AS blocked
     FROM tests`,
    P, PP, P
  );
  const questions = one('SELECT COUNT(*) AS total FROM questions').total;
  const att = one(
    `SELECT COUNT(*) AS total,
            SUM(created_at >= ?) AS period,
            SUM(created_at >= ? AND created_at < ?) AS prev,
            AVG(CASE WHEN created_at >= ? AND total > 0 THEN score * 100.0 / total END) AS avg_period,
            AVG(CASE WHEN created_at >= ? AND created_at < ? AND total > 0 THEN score * 100.0 / total END) AS avg_prev,
            SUM(CASE WHEN created_at >= ? THEN time_spent ELSE 0 END) AS time_period
     FROM test_results WHERE ${countedAttempt()}`,
    P, PP, P, P, PP, P, P
  );
  const startCounts = one(
    `SELECT SUM(created_at >= ?) AS period, SUM(created_at >= ? AND created_at < ?) AS prev
     FROM user_logs WHERE action = 'test.start' AND created_at >= ? AND ${countedEvent()}`,
    P, PP, P, PP
  );
  const finishPeriod = one(
    `SELECT COUNT(*) AS n FROM user_logs WHERE action = 'test.finish' AND created_at >= ? AND ${countedEvent()}`, P
  ).n;

  // ---- Popular tests ---------------------------------------------------------------
  const popular = db
    .prepare(
      `SELECT r.test_id, t.title, t.university, t.is_blocked,
              COUNT(*) AS attempts, COUNT(DISTINCT r.user_id) AS users,
              ROUND(AVG(CASE WHEN r.total > 0 THEN r.score * 100.0 / r.total END)) AS avg_pct,
              (SELECT COUNT(*) FROM user_logs l WHERE l.test_id = r.test_id AND l.action = 'test.start' AND l.created_at >= ? AND ${countedEvent('l')}) AS starts,
              MAX(r.created_at) AS last_at
       FROM test_results r JOIN tests t ON t.id = r.test_id
       WHERE r.created_at >= ? AND ${countedAttempt('r')}
       GROUP BY r.test_id
       ORDER BY attempts DESC, users DESC
       LIMIT 10`
    )
    .all(P, P);

  const modes = db
    .prepare(
      `SELECT mode, COUNT(*) AS attempts,
              ROUND(AVG(CASE WHEN total > 0 THEN score * 100.0 / total END)) AS avg_pct
       FROM test_results WHERE created_at >= ? AND ${countedAttempt()} GROUP BY mode ORDER BY attempts DESC`
    )
    .all(P);

  // ---- AI usage --------------------------------------------------------------------
  const aiCount = (actions, from, to) =>
    one(
      `SELECT COUNT(*) AS n FROM user_logs WHERE action IN (${placeholders(actions)}) AND created_at >= ?${to ? ' AND created_at < ?' : ''}`,
      ...actions, from, ...(to ? [to] : [])
    ).n;
  const uploads = one(
    `SELECT SUM(status = 'success') AS ok, SUM(status = 'error') AS errors,
            SUM(CASE WHEN json_valid(details) THEN COALESCE(json_extract(details, '$.tokens.total_tokens'), 0) ELSE 0 END) AS tokens
     FROM ai_logs WHERE created_at >= ?`,
    P
  );
  const aiUsage = {
    explain: aiCount(AI_ACTIONS.explain, P),
    ask: aiCount(AI_ACTIONS.ask, P),
    translate: aiCount(AI_ACTIONS.translate, P),
    errors: aiCount(['ai.error'], P),
    total_prev: aiCount(allAi, PP, P),
    anon: aiCount(['anon_explain_ai', 'anon_question_ask', 'anon_translate'], P),
    uploads_ok: uploads.ok || 0,
    uploads_error: uploads.errors || 0,
    upload_tokens: uploads.tokens || 0,
  };

  // ---- People ------------------------------------------------------------------------
  const topUsers = db
    .prepare(
      `SELECT u.id, u.username, u.last_seen_at, COUNT(*) AS attempts,
              ROUND(AVG(CASE WHEN r.total > 0 THEN r.score * 100.0 / r.total END)) AS avg_pct,
              COUNT(DISTINCT r.test_id) AS tests, MAX(r.created_at) AS last_at
       FROM test_results r JOIN users u ON u.id = r.user_id AND u.role != 'admin'
       WHERE r.created_at >= ? AND ${countedAttempt('r')}
       GROUP BY u.id ORDER BY attempts DESC LIMIT 8`
    )
    .all(P);
  const recentUsers = db
    .prepare(
      `SELECT id, username, email_verified, created_at FROM users
       WHERE role != 'admin' ORDER BY created_at DESC, id DESC LIMIT 6`
    )
    .all();

  const security = one(
    `SELECT SUM(action IN ('login_failed', 'login_blocked')) AS failed_logins,
            SUM(user_id IS NULL AND action NOT IN ('login_failed', 'login_blocked')) AS anon_actions,
            SUM(action = 'login') AS logins
     FROM user_logs WHERE created_at >= ?`,
    P
  );
  const pending = one('SELECT COUNT(*) AS n FROM pending_questions').n;
  const inProgress = one(`SELECT COUNT(*) AS n FROM test_progress WHERE ${countedAttempt()}`).n;

  return {
    range: { days, tz, from: localDayKey(periodStart + 12 * 3600000, tz), to: localDayKey(todayStart + 12 * 3600000, tz) },
    active,
    users: {
      total: users.total || 0,
      verified: users.verified || 0,
      blocked: users.blocked || 0,
      new_period: users.new_period || 0,
      new_prev: users.new_prev || 0,
    },
    tests: {
      total: tests.total || 0,
      blocked: tests.blocked || 0,
      new_period: tests.new_period || 0,
      new_prev: tests.new_prev || 0,
      questions,
    },
    attempts: {
      total: att.total || 0,
      period: att.period || 0,
      prev: att.prev || 0,
      avg_pct: att.avg_period != null ? Math.round(att.avg_period) : null,
      avg_pct_prev: att.avg_prev != null ? Math.round(att.avg_prev) : null,
      time_period: att.time_period || 0,
      starts: startCounts.period || 0,
      starts_prev: startCounts.prev || 0,
      finishes: finishPeriod,
      in_progress: inProgress,
    },
    ai: aiUsage,
    ai_cost: costStats(db, { P, PP, dayKeys: series.map((s) => s.day), mod }),
    security: {
      failed_logins: security.failed_logins || 0,
      anon_actions: security.anon_actions || 0,
      logins: security.logins || 0,
    },
    pending,
    series,
    heat,
    popular_tests: popular,
    modes,
    top_users: topUsers,
    recent_users: recentUsers,
  };
}

// ---- Event journal -----------------------------------------------------------------

function parseDetails(raw) {
  try {
    const d = JSON.parse(raw || '{}');
    return d && typeof d === 'object' ? d : {};
  } catch {
    return {};
  }
}

/**
 * Filters: group (EVENT_GROUPS key or 'admin'), kind (AI_KINDS key, only with group=ai), action, user_id, user (name/email text), anon,
 * test_id, test (title text), from/to (local dates).
 */
function buildEventFilter(q, tz, { skipGroup = false, hideStaff = false } = {}) {
  const where = hideStaff ? ['ul.is_staff = 0'] : [];
  const params = [];
  if (!skipGroup) {
    if (q.action) {
      where.push('ul.action = ?');
      params.push(String(q.action));
    } else if (q.group === 'admin') {
      where.push("ul.action LIKE 'admin\\_%' ESCAPE '\\'");
    } else if (q.group && EVENT_GROUPS[q.group]) {
      const actions = (q.group === 'ai' && Object.hasOwn(AI_KINDS, q.kind) && AI_KINDS[q.kind]) || EVENT_GROUPS[q.group];
      where.push(`ul.action IN (${placeholders(actions)})`);
      params.push(...actions);
    }
  }
  const uid = parseInt(q.user_id, 10);
  if (Number.isInteger(uid) && uid > 0) {
    where.push('ul.user_id = ?');
    params.push(uid);
  } else if (q.anon === '1') {
    where.push('ul.user_id IS NULL');
  } else if (q.user && String(q.user).trim()) {
    const text = String(q.user);
    where.push('ul.user_id IN (SELECT id FROM users WHERE INSTR(FOLD(username), FOLD(?)) > 0 OR INSTR(FOLD(email), FOLD(?)) > 0)');
    params.push(text, text);
  }
  const tid = parseInt(q.test_id, 10);
  if (Number.isInteger(tid) && tid > 0) {
    where.push('ul.test_id = ?');
    params.push(tid);
  } else if (q.test && String(q.test).trim()) {
    const text = String(q.test);
    where.push(`(ul.test_id IN (SELECT id FROM tests WHERE INSTR(FOLD(title), FOLD(?)) > 0)
      OR INSTR(FOLD(CASE WHEN json_valid(ul.details) THEN json_extract(ul.details, '$.title') END), FOLD(?)) > 0)`);
    params.push(text, text);
  }
  const from = localDateBound(q.from, tz);
  if (from) {
    where.push('ul.created_at >= ?');
    params.push(from);
  }
  const to = localDateBound(q.to, tz, true);
  if (to) {
    where.push('ul.created_at < ?');
    params.push(to);
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

/** What happened to an attempt that a test.start began: finished (with result), in progress or dropped. */
function attemptOutcome(db, ev) {
  if (!ev.user_id || !ev.test_id) return null;
  const mode = ev.details.mode || 'normal';
  const next = db
    .prepare(
      `SELECT created_at FROM user_logs
       WHERE user_id = ? AND test_id = ? AND action = 'test.start' AND id > ?
       ORDER BY id LIMIT 1`
    )
    .get(ev.user_id, ev.test_id, ev.id);
  const result = db
    .prepare(
      `SELECT id, score, total, time_spent, created_at FROM test_results
       WHERE user_id = ? AND test_id = ? AND mode = ? AND created_at >= ?${next ? ' AND created_at <= ?' : ''}
       ORDER BY id LIMIT 1`
    )
    .get(ev.user_id, ev.test_id, mode, ev.created_at, ...(next ? [next.created_at] : []));
  if (result) {
    return {
      status: 'finished',
      result_id: result.id,
      score: result.score,
      total: result.total,
      pct: result.total ? Math.round((result.score / result.total) * 100) : 0,
      time_spent: result.time_spent,
      finished_at: result.created_at,
    };
  }
  if (!next) {
    const p = db
      .prepare('SELECT answered, total, mode, updated_at FROM test_progress WHERE user_id = ? AND test_id = ?')
      .get(ev.user_id, ev.test_id);
    if (p && p.mode === mode) {
      return { status: 'in_progress', answered: p.answered, total: p.total, updated_at: p.updated_at };
    }
  }
  return { status: 'dropped' };
}

/** hideStaff: without the work of the admin and moderators, for moderators who may open the journal. */
function listEvents(db, q, tz, { hideStaff = false } = {}) {
  const limit = Math.min(100, Math.max(10, parseInt(q.limit, 10) || 50));
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const filter = buildEventFilter(q, tz, { hideStaff });

  const total = db.prepare(`SELECT COUNT(*) AS n FROM user_logs ul ${filter.sql}`).get(...filter.params).n;
  const rows = db
    .prepare(
      `SELECT ul.id, ul.user_id, ul.action, ul.test_id, ul.details, ul.ip, ul.created_at,
              u.username, u.email, u.role,
              t.title AS test_title, t.is_blocked AS test_blocked
       FROM user_logs ul
       LEFT JOIN users u ON u.id = ul.user_id
       LEFT JOIN tests t ON t.id = ul.test_id
       ${filter.sql}
       ORDER BY ul.created_at DESC, ul.id DESC LIMIT ? OFFSET ?`
    )
    .all(...filter.params, limit, (page - 1) * limit);

  const events = rows.map((r) => {
    const details = parseDetails(r.details);
    const ev = {
      id: r.id,
      action: r.action,
      created_at: r.created_at,
      ip: r.ip,
      user: r.user_id
        ? { id: r.user_id, username: r.username, email: r.email, role: r.role, deleted: r.username == null }
        : null,
      test: r.test_id
        ? { id: r.test_id, title: r.test_title || details.title || details.test_title || null, exists: r.test_title != null, blocked: !!r.test_blocked }
        : null,
      details,
    };
    if (r.action === 'test.start') {
      ev.attempt = attemptOutcome(db, { id: r.id, user_id: r.user_id, test_id: r.test_id, created_at: r.created_at, details });
    }
    return ev;
  });

  // Counts by group for the filter chips (same filters, any type)
  const facetFilter = buildEventFilter(q, tz, { skipGroup: true, hideStaff });
  const byAction = db
    .prepare(`SELECT ul.action, COUNT(*) AS n FROM user_logs ul ${facetFilter.sql} GROUP BY ul.action`)
    .all(...facetFilter.params);
  const groups = { all: 0, admin: 0 };
  for (const g of Object.keys(EVENT_GROUPS)) groups[g] = 0;
  const aiKinds = {};
  for (const k of Object.keys(AI_KINDS)) aiKinds[k] = 0;
  for (const { action, n } of byAction) {
    groups.all += n;
    if (action.startsWith('admin_')) groups.admin += n;
    for (const [g, list] of Object.entries(EVENT_GROUPS)) if (list.includes(action)) groups[g] += n;
    for (const [k, list] of Object.entries(AI_KINDS)) if (list.includes(action)) aiKinds[k] += n;
  }

  // Names for the active user/test filter chips
  const uid = parseInt(q.user_id, 10);
  const tid = parseInt(q.test_id, 10);
  const filterUser = Number.isInteger(uid) && uid > 0
    ? db.prepare('SELECT id, username, email FROM users WHERE id = ?').get(uid) || { id: uid, username: null }
    : null;
  const filterTest = Number.isInteger(tid) && tid > 0
    ? db.prepare('SELECT id, title FROM tests WHERE id = ?').get(tid) || { id: tid, title: null }
    : null;

  return {
    events,
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    limit,
    groups,
    ai_kinds: aiKinds,
    actions: byAction.map((a) => a.action).sort(),
    filter_user: filterUser,
    filter_test: filterTest,
  };
}

module.exports = {
  overview, listEvents, parseTz, EVENT_GROUPS,
  localDayKey, localDateBound, parseDetails, localMidnightUtc, sqlTime, tzModifier,
};
