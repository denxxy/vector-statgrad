import readExcelFile from 'read-excel-file/node';

export const unclassifiedTopic = 'Тема не указана';
const text = (value) => typeof value === 'string' ? value.trim() : '';
const compact = (value) => text(value).replace(/\s+/gu, ' ');
const classPattern = /(?:^|\s)класс\s*:\s*(\d{1,2}(?:\s*[-–]?\s*\p{L}{1,4}(?![\p{L}\p{N}]))?)(?![\p{L}\p{N}])/iu;
export const workbookClassPattern = /^\d{1,2}(?:\s*[-–]?\s*\p{L}{1,4})?$/u;
const prefixes = { A: 'А', B: 'В', C: 'С', K: 'К' };
const taskPattern = /^(?:задание\s*)?№?\s*(уч|[кkаaвbсc]?)\s*(\d{1,3})(?:\s*[кk]([1-9]\d?))?(?:\s*\(?\s*(\d{1,4})\s*б(?:алл(?:а|ов)?)?\.?\s*\)?)?$/iu;
const nameHeading = (cell) => /^(?:ф\.?\s*и\.?(?:\s*о\.?)?|фамилия)(?:$|[,\s])/iu.test(compact(cell));
const isEmpty = (value) => value == null || value === '';
const maximumHeading = (cell) => /^максимум(?: баллов)?$/iu.test(compact(cell));
const ignoredHeading = /^(?:нет(?:\s+0\s*б(?:алл(?:а|ов)?)?\.?)?|[-–—]|(?:№\s*)?вариант|выбор задания 38|зач[её]т\*?|%\s*выпол\s*нения|год\.?\s*отм\.?|примечание)$/iu;
const footerLabel = /^(?:\d+\s+балл(?:а|ов)?|нет ответа|тема не изучена|всего(?:\s+всего)?|итого|средний балл):?$|^\*/iu;

