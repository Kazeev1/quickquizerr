require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');
const { initDB, getDB } = require('./db/init');
const authRoutes = require('./routes/auth');
const testRoutes = require('./routes/tests');
const adminRoutes = require('./routes/admin');
const aiRoutes = require('./routes/ai');
const compareRoutes = require('./routes/compare');
const patchNotesRoutes = require('./routes/patchNotes');
const practiceRoutes = require('./routes/practice');
const folderRoutes = require('./routes/folders');
const progressRoutes = require('./routes/progress');
const feedRoutes = require('./routes/feed');
const pictureRoutes = require('./routes/pictures');
const { resumeCompareJobs } = require('./services/compareJobs');
const { startPicturePurge } = require('./services/pictureStore');
const { logDenials, startModLogPurge } = require('./services/modLog');
const { getOgData, injectOgTags, requestOrigin } = require('./services/ogMeta');

const app = express();
const PORT = process.env.PORT || 3001;

// Railway's proxy connects from 100.0.0.0/8 and puts the visitor's address into X-Forwarded-For.
// Without this req.ip is the proxy's address, so request limits are shared by all visitors.
app.set('trust proxy', '100.0.0.0/8');

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(
  cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    credentials: true,
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  // The create-test screen polls job status every ~1.5 s; don't let that eat the limit
  // Practice drafts autosave while typing and have their own limiter (routes/practice.js)
  skip: (req) =>
    (req.method === 'GET' && req.path.startsWith('/tests/upload-jobs/')) ||
    // The finished-tests ticker polls in the background and has its own limiter (routes/feed.js)
    (req.method === 'GET' && req.path === '/feed/finished') ||
    // Progress of background comparisons, own limiter in routes/compare.js
    (req.method === 'GET' && /^\/compare(\/|$)/.test(req.path)) ||
    // Pictures of questions: small files the browser keeps
    (req.method === 'GET' && req.path.startsWith('/pictures/')) ||
    (req.method === 'PUT' && /^\/practice\/tasks\/\d+\/draft$/.test(req.path)),
  message: { error: 'Слишком много запросов. Попробуйте позже.' },
});
app.use('/api/', globalLimiter);

initDB();

app.use('/api/', logDenials);

app.use('/api/auth', authRoutes);
app.use('/api/tests', testRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/compare', compareRoutes);
app.use('/api/patch-notes', patchNotesRoutes);
app.use('/api/practice', practiceRoutes);
app.use('/api/folders', folderRoutes);
app.use('/api/progress', progressRoutes);
app.use('/api/feed', feedRoutes);
app.use('/api/pictures', pictureRoutes);

app.get('/api/health', (req, res) => res.json({ ok: true }));

const frontendDist = path.join(__dirname, '../../frontend/dist');

// Build id of the frontend this server ships (written by vite.config.ts). Open tabs poll it and
// reload themselves quietly when it differs from the build they run (components/AutoUpdate.tsx).
let buildId = null;
try {
  buildId = JSON.parse(fs.readFileSync(path.join(frontendDist, 'version.json'), 'utf8')).build || null;
} catch { /* dev: no build */ }
app.get('/api/version', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ build: buildId });
});

// Serve frontend static files (production)
if (fs.existsSync(frontendDist)) {
  // index: false so "/" also goes through the handler below and gets preview tags
  app.use(express.static(frontendDist, {
    index: false,
    setHeaders(res, filePath) {
      const rel = path.relative(frontendDist, filePath).split(path.sep).join('/');
      // Hashed build files never change under the same name.
      if (rel.startsWith('assets/')) res.set('Cache-Control', 'public, max-age=31536000, immutable');
      // Everything else (sw.js, index.html, manifest, icons) is checked with the server each time.
      else res.set('Cache-Control', 'no-cache');
    },
  }));
  // A file of an older build that is gone after a deploy: a real 404, not the page HTML,
  // so the old tab sees a failed load (and reloads, see AutoUpdate) instead of a broken script.
  app.get('/assets/*', (req, res) => res.status(404).end());
  const indexHtml = fs.readFileSync(path.join(frontendDist, 'index.html'), 'utf8');
  app.get('*', (req, res) => {
    let html = indexHtml;
    try {
      html = injectOgTags(indexHtml, getOgData(getDB(), req.path), requestOrigin(req), req.path);
    } catch (err) {
      console.error('og tags:', err.message);
    }
    res.set('Cache-Control', 'no-cache');
    res.type('html').send(html);
  });
}

app.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'Файл слишком большой. Максимум 50 MB.' });
  }
  if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: 'Можно загрузить не больше 10 файлов за раз.' });
  }
  if (/Используйте PDF, DOC, DOCX или TXT/.test(err.message || '')) {
    return res.status(400).json({ error: err.message });
  }
  console.error(err.stack);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

app.listen(PORT, () => {
  console.log(`\n✓ Atlas backend running on port ${PORT}`);
  resumeCompareJobs();
  startModLogPurge();
  startPicturePurge();
});
