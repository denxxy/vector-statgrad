import { report, workStatistics } from './analytics.js';
import { all } from './db.js';
import { scopedWorks, workSource } from './chat-context.js';
import { findClasses, findDates, findMonthDays, userText, workClassKey } from './chat-pupils.js';
import { date, mean, pct, primaryResult } from '../public/ui.js';

const statgrad = /(?<!\p{L})стат[\s-]*град/iu;
const analysis = /анализ|сравн|результат|статистик|сдач|участи|итог|сводк|балл|график|диаграм|успеваем|проверь|разбор|разбери|как\s+написал/iu;
const hasDate = (text) => findDates(text).size || findMonthDays(text).size;
const safeCell = (value) => String(value).replace(/[\\`*_[\]<>|]/g, '\\$&').replace(/\s+/gu, ' ').trim();
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

function requestScope(messages) {
  const prompts = userText(messages);
  const latest = prompts.at(-1) || '';
  if (statgrad.test(latest) && (analysis.test(latest) || hasDate(latest))) return latest;
  if (!hasDate(latest) || !/^(?:а\s+)?(?:за\s+|от\s+)?\d/iu.test(latest.trim())) return '';
  const previous = prompts.at(-2) || '';
  return statgrad.test(previous) && (analysis.test(previous) || hasDate(previous)) ? latest : '';
}

export const wantsStatgradAnalysis = (messages) => Boolean(requestScope(messages));

function selectedDates(question, entries) {
  const dates = findDates(question);
  const known = [...new Set(entries.map(({ work }) => work.date))].sort().reverse();
  if (dates.size) {
    if (dates.size !== 2 || !/(?:^|\s)(?:с|от)\s+.+\s+(?:по|до)\s+/iu.test(question)) return [...dates].sort();
    const [start, end] = [...dates].sort();
    return known.filter((day) => day >= start && day <= end).sort();
  }
  const monthDays = findMonthDays(question);
  if (!monthDays.size) return null;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(new Date());
  return [...new Set([...monthDays].map((monthDay) => known.find((day) => day.endsWith(monthDay) && day <= today)
    || known.find((day) => day.endsWith(monthDay))).filter(Boolean))].sort();
}

function resultsFor(user, entries, dates) {
  const rows = [];
  let latest;
  for (const entry of entries) {
    const { work } = entry;
    if (dates ? !dates.includes(work.date) : latest && work.date !== latest) continue;
    if (user.role === 'student') {
      const personal = report(user, work);
      if (!personal) continue;
      latest ??= work.date;
      rows.push({ entry, result: personal, score: personal.score, tasks: personal.items });
      continue;
    }
    const { stats, tasks } = workStatistics(work);
    if (!stats.submitted) continue;
    latest ??= work.date;
    rows.push({ entry, score: stats.average, submitted: stats.submitted, pending: stats.pending, tasks });
  }
  return rows.sort((a, b) => a.entry.work.date.localeCompare(b.entry.work.date) ||
    a.entry.work.className.localeCompare(b.entry.work.className, 'ru', { numeric: true }) ||
    a.entry.work.title.localeCompare(b.entry.work.title, 'ru'));
}

function reviewTopics(rows) {
  const topics = new Map();
  for (const { tasks } of rows) {
    for (const { topic, earned, maximum } of tasks) {
      if (!topic || maximum <= 0) continue;
      const total = topics.get(topic) || { topic, earned: 0, maximum: 0 };
      total.earned += earned;
      total.maximum += maximum;
      topics.set(topic, total);
    }
  }
  return [...topics.values()].filter(({ earned, maximum }) => earned < maximum)
    .sort((a, b) => a.earned / a.maximum - b.earned / b.maximum || a.topic.localeCompare(b.topic, 'ru'));
}

function scoreChart(rows, title, labels) {
  const entries = new Map();
  for (const row of rows) {
    const label = labels(row.entry.work);
    const scores = entries.get(label) || [];
    scores.push(row.score);
    entries.set(label, scores);
  }
  const items = [...entries].slice(0, 10).map(([label, scores]) => ({ label, value: mean(scores) }));
  return items.length < 2 ? '' : ['```vector-visual', JSON.stringify({ type: 'bar', title, unit: '%', items }), '```'].join('\n');
}

export function statgradAnalysis(user, messages) {
  const question = requestScope(messages);
  const classes = findClasses(question);
  const query = question.toLowerCase();
  const allEntries = scopedWorks(user);
  const subjects = all('SELECT DISTINCT subject FROM works').map(({ subject }) => subject).filter((subject) => {
    const label = subject.toLowerCase();
    return query.includes(label.length > 6 ? label.slice(0, -2) : label);
  });
  const entries = allEntries.filter(({ work }) =>
    (!classes.size || classes.has(workClassKey(work.className))) && (!subjects.length || subjects.includes(work.subject))).reverse();
  const allDates = /(?:за\s+(?:весь\s+период|вс[её]\s+время)|по\s+всем\s+работам)/iu.test(question);
  const dates = selectedDates(question, entries) ?? (allDates ? [...new Set(entries.map(({ work }) => work.date))] : null);
  const scheduled = dates ? entries.filter(({ work }) => dates.includes(work.date)) : [];
  const rows = resultsFor(user, entries, dates);
  const isStudent = user.role === 'student';
  const sourceEntries = [...new Map([...rows.map(({ entry }) => entry), ...(isStudent ? [] : scheduled)]
    .map((entry) => [entry.work.id, entry])).values()];
  const sources = sourceEntries.slice(0, 6).map((entry) => {
    const link = workSource(entry, user);
    if (!isStudent) link.label = `${entry.work.className} · ${link.label}`;
    return link;
  });
  if (!rows.length) {
    const day = dates?.length === 1 ? ` за ${date(dates[0], 'long')}` : ' на указанную дату';
    const answer = scheduled.length
      ? `В расписании есть работы${day}. ${isStudent ? 'Ваши баллы по этим работам ещё не загружены.' : 'Результаты по этим работам ещё не загружены.'}`
      : `В вашем кабинете нет доступных работ СтатГрада${dates?.length || hasDate(question) ? day : ''}.`;
    return { answer, sources, facts: [] };
  }
  const resultDates = [...new Set(rows.map(({ entry }) => entry.work.date))];
  const period = resultDates.length === 1 ? date(resultDates[0], 'long')
    : date(resultDates[0], 'long') + ' — ' + date(resultDates.at(-1), 'long');
  const lines = [`### СтатГрад за ${period}`];
  if (isStudent) {
    lines.push(`**Среднее выполнение по вашим работам: ${pct(mean(rows.map(({ score }) => score)))}.**`,
      ['| Работа | Баллы | Выполнение |', '| --- | ---: | ---: |', ...rows.slice(0, 24).map(({ entry, result, score }) =>
        `| ${safeCell(entry.work.title)} | ${primaryResult(result.earned, result.maximum)} | ${pct(score)} |`)].join('\n'));
  } else {
    const expected = rows.reduce((total, { entry }) => total + entry.work.expected, 0);
    const pending = sum(rows, 'pending');
    lines.push(`**Загружено результатов: ${sum(rows, 'submitted')} из ${expected} заявленных участников по работам с баллами.** Среднее выполнение по работам: **${pct(mean(rows.map(({ score }) => score)))}**.`,
      ['| Класс | Работа | Загружено | Среднее выполнение |', '| --- | --- | ---: | ---: |',
        ...rows.slice(0, 24).map(({ entry, submitted, score }) =>
          `| ${safeCell(entry.work.className)} | ${safeCell(entry.work.title)} | ${submitted} из ${entry.work.expected} | ${pct(score)} |`)].join('\n'));
    if (pending) lines.push(`В расчёте учтены результаты из импорта, ожидающие привязки: ${pending}.`);
  }
  const chart = scoreChart(rows, isStudent ? 'Выполнение работ' : 'Среднее выполнение по классам',
    isStudent ? (work) => work.title + ', ' + date(work.date) : (work) => work.className);
  if (chart) lines.push(chart);
  const topics = reviewTopics(rows);
  if (topics.length) lines.push('#### Темы для повторения\n' + topics.slice(0, 3).map(({ topic, earned, maximum }) =>
    `- ${safeCell(topic)}: ${pct(Math.round(100 * earned / maximum))} от возможных баллов.`).join('\n'));
  if (rows.length > 24) lines.push(`В таблице показаны 24 из ${rows.length} работ с результатами. Сводка учитывает все подходящие работы.`);
  if (scheduled.length > rows.length) {
    lines.push('По части работ за выбранные даты баллы ещё не загружены.');
  }
  const groups = new Map();
  for (const { entry: { work }, score, submitted, pending } of rows) {
    const key = JSON.stringify([work.className, work.subject]);
    const group = groups.get(key) || { className: work.className, subject: work.subject,
      dates: [], scores: [], submitted: 0, expected: 0, pending: 0 };
    group.dates.push(work.date);
    group.scores.push(score);
    group.submitted += submitted ?? 1;
    group.expected += isStudent ? 1 : work.expected;
    group.pending += pending ?? 0;
    groups.set(key, group);
  }
  const facts = [{ resource: 'statgrad-statistics', result: {
    dates: resultDates,
    worksWithResults: rows.length,
    averageByWork: mean(rows.map(({ score }) => score)),
    groups: [...groups.values()].map(({ dates: days, scores, ...group }) => ({
      ...group, works: scores.length, average: mean(scores),
      first: { date: days[0], score: scores[0] }, last: { date: days.at(-1), score: scores.at(-1) }
    })),
    totalTopics: topics.length,
    topics: topics.slice(0, 16),
    works: rows.slice(-16).map(({ entry: { work }, result, score, submitted, pending, tasks }) => ({
      title: work.title, className: work.className, subject: work.subject, date: work.date, score,
      ...(isStudent ? { earned: result.earned, maximum: result.maximum, ege: result.ege } :
        { submitted, expected: work.expected, pending }),
      totalTasks: tasks.length,
      tasks: tasks.slice(0, 40).map(({ number, topic, earned, maximum, full, partial, zero, total }) =>
        ({ number, topic, earned, maximum, full, partial, zero, total }))
    }))
  } }];
  return { answer: lines.join('\n\n'), sources, facts };
}
