const { getDB } = require('../db/init');
const { isModerator } = require('./permissions');
const { cleanQuestion, syncTestType } = require('./questionTypes');
const { forgetChecks } = require('./answerCheck');
const { localDateBound, parseDetails } = require('./adminStats');

/**
 * What moderators did (table mod_log), for the admin only. Unlike the general journal (eventLog.js)
 * it keeps the whole content before and after a change: the admin compares them, and «Вернуть как
 * было» restores from the same `before`, there is no second copy. Nothing in the API deletes entries;
 * old ones go away by themselves (purge).
 *
 * Actions of ordinary users and of the admin are not written here, except handing out rights.
 */

// Action keys grouped for the filter; labels: frontend/src/pages/admin/modActions.ts
const MOD_GROUPS = {
  edits: ['test.update', 'question.edit', 'question.add', 'question.skip', 'test.append'],
  deletes: ['test.delete', 'question.delete', 'user.delete'],
  blocks: ['test.block', 'test.unblock', 'user.block', 'user.unblock'],
  site: ['patch_note.add', 'patch_note.edit', 'patch_note.delete', 'university.add', 'university.delete', 'folder.rename'],
  views: ['view'],
  denied: ['denied'],
  rights: ['rights'],
};

const KEEP_VIEWS = '-90 days';
const KEEP_REST = '-1 year';
// Pages of a list and refreshes are one visit to the section
const VIEW_GAP = '-10 minutes';
const MAX_TEXT = 200;

const cut = (s) => {
  const text = String(s ?? '');
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
};
const toJson = (v) => (v == null ? null : JSON.stringify(v));

/** A questions / pending_questions row with parsed lists: the content only. */
function questionContent(row) {
  return {
    type: row.type,
    text: row.text,
    options: JSON.parse(row.options),
    ...(row.correct_answers != null && { correct_answers: JSON.parse(row.correct_answers) }),
  };
}

/** The whole test before it is deleted. */
function testSnapshot(testId) {
  const db = getDB();
  const test = db
    .prepare(
      `SELECT t.id, t.title, t.university, t.access_type, t.is_blocked, t.created_at, t.author_id, u.username AS author_name,
              (SELECT COUNT(*) FROM test_results r WHERE r.test_id = t.id) AS results
       FROM tests t LEFT JOIN users u ON u.id = t.author_id WHERE t.id = ?`
    )
    .get(testId);
  const rows = (table) => db.prepare(`SELECT * FROM ${table} WHERE test_id = ? ORDER BY id`).all(testId);
  return {
    test,
    questions: rows('questions')
      .sort((a, b) => a.order_num - b.order_num || a.id - b.id)
      .map((q) => ({ id: q.id, ...questionContent(q) })),
    pending: rows('pending_questions').map(questionContent),
  };
}

/**
 * Never throws, like logEvent: a failed write must not break the request.
 * @param {object} e
 * @param {{ id: number, username: string }} e.user  who did it
 * @param {string} e.action                          a key from MOD_GROUPS
 * @param {string|null} [e.ip]
 * @param {{ id: number, title: string, author_id: number }} [e.test]
 * @param {object} [e.details]                       small facts for the list
 * @param {object} [e.before] @param {object} [e.after]  full content, opened on demand
 */
