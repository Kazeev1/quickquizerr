const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');
const practiceData = require('../data/practiceData');
const bundledPatchNotes = require('../data/patchNotes.json');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '../../data/testpad.db');

let db;

function getDB() {
  return db;
}

function initDB() {
  const dataDir = path.dirname(DB_PATH);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  // SQLite's LOWER() and LIKE ignore case for Latin letters only. FOLD() does it for Cyrillic
  // too and treats «ё» as «е». Use it for every text search: INSTR(FOLD(column), FOLD(?)) > 0.
  db.function('FOLD', { deterministic: true }, (v) => (v == null ? '' : String(v).trim().toLowerCase().replace(/ё/g, 'е')));

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      username TEXT NOT NULL,
      role TEXT DEFAULT 'user',
      is_blocked INTEGER DEFAULT 0,
      email_verified INTEGER DEFAULT 0,
      email_verify_token TEXT,
      email_verify_expires DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS tests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      university TEXT DEFAULT '',
      author_id INTEGER,
      access_type TEXT DEFAULT 'public',
      question_type TEXT DEFAULT 'single',
      is_blocked INTEGER DEFAULT 0,
      file_hash TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (author_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_id INTEGER NOT NULL,
      text TEXT NOT NULL,
      options TEXT NOT NULL,
      correct_answers TEXT NOT NULL,
      order_num INTEGER DEFAULT 0,
      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS pending_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_id INTEGER,
      text TEXT NOT NULL,
      options TEXT NOT NULL,
      confidence REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS test_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      test_id INTEGER,
      score INTEGER DEFAULT 0,
      total INTEGER DEFAULT 0,
      time_spent INTEGER DEFAULT 0,
      answers TEXT DEFAULT '[]',
      mode TEXT DEFAULT 'normal',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS ai_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_id INTEGER,
      user_id INTEGER,
      status TEXT NOT NULL,
      error_message TEXT,
      details TEXT DEFAULT '{}',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS user_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      action TEXT NOT NULL,
      details TEXT DEFAULT '{}',
      ip TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS question_stats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      question_id INTEGER NOT NULL,
      correct_streak INTEGER DEFAULT 0,
      wrong_streak INTEGER DEFAULT 0,
      total_answers INTEGER DEFAULT 0,
      last_correct INTEGER DEFAULT 0,
      UNIQUE(user_id, question_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS patch_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      published_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      is_visible INTEGER DEFAULT 1
    );

    -- Code practice (PL/SQL Code Lab): tasks are seeded from src/data/practiceTasks.json
    CREATE TABLE IF NOT EXISTS practice_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      set_code TEXT NOT NULL,
      order_num INTEGER DEFAULT 0,
      title TEXT NOT NULL,
      topic TEXT DEFAULT '',
      difficulty TEXT DEFAULT '',
      statement_en TEXT DEFAULT '',
      statement_ru TEXT DEFAULT '',
      requirements TEXT DEFAULT '[]',
      hints TEXT DEFAULT '[]',
      starter TEXT DEFAULT '',
      solution TEXT DEFAULT '',
      checks TEXT DEFAULT '[]',
      warnings TEXT DEFAULT '[]',
      is_visible INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS practice_progress (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      task_id INTEGER NOT NULL,
      draft TEXT DEFAULT '',
      last_check TEXT,
      completed INTEGER DEFAULT 0,
      hints_shown INTEGER DEFAULT 0,
      solution_visible INTEGER DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, task_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (task_id) REFERENCES practice_tasks(id) ON DELETE CASCADE
    );
  `);

  seedPracticeTasks();
  seedPatchNotes();
  createUniversities();

  db.exec(`
    CREATE TABLE IF NOT EXISTS test_favorites (
      user_id INTEGER NOT NULL,
      test_id INTEGER NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, test_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_test_favorites_test ON test_favorites(test_id);

    -- Unfinished attempt, one per user and test: the exact questions, option order and answers,
    -- so the attempt can be resumed on any device. Removed when the test is finished.
    CREATE TABLE IF NOT EXISTS test_progress (
      user_id INTEGER NOT NULL,
      test_id INTEGER NOT NULL,
      mode TEXT NOT NULL DEFAULT 'normal',
      answered INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL DEFAULT 0,
      current_idx INTEGER NOT NULL DEFAULT 0,
      data TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, test_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_test_progress_test ON test_progress(test_id);
    CREATE INDEX IF NOT EXISTS idx_test_results_user ON test_results(user_id, created_at);
  `);

  // Personal folders in the catalog (made by dropping one test card on another).
  // A test sits in at most one folder per user; the tests themselves are not changed.
  db.exec(`
    CREATE TABLE IF NOT EXISTS test_folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_test_folders_user ON test_folders(user_id);
    CREATE TABLE IF NOT EXISTS test_folder_items (
      user_id INTEGER NOT NULL,
      test_id INTEGER NOT NULL,
      folder_id INTEGER NOT NULL,
      added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, test_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE,
      FOREIGN KEY (folder_id) REFERENCES test_folders(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_test_folder_items_folder ON test_folder_items(folder_id);
    CREATE INDEX IF NOT EXISTS idx_test_folder_items_test ON test_folder_items(test_id);
  `);
  // Owner can make a folder public: everyone sees it in the catalog, read-only.
  try { db.exec('ALTER TABLE test_folders ADD COLUMN is_public INTEGER DEFAULT 0'); } catch {}
  // Public folders of other people that a user hid from their catalog.
  db.exec(`
    CREATE TABLE IF NOT EXISTS test_folder_hidden (
      user_id INTEGER NOT NULL,
      folder_id INTEGER NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, folder_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (folder_id) REFERENCES test_folders(id) ON DELETE CASCADE
    );
    -- Tests a user hid from their catalog («Скрытые»).
    CREATE TABLE IF NOT EXISTS test_hidden (
      user_id INTEGER NOT NULL,
      test_id INTEGER NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, test_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE
    );
  `);

  // Rights the admin gave a person: services/permissions.js. Before migrateEventLog(), which reads them.
  try { db.exec(`ALTER TABLE users ADD COLUMN permissions TEXT NOT NULL DEFAULT '[]'`); } catch {}

  migrateEventLog();

  // «Задайте вопрос по теме»: chat with the AI about one question, one per user and question.
  // Kept only once the user asked 3+ times; removed 4 hours after the last message (see routes/ai.js).
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_chats (
      user_id INTEGER NOT NULL,
      question_id INTEGER NOT NULL,
      messages TEXT NOT NULL,
      user_count INTEGER NOT NULL DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NOT NULL,
      PRIMARY KEY (user_id, question_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_ai_chats_expires ON ai_chats(expires_at);
  `);

  // «Сравнить»: comparisons run in the background (services/compareJobs.js), last 20 per user are kept.
  // compare_sources holds file texts and extracted questions only while the comparison is running.
  db.exec(`
    CREATE TABLE IF NOT EXISTS compare_jobs (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      status TEXT NOT NULL, -- running / done / error
      sources TEXT NOT NULL,
      summary TEXT,
      result TEXT,
      error TEXT,
      created_test_id INTEGER,
      seen INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      finished_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_compare_jobs_user ON compare_jobs(user_id, created_at);
    CREATE TABLE IF NOT EXISTS compare_sources (
      job_id TEXT NOT NULL,
      idx INTEGER NOT NULL,
      text TEXT,
      questions TEXT,
      PRIMARY KEY (job_id, idx),
      FOREIGN KEY (job_id) REFERENCES compare_jobs(id) ON DELETE CASCADE
    );
  `);

  // Maps, schemes and graphs of questions (services/pictureStore.js)
  db.exec(`
    CREATE TABLE IF NOT EXISTS question_pictures (
      id TEXT PRIMARY KEY, -- start of the SHA-256 of data
      mime TEXT NOT NULL,
      data BLOB NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // The file itself, while its pictures are not read yet (services/pictures.js)
  try { db.exec('ALTER TABLE compare_sources ADD COLUMN file BLOB'); } catch {}

  // The quick test brings back the questions not answered for longest (frontend/src/lib/sprintPick.ts)
  try { db.exec('ALTER TABLE question_stats ADD COLUMN last_answered_at DATETIME'); } catch {}
  // Migrate existing DB: add email verification columns if not present
  try { db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE users ADD COLUMN email_verify_token TEXT'); } catch {}
  try { db.exec('ALTER TABLE users ADD COLUMN email_verify_expires DATETIME'); } catch {}

  // Seed admin (email always verified)
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@testpad.com';
  const adminExists = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);
  if (!adminExists) {
    const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';
    const hash = bcrypt.hashSync(adminPassword, 10);
    db.prepare(
      `INSERT INTO users (email, password_hash, username, role, email_verified) VALUES (?, ?, 'Администратор', 'admin', 1)`
    ).run(adminEmail, hash);
    console.log(`\n✓ Admin created: ${adminEmail} / ${adminPassword}\n`);
  } else {
    // Ensure existing admin is verified
    db.prepare(`UPDATE users SET email_verified = 1 WHERE email = ? AND role = 'admin'`).run(adminEmail);
  }

  console.log('✓ Database initialized');
  return db;
}

// Admin panel: event journal gets a test_id column (filter «по тесту») and indexes,
// plus hourly user activity for DAU/WAU/MAU and users.last_seen_at.
function migrateEventLog() {
  let added = false;
  try { db.exec('ALTER TABLE user_logs ADD COLUMN test_id INTEGER'); added = true; } catch {}
  if (added) {
    // Older events kept the test only inside details
    db.exec(`
      UPDATE user_logs
      SET test_id = CAST(json_extract(details, '$.test_id') AS INTEGER)
      WHERE test_id IS NULL AND json_valid(details) AND json_extract(details, '$.test_id') IS NOT NULL
    `);
  }
  try { db.exec('ALTER TABLE users ADD COLUMN last_seen_at DATETIME'); } catch {}
  // «Не показывать меня в ленте»: 1 = the user's finished tests never appear in the public ticker
  try { db.exec('ALTER TABLE users ADD COLUMN hide_from_feed INTEGER DEFAULT 0'); } catch {}
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_user_logs_created ON user_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_user_logs_action ON user_logs(action, created_at);
    CREATE INDEX IF NOT EXISTS idx_user_logs_user ON user_logs(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_user_logs_test ON user_logs(test_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_test_results_test ON test_results(test_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_test_results_created ON test_results(created_at);
    CREATE INDEX IF NOT EXISTS idx_ai_logs_created ON ai_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_users_created ON users(created_at);

    CREATE TABLE IF NOT EXISTS user_activity (
      user_id INTEGER NOT NULL,
      hour TEXT NOT NULL, -- UTC, 'YYYY-MM-DD HH'
      PRIMARY KEY (user_id, hour),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_user_activity_hour ON user_activity(hour);
  `);

  migrateAiUsage();
  migrateQuestionTypes();
  createModLog();
}

// What moderators did, with full content before and after (services/modLog.js). No foreign keys: entries outlive
// the person, the test and the question. user_logs.is_staff hides the same work from the journal moderators see.
function createModLog() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS mod_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL,
      action TEXT NOT NULL,
      test_id INTEGER,
      test_title TEXT,
      is_foreign INTEGER NOT NULL DEFAULT 0, -- someone else's test
      details TEXT NOT NULL DEFAULT '{}',
      before TEXT,
      after TEXT,
      ip TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      restored_at DATETIME
    );
    CREATE INDEX IF NOT EXISTS idx_mod_log_created ON mod_log(created_at);
    CREATE INDEX IF NOT EXISTS idx_mod_log_user ON mod_log(user_id, created_at);
  `);

  if (db.prepare("SELECT 1 FROM pragma_table_info('user_logs') WHERE name = 'is_staff'").get()) return;
  // Older events: everything from the admin panel and the edits of people who are or were moderators
  db.exec(`
    BEGIN;
    ALTER TABLE user_logs ADD COLUMN is_staff INTEGER NOT NULL DEFAULT 0;
    UPDATE user_logs SET is_staff = 1
    WHERE action LIKE 'admin\\_%' ESCAPE '\\'
       OR (json_valid(details) AND (json_extract(details, '$.by_admin') OR (
         (action IN ('test.update', 'test.delete', 'question.add', 'question.edit', 'question.delete', 'append_test')
           OR json_extract(details, '$.mode') = 'append' OR json_extract(details, '$.stage') = 'append')
         AND user_id IN (
           SELECT id FROM users WHERE role != 'admin' AND permissions != '[]'
           UNION
           SELECT json_extract(details, '$.target_id') FROM user_logs
           WHERE action = 'admin_set_permissions' AND json_valid(details) AND json_extract(details, '$.target_id') IS NOT NULL
         ))));
    COMMIT;
  `);
}

// Each question has its own type (services/questionTypes.js). Before, one type was set for the whole
// test, so the questions take it from there once, when the column is added.
function migrateQuestionTypes() {
  const hasType = (table) => db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = 'type'`).get();
  for (const table of ['questions', 'pending_questions']) {
    if (hasType(table)) continue;
    db.exec('BEGIN');
    try {
      db.exec(`ALTER TABLE ${table} ADD COLUMN type TEXT NOT NULL DEFAULT 'single'`);
      db.exec(`UPDATE ${table} SET type = 'multiple' WHERE test_id IN (SELECT id FROM tests WHERE question_type = 'multiple')`);
      if (table === 'questions') {
        // Several right answers in a «one answer» test could never be answered: now they can
        const several = "type = 'single' AND json_valid(correct_answers) AND json_array_length(correct_answers) > 1";
        db.exec(`UPDATE tests SET question_type = 'mixed' WHERE id IN (SELECT test_id FROM questions WHERE ${several})`);
        db.exec(`UPDATE questions SET type = 'multiple' WHERE ${several}`);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  // AI verdicts on typed answers (services/answerCheck.js); answer is the normalized text
  db.exec(`
    CREATE TABLE IF NOT EXISTS answer_checks (
      question_id INTEGER NOT NULL,
      answer TEXT NOT NULL,
      correct INTEGER NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (question_id, answer),
      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
    );
  `);
}

// One row per OpenAI call: who, what for (extract / compare / explain / ask / translate / check), model, tokens.
// Money is computed at read time from services/aiUsage.js prices.
function migrateAiUsage() {
  const existed = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ai_usage'").get();
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      test_id INTEGER,
      kind TEXT NOT NULL,
      model TEXT NOT NULL,
      prompt_tokens INTEGER DEFAULT 0,
      cached_tokens INTEGER DEFAULT 0,
      completion_tokens INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON ai_usage(created_at);
    CREATE INDEX IF NOT EXISTS idx_ai_usage_user ON ai_usage(user_id, created_at);
  `);
  if (existed) return;

  // First run: uploads already kept their tokens in ai_logs.details, so the history starts from there.
  // Explanations, questions and translations had no token records before this table.
  const luna = process.env.OPENAI_MODEL_LUNA || 'gpt-6-luna';
  const sol = process.env.OPENAI_MODEL_SOL || 'gpt-6.2-sol';
  const insert = db.prepare(
    `INSERT INTO ai_usage (user_id, test_id, kind, model, prompt_tokens, completion_tokens, created_at)
     VALUES (?, ?, 'extract', ?, ?, ?, ?)`
  );
  const rows = db.prepare("SELECT user_id, test_id, details, created_at FROM ai_logs WHERE status = 'success'").all();
  for (const r of rows) {
    let t;
    try { t = JSON.parse(r.details || '{}').tokens; } catch { continue; }
    if (!t || typeof t !== 'object') continue;
    const add = (model, u) => {
      if (u && (u.prompt_tokens || u.completion_tokens)) {
        insert.run(r.user_id, r.test_id, model, u.prompt_tokens || 0, u.completion_tokens || 0, r.created_at);
      }
    };
    if (t.by_model) {
      add(t.by_model.luna?.model || luna, t.by_model.luna);
      add(t.by_model.sol?.model || sol, t.by_model.sol);
    } else {
      add('gpt-4.1-nano', t);
    }
  }
}

// Add the bundled «Что нового» notes (src/data/patchNotes.json). Each note is added once, by its key:
// after that it belongs to the admin panel, so an edit or a delete there is never undone on restart.
function seedPatchNotes() {
  db.exec('CREATE TABLE IF NOT EXISTS patch_note_seeds (key TEXT PRIMARY KEY)');
  const seen = db.prepare('SELECT 1 FROM patch_note_seeds WHERE key = ?');
  const insert = db.prepare('INSERT INTO patch_notes (title, body, published_at, is_visible) VALUES (?, ?, ?, 1)');
  const mark = db.prepare('INSERT INTO patch_note_seeds (key) VALUES (?)');
  for (const n of bundledPatchNotes.notes) {
    if (seen.get(n.key)) continue;
    insert.run(n.title, n.body, n.published_at);
    mark.run(n.key);
  }
}

// Default universities, managed in the admin panel. The starting names go in only when the table
// is first created, so a university the admin deleted does not come back on restart.
function createUniversities() {
  const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'universities'").get();
  if (exists) return;
  db.exec(`
    BEGIN;
    CREATE TABLE universities (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE);
    INSERT INTO universities (name) VALUES ('IITU'), ('UIB');
    COMMIT;
  `);
}

// Upsert the bundled practice tasks by their stable code, so edits to the JSON reach existing databases.
// Each task has a content revision (`rev`). When a task's rev goes up (for example the tasks were rewritten
// for another schema), users' progress on it no longer fits the new statement: it is copied to
// practice_progress_archive and reset (draft, check, hints, solution, done mark), keeping the row.
function seedPracticeTasks() {
  try { db.exec('ALTER TABLE practice_tasks ADD COLUMN rev INTEGER DEFAULT 1'); } catch {}
  try { db.exec("ALTER TABLE practice_tasks ADD COLUMN tables TEXT DEFAULT '[]'"); } catch {}
  db.exec(`
    CREATE TABLE IF NOT EXISTS practice_progress_archive (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      task_id INTEGER NOT NULL,
      task_rev INTEGER,
      draft TEXT,
      last_check TEXT,
      completed INTEGER,
      hints_shown INTEGER,
      solution_visible INTEGER,
      updated_at DATETIME,
      archived_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const data = practiceData.load();
  const current = db.prepare('SELECT id, rev FROM practice_tasks WHERE code = ?');
  const archive = db.prepare(`
    INSERT INTO practice_progress_archive
      (user_id, task_id, task_rev, draft, last_check, completed, hints_shown, solution_visible, updated_at)
    SELECT user_id, task_id, ?, draft, last_check, completed, hints_shown, solution_visible, updated_at
    FROM practice_progress WHERE task_id = ?
  `);
  const reset = db.prepare(`
    UPDATE practice_progress
    SET draft = '', last_check = NULL, completed = 0, hints_shown = 0, solution_visible = 0,
        updated_at = CURRENT_TIMESTAMP
    WHERE task_id = ?
  `);
  const upsert = db.prepare(`
    INSERT INTO practice_tasks
      (code, set_code, order_num, title, topic, difficulty, statement_en, statement_ru,
       requirements, hints, starter, solution, checks, warnings, tables, rev)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(code) DO UPDATE SET
      set_code = excluded.set_code, order_num = excluded.order_num, title = excluded.title,
      topic = excluded.topic, difficulty = excluded.difficulty, statement_en = excluded.statement_en,
      statement_ru = excluded.statement_ru, requirements = excluded.requirements, hints = excluded.hints,
      starter = excluded.starter, solution = excluded.solution, checks = excluded.checks,
      warnings = excluded.warnings, tables = excluded.tables, rev = excluded.rev
  `);
  db.exec('BEGIN');
  try {
    let resetRows = 0;
    for (const t of data.tasks) {
      const rev = t.rev || 1;
      const existing = current.get(t.code);
      if (existing && (existing.rev || 1) < rev) {
        archive.run(existing.rev || 1, existing.id);
        resetRows += Number(reset.run(existing.id).changes);
      }
      upsert.run(
        t.code, data.set.code, t.order_num, t.title, t.topic, t.difficulty, t.statement_en, t.statement_ru,
        JSON.stringify(t.requirements), JSON.stringify(t.hints), t.starter, t.solution,
        JSON.stringify(t.checks), JSON.stringify(t.warnings || []), JSON.stringify(t.tables || []), rev
      );
    }
    db.exec('COMMIT');
    if (resetRows) console.log(`✓ Practice tasks updated: ${resetRows} progress rows archived and reset`);
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { initDB, getDB };
