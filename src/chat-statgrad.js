import { scoreSubjects } from './chat-scores.js';
import { report, workStatistics } from './analytics.js';
import { all } from './db.js';
import { scopedWorks, workSource } from './chat-context.js';
import { allWorksRequested, findClasses, findDates, findMonthDays, userText, workClassKey } from './chat-pupils.js';
import { date, mean } from '../public/ui.js';

const statgrad = /(?<!\p{L})(?:стат[\s-]*град|пробник|(?:пробн|тренировочн|диагностическ|контрольн)\p{L}*\s+(?:егэ|экзамен|работ))/iu;
const analysis = /покажи|динамик|разбер|проанализ|анализ|сравн|результат|статистик|сдач|участи|итог|сводк|балл|график|диаграм|успеваем|проверь|разбор|разбери|как\s+написал/iu;
const hasDate = (text) => findDates(text).size || findMonthDays(text).size;
function requestScope(messages) {
  const prompts = userText(messages);
  const latest = prompts.at(-1) || '';
  if ((statgrad.test(latest) && (analysis.test(latest) || hasDate(latest))) ||
      (allWorksRequested(latest) && (analysis.test(latest) || statgrad.test(latest)))) return latest;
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
    rows.push({ entry, stats, score: stats.average, submitted: stats.submitted, pending: stats.pending, tasks });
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

export function statgradAnalysis(user, messages, direct = false) {
  const prompts = userText(messages);
  const latest = prompts.at(-1);
  const followup = direct && /^(?:а )?(?:вторичн|первичн)\p{L}*(?: балл\p{L}*)?[?.! ]*$/iu.test(latest);
  const question = direct ? [followup && prompts.at(-2), latest].filter(Boolean).join(' ') : requestScope(messages);
  const classes = findClasses(question);
  const allEntries = scopedWorks(user);
  const subjects = scoreSubjects(question, all('SELECT DISTINCT subject FROM works').map(row => row.subject));
  const entries = allEntries.filter(({ work }) =>
    (!classes.size || classes.has(workClassKey(work.className))) && (!subjects.length || subjects.includes(work.subject))).reverse();
  const allDates = allWorksRequested(question);
  const dates = selectedDates(question, entries) ?? (allDates ? [...new Set(entries.map(({ work }) => work.date))] : null);
  const scheduled = dates && !allDates ? entries.filter(({ work }) => dates.includes(work.date)) : [];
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
  const topics = reviewTopics(rows);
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
    scope: isStudent ? 'personal' : 'classAverages',
    dates: resultDates,
    worksWithResults: rows.length,
    detailedWorks: Math.min(rows.length, 16),
    requestedPeriod: allDates ? 'allMatchingDates' : 'selectedDates',
    averageByWork: mean(rows.map(({ score }) => score)),
    groups: [...groups.values()].map(({ dates: days, scores, ...group }) => ({
      ...group, ...(isStudent && { className: undefined }), works: scores.length, average: mean(scores),
      first: { date: days[0], score: scores[0] }, last: { date: days.at(-1), score: scores.at(-1) }
    })),
    totalTopics: topics.length,
    topics: topics.slice(0, 16),
    works: rows.slice(-16).map(({ entry: { work }, result, stats, score, submitted, pending, tasks }) => ({
      title: work.title, ...(!isStudent && { className: work.className }), subject: work.subject, date: work.date, score,
      ...(isStudent ? { earned: result.earned, maximum: result.maximum, ege: result.ege } :
        { submitted, expected: work.expected, pending, primaryAverage: stats.primaryAverage, primaryMaximum: stats.primaryMaximum, egeAverage: stats.egeAverage }),
      totalTasks: tasks.length,
      tasks: tasks.slice(0, 60).map(({ number, topic, earned, maximum, full, partial, zero, total }) =>
        ({ number, topic, earned, maximum, full, partial, zero, total }))
    }))
  } }];
  return { sources, facts };
}
