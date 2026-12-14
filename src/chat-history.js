import { randomUUID } from 'node:crypto';
import { all, get, run, transaction } from './db.js';

// A transcript containing school data is available only within the original access scope.
const scope = user => JSON.stringify([user.role, user.class_name, user.head_class, user.scopes]);
const visible = "user_id = ? AND (scope = '' OR scope = ?)";
const missing = res => res.status(404).json({ error: 'Чат удалён или недоступен.' });
const changed = res => res.status(409).json({ error: 'Учётная запись изменилась. Обновите страницу.' });
const owned = (user, id) => typeof id === 'string' && get(
  'SELECT id FROM chat_threads WHERE id = ? AND ' + visible, id, user.id, scope(user)
);

export function attachHistory(app, requireUser) {
  function account(req, res, next) {
    if (req.query.account !== undefined && req.query.account !== String(req.user.id)) return changed(res);
    next();
  }

  app.get('/api/chat/history', requireUser, account, (req, res) => {
    const threads = all('SELECT id, title, updated_at AS updatedAt FROM chat_threads WHERE ' + visible +
      ' ORDER BY updated_at DESC, rowid DESC', req.user.id, scope(req.user));
    res.json({ threads });
  });

  app.get('/api/chat/history/:id', requireUser, account, (req, res) => {
    const { id } = req.params;
    if (!owned(req.user, id)) return missing(res);
    const before = Number(req.query.before ?? Number.MAX_SAFE_INTEGER);
    if (!Number.isSafeInteger(before) || before < 1) return res.status(400).json({ error: 'Неверный номер сообщения.' });
    const rows = all(`SELECT id, question, answer, cabinet, details FROM chat_turns
      WHERE thread_id = ? AND id < ? ORDER BY id DESC LIMIT 21`, id, before);
    const turns = rows.slice(0, 20).reverse().map(({ id, question, answer, cabinet, details }) =>
      ({ id, question, answer, cabinet: Boolean(cabinet), ...JSON.parse(details) }));
    res.json({ turns, before: rows.length > 20 ? turns[0].id : null });
  });

  app.delete('/api/chat/history/:id', requireUser, account, (req, res) => {
    const result = run('DELETE FROM chat_threads WHERE id = ? AND ' + visible,
      req.params.id, req.user.id, scope(req.user));
    if (!result.changes) return missing(res);
    res.json({ deleted: true });
  });
}

export function threadAvailable(user, threadId) {
  return threadId == null || Boolean(owned(user, threadId));
}

export function checkThread(req, res) {
  const { threadId, accountId } = req.body;
  if (accountId !== undefined && accountId !== req.user.id) return changed(res);
  if (!threadAvailable(req.user, threadId)) return missing(res);
}

export function saveTurn(req, answer, metadata, sensitive) {
  const { accountId, threadId, messages, cabinet, attachments } = req.body;
  // Older clients have no conversation identifier or account guard.
  if (accountId === undefined || threadId === undefined) return {};
  const content = messages.at(-1).content;
  let question = content;
  let filenames = [];
  if (attachments) {
    // The full text of uploaded files is only used for the current model request.
    question = content.slice(0, attachments.questionLength);
    filenames = attachments.names;
  }
  const id = threadId ?? randomUUID();
  const title = (question || filenames.join(', ') || 'Новый чат').replace(/\s+/gu, ' ').trim().slice(0, 96);
  const now = Date.now();
  const details = JSON.stringify({ ...metadata, filenames });
  try {
    return transaction(() => {
      const current = get('SELECT * FROM users WHERE id=? AND active=1 AND must_change=0', req.user.id);
      if (!current || scope(current) !== scope(req.user)) return { unsaved: true };
      const access = sensitive ? scope(current) : '';
      if (threadId === null) {
        run('INSERT INTO chat_threads(id,user_id,title,updated_at,scope) VALUES(?,?,?,?,?)',
          id, current.id, title, now, access);
      } else {
        const updated = run(`UPDATE chat_threads SET updated_at=?, scope=CASE WHEN scope='' THEN ? ELSE scope END
          WHERE id=? AND ` + visible, now, access, id, current.id, scope(current));
        if (!updated.changes) return { unsaved: true };
      }
      run('INSERT INTO chat_turns(thread_id,question,answer,cabinet,details,created_at) VALUES(?,?,?,?,?,?)',
        id, question, answer, cabinet || sensitive ? 1 : 0, details, now);
      return { threadId: id, sensitive };
    });
  } catch (error) {
    console.error('Chat history write failed', error.code);
    return { unsaved: true };
  }
}
