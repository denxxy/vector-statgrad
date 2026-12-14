import { all, demo, get } from './db.js';
import { report, staffDashboard, studentDashboard, worksFor, workStatistics } from './analytics.js';
import { fipiMathCatalog, fipiMathTemplate } from './fipi-math.js';
import { fipiMathTopicNames } from './fipi-topics.js';
import { courseDetails, courseUnit, profileCourseSubject } from './profile-course/index.js';
import { unclassifiedTopic } from './results-xlsx.js';
import { date, mean } from '../public/ui.js';
import { findClasses, findDates, workClassKey } from './chat-pupils.js';
import { readPersonStatistics } from './chat-person-analysis.js';

const resourceGuide = {
  overview: 'сводка, расписание, прогресс и темы для повторения; query — предмет или класс',
  works: 'список и результаты работ, сравнение за период; query — предмет, класс, дата или название',
  work: 'баллы, результаты по заданиям и темы конкретной работы; query — код, ID, название, дата или предмет',
  statistics: 'статистика по всем доступным работам в рамках запроса: динамика, посещаемость, результаты классов и предметов, задания и затруднения; query — предмет, класс, дата или период',
  topic: 'теория, примеры, практика, поиск задания ФИПИ по коду; query — название темы, ID или код ФИПИ',
  exercise: 'условие и прогресс по упражнению Вектора; query — ID или точный фрагмент условия',
  pupil: 'индивидуальные баллы. Для списка учеников, рейтинга или поиска низких результатов, даже если фамилии не указаны, запрашивай pupil с пустым полем pupil. Для конкретного ученика укажи имя в поле pupil. В query укажи работу, дату, предмет или классы.',
  admin: 'состояние учётных записей, журнал, импорт, ФИПИ; query — название нужных данных, pupil — имя или логин для локального поиска'
};

const short = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const normalize = (value) => String(value ?? '').toLocaleLowerCase('ru').replaceAll('ё', 'е');
const terms = (query) => [...new Set(normalize(query).match(/[\p{L}\p{N}]+/gu) || [])];
const source = (label, href) => ({ label, href });
const today = () => demo ? '2026-12-02' : new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(new Date());

export function cabinetPlanner(role) {
  const allowed = Object.entries(resourceGuide).filter(([resource]) =>
    (resource !== 'admin' || role === 'admin') && (resource !== 'pupil' || role !== 'student'));
  return `Определи, нужны ли данные школьного кабинета для ответа на последний вопрос. Учитывай предыдущие реплики для уточнений.
Верни только JSON {"queries":[{"resource":"work","query":"название или код","pupil":""}]}, максимум 3 запроса. Для общего учебного вопроса верни {"queries":[]}.
В query указывай название, предмет, класс, дату или краткие ключевые слова. Слова «мои», «последние», «результаты», «оценки» не являются фильтрами. Если пользователь не указал фильтр, оставь query пустым. Для одной работы используй work, для расписания overview, для анализа нескольких работ или классов используй statistics.
Доступные ресурсы для роли ${role}:\n${allowed.map(([key, description]) => key + ': ' + description).join('\n')}`;
}

function matching(rows, query, describe) {
  const words = terms(query);
  if (!words.length) return [...rows].reverse();
  const exact = normalize(query.trim());
  return [...rows].reverse().map((row) => {
    const text = normalize(describe(row));
    const score = words.filter((word) => text.includes(word)).length;
    return { row, score: score + (text.includes(exact) ? words.length : 0) };
  }).filter(({ score }) => score).sort((a, b) => b.score - a.score).map(({ row }) => row);
}

function workMatches(rows, query) {
  if (/^\d+$/.test(query)) return rows.filter(({ work }) => work.id === Number(query));
  const classes = findClasses(query);
  const dates = findDates(query);
  const range = dates.size === 2 && /(?:^|\s)(?:с|от)\s+.+\s+(?:до|по)\s+/iu.test(query) ? [...dates].sort() : null;
  const inDate = (day) => range ? day >= range[0] && day <= range[1] : !dates.size || dates.has(day);
  const selected = rows.filter(({ work }) => (!classes.size || classes.has(workClassKey(work.className))) && inDate(work.date));
  const detail = query.replace(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/g, ' ')
    .replace(/(?<![\p{L}\d])\d{1,2}\s*[А-ЯЁA-Z]{1,3}(?!\p{L})/giu, ' ');
  const cleaned = terms(detail).filter((word) => !['за', 'по', 'до', 'от', 'и', 'работы', 'статград', 'результаты'].includes(word)).join(' ');
  return matching(selected, cleaned, ({ work }) => workLabel(work));
}

