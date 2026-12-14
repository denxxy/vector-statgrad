import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import express from 'express';

test('authenticated study worker handles consecutive jobs and preserves math in corrections', async t => {
  const token = randomUUID();
  process.env.STUDY_WORKER_KEY = token;
  const { attachStudyTools, proofread, studyContext, validSearch } = await import('../src/study-tools.js');
  const app = express();
  app.use(express.json());
  attachStudyTools(app);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/internal/study-tools';
  const post = (body, key = token) => fetch(url, { method: 'POST',
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: JSON.stringify(body) });
  assert.equal((await post({}, 'bad')).status, 403);
  const signal = AbortSignal.timeout(6000);
  await post({ id: 'expired', result: {} });
  const result = studyContext('Построй график y=x^2-4', 'animate', signal);
  const job = await (await post({})).json();
  assert.equal(job.kind, 'animate');
  await post({ id: job.id, result: { math: { expression: 'x^2-4', function: 'x^2 - 4' }, movie: 'AAA' } });
  assert.equal((await result).media.graph, 'x^2 - 4');
  const check = proofread('Это это $x=1$ и \x60code\x60.', signal);
  const second = await (await post({})).json();
  assert.equal(second.kind, 'check');
  assert.doesNotMatch(second.text, /x=1|code/);
  await post({ id: second.id, result: { edits: [[0, 7, 'Это'], [8, 5, 'текст']] } });
  assert.equal(await check, 'Это $x=1$ и \x60code\x60.');
  assert.equal(validSearch('Вероятность по ФИПИ'), true);
  assert.equal(validSearch('Имя\nТекст вложения'), false);
  assert.equal(validSearch('mail@example.org'), false);
});
