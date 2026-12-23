/**
 * What every OpenAI call cost: one row per API call in ai_usage (model, tokens in/out, who, what for),
 * and the money estimate for the admin «Обзор».
 *
 * Money is an estimate: tokens × list prices per 1M tokens (Standard tier, requests under 272K input).
 * Prices live here as defaults and can be changed without a deploy of code through env:
 *   OPENAI_PRICE_LUNA="0.10,0.01,0.50"   → input, cached input, output ($ per 1M tokens) of OPENAI_MODEL_LUNA
 *   OPENAI_PRICE_SOL="2.00,0.10,10.00"   → the same for OPENAI_MODEL_SOL
 *   OPENAI_PRICES='{"gpt-6.1-terra":[1,0.05,5]}'  → any other model by name
 */
const { getDB } = require('../db/init');

const MODEL_LUNA = process.env.OPENAI_MODEL_LUNA || 'gpt-6-luna';
const MODEL_SOL = process.env.OPENAI_MODEL_SOL || 'gpt-6.2-sol';

// $ per 1M tokens: [input, cached input, output]. Source: developers.openai.com/api/docs/pricing (checked 2026-12-20).
const DEFAULT_PRICES = {
  'gpt-6-luna': [0.10, 0.01, 0.50],
  'gpt-6.2-sol': [2.00, 0.10, 10.00],
  'gpt-6.1-terra': [1.00, 0.05, 5.00],
  'gpt-6.3-astra': [8.00, 0.40, 40.00],
  'gpt-4.1-nano': [0.10, 0.025, 0.40], // uploads made before the Luna/Sol split
};

/** Request kinds, as stored in ai_usage.kind */
const KINDS = ['extract', 'compare', 'explain', 'ask', 'translate', 'check'];