export function scopedWorks(user) {
  const subject = worksFor(user, 'subject');
  if (user.role !== 'teacher' || !user.head_class) return subject.map((work) => ({ work, mode: 'subject' }));
  const permitted = new Map(worksFor(user, 'class').map((work) => [work.id, { work, mode: 'class' }]));
  for (const work of subject) permitted.set(work.id, { work, mode: 'subject' });
  return [...permitted.values()].sort((a, b) => a.work.date.localeCompare(b.work.date) || a.work.id - b.work.id);
}

const workLabel = ({ id, code, title, subject, date, className }) => [id, code, title, subject, date, className].join(' ');
export const workSource = ({ work, mode }, user) => source(work.title + ', ' + date(work.date),
  '/cabinet/work/' + work.id + (user.role === 'student' ? '' : '/' + mode));
const compactWork = ({ id, code, title, subject, date, className }) => ({ id, code, title, subject, date, className });
const detail = (data) => data && ({
  earned: data.earned, maximum: data.maximum, score: data.score, ege: data.ege,
  tasks: data.items.slice(0, 60).map(({ number, topic, earned, maximum }) => ({ number, topic, earned, maximum })),
  review: data.topics.slice(0, 10)
});

function summaries(user, selected) {
  const summary = new Map();
  if (user.role === 'student') {
    for (const work of studentDashboard(user).works) summary.set(work.id, work.result);
  } else {
    for (const mode of ['subject', 'class']) {
      if (!selected.some((entry) => entry.mode === mode)) continue;
      for (const work of staffDashboard(user, mode).works) {
        if (!selected.some(entry => entry.work.id === work.id)) continue;
        const stats = work.submitted ? workStatistics(work).stats : null;
        summary.set(work.id, { average: work.average, submitted: work.submitted, expected: work.expected,
          primaryAverage: stats?.primaryAverage, primaryMaximum: stats?.primaryMaximum, egeAverage: stats?.egeAverage });
      }
    }
  }
  return summary;
}

function workList(user, candidates, sources) {
  const selected = candidates.slice(0, 12);
  const summary = summaries(user, selected);
  for (const entry of selected.slice(0, 4)) sources.push(workSource(entry, user));
  return { matching: candidates.length, works: selected.map(({ work }) =>
    ({ ...compactWork(work), expected: work.expected, results: summary.get(work.id) ?? null })) };
}

function workDetails(user, entry, sources) {
  const { work } = entry;
  sources.push(workSource(entry, user));
  if (user.role === 'student') return { work: compactWork(work), result: detail(report(user, work)) };
  const { stats, tasks } = workStatistics(work);
  return { work: compactWork(work), stats, tasks: tasks.slice(0, 60).map(({ number, topic, score, full, partial, zero, total }) =>
    ({ number, topic, score, full, partial, zero, total })) };
}

function statistics(user, candidates, sources) {
  const groups = new Map(), topics = new Map(), results = [];
  for (const entry of candidates) {
    const { work } = entry;
    const own = user.role === 'student';
    const result = own ? report(user, work) : workStatistics(work);
    if (!result || (!own && !result.stats.submitted)) continue;
    const score = own ? result.score : result.stats.average;
    const submitted = own ? 1 : result.stats.submitted;
    const pending = own ? 0 : result.stats.pending;
    const expected = own ? 1 : work.expected;
    const tasks = own ? result.items : result.tasks;
    const key = JSON.stringify([work.className, work.subject]);
    const group = groups.get(key) || { className: work.className, subject: work.subject, scores: [], submitted: 0, pending: 0, expected: 0 };
    group.scores.push(score);
    group.submitted += submitted;
    group.pending += pending;
    group.expected += expected;
    groups.set(key, group);
    for (const { topic, earned, maximum } of tasks) {
      if (!topic || maximum <= 0) continue;
      const item = topics.get(topic) || { topic, earned: 0, maximum: 0 };
      item.earned += earned;
      item.maximum += maximum;
      topics.set(topic, item);
    }
    results.push({ ...compactWork(work), score, submitted, pending, expected,
      ...(own ? { earned: result.earned, maximum: result.maximum, ege: result.ege }
        : { primaryAverage: result.stats.primaryAverage, primaryMaximum: result.stats.primaryMaximum, egeAverage: result.stats.egeAverage }) });
    if (sources.length < 6) sources.push(workSource(entry, user));
  }
  const sorted = results.sort((a, b) => a.date.localeCompare(b.date));
  return {
    matchingWorks: candidates.length, completedWorks: sorted.length,
    averageByWork: mean(sorted.map(({ score }) => score)),
    period: sorted.length ? [sorted[0].date, sorted.at(-1).date] : null,
    groups: [...groups.values()].map(({ scores, ...group }) => ({ ...group, works: scores.length, average: mean(scores) })),
    recentWorks: sorted.slice(-16),
    topics: [...topics.values()].sort((a, b) => a.earned / a.maximum - b.earned / b.maximum).slice(0, 16)
      .map((item) => ({ ...item, score: Math.round(100 * item.earned / item.maximum) }))
  };
}

