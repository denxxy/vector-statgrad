import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomBytes, scryptSync } from 'node:crypto';
import { profileCourse, profileCourseSubject } from './profile-course/index.js';
import { topics } from './content.js';
import { fipiExercises, fipiMathExercises } from './fipi-content.js';
import { fipiTopics } from './fipi-topics.js';

export const demo = process.env.DEMO === '1' && process.env.NODE_ENV !== 'production';
const file = process.env[demo ? 'DEMO_DB_FILE' : 'DB_FILE'] || (demo ? 'data/demo.sqlite' : 'data/school.sqlite');
if (file !== ':memory:') mkdirSync(dirname(resolve(file)), { recursive: true, mode: 0o700 });
process.umask(0o077);
export const db = new DatabaseSync(file);
const pendingFile = file === ':memory:' ? file : resolve(file).replace(/(?:\.sqlite)?$/, '.pending.sqlite');
db.prepare('ATTACH DATABASE ? AS pending').run(pendingFile);
db.exec(`
PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=5000;
-- Rollback journals keep a transfer across both database files atomic on disk.
PRAGMA main.journal_mode=DELETE;
PRAGMA pending.journal_mode=DELETE;
PRAGMA main.synchronous=FULL;
PRAGMA pending.synchronous=FULL;
CREATE TABLE IF NOT EXISTS pending.results (
  work_code TEXT NOT NULL, class_key TEXT NOT NULL, name_key TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  marks TEXT NOT NULL CHECK(json_valid(marks)),
  PRIMARY KEY(work_code, name_key)
);
CREATE INDEX IF NOT EXISTS pending.result_identity ON results(class_key, name_key);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, login TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('student','teacher','admin')),
  class_name TEXT NOT NULL DEFAULT '', head_class TEXT NOT NULL DEFAULT '',
  scopes TEXT NOT NULL DEFAULT '[]', oidc_sub TEXT NOT NULL DEFAULT '', oidc_binding TEXT NOT NULL DEFAULT '', password TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, must_change INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS unique_oidc_sub ON users(oidc_sub) WHERE oidc_sub <> '';
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS oidc_flows (
  token TEXT PRIMARY KEY, verifier TEXT NOT NULL, state TEXT NOT NULL, nonce TEXT NOT NULL, expires INTEGER NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'login'
);
CREATE TABLE IF NOT EXISTS mos_profiles (
  token TEXT PRIMARY KEY, name TEXT NOT NULL, expires INTEGER NOT NULL,
  oidc_sub TEXT NOT NULL DEFAULT '', oidc_binding TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS topics (
  id INTEGER PRIMARY KEY, subject TEXT NOT NULL, name TEXT NOT NULL, theory TEXT NOT NULL,
  example TEXT NOT NULL, catalog TEXT NOT NULL DEFAULT '', UNIQUE(subject, name)
);
CREATE TABLE IF NOT EXISTS exercises (
  id INTEGER PRIMARY KEY, topic_id INTEGER NOT NULL REFERENCES topics(id),
  prompt TEXT NOT NULL, answer TEXT NOT NULL, hint TEXT NOT NULL, source TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '', UNIQUE(topic_id, prompt)
);
CREATE TABLE IF NOT EXISTS fipi_math_exercises (
  level TEXT NOT NULL CHECK(level IN ('base','profile')),
  qid TEXT NOT NULL,
  exercise_id INTEGER NOT NULL UNIQUE REFERENCES exercises(id) ON DELETE CASCADE,
  PRIMARY KEY(level, qid)
);
CREATE TABLE IF NOT EXISTS attempts (
  user_id INTEGER NOT NULL REFERENCES users(id), exercise_id INTEGER NOT NULL REFERENCES exercises(id),
  solved INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(user_id, exercise_id)
);
CREATE TABLE IF NOT EXISTS works (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, title TEXT NOT NULL, subject TEXT NOT NULL,
  date TEXT NOT NULL, class_name TEXT NOT NULL, expected INTEGER NOT NULL CHECK(expected > 0)
);
CREATE TABLE IF NOT EXISTS work_task_topics (
  work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  number TEXT NOT NULL, topic_id INTEGER NOT NULL REFERENCES topics(id),
  source_url TEXT NOT NULL,
  PRIMARY KEY(work_id, number)
);
CREATE TABLE IF NOT EXISTS marks (
  work_id INTEGER NOT NULL REFERENCES works(id), user_id INTEGER NOT NULL REFERENCES users(id),
  number TEXT NOT NULL, topic_id INTEGER NOT NULL REFERENCES topics(id),
  earned REAL NOT NULL, maximum REAL NOT NULL,
  CHECK(earned >= 0 AND maximum > 0 AND earned <= maximum),
  PRIMARY KEY(work_id, user_id, number)
);
CREATE TABLE IF NOT EXISTS reports (
  user_id INTEGER NOT NULL REFERENCES users(id), work_id INTEGER NOT NULL REFERENCES works(id),
  fingerprint TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(user_id, work_id)
);
CREATE TABLE IF NOT EXISTS group_reports (
  scope TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, body TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_provider (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  endpoint TEXT NOT NULL, model TEXT NOT NULL, api_key TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_threads (
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, updated_at INTEGER NOT NULL, scope TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS chat_owner ON chat_threads(user_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS chat_turns (
  id INTEGER PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  question TEXT NOT NULL, answer TEXT NOT NULL, cabinet INTEGER NOT NULL,
  details TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_turn_order ON chat_turns(thread_id, id DESC);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY, actor INTEGER NOT NULL REFERENCES users(id),
  at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, operation TEXT NOT NULL
);
`);

