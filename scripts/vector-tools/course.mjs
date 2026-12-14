import { profileCourse } from '../../src/profile-course/index.js';
import { fipiExercises, fipiMathExercises } from '../../src/fipi-content.js';

// The worker accepts only course content. No access to the school database is needed.
const corpus = profileCourse.map(row => ({
  title: row.name,
  text: row.rule + ' ' + row.example,
  source: 'Вектор · ' + row.name
}));
for (const row of [...fipiExercises, ...fipiMathExercises]) {
  corpus.push({
    title: row.subject + ' · ' + row.topic,
    text: row.prompt + ' ' + row.hint,
    source: row.source,
    url: row.sourceUrl
  });
}
process.stdout.write(JSON.stringify(corpus));
