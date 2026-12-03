import { extname } from 'node:path';
import { parse } from 'csv-parse/sync';

const columns = new Map([
  ['subject', 'subject'], ['предмет', 'subject'],
  ['topic', 'topic'], ['тема', 'topic'],
  ['prompt', 'prompt'], ['условие', 'prompt'],
  ['answer', 'answer'], ['ответ', 'answer'],
  ['hint', 'hint'], ['подсказка', 'hint'],
  ['source', 'source'], ['источник', 'source'],
  ['sourceurl', 'sourceUrl'], ['ссылка', 'sourceUrl'],
  ['fipilevel', 'fipiLevel'], ['level', 'fipiLevel'], ['уровень', 'fipiLevel'],
  ['fipiid', 'fipiId'], ['qid', 'fipiId'], ['код фипи', 'fipiId'],
  ['permissionconfirmed', 'permissionConfirmed'], ['публикация разрешена', 'permissionConfirmed']
]);
const levelNames = new Map([
  ['base', 'base'], ['базовый', 'base'], ['базовый уровень', 'base'],
  ['profile', 'profile'], ['профильный', 'profile'], ['профильный уровень', 'profile']
]);

function exerciseRow(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
  const exercise = { ...row };
  if (typeof exercise.answer === 'number' && Number.isFinite(exercise.answer)) exercise.answer = String(exercise.answer);
  if (typeof exercise.fipiLevel === 'string') {
    const level = exercise.fipiLevel.trim().toLowerCase();
    exercise.fipiLevel = levelNames.get(level) || level;
  }
  if (exercise.fipiId === '' && exercise.fipiLevel === '') {
    delete exercise.fipiId;
    delete exercise.fipiLevel;
  }
  return exercise;
}

function readTable(contents, extension) {
  const header = contents.trimStart().split(/\r?\n/, 1)[0];
  const delimiter = extension === '.tsv' || header.includes('\t') ? '\t' : header.includes(';') ? ';' : ',';
  let records;
  try {
    records = parse(contents, {
      delimiter, trim: true, skip_empty_lines: true, info: true, max_record_size: 20000,
      columns: (fields) => {
        const headers = fields.map((field) => {
          const key = columns.get(field.trim().toLowerCase());
          if (!key) throw new Error(`Неизвестный столбец «${field}».`);
          return key;
        });
        if (new Set(headers).size !== headers.length) throw new Error('В таблице повторяются заголовки столбцов.');
        for (const required of ['topic', 'prompt']) {
          if (!headers.includes(required)) throw new Error(`В таблице отсутствует столбец ${required}.`);
        }
        return headers;
      }
    });
  } catch (error) {
    if (!error.code) throw error;
    throw new Error(`Строка ${error.lines || 1}. Проверьте разделители, число столбцов и кавычки.`);
  }
  return {
    topics: [],
    exercises: records.map(({ record }) => {
      const row = exerciseRow(record);
      row.permissionConfirmed = /^(true|да|1)$/i.test(row.permissionConfirmed ?? '');
      return row;
    }),
    lines: records.map(({ info }) => info.lines)
  };
}

export function parseMaterialsFile(file) {
  if (typeof file?.name !== 'string' || typeof file.contents !== 'string') {
    throw new Error('Выберите файл материалов.');
  }
  const contents = file.contents.replace(/^\uFEFF/, '');
  const extension = extname(file.name).toLowerCase();
  if (extension === '.csv' || extension === '.tsv') return readTable(contents, extension);
  if (extension !== '.json') throw new Error('Выберите файл JSON, CSV или TSV.');
  let document;
  try {
    document = JSON.parse(contents);
  } catch {
    throw new Error('Не удалось прочитать JSON. Проверьте синтаксис файла.');
  }
  const batch = Array.isArray(document) ? { topics: [], exercises: document } : document;
  if (!batch || typeof batch !== 'object') throw new Error('JSON должен содержать объект или список заданий.');
  return {
    topics: batch.topics ?? [],
    exercises: Array.isArray(batch.exercises) ? batch.exercises.map(exerciseRow) : batch.exercises ?? []
  };
}
