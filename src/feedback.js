import { db, run, get, all } from './db.js';
import { sections } from '../public/feedback-sections.js';

function admin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Доступ только для администратора.' });
  next();
}

export function attachFeedback(app, requireUser) {
  db.exec(`CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    section TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS feedback_author ON feedback(user_id, created_at);
  CREATE INDEX IF NOT EXISTS feedback_status ON feedback(resolved, id);`);

  app.post('/api/feedback', requireUser, (req, res) => {
    const { section, body } = req.body ?? {};
    if (typeof section !== 'string' || !Object.hasOwn(sections, section))
      return res.status(400).json({ error: 'Выберите раздел сайта.' });
    if (typeof body !== 'string' || !body.trim() || body.length > 3000)
      return res.status(400).json({ error: 'Опишите ошибку в пределах 3000 символов.' });
    const now = Date.now();
    const recent = get('SELECT count(*) AS n FROM feedback WHERE user_id=? AND created_at>?', req.user.id, now - 600000);
    if (recent.n >= 5) return res.status(429).json({ error: 'Уже отправлено 5 обращений за 10 минут. Попробуйте позже.' });
    const result = run('INSERT INTO feedback(user_id,section,body,created_at) VALUES(?,?,?,?)',
      req.user.id, section, body.trim(), now);
    res.status(201).json({ id: result.lastInsertRowid });
  });

  app.get('/api/admin/feedback', requireUser, admin, (req, res) => {
    const before = Number(req.query.before ?? Number.MAX_SAFE_INTEGER);
    if (!Number.isSafeInteger(before) || before < 1) return res.sendStatus(400);
    const rows = all(`SELECT f.id, f.section, f.body, f.created_at, u.name FROM feedback f
      JOIN users u ON u.id=f.user_id WHERE f.resolved=? AND f.id<? ORDER BY f.id DESC LIMIT 21`,
      req.query.resolved === '1' ? 1 : 0, before);
    res.set('Cache-Control', 'no-store').json({ items: rows.slice(0, 20), more: rows.length > 20 });
  });

  app.patch('/api/admin/feedback/:id', requireUser, admin, (req, res) => {
    const id = Number(req.params.id);
    const resolved = req.body?.resolved;
    if (!Number.isSafeInteger(id) || id < 1 || typeof resolved !== 'boolean') return res.sendStatus(400);
    if (!run('UPDATE feedback SET resolved=? WHERE id=?', Number(resolved), id).changes)
      return res.status(404).json({ error: 'Обращение не найдено.' });
    res.json({ id, resolved });
  });
}