function write({ user, ip = null, action, test = null, details = {}, before = null, after = null }) {
  try {
    getDB()
      .prepare(
        `INSERT INTO mod_log (user_id, user_name, action, test_id, test_title, is_foreign, details, before, after, ip)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        user.id, user.username, action, test?.id ?? null, test?.title ?? null,
        test && test.author_id !== user.id ? 1 : 0, JSON.stringify(details), toJson(before), toJson(after), ip
      );
  } catch (err) {
    console.error('[modLog] failed to log', action, err.message);
  }
}

/** Writes the entry only if the person is a moderator. */
function logMod(entry) {
  if (isModerator(entry.user)) write(entry);
}

const logModRequest = (req, action, entry = {}) => logMod({ user: req.user, ip: req.ip, action, ...entry });

/** The admin gave or took rights. */
const logRights = (req, details) => write({ user: req.user, ip: req.ip, action: 'rights', details });

// ---- Shapes used by several routes -------------------------------------------------

function logQuestionEdit(req, test, questionId, before, after) {
  const fields = ['type', 'text', 'options', 'correct_answers'].filter(
    (k) => JSON.stringify(before[k]) !== JSON.stringify(after[k])
  );
  if (fields.length === 0) return;
  logModRequest(req, 'question.edit', {
    test, before, after, details: { question_id: questionId, question: cut(after.text), fields },
  });
}

/** Only the fields that changed are kept. */
function changedFields(before, after) {
  const fields = Object.keys(after).filter((k) => before[k] !== after[k]);
  const pick = (o) => Object.fromEntries(fields.map((k) => [k, o[k]]));
  return fields.length ? { fields, before: pick(before), after: pick(after) } : null;
}

function logFieldEdit(req, action, { before, after, details = {}, test = null }) {
  const change = changedFields(before, after);
  if (!change) return;
  logModRequest(req, action, {
    test, before: change.before, after: change.after, details: { ...details, fields: change.fields },
  });
}

/** Questions added to a test from files or a comparison: the texts are enough, the test holds the rest. */
function logAppend({ user, ip, testId, confirmed, pending, details }) {
  if (!isModerator(user)) return;
  const test = getDB().prepare('SELECT id, title, author_id FROM tests WHERE id = ?').get(testId);
  write({
    user, ip, action: 'test.append', test,
    details: { ...details, added: confirmed.length, pending: pending.length },
    after: { added: [...confirmed, ...pending].map((q) => cut(q.text)) },
  });
}

// ---- Views and refusals --------------------------------------------------------------

/** Middleware for the main GET of an admin section. */
function logView(section) {
  return (req, res, next) => {
    if (isModerator(req.user)) {
      const recent = getDB()
        .prepare(
          `SELECT 1 FROM mod_log WHERE user_id = ? AND action = 'view' AND created_at > datetime('now', ?)
             AND json_extract(details, '$.section') = ?`
        )
        .get(req.user.id, VIEW_GAP, section);
      if (!recent) logModRequest(req, 'view', { details: { section } });
    }
    next();
  };
}

/** For a refusal that is answered as «не найдено», so that logDenials still records it. */
function markDenied(res) {
  res.locals.denied = true;
}

/**
 * Middleware for the whole API: writes down every refusal (403) a moderator gets, with the text they saw.
 * req.user appears later, in the route, so it is read when the response is ready.
 */
function logDenials(req, res, next) {
  const json = res.json.bind(res);
  res.json = (body) => {
    if ((res.statusCode === 403 && body?.code !== 'EMAIL_NOT_VERIFIED') || res.locals.denied) {
      try {
        recordDenial(req, body);
      } catch (err) {
        console.error('[modLog] failed to log a refusal', err.message);
      }
    }
    return json(body);
  };
  next();
}

function recordDenial(req, body) {
  if (!isModerator(req.user)) return;
  const path = req.originalUrl.split('?')[0];
  const id = (re) => Number(path.match(re)?.[1]) || null;
  const db = getDB();
  const testId = id(/\/tests\/(\d+)/) || (/^\/api\/compare\/[^/]+\/append$/.test(path) && Number(req.body?.test_id)) || null;
  const test = testId ? db.prepare('SELECT id, title, author_id FROM tests WHERE id = ?').get(testId) : null;
  const userId = id(/\/admin\/users\/(\d+)/);
  const target = userId ? db.prepare('SELECT id, username FROM users WHERE id = ?').get(userId) : null;
  logModRequest(req, 'denied', {
    test,
    details: {
      method: req.method, path: cut(path), error: body?.error,
      ...(target && { target_id: target.id, target_name: target.username }),
    },
  });
}

// ---- Reading -------------------------------------------------------------------------

function buildFilter(q, tz, { skipGroup = false } = {}) {
  const where = [];
  const params = [];
  if (!skipGroup && Object.hasOwn(MOD_GROUPS, q.group ?? '')) {
    const actions = MOD_GROUPS[q.group];
    where.push(`m.action IN (${actions.map(() => '?').join(',')})`);
    params.push(...actions);
  }
  const uid = Number(q.user_id);
  if (Number.isInteger(uid) && uid > 0) {
    // The person's own actions and the rights they were given
    where.push(`(m.user_id = ? OR (m.action = 'rights' AND json_extract(m.details, '$.target_id') = ?))`);
    params.push(uid, uid);
  }
  if (q.foreign === '1') where.push('m.is_foreign = 1');
  const from = localDateBound(q.from, tz);
  if (from) {
    where.push('m.created_at >= ?');
    params.push(from);
  }
  const to = localDateBound(q.to, tz, true);
  if (to) {
    where.push('m.created_at < ?');
    params.push(to);
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

const ENTRY_COLUMNS = `
  m.id, m.user_id, COALESCE(u.username, m.user_name) AS username, u.id IS NULL AS user_deleted, m.action,
  m.test_id, COALESCE(t.title, m.test_title) AS test_title, t.id IS NOT NULL AS test_exists, m.is_foreign,
  m.details, m.ip, m.created_at, m.restored_at, m.before IS NOT NULL OR m.after IS NOT NULL AS has_content`;
const ENTRY_FROM = 'FROM mod_log m LEFT JOIN users u ON u.id = m.user_id LEFT JOIN tests t ON t.id = m.test_id';

const entryView = (r) => ({
  id: r.id,
  action: r.action,
  created_at: r.created_at,
  ip: r.ip,
  user: { id: r.user_id, username: r.username, deleted: !!r.user_deleted },
  test: r.test_id ? { id: r.test_id, title: r.test_title, exists: !!r.test_exists, foreign: !!r.is_foreign } : null,
  details: parseDetails(r.details),
  has_content: !!r.has_content,
  can_restore: Object.hasOwn(RESTORE, r.action) && !r.restored_at,
  restored_at: r.restored_at,
});

function listModLog(q, tz) {
  const db = getDB();
  const limit = 50;
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const filter = buildFilter(q, tz);
  const total = db.prepare(`SELECT COUNT(*) AS n FROM mod_log m ${filter.sql}`).get(...filter.params).n;
  const entries = db
    .prepare(`SELECT ${ENTRY_COLUMNS} ${ENTRY_FROM} ${filter.sql} ORDER BY m.id DESC LIMIT ? OFFSET ?`)
    .all(...filter.params, limit, (page - 1) * limit)
    .map(entryView);

  const facet = buildFilter(q, tz, { skipGroup: true });
  const groups = Object.fromEntries(['all', ...Object.keys(MOD_GROUPS)].map((g) => [g, 0]));
  for (const { action, n } of db.prepare(`SELECT m.action, COUNT(*) AS n FROM mod_log m ${facet.sql} GROUP BY m.action`).all(...facet.params)) {
    groups.all += n;
    for (const [g, list] of Object.entries(MOD_GROUPS)) if (list.includes(action)) groups[g] += n;
  }

  // For the filter by person: current moderators and everyone who has entries, even if deleted or without rights now
  const people = db
    .prepare(
      `SELECT id, username FROM users WHERE role != 'admin' AND permissions != '[]'
       UNION
       SELECT m.user_id, COALESCE(u.username, m.user_name) FROM mod_log m LEFT JOIN users u ON u.id = m.user_id
       WHERE m.id IN (SELECT MAX(id) FROM mod_log WHERE action != 'rights' GROUP BY user_id)`
    )
    .all()
    .sort((a, b) => a.username.localeCompare(b.username, 'ru'));

  return { entries, total, page, pages: Math.max(1, Math.ceil(total / limit)), groups, people };
}

/** One entry with the full content, or null. */
function getModEntry(id) {
  const row = getDB().prepare(`SELECT ${ENTRY_COLUMNS}, m.before, m.after ${ENTRY_FROM} WHERE m.id = ?`).get(id);
  return row ? { ...entryView(row), before: JSON.parse(row.before), after: JSON.parse(row.after) } : null;
}

// ---- «Вернуть как было» ----------------------------------------------------------------

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const gone = (error) => ({ status: 409, error });
/** Needs a second, conscious click: { force: true }. */
const confirmFirst = (error) => ({ status: 409, error, code: 'CONFIRM' });

function saveQuestion(id, q) {
  getDB()
    .prepare('UPDATE questions SET type = ?, text = ?, options = ?, correct_answers = ? WHERE id = ?')
    .run(q.type, q.text, JSON.stringify(q.options), JSON.stringify(q.correct_answers), id);
}

/** Puts back the changed columns of one row. `table` and the columns come from this file and the log, never from a request. */
function restoreFields(entry, { table, id, columns, missing }, force) {
  const db = getDB();
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  if (!row) return gone(missing);
  const fields = columns.filter((c) => Object.hasOwn(entry.before, c));
  if (!force && fields.some((f) => row[f] !== entry.after[f])) {
    return confirmFirst('После этой правки данные изменили ещё раз. Если вернуть, более новая правка пропадёт.');
  }
  db.prepare(`UPDATE ${table} SET ${fields.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`).run(...fields.map((f) => entry.before[f]), id);
  return null;
}

const NO_TEST = 'Этот тест уже удалён';

/** Each returns null when done, otherwise { status, error, code? }. */
const RESTORE = {
  'question.edit'(entry, force) {
    const db = getDB();
    const id = entry.details.question_id;
    const row = db.prepare('SELECT * FROM questions WHERE id = ? AND test_id = ?').get(id, entry.test.id);
    if (!row) return gone(entry.test.exists ? 'Этот вопрос уже удалён. Верните его из записи об удалении.' : NO_TEST);
    if (!force && !same(questionContent(row), entry.after)) {
      return confirmFirst('После этой правки вопрос изменили ещё раз. Если вернуть, более новая правка пропадёт.');
    }
    saveQuestion(id, entry.before);
    forgetChecks(id);
    syncTestType(db, entry.test.id);
    return null;
  },
  'question.delete'(entry, force) {
    const db = getDB();
    if (!entry.test.exists) return gone(NO_TEST);
    const { question, error } = cleanQuestion(entry.before);
    if (error) return gone(error);
    const id = entry.details.question_id;
    if (db.prepare('SELECT 1 FROM questions WHERE id = ?').get(id)) return gone('Этот вопрос уже есть в тесте');
    if (!force && db.prepare('SELECT 1 FROM questions WHERE test_id = ? AND text = ?').get(entry.test.id, question.text)) {
      return confirmFirst('Вопрос с таким текстом в тесте уже есть. Если вернуть, их станет два.');
    }
    // The old id is free (AUTOINCREMENT) and saved results refer to it
    db.prepare('INSERT INTO questions (id, test_id, type, text, options, correct_answers, order_num) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      id, entry.test.id, question.type, question.text, JSON.stringify(question.options),
      JSON.stringify(question.correct_answers), entry.details.order_num
    );
    syncTestType(db, entry.test.id);
    return null;
  },
  'test.update': (entry, force) =>
    restoreFields(entry, { table: 'tests', id: entry.test.id, columns: ['title', 'university', 'access_type'], missing: NO_TEST }, force),
  'patch_note.edit': (entry, force) =>
    restoreFields(entry, { table: 'patch_notes', id: entry.details.note_id, columns: ['title', 'body', 'is_visible'], missing: 'Этот патч-нот уже удалён' }, force),
  'folder.rename': (entry, force) =>
    restoreFields(entry, { table: 'test_folders', id: entry.details.folder_id, columns: ['name'], missing: 'Этой папки уже нет' }, force),
};

/** Returns { entry } or { status, error, code? }. */
function restoreModEntry(id, force) {
  const db = getDB();
  const entry = getModEntry(id);
  if (!entry) return { status: 404, error: 'Запись не найдена' };
  if (entry.restored_at) return gone('Эту правку уже вернули');
  if (!entry.can_restore) return { status: 400, error: 'Это действие нельзя вернуть' };
  db.exec('BEGIN');
  try {
    const problem = RESTORE[entry.action](entry, force);
    if (problem) {
      db.exec('ROLLBACK');
      return problem;
    }
    db.prepare('UPDATE mod_log SET restored_at = CURRENT_TIMESTAMP WHERE id = ?').run(entry.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { entry: getModEntry(id) };
}

// ---- Keeping it small ------------------------------------------------------------------

function purge() {
  try {
    getDB()
      .prepare(`DELETE FROM mod_log WHERE created_at < datetime('now', ?) OR (action = 'view' AND created_at < datetime('now', ?))`)
      .run(KEEP_REST, KEEP_VIEWS);
  } catch (err) {
    console.error('[modLog] failed to purge', err.message);
  }
}

/** Removes old entries now and then once a day. */
function startModLogPurge() {
  purge();
  setInterval(purge, 24 * 60 * 60 * 1000).unref();
}

module.exports = {
  cut, questionContent, testSnapshot, logModRequest, logRights, logQuestionEdit, logFieldEdit, logAppend,
  logView, logDenials, markDenied, listModLog, getModEntry, restoreModEntry, startModLogPurge,
};