function exerciseContext(user, query, sources) {
  if (!query) return [];
  const id = /^(?:id\s*[:№]?\s*)?(\d+)$/i.exec(query)?.[1];
  const rows = all(`SELECT e.id,e.prompt,t.name AS topic,t.subject,COALESCE(a.solved,0) AS solved
    FROM exercises e JOIN topics t ON t.id=e.topic_id LEFT JOIN attempts a ON a.exercise_id=e.id AND a.user_id=?
    WHERE t.name<>? AND (${id ? 'e.id=?' : 'instr(e.prompt,?)>0'}) ORDER BY e.id LIMIT 4`,
  user.id, unclassifiedTopic, id ? Number(id) : query);
  return rows.map(({ id, prompt, topic, subject, solved }) => {
    sources.push(source('Задание по теме «' + topic + '»', '/cabinet/exercise/' + id));
    return { id, topic, subject, prompt: short(prompt, 1400), ...(user.role === 'student' && { solved: Boolean(solved) }) };
  });
}

function topicContext(user, query, sources) {
  const direct = /^(?:id\s*[:№]?\s*)?(\d+)$/i.exec(query);
  const fipi = user.role === 'student' && /(?:^|\b)([A-F\d]{6})(?:\b|$)/i.exec(query)?.[1]?.toUpperCase();
  if (fipi) {
    const rows = all(`SELECT f.level,e.prompt,t.name AS topic,COALESCE(a.solved,0) AS solved
      FROM fipi_math_exercises f JOIN exercises e ON e.id=f.exercise_id JOIN topics t ON t.id=e.topic_id
      LEFT JOIN attempts a ON a.exercise_id=e.id AND a.user_id=? WHERE f.qid=?`, user.id, fipi);
    const levels = Object.keys(fipiMathCatalog).filter((level) =>
      fipiMathCatalog[level].includes(fipi) || fipiMathTopicNames(level, fipi).length || rows.some((row) => row.level === level));
    if (levels.length) return levels.map((level) => {
      sources.push(source('Задание ФИПИ ' + fipi, '/cabinet/fipi/' + level + '/' + fipi));
      const row = rows.find((item) => item.level === level);
      return { level, code: fipi, topics: fipiMathTopicNames(level, fipi), ...(row && { ...row, prompt: short(row.prompt, 1400) }) };
    });
  }

  const catalog = all('SELECT id,name,subject FROM topics WHERE name<>? ORDER BY id', unclassifiedTopic);
  const topics = direct ? catalog.filter((topic) => topic.id === Number(direct[1]))
    : matching(catalog, query, (topic) => topic.name + ' ' + topic.subject);
  return topics.slice(0, 3).map((topic) => {
    const { theory, example } = get('SELECT theory,example FROM topics WHERE id=?', topic.id);
    const unit = topic.subject === profileCourseSubject && courseUnit(topic.name);
    const exercises = all(`SELECT e.id,e.prompt,COALESCE(a.solved,0) AS solved
      FROM exercises e LEFT JOIN attempts a ON a.exercise_id=e.id AND a.user_id=?
      WHERE e.topic_id=? ORDER BY e.id LIMIT 4`, user.id, topic.id);
    sources.push(source(topic.name, '/cabinet/topic/' + topic.id));
    return { ...topic, theory: short(unit?.rule || theory, 2000), example: short(unit?.example || example, 1300),
      ...(unit && { code: unit.code, steps: unit.steps?.slice(0, 4), methods: courseDetails(topic.name)?.methods?.slice(0, 2)
        .map(([label, explanation]) => [short(label, 90), short(explanation, 500)]) }),
      exercises: exercises.map(({ id, prompt, solved }) =>
        ({ id, prompt: short(prompt, 950), ...(user.role === 'student' && { solved: Boolean(solved) }) })) };
  });
}