if (!db.prepare('PRAGMA pending.table_info(results)').all().some((column) => column.name === 'display_name')) {
  db.exec("ALTER TABLE pending.results ADD COLUMN display_name TEXT NOT NULL DEFAULT ''");
}
if (!db.prepare('PRAGMA table_info(users)').all().some((column) => column.name === 'oidc_binding')) {
  db.exec("ALTER TABLE users ADD COLUMN oidc_binding TEXT NOT NULL DEFAULT ''");
}
if (!db.prepare('PRAGMA table_info(oidc_flows)').all().some((column) => column.name === 'purpose')) {
  db.exec("ALTER TABLE oidc_flows ADD COLUMN purpose TEXT NOT NULL DEFAULT 'login'");
}
const profileColumns = db.prepare('PRAGMA table_info(mos_profiles)').all();
if (!profileColumns.some((column) => column.name === 'oidc_sub')) {
  db.exec("ALTER TABLE mos_profiles ADD COLUMN oidc_sub TEXT NOT NULL DEFAULT ''");
}
if (!profileColumns.some((column) => column.name === 'oidc_binding')) {
  db.exec("ALTER TABLE mos_profiles ADD COLUMN oidc_binding TEXT NOT NULL DEFAULT ''");
}

export const all = (sql, ...args) => db.prepare(sql).all(...args);
export const get = (sql, ...args) => db.prepare(sql).get(...args);
export const run = (sql, ...args) => db.prepare(sql).run(...args);
export function transaction(callback, { preview = false } = {}) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    db.exec(preview ? 'ROLLBACK' : 'COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
export function localHash(password) {
  const salt = randomBytes(16).toString('hex');
  return scryptSync(password, salt, 64).toString('hex') + ':' + salt;
}

if (!get('SELECT id FROM topics LIMIT 1')) transaction(() => {
  for (const topic of topics) {
    const { lastInsertRowid: id } = run('INSERT INTO topics(subject,name,theory,example,catalog) VALUES(?,?,?,?,?)',
      topic.subject, topic.name, topic.theory, topic.example, topic.catalog);
    for (const exercise of topic.exercises) {
      run('INSERT INTO exercises(topic_id,prompt,answer,hint) VALUES(?,?,?,?)', id, ...exercise);
    }
  }
});

// Reuse existing topic IDs and checkable exercises so reports and attempts keep their links.
transaction(() => {
  for (const { name, practice } of profileCourse) {
    run(`INSERT INTO topics(subject,name,theory,example) VALUES(?,?,'','')
      ON CONFLICT(subject,name) DO NOTHING`, profileCourseSubject, name);
    const topic = get('SELECT id FROM topics WHERE subject=? AND name=?', profileCourseSubject, name);
    for (const [prompt, answer, hint] of practice) {
      run(`INSERT INTO exercises(topic_id,prompt,answer,hint) VALUES(?,?,?,?)
        ON CONFLICT(topic_id,prompt) DO NOTHING`, topic.id, prompt, answer, hint);
    }
  }
});

// Update the built-in links and add the FIPI practice to new and existing databases.
transaction(() => {
  for (const { subject, name, catalog, legacyCatalog } of topics) {
    const oldCatalog = new URL('/prob_catalog', legacyCatalog).href;
    run('UPDATE topics SET catalog=? WHERE subject=? AND name=? AND catalog IN (?,?)',
      catalog, subject, name, oldCatalog, legacyCatalog);
  }
  for (const { subject, topic, guideUrl } of fipiTopics) {
    run(`INSERT INTO topics(subject,name,theory,example,catalog) VALUES(?,?,'','',?)
      ON CONFLICT(subject,name) DO NOTHING`, subject, topic, guideUrl);
  }
  for (const { subject, topic, prompt, answer, hint, source, sourceUrl, level, id } of [...fipiExercises, ...fipiMathExercises]) {
    if (level && get('SELECT exercise_id FROM fipi_math_exercises WHERE level=? AND qid=?', level, id)) continue;
    const existing = sourceUrl.startsWith('https://ege.fipi.ru/bank/') && get(`SELECT e.id FROM exercises e
      JOIN topics t ON t.id=e.topic_id WHERE t.subject=? AND e.source_url=? ORDER BY e.id LIMIT 1`, subject, sourceUrl);
    const exercise = existing || get(`INSERT INTO exercises(topic_id,prompt,answer,hint,source,source_url)
      SELECT id,?,?,?,?,? FROM topics WHERE subject=? AND name=?
      ON CONFLICT(topic_id,prompt) DO NOTHING RETURNING id`, prompt, answer, hint, source, sourceUrl, subject, topic);
    if (level && exercise) run('INSERT INTO fipi_math_exercises(level,qid,exercise_id) VALUES(?,?,?)', level, id, exercise.id);
  }
});

if (demo && !get('SELECT id FROM users LIMIT 1')) transaction(() => {
  const names = ['Анна Смирнова', 'Михаил Петров', 'Елизавета Ким', 'Иван Зайцев', 'Софья Лебедева',
    'Даниил Волков', 'Мария Орлова', 'Артём Кузьмин', 'Виктория Попова', 'Никита Соколов',
    'Алина Морозова', 'Полина Белова', 'Егор Васильев', 'Ксения Павлова', 'Алексей Борисов',
    'Валерия Котова', 'Илья Михайлов', 'Вера Соколова', 'Андрей Громов', 'Нина Фёдорова'];
  const password = localHash('Vector-demo-2026');
  names.forEach((name, i) => run('INSERT INTO users(login,name,role,class_name,password) VALUES(?,?,?,?,?)',
    i ? 'student' + (i + 1) : 'anna', name, 'student', i < 10 ? '11А' : '11Б', password));
  run('INSERT INTO users(login,name,role,head_class,scopes,password) VALUES(?,?,?,?,?,?)',
    'teacher', 'Елена Соколова', 'teacher', '11А',
    JSON.stringify([{ className: '11А', subject: 'Математика' }, { className: '11Б', subject: 'Математика' }]), password);
  run('INSERT INTO users(login,name,role,password) VALUES(?,?,?,?)', 'admin', 'Александр Волков', 'admin', password);
  const papers = [
    ['Математика', 'Профильная математика', '2026-09-11', 55, [1, 2, 3, 4]],
    ['Русский язык', 'Русский язык', '2026-09-24', 64, [5, 6]],
    ['Математика', 'Профильная математика', '2026-10-09', 71, [1, 2, 3, 4]],
    ['Информатика', 'Информатика', '2026-10-23', 66, [7, 8]],
    ['Русский язык', 'Русский язык', '2026-11-12', 82, [5, 6]],
    ['Математика', 'Профильная математика', '2026-11-24', 76, [1, 2, 3, 4]],
    ['Математика', 'Профильная математика', '2026-12-10', 0, [1, 2, 3, 4]],
    ['Информатика', 'Информатика', '2026-12-16', 0, [7, 8]]
  ];
  for (const [index, [subject, title, date, personal, ids]] of papers.entries()) {
    for (const [classIndex, className] of ['11А', '11Б'].entries()) {
      const { lastInsertRowid: workId } = run('INSERT INTO works(code,title,subject,date,class_name,expected) VALUES(?,?,?,?,?,?)',
        `SG-${index + 1}-${classIndex + 1}`, title, subject, date, className, 10);
      if (!personal) continue;
      for (let i = 0; i < 10 - ((index + classIndex) % 3); i++) {
        const userId = classIndex * 10 + i + 1;
        const total = userId === 1 ? personal : Math.min(98, Math.max(34, personal + ((i * 13 + index * 7 + classIndex * 11) % 49) - 25));
        const first = Math.max(0, Math.min(25, total - 39 - (index % 2) * 5));
        const second = Math.min(25, Math.max(total - first - 50, Math.round(total * 0.20)));
        const third = Math.min(25, total - first - second);
        const scores = [first, second, third, total - first - second - third];
        scores.forEach((score, item) => run('INSERT INTO marks VALUES(?,?,?,?,?,?)',
          workId, userId, String(item + 1), ids[item % ids.length], score, 25));
      }
    }
  }
  run('INSERT INTO attempts VALUES(1,1,1,1),(1,4,1,2)');
});