function dateValue(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString().slice(0, 10);
  const date = text(value).replace(/^дата(?: работы)?\s*:\s*/iu, '');
  const dotted = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(date);
  if (dotted) return `${dotted[3]}-${dotted[2].padStart(2, '0')}-${dotted[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '';
}

function points(value) {
  if (typeof value === 'number') return value;
  const score = text(value).toLocaleLowerCase('ru');
  if (score === 'нет') return 0;
  return /^\d+(?:[.,]\d+)?$/.test(score) ? Number(score.replace(',', '.')) : NaN;
}

export function parseSheet(data, headerIndex, pupilColumn, classOverride) {
  const header = data[headerIndex];
  const firstNameColumn = /^фамилия$/iu.test(compact(header[pupilColumn])) &&
    /^имя$/iu.test(compact(header[pupilColumn + 1])) ? pupilColumn + 1 : -1;
  const patronymicColumn = firstNameColumn !== -1 &&
    /^отчество$/iu.test(compact(header[firstNameColumn + 1])) ? firstNameColumn + 1 : -1;
  const lastNameColumn = Math.max(pupilColumn, firstNameColumn, patronymicColumn);
  const totalsColumn = header.findIndex((value, i) => i > lastNameColumn && /^(?:всего|итого|сумма)\s+баллов/iu.test(compact(value)));
  const maximumRow = maximumHeading(data[headerIndex + 1]?.[pupilColumn]) ? data[headerIndex + 1] : null;
  const serialColumn = header.findIndex((value, i) => i < pupilColumn && /^№\s*(?:п\.?\s*п\.?)?$/iu.test(text(value)));
  const lastColumn = totalsColumn === -1 ? header.length : totalsColumn;
  const tasks = [];
  const blankColumns = [];
  for (let column = lastNameColumn + 1; column < lastColumn; column++) {
    const heading = compact(String(header[column] ?? ''));
    const match = taskPattern.exec(heading);
    if (match) {
      const [, letter, digits, criterion, statedMaximum] = match;
      const taskNumber = Number(digits);
      if (taskNumber === 0) throw new Error(`Укажите положительный номер задания в столбце ${column + 1}.`);
      const prefix = letter.toUpperCase();
      const part = prefix === 'УЧ' ? 'УЧ ' : (prefixes[prefix] ?? prefix);
      const number = part + taskNumber + (criterion ? ' К' + criterion : '');
      const maximum = maximumRow ? points(maximumRow[column]) : Number(statedMaximum ?? 1);
      if (!Number.isInteger(maximum) || maximum < 1 || maximum > 9999 || (statedMaximum && maximum !== Number(statedMaximum))) {
        throw new Error(`Укажите корректный максимум для задания ${number} в столбце ${column + 1}.`);
      }
      tasks.push({ column, number, maximum });
    } else if (!heading && isEmpty(maximumRow?.[column])) {
      blankColumns.push(column);
    } else if (!ignoredHeading.test(heading)) {
      throw new Error(`Не распознан номер или максимум задания в столбце ${column + 1}.`);
    }
  }
  if (!tasks.length || tasks.length > 200 ||
      new Set(tasks.map((task) => task.number)).size !== tasks.length) {
    throw new Error('В заголовке должны быть уникальные номера заданий и положительные максимумы.');
  }
  const statedMaximum = /\(\s*из\s+(\d+)\s*\)/iu.exec(compact(header[totalsColumn]));
  if (statedMaximum && tasks.reduce((sum, task) => sum + task.maximum, 0) !== Number(statedMaximum[1])) {
    throw new Error('Максимальный балл в столбце «Всего баллов» не совпадает с суммой максимумов заданий.');
  }

  const preambleRows = data.slice(0, headerIndex);
  const preamble = preambleRows.flat();
  const field = (label) => {
    for (const row of preambleRows) {
      const column = row.findIndex((cell) => compact(cell).replace(/:$/, '').toLocaleLowerCase('ru') === label);
      if (column !== -1) return row[column + 1];
    }
  };
  const dates = new Set(preamble.map(dateValue).filter(Boolean));
  const classCell = preamble.find((cell) => classPattern.test(text(cell)));
  const classMatch = classPattern.exec(text(classCell));
  const title = compact(field('название работы')) || compact(text(classCell).slice(0, classMatch?.index ?? 0)) || compact(
    preamble.find((cell) => /(?:диагностическая|тренировочная|проверочная|контрольная)\s+работа/iu.test(text(cell))));
  const date = dateValue(field('дата')) || (dates.size === 1 ? [...dates][0] : '');
  const sheetClass = compact(field('класс')) || classMatch?.[1] || '';
  const className = classOverride || sheetClass;
  const subject = compact(field('предмет')) || compact(preamble
    .map((cell) => /^предмет\s*:\s*(.+)$/iu.exec(compact(cell))?.[1]).find(Boolean));
  if (!date || !workbookClassPattern.test(className) || !title) throw new Error('Укажите дату, название и класс над таблицей результатов.');

  const pupils = [];
  const firstPupil = headerIndex + (maximumRow ? 2 : 1);
  for (const [offset, row] of data.slice(firstPupil).entries()) {
    const line = firstPupil + offset + 1;
    const name = compact([row[pupilColumn], row[firstNameColumn], row[patronymicColumn]]
      .map(text).join(' '));
    if (firstNameColumn !== -1 && name && (!text(row[pupilColumn]) || !text(row[firstNameColumn]))) {
      throw new Error(`Строка ${line}: укажите фамилию и имя ученика.`);
    }
    if (!name && tasks.every(({ column }) => isEmpty(row[column])) &&
        (isEmpty(row[totalsColumn]) || (footerLabel.test(compact(row[totalsColumn])) && !(Number(row[serialColumn]) > 0))) &&
        blankColumns.every((column) => isEmpty(row[column]))) continue;
    if (footerLabel.test(name) && !(Number(row[serialColumn]) > 0)) continue;
    if (!name || name.split(' ').length < 2) throw new Error(`Строка ${line}: укажите фамилию и имя ученика.`);
    const unlabelled = blankColumns.find((column) => !isEmpty(row[column]));
    if (unlabelled !== undefined) throw new Error(`Строка ${line}: у балла в столбце ${unlabelled + 1} нет номера задания.`);
    const scores = tasks.map(({ column, number, maximum }) => {
      const score = points(row[column]);
      if (!Number.isFinite(score) || score < 0 || score > maximum) {
        throw new Error(`Строка ${line}, задание ${number}: укажите балл от 0 до ${maximum} или «нет».`);
      }
      return score;
    });
    if (!isEmpty(row[totalsColumn])) {
      const total = points(row[totalsColumn]);
      if (!Number.isFinite(total) || Math.abs(scores.reduce((sum, score) => sum + score, 0) - total) > 1e-8) {
        throw new Error(`Строка ${line}: итог не совпадает с суммой баллов по заданиям.`);
      }
    }
    pupils.push({ name, line, scores });
  }
  if (!pupils.length || pupils.length * tasks.length > 20000) throw new Error('Поддерживается от 1 до 20 000 оценок за задания.');
  return { title, date, className, subject, tasks, pupils };
}

export async function readResultsWorkbook(encoded, classOverride = '') {
  if (typeof encoded !== 'string' || !encoded || encoded.length > 4_666_668 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error('Выберите XLSX-файл до 3,5 МБ.');
  const buffer = Buffer.from(encoded, 'base64');
  if (buffer.length > 3_500_000 || buffer.subarray(0, 4).toString('hex') !== '504b0304') {
    throw new Error('Файл должен быть сохранён в формате XLSX.');
  }
  let sheets;
  try {
    sheets = await readExcelFile(buffer);
  } catch {
    throw new Error('Не удалось прочитать книгу Excel. Проверьте файл и сохраните его в формате XLSX.');
  }

  const resultSheets = [];
  for (const { data } of sheets) {
    const headerIndex = data.findIndex((row, i) => {
      const pupilColumn = row.findIndex(nameHeading);
      return pupilColumn >= 0 && (maximumHeading(data[i + 1]?.[pupilColumn]) ||
        row.slice(pupilColumn + 1).some((cell) => taskPattern.test(compact(String(cell ?? '')))));
    });
    if (headerIndex !== -1) resultSheets.push({ data, headerIndex });
  }
  if (resultSheets.length !== 1) throw new Error('В книге должен быть один лист с именами учеников и баллами по заданиям.');
  const { data, headerIndex } = resultSheets[0];
  return parseSheet(data, headerIndex, data[headerIndex].findIndex(nameHeading), classOverride);
}
