import { test } from 'node:test';
import assert from 'node:assert/strict';
import { egeScore } from '../src/ege-scores.js';
import { scoreFacts, scoreThreshold, metric } from '../src/chat-scores.js';

test('model sees separate percentage, primary and secondary scales', () => {
  const ege = egeScore({subject:'Русский язык'}, 40, 50);
  const result = {earned:40,maximum:50,score:80,ege};
  const data = scoreFacts({results:[result], average:80, egeAverage:ege, change:10});
  assert.equal(data.results[0].primaryPoints,40);
  assert.equal(data.results[0].completionPercent,80);
  assert.equal(data.results[0].secondaryPoints,73);
  assert.equal(data.averageSecondaryPoints,73);
  assert.equal(data.averagePercent,80);
  assert.equal(data.changePercentagePoints,10);
  assert.equal(metric(result,scoreThreshold('выше 75 вторичных баллов').kind),73);
  assert.equal(metric(result,scoreThreshold('выше 75%').kind),80);
  assert.equal(metric(result,scoreThreshold('от 40 первичных баллов').kind),40);
});
test('unavailable scores, grades and approximate scales stay distinct', () => {
  const base = egeScore({subject:'Математика',title:'Базовый уровень'}, 20, 21);
  assert.equal(scoreFacts({ege:base}).gradeOutOf5,5);
  assert.equal(metric({ege:base,score:95},'secondary'),null);
  assert.equal(scoreFacts({score:80,ege:null}).secondaryPoints,null);
  const approx = egeScore({subject:'Математика',title:'Профильный уровень'}, 22, 33);
  assert.equal(scoreFacts({ege:approx}).estimated,true);
});

test('cabinet selection respects requested units for the same result', async () => {
  Object.assign(process.env,{ DEMO:'1', DEMO_DB_FILE:':memory:' });
  const { get,run } = await import('../src/db.js');
  const { pupilWorkGroups } = await import('../src/chat-pupils.js');
  const { statgradAnalysis } = await import('../src/chat-statgrad.js');
  const pupil = get("SELECT * FROM users WHERE login='anna'");
  const id = Number(run("INSERT INTO works(code,title,subject,date,class_name,expected) VALUES('QA-SCALE','Русский язык','Русский язык','2026-12-01',?,1)",pupil.class_name).lastInsertRowid);
  const topic = get('SELECT id FROM topics LIMIT 1');
  run('INSERT INTO marks VALUES(?,?,?,?,?,?)',id,pupil.id,'1',topic.id,40,50);
  const entry = {work:{id,subject:'Русский язык',className:pupil.class_name,title:'Русский язык',date:'2026-12-01'},mode:'subject'};
  const ask = content => [{role:'user',content}];
  const count = q => pupilWorkGroups([entry],ask(q))[0].people.length;
  assert.equal(count('Кто выше 75%?'),1);
  assert.equal(count('Кто выше 75 вторичных баллов?'),0);
  assert.equal(count('Кто набрал не менее 73 баллов?'),1);
  const result = statgradAnalysis(pupil,ask('Сколько вторичных баллов по русскому за 1 декабря 2026?'),true);
  const work = scoreFacts(result.facts)[0].result.works[0];
  assert.equal(work.primaryPoints,40);
  assert.equal(work.completionPercent,80);
  assert.equal(work.secondaryPoints,73);
  assert.equal(result.answer,undefined);
});

test('follow-up and classroom filters preserve the requested metric',async()=>{
  const {scoreSubjects,scoreQuestion}=await import('../src/chat-scores.js');
  assert.deepEqual(scoreSubjects('по русскому', ['Русский язык','Математика']),['Русский язык']);
  assert.deepEqual(scoreSubjects('по истории', ['Математика']),['История']);
  assert.equal(scoreQuestion('А вторичные?'),true);
  assert.equal(scoreQuestion('Что такое вторичные баллы?'),false);
  assert.equal(scoreQuestion('Как устроена первичная структура белка?'),false);
});