function adminContext(query, name, sources) {
  const wanted = normalize(query);
  if (name || /пользовател|учетн|учётн|логин|аккаунт/.test(wanted)) {
    sources.push(source('Пользователи', '/cabinet/users'));
    const counts = all('SELECT role,active,COUNT(*) AS count FROM users GROUP BY role,active');
    const words = terms(name);
    const accounts = words.length ? all('SELECT name,login,role,class_name AS className,head_class AS headClass,active FROM users')
      .filter(({ name, login }) => words.every((word) => normalize(name + ' ' + login).includes(word)))
      .map(({ role, className, headClass, active }) => ({ role, className, headClass, active: Boolean(active) })) : [];
    return { counts, matchingAccounts: accounts.slice(0, 8) };
  }
  if (/аудит|журнал|изменени/.test(wanted)) {
    sources.push(source('Журнал изменений', '/cabinet/users'));
    return all('SELECT at,operation FROM audit ORDER BY id DESC LIMIT 20').map(({ at, operation }) => ({
      at, operation: operation.replace(/^(Создана запись|Обновлена запись) .*/, '$1')
    }));
  }
  sources.push(source('Работы и материалы', '/cabinet/import'));
  const fipi = all('SELECT level,COUNT(*) AS published FROM fipi_math_exercises GROUP BY level');
  return { awaitingLink: get('SELECT COUNT(*) AS count FROM pending.results').count,
    fipi: Object.keys(fipiMathCatalog).map((level) => ({ level, published: fipi.find((row) => row.level === level)?.published || 0,
      firstBatch: fipiMathTemplate.exercises.filter((entry) => entry.fipiLevel === level).length })) };
}

export function readCabinet(user, queries, messages = []) {
  const sources = [];
  const facts = [];
  let permittedWorks;
  let personal;
  for (const request of queries.slice(0, 3)) {
    const resource = request?.resource;
    const query = short(request?.query, 160);
    const name = short(request?.pupil, 110);
    if (resource === 'topic') {
      facts.push({ resource, result: topicContext(user, query, sources) });
      continue;
    }
    if (resource === 'exercise') {
      facts.push({ resource, result: exerciseContext(user, query, sources) });
      continue;
    }
    if (resource === 'admin' && user.role === 'admin') {
      facts.push({ resource, result: adminContext(query, name, sources) });
      continue;
    }
    if (!['overview', 'works', 'work', 'statistics', 'pupil'].includes(resource) || (resource === 'pupil' && user.role === 'student')) continue;
    permittedWorks ??= scopedWorks(user);
    if (resource === 'pupil') {
      personal ??= readPersonStatistics(user, permittedWorks, messages, { work: query, name });
      continue;
    }
    const candidates = workMatches(permittedWorks, query);
    if (resource === 'work') {
      const recent = !query && summaries(user, candidates);
      const selected = query ? candidates.slice(0, 2) : [
        candidates.find(({ work }) => user.role === 'student' ? recent.get(work.id) : recent.get(work.id)?.submitted)
      ].filter(Boolean);
      facts.push({ resource, result: selected.map((entry) => workDetails(user, entry, sources)) });
    } else if (resource === 'statistics') {
      facts.push({ resource, result: statistics(user, candidates, sources) });
    } else {
      const list = workList(user, candidates, sources);
      if (resource === 'overview') {
        list.today = today();
        list.upcoming = candidates.filter(({ work }) => work.date >= list.today)
          .sort((a, b) => a.work.date.localeCompare(b.work.date)).slice(0, 6).map(({ work }) => compactWork(work));
        if (user.role === 'student') {
          const dashboard = studentDashboard(user);
          list.practice = dashboard.overall;
          list.review = dashboard.plan.slice(0, 12).map(({ id, name, subject, errors, score, solved, exercises }) =>
            ({ id, name, subject, errors, score, solved, exercises }));
          sources.push(source('Мои результаты', '/cabinet/results'), source('Подготовка', '/cabinet/prepare'));
        } else {
          const dashboards = [staffDashboard(user, 'subject')];
          if (user.role === 'teacher' && user.head_class) dashboards.push(staffDashboard(user, 'class'));
          list.review = [...new Map(dashboards.flatMap((dashboard) => dashboard.topics).map((topic) =>
            [JSON.stringify([topic.id, topic.className, topic.subject]), topic])).values()].filter((topic) => topic.errors).slice(0, 12);
          sources.push(source('Западающие темы', '/cabinet/weak'));
        }
      }
      facts.push({ resource, result: list });
    }
  }
  return { ...personal, facts: [...(personal?.facts || []), ...facts],
    sources: [...new Map([...(personal?.sources || []), ...sources].map((item) => [item.href, item])).values()].slice(0, 6) };
}
