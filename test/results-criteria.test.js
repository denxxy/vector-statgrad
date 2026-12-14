import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSheet } from '../src/results-xlsx.js';
import { workbookSubject } from '../src/subjects.js';

const sheet = (subject, headers, scores, maximum, total) => parseSheet([
  ['24.11.2026', 'Тренировочная работа по ' + subject + ' 11 класс\nКласс: 11б'],
  ['№ п.п.', 'Фамилия, имя обучающегося', ...headers, 'Всего баллов (из ' + maximum + ')'],
  [1, 'Тестов А.', ...scores, total],
  [2, '', ...headers.map(() => ''), ''],
  [null, '1 балл', ...scores]
], 1, 1);

test('history skips unused columns and rows', () => {
  const w = sheet('истории', ['нет', '1\n2б', 'нет\n0б', '2\n1б'], [0, 2, '', 'нет'], 3, 2);
  assert.equal(workbookSubject(w.title), 'История');
  assert.deepEqual(w.pupils.map(p => p.scores), [[2, 0]]);
});
test('English separates oral criteria and ignores the task choice', () => {
  const w = sheet('английскому языку', [3, '38 К1\n3б', 'УЧ 1\n1б', 'УЧ 4 K1\n4б', 'Выбор задания 38'],
    [1, 2, 'нет', 4, 2], 9, 7);
  assert.equal(workbookSubject(w.title), 'Английский язык');
  assert.deepEqual(w.tasks.map(t => t.number), ['3', '38 К1', 'УЧ 1', 'УЧ 4 К1']);
  assert.deepEqual(w.pupils[0].scores, [1, 2, 0, 4]);
});
test('social studies keeps each criterion and validates totals and duplicates', () => {
  const headers = ['24 К1\n3б', '24 К2\n1б', '25 К1\n2б'];
  const parse = (h, scores, total) => sheet('обществознанию', h, scores, 6, total);
  const w = parse(headers, [3, 1, 1], 5);
  assert.equal(workbookSubject(w.title), 'Обществознание');
  assert.deepEqual(w.tasks.map(t => t.number), ['24 К1', '24 К2', '25 К1']);
  assert.throws(() => parse(headers, [3, 1, 1], 4), /итог/);
  assert.throws(() => parse(headers, [3, 2, 1], 6), /балл от/);
  assert.throws(() => parse([headers[0], '24 K1\n1б', headers[2]], [3, 1, 1], 5), /уникальные/);
});
