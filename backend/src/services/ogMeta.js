// Link previews (Open Graph / Twitter cards) for Telegram, WhatsApp, Slack, Discord, etc.
// Their bots don't run JS, so the tags have to be in the HTML the server sends.
// index.html holds a default block between <!-- og:start --> and <!-- og:end -->;
// injectOgTags() swaps that block (and <title>) for page-specific tags.
// Only public data goes here: test title, question count, university. Never authors or results.

const SITE_NAME = 'Atlas';
const DEFAULT_TITLE = 'Atlas — Платформа для подготовки к экзаменам';
const DEFAULT_DESCRIPTION =
  'Загрузите конспект или методичку — получите готовый тест с ответами. Создавайте и проходите тесты с помощью ИИ.';
const IMAGE_PATH = '/og-image.png';

// Same words as frontend/src/lib/questionTypes.ts
const TYPE_LABEL = {
  single: 'один ответ',
  multiple: 'несколько ответов',
  text: 'письменный',
  mixed: 'разные типы вопросов',
};

const STATIC_PAGES = {
  '/practice': {
    title: 'Практика PL/SQL — Atlas',
    description: 'Задачи по PL/SQL на схеме HR с проверкой решения и подсказками.',
  },
  '/compare': {
    title: 'Сравнение файлов и тестов — Atlas',
    description: 'Сравните методички и тесты: какие вопросы уникальные, какие повторяются.',
  },
  '/login': { title: 'Вход — Atlas' },
  '/register': { title: 'Регистрация — Atlas' },
};

function plural(n, one, few, many) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

function clip(text, max) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

function defaults() {
  return {
    title: DEFAULT_TITLE,
    og_title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    image: IMAGE_PATH,
    image_alt: 'Atlas — подготовка к экзаменам',
    type: 'website',
  };
}

/** Preview data for a site path. Private, blocked or missing tests get the generic card. */
function getOgData(db, rawPath) {
  const data = defaults();
  const pathname = String(rawPath || '/').split(/[?#]/)[0].replace(/\/+$/, '') || '/';

  const testMatch = pathname.match(/^\/tests\/(\d+)(?:\/|$)/);
  if (testMatch) {
    const test = db
      .prepare(
        `SELECT t.title, t.university, t.access_type, t.question_type,
           (SELECT COUNT(*) FROM questions WHERE test_id = t.id) AS question_count
         FROM tests t WHERE t.id = ? AND t.is_blocked = 0`
      )
      .get(Number(testMatch[1]));
    if (!test || test.access_type === 'private') return data;

    const n = Number(test.question_count) || 0;
    const title = clip(test.title, 120);
    const parts = [`${n} ${plural(n, 'вопрос', 'вопроса', 'вопросов')}`];
    if (test.university && test.university.trim()) parts.push(clip(test.university, 60));
    parts.push(TYPE_LABEL[test.question_type] || TYPE_LABEL.single);

    data.title = `${title} — тест на Atlas`;
    data.og_title = title;
    data.description = `${parts.join(' · ')}. Пройдите тест на Atlas: мгновенная проверка, режимы «Спринт» и «Экзамен», ИИ-разбор ошибок.`;
    data.image_alt = `Тест «${title}» на Atlas`;
    data.type = 'article';
    return data;
  }

  const page = STATIC_PAGES[pathname];
  if (page) {
    data.title = page.title;
    data.og_title = page.title;
    if (page.description) data.description = page.description;
  }
  return data;
}

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderOgTags(data, origin, pathname) {
  const image = /^https?:\/\//.test(data.image) ? data.image : `${origin}${data.image}`;
  const url = `${origin}${String(pathname || '/').split(/[?#]/)[0]}`;
  return [
    `<meta name="description" content="${esc(data.description)}" />`,
    `<meta property="og:type" content="${esc(data.type)}" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:locale" content="ru_RU" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:title" content="${esc(data.og_title)}" />`,
    `<meta property="og:description" content="${esc(data.description)}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${esc(data.image_alt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(data.og_title)}" />`,
    `<meta name="twitter:description" content="${esc(data.description)}" />`,
    `<meta name="twitter:image" content="${esc(image)}" />`,
  ].join('\n    ');
}

function injectOgTags(html, data, origin, pathname) {
  return html
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(data.title)}</title>`)
    .replace(
      /<!-- og:start -->[\s\S]*?<!-- og:end -->/,
      `<!-- og:start -->\n    ${renderOgTags(data, origin, pathname)}\n    <!-- og:end -->`
    );
}

/** Public origin for absolute links: PUBLIC_URL env, else the request's own host. */
function requestOrigin(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '');
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return `${proto}://${host}`;
}

module.exports = { getOgData, renderOgTags, injectOgTags, requestOrigin };
