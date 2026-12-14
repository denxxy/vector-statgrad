import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { repairHan, requestsHan } from '../src/chat-language.js';

test('repairs only Han spans, preserving formulas, identifiers, scores and links', async () => {
  const signal = new AbortController().signal;
  const source = '[[P-abcdef]]: 76%, 需要 повторить $x^2$ и 公式. [Курс](/course)';
  const model = edits => async () => Response.json({choices:[{message:{content:JSON.stringify(edits)}}]});
  assert.equal(await repairHan(source, model(['нужно','формулы']), signal),
    '[[P-abcdef]]: 76%, нужно повторить $x^2$ и формулы. [Курс](/course)');
  for (const bad of [[],['要','слово'],['12','тест'],['<i>','да']])
    assert.equal(await repairHan(source, model(bad), signal), null);
  assert.ok(requestsHan('Переведи на китайский язык'));
  assert.ok(!requestsHan('Почему в тексте иероглифы?'));
});

test('stream and JSON never expose accidental Han, including in history', async t => {
  const provider = express();
  provider.use(express.json());
  const model = 'qwen4-35b-a3b';
  let failEdit = false, failRetry = false;
  provider.post('/v1/chat/completions', (req,res) => {
    const {stream,response_format,temperature} = req.body;
    if (stream) {
      res.type('text/event-stream');
      for (const content of ['Ответ ', '需','要', ' проверить.'])
        res.write('data: '+JSON.stringify({model,choices:[{delta:{content}}]})+'\n\n');
      return res.end('data: '+JSON.stringify({model,choices:[{finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');
    }
    const content = response_format ? (failEdit ? 'bad' : '["нужно"]') :
      (temperature === 0 && !failRetry ? 'Проверьте ответ.' : 'Ответ 需要 проверить.');
    res.json({model,choices:[{message:{content}}]});
  });
  const start = async app => {
    const server = app.listen(0,'127.0.0.1');
    t.after(()=>server.close());
    await once(server,'listening');
    return 'http://127.0.0.1:'+server.address().port;
  };
  Object.assign(process.env,{DEMO:'1',DEMO_DB_FILE:':memory:',QWEN_BASE_URL:await start(provider)+'/v1',QWEN_MODEL:model});
  const { get } = await import('../src/db.js');
  const { attachChat } = await import('../src/chat.js');
  const user = get("SELECT * FROM users WHERE role='student' AND active=1 LIMIT 1");
  const app = express();
  app.use(express.json());
  attachChat(app,(req,res,next)=>{req.user=user;req.accessCurrent=()=>true;next()});
  const url = await start(app);
  const ask = (stream, content='Как решить пример?') => fetch(url+'/api/chat',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({stream,accountId:user.id,threadId:null,messages:[{role:'user',content}]})
  }).then(r=>r.text());
  for(const stream of [true,false]){
    const result = await ask(stream);
    assert.doesNotMatch(result,/\p{Script=Han}/u);
    assert.match(result,/Ответ нужно проверить/);
    if(stream) assert.match(result,/"replace":/);
  }
  failEdit = true;
  assert.match(await ask(false),/Проверьте ответ/);
  failRetry = true;
  assert.match(await ask(true),/"error"/);
  assert.equal(get("SELECT count(*) n FROM chat_turns WHERE answer LIKE '%需要%'").n,0);
  assert.equal(get("SELECT count(*) n FROM chat_turns WHERE answer LIKE '%нужно проверить%'").n,2);
  assert.match(await ask(false,'Переведи на китайский'),/需要/);
});
