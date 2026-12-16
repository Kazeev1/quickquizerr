// Static structure check for code practice tasks (PL/SQL Code Lab).
// It looks for required constructs with regex rules stored in the DB; it does not compile or run code.
//
// A rule is one of:
//   { re, flags }               the pattern matches
//   { not: rule }               the rule fails
//   { all: [rule, ...] }        every rule passes
//   { count: { re, flags }, min } the pattern matches at least `min` times
//   { within: { re, flags }, check: rule }  the pattern matches and `check` passes on its first capture group

function toRegExp({ re, flags = '' }, global = false) {
  const f = flags.replace(/g/g, '') + (global ? 'g' : '');
  return new RegExp(re, f);
}

function evalRule(rule, code) {
  if (!rule || typeof rule !== 'object') return false;
  if (Array.isArray(rule.all)) return rule.all.every((r) => evalRule(r, code));
  if (rule.not) return !evalRule(rule.not, code);
  if (rule.count) return (code.match(toRegExp(rule.count, true)) || []).length >= (rule.min || 1);
  if (rule.within) {
    const m = code.match(toRegExp(rule.within));
    return !!m && evalRule(rule.check, m[1] ?? m[0]);
  }
  if (typeof rule.re === 'string') return toRegExp(rule).test(code);
  return false;
}

/** Blank out -- and /* *\/ comments (keeping line breaks and string literals), so commented-out code doesn't count. */
function cleanPlsqlComments(text) {
  let out = '';
  let state = 'code';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const nx = text[i + 1];
    if (state === 'line') {
      if (ch === '\n') { state = 'code'; out += '\n'; } else out += ' ';
      continue;
    }
    if (state === 'block') {
      if (ch === '*' && nx === '/') { out += '  '; i++; state = 'code'; } else out += ch === '\n' ? '\n' : ' ';
      continue;
    }
    if (state === 'quote') {
      out += ch;
      if (ch === "'") {
        if (nx === "'") { out += nx; i++; } else state = 'code';
      }
      continue;
    }
    if (ch === "'") { out += ch; state = 'quote'; continue; }
    if (ch === '-' && nx === '-') { out += '  '; i++; state = 'line'; continue; }
    if (ch === '/' && nx === '*') { out += '  '; i++; state = 'block'; continue; }
    out += ch;
  }
  return out;
}

const COMMON_WARNINGS = [
  [/\bTYPE\s+\w+\s+TABLE\s+OF\b/i, 'В TYPE ... TABLE OF, возможно, пропущено IS.'],
  [/\bRETURN\s+(?:NUMBER|VARCHAR2)\s*;\s*(?:IS|AS)\b/i, 'Лишняя точка с запятой между RETURN datatype и IS/AS в определении функции.'],
  [/\bOPEN\s+\w+\s*(?:\r?\n)\s*(?:LOOP|WHILE|FOR)\b/i, 'После OPEN cursor может не хватать точки с запятой.'],
  [/\b(?:v_\w+)\s+VARCHAR2\s*;/i, 'Локальной VARCHAR2-переменной обычно нужно указать размер: VARCHAR2(200) или %TYPE.'],
  [/\b\w+\s*\[\s*\d+\s*\]\s*=/i, 'В PL/SQL элементы массива записывают как arr(3) := 50;, не arr[3] = 50;.'],
  [/\b\w+\s*==\s*\w+/i, 'В PL/SQL нет оператора ==: сравнение делается через =, присваивание через :=.'],
];

function codeWarnings(code, taskWarnings) {
  const w = COMMON_WARNINGS.filter(([re]) => re.test(code)).map(([, msg]) => msg);
  if (/=\s*NULL\b/i.test(code) && !/\bIS\s+NULL\b/i.test(code)) w.push('Для сравнения с NULL используй IS NULL, а не = NULL.');
  for (const tw of taskWarnings || []) {
    if (evalRule(tw.rule, code)) w.push(tw.message);
  }
  return w;
}

/** Run a task's checks on the submitted code. `checks` and `warnings` come from the practice_tasks row (parsed JSON). */
function checkCode({ checks, warnings }, raw) {
  const code = cleanPlsqlComments(String(raw || ''));
  const results = checks.map(({ label, rule }) => ({ label, ok: evalRule(rule, code) }));
  return {
    passed: results.filter((x) => x.ok).length,
    total: results.length,
    checks: results,
    warnings: codeWarnings(code, warnings),
    at: Date.now(),
  };
}

module.exports = { checkCode, evalRule, cleanPlsqlComments };
