import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';

test('feedback binds author, validates reports and restricts inbox and updates to admins', async t => {
  process.env.DEMO = '1';
  process.env.DEMO_DB_FILE = process.env.DB_FILE = ':memory:';
  const { get } = await import('../src/db.js');
  const { attachFeedback } = await import('../src/feedback.js');
  const { requireUser } = await import('../src/auth.js');
  const app = express();
  let user;
  app.use(express.json(), (req, res, next) => { req.user = user; next(); });
  attachFeedback(app, requireUser);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const request = (path, body, method = body ? 'POST' : 'GET') =>
    fetch('http://127.0.0.1:' + server.address().port + path, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
  const inbox = '/api/admin/feedback';
  const send = body => request('/api/feedback', { section: 'ИИ-чат', body, user_id: 9999 });
  assert.equal((await send('test')).status, 401);
  user = get("SELECT * FROM users WHERE login='anna'");
  const author = user.name;
  for (const body of [' ', 'x'.repeat(3001), 1]) assert.equal((await send(body)).status, 400);
  const response = await send('Тест');
  assert.equal(response.status, 201);
  const { id } = await response.json();
  const update = resolved => request(inbox + '/' + id, { resolved }, 'PATCH');
  for (const role of ['student', 'teacher']) {
    user = { ...user, role };
    assert.equal((await request(inbox)).status, 403);
    assert.equal((await update(true)).status, 403);
  }
  user = { ...user, role: 'admin' };
  const list = async (suffix = '') => (await (await request(inbox + suffix)).json()).items;
  assert.equal((await list())[0].name, author);
  assert.equal((await update('true')).status, 400);
  assert.equal((await update(true)).status, 200);
  assert.equal((await list()).length, 0);
  assert.equal((await list('?resolved=1'))[0].body, 'Тест');
  assert.equal((await update(false)).status, 200);
  assert.equal((await list())[0].id, id);
});
