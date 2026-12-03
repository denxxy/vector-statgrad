import { readFileSync } from 'node:fs';

const bankUrl = 'https://ege.fipi.ru/bank/index.php';

export const fipiMathLevels = {
  base: { label: 'Базовый', project: 'E040A72A1A3DABA14C90C97E0B6EE7DC8' },
  profile: { label: 'Профильный', project: 'AC437B34557F88EA4115D2F374B0A07B' }
};

const fipiProjects = {
  ...Object.fromEntries(Object.entries(fipiMathLevels).map(([level, { project }]) => [project, { subject: 'Математика', level, project }])),
  AF0ED3F2557F8FFC4C06F80B6803FD26: { subject: 'Русский язык', project: 'AF0ED3F2557F8FFC4C06F80B6803FD26' },
  B9ACA5BBB2E19E434CD6BEC25284C67F: { subject: 'Информатика', project: 'B9ACA5BBB2E19E434CD6BEC25284C67F' }
};

export function fipiTaskUrl(project, id) {
  const params = new URLSearchParams({ proj: project });
  if (id) params.set('qid', id);
  return `${bankUrl}?${params}`;
}

export function fipiMathUrl(level, id) {
  return fipiTaskUrl(fipiMathLevels[level].project, id);
}

// Task IDs published in the FIPI 2026 preparation guides.
const firstBatch = [
  ['base', 'Вероятность', ['025E49', '08D94A', '574444']],
  ['base', 'Алгебраические преобразования', ['D7EAF2', '8A9A85', 'F73247']],
  ['profile', 'Вероятность', ['1B431B', 'ED19F5']],
  ['profile', 'Алгебраические преобразования', ['2D68F1', '133372']],
  ['profile', 'Производная и её применение', ['5750FE', '6310FE']]
];

export const fipiMathTemplate = {
  topics: [],
  exercises: firstBatch.flatMap(([level, topic, ids]) => ids.map((id) => ({
    subject: 'Математика', topic, fipiLevel: level, fipiId: id,
    sourceUrl: fipiMathUrl(level, id), prompt: '', answer: '', hint: '', permissionConfirmed: false
  })))
};

export function fipiTaskFromUrl(value) {
  if (!value) return null;
  const url = new URL(value);
  if (url.origin !== 'https://ege.fipi.ru' || !['/bank/', '/bank/index.php'].includes(url.pathname)) return null;
  const project = url.searchParams.get('proj')?.toUpperCase();
  const id = url.searchParams.get('qid')?.toUpperCase();
  if (!id || !/^[0-9A-F]{6}$/.test(id) || !Object.hasOwn(fipiProjects, project)) return null;
  return { ...fipiProjects[project], id };
}

export function fipiTaskReference(row, sourceUrl) {
  const fromUrl = fipiTaskFromUrl(sourceUrl);
  if (!Object.hasOwn(row, 'fipiLevel') && !Object.hasOwn(row, 'fipiId')) return fromUrl;
  const level = row.fipiLevel;
  const id = typeof row.fipiId === 'string' ? row.fipiId.trim().toUpperCase() : '';
  if (typeof level !== 'string' || !Object.hasOwn(fipiMathLevels, level) || !/^[0-9A-F]{6}$/.test(id)) {
    throw new Error('Для задания ФИПИ укажите уровень base или profile и шестизначный код из цифр и букв A–F.');
  }
  if (sourceUrl && (fromUrl?.level !== level || fromUrl.id !== id)) {
    throw new Error('Ссылка на задание ФИПИ должна соответствовать указанному номеру и уровню.');
  }
  return { level, id, subject: 'Математика', project: fipiMathLevels[level].project };
}

const index = JSON.parse(readFileSync(new URL('../output/fipi-math-index.json', import.meta.url), 'utf8'));
export const fipiMathCatalog = Object.fromEntries(Object.keys(fipiMathLevels).map((level) => [level, []]));
for (const { fipiLevel, fipiId } of index.tasks) {
  if (Object.hasOwn(fipiMathLevels, fipiLevel) && /^[0-9A-F]{6}$/.test(fipiId)) {
    fipiMathCatalog[fipiLevel].push(fipiId);
  }
}
