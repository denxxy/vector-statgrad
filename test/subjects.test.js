import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workbookSubject } from '../src/subjects.js';

test('detects subjects in Russian work titles and falls back to the file name', () => {
  for (const [title, expected] of [
    ['физике', 'Физика'], ['химии', 'Химия'], ['биологии', 'Биология'],
    ['истории', 'История'], ['географии', 'География'], ['обществознанию', 'Обществознание'],
    ['литературе', 'Литература'], ['английскому языку', 'Английский язык'],
    ['информатике и ИКТ', 'Информатика'], ['русскому языку', 'Русский язык'],
    ['математике (профиль)', 'Математика'], ['физической культуре', 'Физическая культура']
  ]) {
    assert.equal(workbookSubject('Работа по ' + title, 'география.xlsx'), expected);
  }
  assert.equal(workbookSubject('Тест №1', '11А_НЕМЕЦКИЙ_ЯЗЫК.xlsx'), 'Немецкий язык');
  assert.throws(() => workbookSubject('История и география', 'история.xlsx'), /однозначно/);
  assert.throws(() => workbookSubject('Диагностика'), /предмет/);
});
