import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';

const question = 'сделай анализ всех написанных пробников по математике';
const ask = content => [{role:'user', content}];

test('all completed mock exams by subject, permission and date', async t => {
  const mock = express();
  mock.use(express.json());
  const calls = [];
  mock.post('/v1/chat/completions', (req,res) => {
    calls.push(req.body);
    const model = 'mock';
    const content = 'Ответ модели ' + calls.length;
    if (!req.body.stream) return res.json({model,choices:[{message:{content}}]});
    res.type('text/event-stream');
    res.end('data: '+JSON.stringify({model,choices:[{delta:{content},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');
  });
  const start = async app => {
    const server = app.listen(0,'127.0.0.1');
    t.after(()=>server.close());
    await once(server,'listening');
    return 'http://127.0.0.1:'+server.address().port;
  };
  Object.assign(process.env,{DEMO:'1',DEMO_DB_FILE:':memory:',QWEN_MODEL:'mock',QWEN_BASE_URL:await start(mock)+'/v1'});
  const { get } = await import('../src/db.js');
  const { scopedWorks } = await import('../src/chat-context.js');
  const { report, workStatistics } = await import('../src/analytics.js');
  const { wantsStatgradAnalysis,statgradAnalysis } = await import('../src/chat-statgrad.js');
  const { attachChat } = await import('../src/chat.js');
  for(const text of [question,'Сравни все пробные работы по математике','Динамика всех пробных экзаменов по математике','Разбери все СтатГрады по математике'])
    assert.ok(wantsStatgradAnalysis(ask(text)),text);
  assert.ok(!wantsStatgradAnalysis(ask('Как готовиться к пробнику?')));
  const app = express();app.use(express.json());
  let viewer;
  attachChat(app,(req,res,next)=>{req.user=viewer;req.accessCurrent=()=>true;next()});
  const url=await start(app);
  for(const role of ['student','teacher','admin']){
    viewer=get('select * from users where role=? order by id limit 1',role);
    const expected=scopedWorks(viewer).filter(({work})=>work.subject==='Математика' &&
      (role==='student'?report(viewer,work):workStatistics(work).stats.submitted));
    assert.ok(expected.length>1);
    const summary=statgradAnalysis(viewer,ask(question));
    assert.equal(summary.facts[0].result.worksWithResults,expected.length);
    assert.equal(summary.facts[0].result.scope,role==='student'?'personal':'classAverages');
    if(role==='student') assert.doesNotMatch(JSON.stringify(summary.facts), /"className"/);
    assert.ok(summary.facts[0].result.works.every(w=>w.subject==='Математика'));
    assert.equal(statgradAnalysis(viewer,ask('Покажи последний пробник по математике')).facts[0].result.dates.length,1);
    for(const stream of [false,true]){
      const r=await fetch(url+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:ask(question),stream})});
      const answer=await r.text();
      assert.equal(r.status,200);
      const expectedText = 'Ответ модели ' + calls.length;
      if (stream) {
        const events = answer.split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)));
        assert.equal(events.map(event => event.delta || '').join(''),expectedText);
        assert.ok(!events.some(event => event.replace));
      } else assert.equal(JSON.parse(answer).answer,expectedText);
      assert.doesNotMatch(answer,/Работ с результатами|Выводы и рекомендации/);
      assert.doesNotMatch(answer,/отсутствуют|Пришлите/);
      assert.match(calls.at(-1).messages[0].content,/statgrad-statistics/);
      if(stream)assert.match(answer,/"done":true/);
    }
  }
  const n = calls.length;
  const direct = await fetch(url+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({messages:ask('Сколько вторичных баллов по математике?')})});
  assert.equal((await direct.json()).answer,'Ответ модели '+(n+1));
  assert.equal(calls.length,n+1);
});
