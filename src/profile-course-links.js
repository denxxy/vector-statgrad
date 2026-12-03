import { readFileSync } from 'node:fs';
import { fipiMathTopicNames } from './fipi-topics.js';
import { profileCourse, relatedCourseUnits } from './profile-course/index.js';

const { tasks } = JSON.parse(readFileSync(new URL('../output/fipi-math-index.json', import.meta.url), 'utf8'));
const guideTopics = new Map([
  ['Mat_prof_1.pdf', 'Алгебраические преобразования'],
  ['Mat_prof_2_tekstovye_zadachi.pdf', 'Текстовые задачи'],
  ['Mat_prof_4_neravenstva.pdf', 'Неравенства'],
  ['Mat_prof_5_funkcii.pdf', 'Функции и графики'],
  ['Mat_prof_6_veroyatnost.pdf', 'Вероятность']
]);
const byCode = new Map(tasks.filter(({ fipiLevel }) => fipiLevel === 'profile').map(({ fipiId, referenceUrls }) => {
  const indexed = fipiMathTopicNames('profile', fipiId);
  const fromGuide = referenceUrls.map((url) => guideTopics.get(new URL(url).pathname.split('/').at(-1))).filter(Boolean);
  return [fipiId, [...new Set(indexed.length ? indexed : fromGuide)]];
}));

const codesByGroup = new Map();
for (const [code, groups] of byCode) {
  for (const group of groups) {
    if (!codesByGroup.has(group)) codesByGroup.set(group, []);
    codesByGroup.get(group).push(code);
  }
}

export function profileBankUnits(code, exerciseTopic) {
  const topics = [...(exerciseTopic ? [exerciseTopic] : []), ...(byCode.get(code) ?? fipiMathTopicNames('profile', code))];
  return [...new Set(topics.flatMap(relatedCourseUnits))];
}

const topicsByUnit = new Map(profileCourse.map((unit) => [unit.name, [...codesByGroup.keys()].filter((group) =>
  relatedCourseUnits(group).includes(unit))]));

export function profileBankExamples(name) {
  const codes = [...new Set((topicsByUnit.get(name) ?? []).flatMap((group) => codesByGroup.get(group)))];
  if (codes.length <= 3) return codes;
  return [codes[0], codes[Math.floor(codes.length / 2)], codes.at(-1)];
}
