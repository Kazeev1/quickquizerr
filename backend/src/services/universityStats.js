/**
 * Numbers per university for the admin tab «Вузы», taken from the tests that name it.
 * Case, «ё» and outer spaces in the name do not matter. Days are the admin's local days (see adminStats.js).
 * Guests count in attempts, but not in users. «Работа над ошибками» is not counted.
 */

const { countedAttempt } = require('./countedAttempts');
const { localDayKey, localMidnightUtc, sqlTime, tzModifier } = require('./adminStats');

function universityStats(db, { days, tz, withPrivate, now = Date.now() }) {
  const from = sqlTime(localMidnightUtc(tz, days - 1, now));
  const dayKeys = [];
  for (let i = days - 1; i >= 0; i--) dayKeys.push(localDayKey(localMidnightUtc(tz, i, now) + 12 * 3600000, tz));

  const tests = `t AS MATERIALIZED (
    SELECT id, TRIM(university) AS name, FOLD(university) AS key FROM tests
    ${withPrivate ? '' : "WHERE access_type = 'public'"})`;
  const numbers = `COUNT(*) AS attempts, COUNT(DISTINCT r.user_id) AS users,
    ROUND(AVG(CASE WHEN r.total > 0 THEN r.score * 100.0 / r.total END)) AS avg_pct`;
  const attempts = `FROM t JOIN test_results r ON r.test_id = t.id
    WHERE r.created_at >= ? AND ${countedAttempt('r')}`;
  const day = 'date(r.created_at, ?) AS day';
  const mod = tzModifier(tz);

  // With MIN(id) SQLite takes `name` from the same row: the spelling of the oldest test
  const groups = db.prepare(`WITH ${tests} SELECT key, name, MIN(id) AS first_id, COUNT(*) AS tests FROM t GROUP BY key`).all();
  const period = db.prepare(`WITH ${tests} SELECT t.key, ${numbers} ${attempts} GROUP BY t.key`).all(from);
  const byDay = db.prepare(`WITH ${tests} SELECT t.key, ${day}, ${numbers} ${attempts} GROUP BY t.key, day`).all(mod, from);
  const all = db.prepare(`WITH ${tests} SELECT ${numbers} ${attempts}`).get(from);
  const allByDay = db.prepare(`WITH ${tests} SELECT ${day}, ${numbers} ${attempts} GROUP BY day`).all(mod, from);

  const listed = new Map(db.prepare('SELECT name, FOLD(name) AS key FROM universities ORDER BY id').all().map((u) => [u.key, u.name]));
  // The list first, then the rest by their oldest test. Charts give colours by this order, so it must not
  // depend on the period or on the numbers.
  const place = new Map([...listed.keys()].map((key, i) => [key, i]));
  groups.sort((a, b) => (place.get(a.key) ?? place.size) - (place.get(b.key) ?? place.size) || a.first_id - b.first_id);
  const periodByKey = new Map(period.map((r) => [r.key, r]));
  const daysByKey = new Map();
  for (const { key, ...rest } of byDay) {
    if (!daysByKey.has(key)) daysByKey.set(key, []);
    daysByKey.get(key).push(rest);
  }

  return {
    days: dayKeys,
    all: { tests: groups.reduce((n, g) => n + g.tests, 0), ...all, by_day: allByDay },
    // name is null for the tests without a university; by_day has only the days with attempts
    universities: groups.map((g) => {
      const p = periodByKey.get(g.key);
      return {
        key: g.key,
        name: g.key ? listed.get(g.key) || g.name : null,
        tests: g.tests,
        attempts: p?.attempts || 0,
        users: p?.users || 0,
        avg_pct: p?.avg_pct ?? null,
        by_day: daysByKey.get(g.key) || [],
      };
    }),
  };
}

module.exports = { universityStats };
