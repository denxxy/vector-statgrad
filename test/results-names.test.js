import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comparableName, resultMatches } from '../src/names.js';

test('matches an abbreviated surname and initial to one active pupil', () => {
  const pupil = { id: 1, name: 'Пётр Андреевич Семёнов', active: true };
  const otherPupil = { id: 2, name: 'Семёнов Николай', active: true };
  const roster = [pupil, otherPupil];
  assert.deepEqual(resultMatches([{ name: 'Семенов П.' }], roster), [pupil]);
  assert.deepEqual(resultMatches([{ nameKey: comparableName('Семенов П.') }], roster), [pupil]);
  assert.deepEqual(resultMatches([{ name: 'Семенов А.' }], roster), [null]);
  assert.deepEqual(resultMatches([{ name: 'Семонов П.' }], roster), [null]);
  assert.deepEqual(resultMatches([{ name: 'Семенов П.' }], [{ ...pupil, active: false }]), [null]);
});

test('leaves ambiguous initials and multiple rows for one pupil unmatched', () => {
  const pupil = { id: 1, name: 'Семёнов Павел', active: true };
  const secondPupil = { id: 2, name: 'Семенов Пётр', active: true };
  assert.deepEqual(resultMatches([{ name: 'Семенов П.' }], [pupil, secondPupil]), [null]);
  assert.deepEqual(resultMatches([{ name: 'Семёнов Павел' }, { name: 'Семенов П.' }], [pupil]), [null, null]);
});

test('matches commas and initials without a dot while keeping homonyms pending', () => {
  const pupil = { id: 1, name: 'Пётр Семёнов', active: true };
  for (const name of ['Семенов, Петр', 'Семёнов П', 'Семенов, П.']) {
    assert.deepEqual(resultMatches([{ name }], [pupil]), [pupil]);
  }
  const homonym = { ...pupil, id: 2, name: 'Петр Семенов' };
  assert.deepEqual(resultMatches([{ name: 'Петр Семенов' }], [pupil, homonym]), [null]);
});
