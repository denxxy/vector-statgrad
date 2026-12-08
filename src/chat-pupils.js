import { workStatistics } from './analytics.js';
import { all } from './db.js';
import { date } from '../public/ui.js';

const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const namedMonth = `(?<!\\d)(\\d{1,2})\\s+(${months.join('|')})`;
const latinClassLetters = { A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х', Y: 'У' };
export const workClassKey = (name) => name.toUpperCase().replace(/[-–\s]/gu, '').replace(/[A-Z]/g, (letter) => latinClassLetters[letter] || letter);
const classCollator = new Intl.Collator('ru', { numeric: true });

export function findDates(text) {
  const found = new Set();
  function add(y, m, d) {
    const year = y.length === 2 ? '20' + y : y;
    const iso = [year, String(m).padStart(2, '0'), String(d).padStart(2, '0')].join('-');
    const parsed = new Date(iso);
    if (Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === iso) found.add(iso);
  }
  for (const [, y, m, d] of text.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) add(y, m, d);
  for (const [, d, m, y] of text.matchAll(/\b(\d{1,2})[./](\d{1,2})[./](20\d{2}|\d{2})\b/g)) add(y, m, d);
  const named = new RegExp(`${namedMonth}\\s+(20\\d{2})(?!\\d)`, 'giu');
  for (const [, d, m, y] of text.matchAll(named)) add(y, months.indexOf(m.toLowerCase()) + 1, d);
  return found;
}

export function findMonthDays(text) {
  const monthDays = new Set();
  const add = (day, month) => monthDays.add(String(month).padStart(2, '0') + '-' + day.padStart(2, '0'));
  const named = new RegExp(`${namedMonth}(?!\\p{L})`, 'giu');
  for (const [, day, month] of text.matchAll(named)) add(day, months.indexOf(month.toLowerCase()) + 1);
  for (const [, day, month] of text.matchAll(/(?<![\d./])(\d{1,2})[./](\d{1,2})(?!\d|[./]\d|\s*%)/g)) add(day, month);
  return monthDays;
}

export function findClasses(text) {
  const classes = new Set();
  for (const [, grade, gap, letter] of text.matchAll(/(?<![\p{L}\d./])(1[01]|[1-9])(\s*[-–]?\s*)([А-ЯЁA-Z]{1,3})(?![\p{L}\d])/giu)) {
    if (['кл', 'г', 'мая'].includes(letter.toLowerCase())) continue;
    if (/^\s+$/u.test(gap) && /^(?:и|в|с|до|по|за|из|или)$/u.test(letter)) continue;
    classes.add(workClassKey(grade + letter));
  }
  return classes;
}

export const userText = (messages) => messages.filter(({ role }) => role === 'user')
  .map(({ content }) => content.split(/\n\nТекст вложения \d+\n/u, 1)[0]);

export function wantsPupilList(messages) {
  const prompts = userText(messages);
  const question = prompts.at(-1)?.toLowerCase() || '';
  const ranking = /наименьш|наибольш|хуже|лучше|слаб|сильн|отста|рейтинг|меньше|ниже|выше|больше|набра|написал|сделал|решил|справил/iu.test(question);
  const people = /ученик|учениц|учащ|школьник|фио|фамили|поим[её]нно|(?:^|\s)кто(?:\s|$)/iu.test(question);
  const list = /ученик(?:и|ов|ам|ах|ами)(?!\p{L})|учениц(?:ы|ам|ах|ами)?(?!\p{L})|учащ(?:иеся|ихся|имся)|школьник(?:и|ов|ам)|фио|поим[её]нно|фамилии/iu.test(question);
  const followup = /поим[её]нно|фамилии|конкретн\p{L}*\s+учен|(?:^|\s)кто\s+из\s+них/iu.test(question) &&
    prompts.slice(0, -1).some((prompt) => /балл|результат|оценк|успева|написал/iu.test(prompt));
  return followup || (people && ranking) || (list && /балл|результат|оценк|успева|рейтин|персонал|индивидуал|класс/iu.test(question));
}

function requestedValue(question) {
  const match = /(?:ниже|меньше|менее|не\s+более|не\s+выше|выше|больше|более|не\s+менее|не\s+ниже)\s+(\d{1,3}(?:[.,]\d+)?)\s*%/iu.exec(question);
  if (!match) return null;
  const value = Number(match[1].replace(',', '.'));
  if (value > 100) return null;
  const inclusive = match[0].toLowerCase().startsWith('не ');
  const lower = /(?:не\s+более|не\s+выше|^(?:ниже|меньше|менее))/iu.test(match[0]);
  return { value, inclusive, lower };
}

function filterPupilScore(score, filter) {
  if (!filter) return true;
  if (score === filter.value) return filter.inclusive;
  return filter.lower ? score < filter.value : score > filter.value;
}

export function pupilWorkGroups(permitted, messages, query, identify, inheritScope = true) {
  const prompts = userText(messages);
  const question = prompts.at(-1) || '';
  const references = [question, query || '', ...(inheritScope ? prompts.slice(0, -1).reverse() : [])];
  const allDates = /за\s+(?:весь\s+период|вс[её]\s+время)|по\s+всем\s+работам/iu.test(question);
  const dateQuery = allDates ? question : references.find((value) => findDates(value).size || findMonthDays(value).size) || '';
  const dates = findDates(dateQuery);
  const days = dates.size ? new Set() : findMonthDays(dateQuery);
  const matchingDays = new Map();
  for (const { work } of permitted) {
    const day = work.date.slice(5);
    if (days.has(day) && (!matchingDays.has(day) || work.date > matchingDays.get(day))) matchingDays.set(day, work.date);
  }
  const range = dates.size === 2 && /(?:^|\s)(?:с|от)\s+.+\s+(?:по|до)\s+/iu.test(dateQuery)
    ? [...dates].sort() : null;
  const classes = /по\s+всем\s+классам|во\s+всех\s+классах/iu.test(question)
    ? new Set() : references.map(findClasses).find((values) => values.size) || new Set();
  const subjectNames = all('SELECT DISTINCT subject FROM works').map(({ subject }) => subject);
  const subjectMatches = (text) => subjectNames.filter((subject) => {
    const title = subject.toLowerCase(), normalized = text.toLowerCase();
    return normalized.includes(title) || (title.length > 6 && normalized.includes(title.slice(0, -2)));
  });
  const subjects = /по\s+всем\s+предметам/iu.test(question)
    ? [] : references.map(subjectMatches).find((matches) => matches.length) || [];
  const key = query?.trim();
  const exactId = /работ(?:а|е|у|ы)\s+(?:id\s*[:№]?\s*|№\s*)(\d+)(?![\d./-])/iu.exec(question)?.[1];
  const id = exactId ? Number(exactId) : /^\d+$/.test(key) && !dates.size && !classes.size ? Number(key) : undefined;
  const codeText = [question, key].filter(Boolean).join(' ').toLowerCase().split(/[^\p{L}\d_.-]+/u);
  const knownCode = all('SELECT code FROM works').find(({ code }) => codeText.includes(code.toLowerCase()))?.code;
  const minFirst = !/лучш|наивысш|наибольш|сам[а-я]+\s+высок/iu.test(question);
  const threshold = requestedValue(question);
  const matching = permitted.filter(({ work }) =>
    (range ? work.date >= range[0] && work.date <= range[1] : !dates.size || dates.has(work.date)) &&
    (!days.size || matchingDays.get(work.date.slice(5)) === work.date) &&
    (!classes.size || classes.has(workClassKey(work.className))) &&
    (!subjects.length || subjects.includes(work.subject)) && (id === undefined || work.id === id) &&
    (!knownCode || work.code === knownCode))
    .sort((a, b) => b.work.date.localeCompare(a.work.date) || classCollator.compare(a.work.className, b.work.className));
  const groups = [];
  let latestDate;
  for (const entry of matching) {
    const { work, mode } = entry;
    if (latestDate && !dates.size && !days.size && !allDates && !identify && work.date !== latestDate) break;
    const { students, pendingStudents, stats, tasks } = workStatistics(work);
    const allPupils = [...students, ...pendingStudents];
    if (!allPupils.length) continue;
    const people = allPupils.filter((pupil) => (!identify || identify(pupil, work)) && filterPupilScore(pupil.score, threshold))
      .sort((a, b) => (minFirst ? a.score - b.score : b.score - a.score) || classCollator.compare(a.name, b.name));
    if (identify && !people.length) continue;
    latestDate ??= work.date;
    const href = `/cabinet/work/${work.id}/${mode}`;
    const rows = people.map(({ name, userId, earned, maximum, score }) => ({
        name, earned, maximum, score, pending: !userId,
        href: userId ? `/cabinet/pupil/${work.id}/${mode}/${userId}` : href
      }));
    const table = { className: work.className, title: work.title, date: date(work.date, 'long'), href, submitted: allPupils.length,
      direction: minFirst ? 'ascending' : 'descending', rows };
    groups.push({ entry, stats, tasks, people, allPupils, table });
  }
  return groups;
}
