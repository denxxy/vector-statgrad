import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writePolicy, sameAccess } from '../src/write-policy.js';

function decision(path, role, body = {}, method = 'POST', query = {}) {
  const req = { path, method, query, body, user: role && { id: 1, role } };
  const res = { status: code => ({ json: () => code }) };
  let result;
  result = writePolicy(req, res, () => { result = 'allowed'; }) ?? result;
  return result;
}

test('form roles and allowed fields', () => {
  for (const role of ['student', 'teacher', 'admin']) {
    assert.equal(decision('/feedback', role, { section: 'Другое', body: 'Описание' }), 'allowed');
    assert.equal(decision('/chat', role, {accountId:1, threadId:null, messages:[]}), 'allowed');
    assert.equal(decision('/admin/results', role), role === 'admin' ? 'allowed' : 403);
    assert.equal(decision('/works/1/staff-ai', role), role === 'student' ? 403 : 'allowed');
    assert.equal(decision('/exercises/1', role), role === 'student' ? 'allowed' : 403);
  }
  assert.equal(decision('/feedback', null), 401);
  assert.equal(decision('/feedback', 'student', { extra: 'unexpected' }), 400);
  assert.equal(decision('/admin/feedback/1','admin',{resolved:true},'PATCH'), 'allowed');
  assert.equal(decision('/unregistered', 'admin'), 404);
});
test('long operations require unchanged school access', () => {
  const initial = { id:1, role:'teacher', head_class:'11А', scopes:'[]', must_change:0 };
  assert.ok(sameAccess(initial,{...initial}));
  assert.ok(!sameAccess(initial,null));
  for (const change of [{role:'student'},{head_class:''},{scopes:'[{}]'},{must_change:1},{id:2}])
    assert.ok(!sameAccess(initial,{...initial,...change}));
});