function parsePriceList(raw) {
  if (raw == null || raw === '') return null;
  const nums = (Array.isArray(raw) ? raw : String(raw).split(/[,;\s]+/)).map(Number);
  if (nums.length === 2) nums.splice(1, 0, nums[0]); // "in,out": cached input priced as input
  if (nums.length !== 3 || nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return nums;
}

function loadPrices() {
  const prices = { ...DEFAULT_PRICES };
  try {
    const extra = JSON.parse(process.env.OPENAI_PRICES || '{}');
    for (const [model, list] of Object.entries(extra)) {
      const p = parsePriceList(list);
      if (p) prices[model] = p;
    }
  } catch {
    console.warn('[aiUsage] OPENAI_PRICES is not valid JSON, ignored');
  }
  const luna = parsePriceList(process.env.OPENAI_PRICE_LUNA);
  if (luna) prices[MODEL_LUNA] = luna;
  const sol = parsePriceList(process.env.OPENAI_PRICE_SOL);
  if (sol) prices[MODEL_SOL] = sol;
  return prices;
}

const PRICES = loadPrices();

/** Price of a model; a dated snapshot ('gpt-6-luna-2026-08-15') takes the price of its base name. */
function priceFor(model) {
  if (!model) return null;
  if (PRICES[model]) return PRICES[model];
  const base = Object.keys(PRICES)
    .filter((k) => model.startsWith(`${k}-`))
    .sort((a, b) => b.length - a.length)[0];
  return base ? PRICES[base] : null;
}

/** $ for given tokens of one model; null when the model has no price. prompt includes cached. */
function costUsd(model, prompt = 0, cached = 0, completion = 0) {
  const p = priceFor(model);
  if (!p) return null;
  const fresh = Math.max(0, prompt - cached);
  return (fresh * p[0] + cached * p[1] + completion * p[2]) / 1_000_000;
}

/** Usage object of a chat.completions response → plain numbers */
function readUsage(usage) {
  return {
    prompt: usage?.prompt_tokens || 0,
    cached: usage?.prompt_tokens_details?.cached_tokens || usage?.cached_tokens || 0,
    completion: usage?.completion_tokens || 0,
  };
}

/**
 * Save one API call. meter: { userId, testId, kind }. Never throws: statistics must not break a request.
 */
function recordUsage(meter, model, usage) {
  if (!meter || !usage) return;
  try {
    const u = readUsage(usage);
    if (!u.prompt && !u.completion) return;
    const testId = Number(meter.testId);
    getDB()
      .prepare(
        `INSERT INTO ai_usage (user_id, test_id, kind, model, prompt_tokens, cached_tokens, completion_tokens)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        meter.userId || null,
        Number.isInteger(testId) && testId > 0 ? testId : null,
        KINDS.includes(meter.kind) ? meter.kind : 'other',
        String(model || 'unknown'),
        u.prompt, u.cached, u.completion
      );
  } catch (err) {
    console.error('[aiUsage] record failed:', err.message);
  }
}

/**
 * Money numbers for the admin «Обзор».
 * P / PP: SQL UTC bounds of this and the previous period; dayKeys: local days of the period, oldest first;
 * mod: SQLite modifier that turns UTC into the admin's local time.
 */
function costStats(db, { P, PP, dayKeys, mod }) {
  const sumRows = (rows) => {
    let usd = 0;
    let requests = 0;
    let prompt = 0;
    let cached = 0;
    let completion = 0;
    let unpriced = 0;
    for (const r of rows) {
      const c = costUsd(r.model, r.prompt, r.cached, r.completion);
      if (c == null) unpriced += r.n;
      else usd += c;
      requests += r.n;
      prompt += r.prompt;
      cached += r.cached;
      completion += r.completion;
    }
    return { usd, requests, prompt, cached, completion, unpriced };
  };
  const SUMS = `COUNT(*) AS n, SUM(prompt_tokens) AS prompt, SUM(cached_tokens) AS cached, SUM(completion_tokens) AS completion`;

  const cur = sumRows(db.prepare(`SELECT model, ${SUMS} FROM ai_usage WHERE created_at >= ? GROUP BY model`).all(P));
  const prev = sumRows(
    db.prepare(`SELECT model, ${SUMS} FROM ai_usage WHERE created_at >= ? AND created_at < ? GROUP BY model`).all(PP, P)
  );

  // Per day
  const byDay = new Map();
  for (const r of db
    .prepare(`SELECT date(created_at, ?) AS day, model, ${SUMS} FROM ai_usage WHERE created_at >= ? GROUP BY day, model`)
    .all(mod, P)) {
    if (!byDay.has(r.day)) byDay.set(r.day, []);
    byDay.get(r.day).push(r);
  }
  const series = dayKeys.map((day) => {
    const s = sumRows(byDay.get(day) || []);
    return { day, usd: s.usd, requests: s.requests };
  });

  // Per model
  const byModel = db
    .prepare(`SELECT model, ${SUMS} FROM ai_usage WHERE created_at >= ? GROUP BY model`)
    .all(P)
    .map((r) => {
      const usd = costUsd(r.model, r.prompt, r.cached, r.completion);
      const p = priceFor(r.model);
      return {
        model: r.model,
        role: r.model === MODEL_SOL ? 'sol' : r.model === MODEL_LUNA ? 'luna' : null,
        requests: r.n,
        prompt_tokens: r.prompt || 0,
        cached_tokens: r.cached || 0,
        completion_tokens: r.completion || 0,
        usd,
        price: p ? { input: p[0], cached: p[1], output: p[2] } : null,
      };
    })
    .sort((a, b) => (b.usd || 0) - (a.usd || 0));

  // Per kind (a kind can use several models: uploads go to Luna and Sol)
  const kindRows = db
    .prepare(`SELECT kind, model, ${SUMS} FROM ai_usage WHERE created_at >= ? GROUP BY kind, model`)
    .all(P);
  const kindMap = new Map();
  for (const r of kindRows) {
    if (!kindMap.has(r.kind)) kindMap.set(r.kind, []);
    kindMap.get(r.kind).push(r);
  }
  const byKind = [...kindMap.entries()]
    .map(([kind, rows]) => {
      const s = sumRows(rows);
      return { kind, requests: s.requests, usd: s.usd, prompt_tokens: s.prompt, completion_tokens: s.completion };
    })
    .sort((a, b) => b.usd - a.usd);

  // Who spent the most (anonymous requests together as one line)
  const userRows = db
    .prepare(
      `SELECT a.user_id, u.username, a.model, COUNT(*) AS n, SUM(a.prompt_tokens) AS prompt,
              SUM(a.cached_tokens) AS cached, SUM(a.completion_tokens) AS completion
       FROM ai_usage a LEFT JOIN users u ON u.id = a.user_id
       WHERE a.created_at >= ? GROUP BY a.user_id, a.model`
    )
    .all(P);
  const userMap = new Map();
  for (const r of userRows) {
    const key = r.user_id ?? 0;
    if (!userMap.has(key)) userMap.set(key, { id: r.user_id, username: r.username, rows: [] });
    userMap.get(key).rows.push(r);
  }
  const topUsers = [...userMap.values()]
    .map(({ id, username, rows }) => {
      const s = sumRows(rows);
      return { id, username: id ? username || `#${id}` : null, requests: s.requests, usd: s.usd };
    })
    .sort((a, b) => b.usd - a.usd)
    .slice(0, 8);

  // Uploads have tokens from their whole history (ai_logs); other kinds only since ai_usage appeared
  const since = db.prepare("SELECT MIN(created_at) AS t FROM ai_usage WHERE kind != 'extract'").get().t;

  return {
    estimate: true,
    usd: cur.usd,
    usd_prev: prev.usd,
    requests: cur.requests,
    requests_prev: prev.requests,
    avg_usd: cur.requests ? cur.usd / cur.requests : 0,
    avg_usd_prev: prev.requests ? prev.usd / prev.requests : 0,
    prompt_tokens: cur.prompt,
    cached_tokens: cur.cached,
    completion_tokens: cur.completion,
    unpriced_requests: cur.unpriced,
    series,
    by_model: byModel,
    by_kind: byKind,
    top_users: topUsers,
    tracked_since: since,
  };
}

module.exports = { recordUsage, costUsd, priceFor, costStats, readUsage, KINDS, PRICES, MODEL_LUNA, MODEL_SOL };
