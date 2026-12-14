import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import express from 'express';

test('chat analyzes scoped individual and aggregate results through the model', async (t) => {
  const calls = [];
  let upstreamFailure = false;
  const provider = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const request = JSON.parse(body);
    calls.push(request);
    const alias = request.messages[0].content.match(/"alias":"(P-[a-f0-9]{12})"/)?.[1];
    const answer = alias ? `[[${alias}]]: 55% → 76% по математике.` : 'Сводка и рекомендации по работам.';
    if (request.stream) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: ' + JSON.stringify({ model: 'test-statistics', choices: [{ delta: { content: 'Частичный ответ' } }] }) + '\n\n');
      return res.end();
    }
    if (upstreamFailure) return res.writeHead(503).end();
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ model: 'test-statistics', choices: [{ message: { content: answer } }] }));
  }).listen(0, '127.0.0.1');
  t.after(() => provider.close());
  await once(provider, 'listening');
  process.env.DEMO = '1';
  process.env.DEMO_DB_FILE = ':memory:';
  process.env.QWEN_BASE_URL = `http://127.0.0.1:${provider.address().port}/v1`;
  process.env.QWEN_MODEL = 'test-statistics';
  const { get, run } = await import('../src/db.js');
  const { attachChat } = await import('../src/chat.js');
  const app = express();
  app.use(express.json());
  attachChat(app, (req, res, next) => {
    req.accessCurrent = () => true;
    req.user = get('SELECT * FROM users WHERE role=? ORDER BY id LIMIT 1', req.headers['x-test-role']);
    next();
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const chat = (content, { role = 'teacher', cabinet = true, stream = false, previous = [] } = {}) =>
    fetch(`http://127.0.0.1:${server.address().port}/api/chat`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Test-Role': role },
      body: JSON.stringify({ messages: [...previous, { role: 'user', content }], cabinet, stream })
    });

  run("INSERT INTO works(code,title,subject,date,class_name,expected) VALUES('QA-PENDING','Диагностика','Математика','2026-09-30','11А',10)");
  run("INSERT INTO pending.results VALUES('QA-PENDING','11а','анна смирнова','Анна Смирнова',?)",
    JSON.stringify([{ number: '2', earned: 1, maximum: 4 }]));
  run("INSERT INTO works(code,title,subject,date,class_name,expected) VALUES('QA-PRIVATE','Диагностика','Математика','2026-09-30','11В',10)");
  run("INSERT INTO pending.results VALUES('QA-PRIVATE','11в','жанна фомина','Жанна Фомина',?)",
    JSON.stringify([{ number: '2', earned: 2, maximum: 4 }]));

  const response = await chat('Покажи результаты Анны Смирновой по математике', { previous: [
    { role: 'user', content: 'Проанализируй СтатГрад за 30 сентября' },
    { role: 'assistant', content: 'Сводка.' }
  ] });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(calls.length, 1);
  const raw = JSON.stringify(calls[0]);
  assert.ok(!/(?<!\p{L})Анн[а-яё]*|Смирнов|Фомин/iu.test(raw));
  const system = calls[0].messages[0].content;
  const facts = JSON.parse(system.split('\n\n').find((section) => section.startsWith('[{"resource":')));
  const profile = facts[0].result.profiles[0];
  assert.equal(profile.totalWorks, 4);
  assert.equal(profile.changePercentagePoints, 21);
  assert.deepEqual(profile.works.map(({ completionPercent }) => completionPercent), [76, 71, 25, 55]);
  assert.ok(profile.works.every(({ classAveragePercent, tasks }) => classAveragePercent != null && tasks.length));
  assert.equal(result.pupilIdentities[0].name, 'Анна Смирнова');
  assert.ok(result.pupilTables.some(({ rows }) => rows.some(({ pending, score }) => pending && score === 25)));
  assert.match(result.answer, /55% → 76%/u);

  const unauthorized = await (await chat('Кто из учеников 11В хуже написал СтатГрад 30 сентября?')).json();
  assert.equal(calls.length, 1);
  assert.deepEqual(unauthorized.pupilTables, []);
  const student = await (await chat('Кто из учеников хуже написал СтатГрад?', { role: 'student' })).json();
  assert.equal(calls.length, 1);
  assert.match(student.answer, /собственные баллы/u);

  const aggregate = await (await chat('Проанализируй СтатГрад за 30 сентября', { role: 'admin' })).json();
  assert.equal(calls.length, 2);
  assert.match(aggregate.answer, /рекомендации/u);
  assert.match(calls[1].messages[0].content, /statgrad-statistics/);
  assert.doesNotMatch(JSON.stringify(calls[1]), /Смирнов|Фомин/u);

  upstreamFailure = true;
  const question = 'Сколько баллов у Анны Смирновой по заданию № 2?';
  const offline = await (await chat(question)).json();
  assert.ok(offline.error);
  assert.equal(offline.answer,undefined);
  const partial = await (await chat(question, { stream: true })).text();
  assert.match(partial, /"delta":"Частичный ответ"/u);
  assert.match(partial, /"error":/);
  assert.doesNotMatch(partial, /"replace"|"done":true/);
});
