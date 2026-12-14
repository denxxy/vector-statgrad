import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';

test('chat history belongs to its owner and only finished turns are committed', async t => {
  process.env.DEMO = '1';
  process.env.DEMO_DB_FILE = ':memory:';
  delete process.env.QWEN_BASE_URL;
  const { get, run } = await import('../src/db.js');
  const { attachChat } = await import('../src/chat.js');
  const { saveTurn } = await import('../src/chat-history.js');
  const app = express();
  app.use(express.json());
  attachChat(app, (req, res, next) => {
    req.accessCurrent = () => true;
    req.user = get('SELECT * FROM users WHERE id=?', Number(req.headers['x-test-user']));
    if (!req.user) return res.sendStatus(401);
    next();
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const request = (user, path, body, method = body ? 'POST' : 'GET') =>
    fetch('http://127.0.0.1:' + server.address().port + '/api/chat' + path, {
      method, headers: { 'Content-Type': 'application/json', 'X-Test-User': String(user) },
      body: body && JSON.stringify(body)
    });
  const list = async user => (await (await request(user, '/history')).json()).threads;
  const payload = (accountId, threadId = null, stream = false) => ({
    accountId, threadId, stream, messages: [{ role: 'user', content: 'Покажи список учеников класса' }]
  });
  const create = await request(1, '', payload(1));
  assert.equal(create.status, 200);
  const { threadId, answer } = await create.json();
  assert.ok(threadId && answer);
  assert.equal((await list(1)).length, 1);
  assert.deepEqual(await list(2), []);
  const path = '/history/' + threadId;
  assert.equal((await request(2, path)).status, 404);
  assert.equal((await request(2, path, {}, 'DELETE')).status, 404);
  assert.equal((await request(2, '', payload(2, threadId))).status, 404);
  assert.equal((await request(2, '', payload(1))).status, 409);
  assert.equal((await request(2, '/history?account=1')).status, 409);
  const second = await request(1, '', payload(1, threadId, true));
  assert.match(await second.text(), new RegExp('"done":true,"threadId":"' + threadId + '"'));
  const detail = async suffix => (await request(1, path + suffix)).json();
  assert.deepEqual((await detail('')).turns.map(turn => turn.answer), [answer, answer]);
  const user = get('SELECT * FROM users WHERE id=1');
  const body = payload(1, threadId);
  body.messages[0].content = 'Задача\n\nТекст вложения 1\nТекст из файла';
  body.attachments = { names: ['пример.txt'], questionLength: 6 };
  const meta = { sources: [{ label: 'Курс', course: true }], media: { graph: 'x^2', tools: ['SymPy'] } };
  for (let i = 1; i <= 21; i++) saveTurn({ user, body }, 'Ответ ' + i, meta, false);
  const page = await detail('');
  assert.equal(page.turns.length, 20);
  assert.equal(page.turns.at(-1).answer, 'Ответ 21');
  assert.equal(page.turns.at(-1).question, 'Задача');
  assert.deepEqual(page.turns.at(-1).filenames, ['пример.txt']);
  assert.deepEqual(page.turns.at(-1).media, meta.media);
  assert.equal((await detail('?before=' + page.before)).turns.length, 3);
  assert.equal((await request(1, path, {}, 'DELETE')).status, 200);
  assert.equal(get('SELECT count(*) AS n FROM chat_turns').n, 0);
  assert.equal(saveTurn({ user, body }, 'Late answer', {}, false).unsaved, true);
  assert.deepEqual(await list(1), []);
  const failed = { ...payload(1), messages: [{ role: 'user', content: 'Чему равно 2+2?' }] };
  assert.equal((await request(1, '', failed)).status, 503);
  assert.deepEqual(await list(1), []);
  const restricted = saveTurn({ user, body: payload(1) }, 'Баллы класса', {}, true);
  run("UPDATE users SET class_name='11Б' WHERE id=1");
  assert.deepEqual(await list(1), []);
  assert.equal((await request(1, '/history/' + restricted.threadId)).status, 404);
});
