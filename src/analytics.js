import { all, get } from './db.js';
import { unclassifiedTopic } from './results-xlsx.js';
import { comparableName } from './names.js';
import { egeScore } from './ege-scores.js';

export const percent = (earned, maximum) => maximum ? Math.round(100 * earned / maximum) : 0;
const scoresSQL = `SELECT m.work_id AS workId, m.user_id AS userId, u.name, SUM(m.earned) AS earned,
  SUM(m.maximum) AS maximum FROM marks m JOIN users u ON u.id=m.user_id`;
const reportSQL = `SELECT m.number, m.earned, m.maximum, t.id AS topicId, t.name AS topic
  FROM marks m JOIN topics t ON t.id=m.topic_id WHERE m.work_id=? AND m.user_id=?
  ORDER BY m.number GLOB 'УЧ *', m.number GLOB '[АВСК][0-9]*',
    CASE WHEN m.number GLOB '[АВСК][0-9]*' THEN SUBSTR(m.number, 1, 1) END,
    CAST(LTRIM(m.number, 'АВСКУЧ ') AS INTEGER),
    CAST(SUBSTR(m.number, INSTR(m.number, ' К') + 2) AS INTEGER), m.number`;

export const testWorkCode = 'TEST-AI-MATH';
export const testLogins = Object.freeze({ student: 'test-student', teacher: 'test-teacher' });

export function worksList() {
  return all('SELECT id,code,title,subject,date,class_name AS className,expected FROM works ORDER BY date, id');
}
export function worksFor(user, mode, works = worksList()) {
  const testAccount = testLogins[user.role] === user.login;
  works = works.filter((work) => (work.code === testWorkCode) === testAccount);
  if (user.role === 'admin') return works;
  if (user.role === 'student') {
    const historical = new Set(all('SELECT DISTINCT work_id FROM marks WHERE user_id=?', user.id).map((mark) => mark.work_id));
    return works.filter((work) => work.className === user.class_name || historical.has(work.id));
  }
  if (mode === 'class') return works.filter((work) => work.className === user.head_class);
  const scopes = JSON.parse(user.scopes);
  return works.filter((work) => scopes.some((scope) => scope.className === work.className && scope.subject === work.subject));
}
export function groupScores(ids) {
  const grouped = new Map();
  if (!ids.length) return grouped;
  const rows = all(scoresSQL + ` WHERE m.work_id IN (SELECT value FROM json_each(?))
    GROUP BY m.work_id,m.user_id ORDER BY u.name`, JSON.stringify(ids));
  for (const row of rows) {
    if (!grouped.has(row.workId)) grouped.set(row.workId, []);
    grouped.get(row.workId).push({ ...row, score: percent(row.earned, row.maximum) });
  }
  return grouped;
}

function pendingByWork(ids, linked) {
  const grouped = new Map();
  if (!ids.length) return grouped;
  const linkedNames = new Map([...linked].map(([id, students]) =>
    [id, new Set(students.map((student) => comparableName(student.name)))]));
  const assigned = new Map(all(`SELECT a.work_id AS workId,a.number,t.id,t.name,t.subject
    FROM work_task_topics a JOIN topics t ON t.id=a.topic_id
    WHERE a.work_id IN (SELECT value FROM json_each(?))`, JSON.stringify(ids))
    .map((row) => [JSON.stringify([row.workId, row.number]), row]));
  const rows = all(`SELECT w.id AS workId,p.name_key AS nameKey,p.display_name AS displayName,p.marks FROM pending.results p
    JOIN works w ON w.code=p.work_code WHERE w.id IN (SELECT value FROM json_each(?))`, JSON.stringify(ids));
  for (const { workId, nameKey, displayName, marks: stored } of rows) {
    if (linkedNames.get(workId)?.has(nameKey)) continue;
    const marks = JSON.parse(stored).map((mark) => ({
      ...mark, assignedTopic: assigned.get(JSON.stringify([workId, String(mark.number)]))
    }));
    const earned = marks.reduce((sum, item) => sum + item.earned, 0);
    const maximum = marks.reduce((sum, item) => sum + item.maximum, 0);
    if (!grouped.has(workId)) grouped.set(workId, []);
    const name = displayName || nameKey.replace(/(^|[\s-])\p{L}/gu, (letter) => letter.toLocaleUpperCase('ru'));
    grouped.get(workId).push({ name, marks, earned, maximum, score: percent(earned, maximum) });
  }
  return grouped;
}

function averageScore(scores) {
  return scores.length ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length) : null;
}

export function workStatistics(work) {
  const linked = groupScores([work.id]);
  const students = linked.get(work.id) || [];
  const pending = pendingByWork([work.id], linked).get(work.id) || [];
  const results = [...students, ...pending];
  for (const row of results) row.ege = egeScore(work, row.earned, row.maximum);
  const scores = results.map((row) => row.score).sort((a, b) => a - b);
  const primaryAverage = results.length ? results.reduce((sum, row) => sum + row.earned, 0) / results.length : null;
  const primaryMaximum = results.every((row) => row.maximum === results[0]?.maximum) ? results[0]?.maximum ?? null : null;
  const compatible = results[0]?.ege && results.every((row) => row.ege && row.ege.outOf === results[0].ege.outOf);
  const egeAverage = compatible ? { ...results[0].ege,
    value: results.reduce((sum, row) => sum + row.ege.value, 0) / results.length,
    estimate: results.some((row) => row.ege.estimate) } : null;
  const middle = Math.floor(scores.length / 2);
  const median = !scores.length ? null : scores.length % 2 ? scores[middle]
    : Math.round((scores[middle - 1] + scores[middle]) / 2);
  const distribution = [0, 0, 0, 0, 0];
  for (const score of scores) distribution[Math.min(4, Math.floor(score / 20))]++;

  const tasks = new Map(all(`SELECT m.number,NULLIF(t.name,?) AS topic,COUNT(*) AS total,
      SUM(m.earned) AS earned,SUM(m.maximum) AS maximum,
      SUM(m.earned=m.maximum) AS full,SUM(m.earned=0) AS zero
    FROM marks m JOIN topics t ON t.id=m.topic_id WHERE m.work_id=? GROUP BY m.number,t.name`, unclassifiedTopic, work.id)
    .map((row) => [row.number, row]));
  for (const { marks } of pending) {
    for (const { number, earned, maximum, assignedTopic } of marks) {
      const task = tasks.get(number) || { number, topic: assignedTopic?.name ?? null, total: 0, earned: 0, maximum: 0, full: 0, zero: 0 };
      task.topic ??= assignedTopic?.name ?? null;
      task.total++;
      task.earned += earned;
      task.maximum += maximum;
      task.full += Number(earned === maximum);
      task.zero += Number(earned === 0);
      tasks.set(number, task);
    }
  }
  const taskStats = [...tasks.values()].sort((a, b) => a.number.localeCompare(b.number, 'ru', { numeric: true }))
    .map((task) => ({ ...task, score: percent(task.earned, task.maximum), partial: task.total - task.full - task.zero }));
  return { work, students, pendingStudents: pending, tasks: taskStats,
    stats: { submitted: scores.length, pending: pending.length, average: averageScore(scores), median,
      minimum: scores[0] ?? null, maximum: scores.at(-1) ?? null, distribution, primaryAverage, primaryMaximum, egeAverage } };
}
export function studentPlan(user) {
  const items = all(`SELECT t.id,t.name,t.subject,t.catalog,COUNT(*) AS total,
    SUM(CASE WHEN m.earned<m.maximum THEN 1 ELSE 0 END) AS errors,
    SUM(m.earned) AS earned, SUM(m.maximum) AS maximum,
    (SELECT COUNT(*) FROM exercises e WHERE e.topic_id=t.id AND e.answer<>'') AS exercises,
    (SELECT COUNT(*) FROM exercises e JOIN attempts a ON a.exercise_id=e.id
        WHERE e.topic_id=t.id AND a.user_id=? AND a.solved=1) AS solved
    FROM marks m JOIN topics t ON t.id=m.topic_id WHERE m.user_id=? AND t.name<>? GROUP BY t.id
    ORDER BY 1.0*SUM(m.earned)/SUM(m.maximum), (SUM(m.maximum)-SUM(m.earned)) DESC, t.id`, user.id, user.id, unclassifiedTopic);
  return items.filter((row) => row.errors > 0).map((row) => ({ ...row, score: percent(row.earned, row.maximum) }));
}
export function studentResults(user) {
  return all(`SELECT w.id,w.code,w.title,w.subject,w.date,w.class_name AS className,w.expected,
    SUM(m.earned) AS earned,SUM(m.maximum) AS maximum
    FROM works w JOIN marks m ON m.work_id=w.id WHERE m.user_id=?
    GROUP BY w.id ORDER BY w.date DESC,w.id DESC`, user.id)
    .map(({ earned, maximum, ...work }) => ({ ...work,
      result: { earned, maximum, score: percent(earned, maximum), ege: egeScore(work, earned, maximum) } }));
}
export function studentDashboard(user) {
  const results = new Map(studentResults(user).map(({ id, result }) => [id, result]));
  const works = worksFor(user).map((work) => ({ ...work, result: results.get(work.id) || null }));
  const plan = studentPlan(user);
  const overall = get(`SELECT COUNT(*) AS exercises, COALESCE(SUM(a.solved),0) AS solved
    FROM exercises e LEFT JOIN attempts a ON e.id=a.exercise_id AND a.user_id=?
    WHERE e.answer<>'' AND e.topic_id IN (SELECT DISTINCT topic_id FROM marks WHERE user_id=? AND earned<maximum)`, user.id, user.id);
  return { works, plan, overall };
}
export function staffDashboard(user, mode) {
  const works = worksFor(user, mode);
  const ids = works.map((work) => work.id);
  const grouped = groupScores(ids);
  const pending = pendingByWork(ids, grouped);
  const aggregate = all(`SELECT w.class_name AS className,t.id,t.name,t.subject,COUNT(*) AS total,
    SUM(CASE WHEN m.earned<m.maximum THEN 1 ELSE 0 END) AS errors,
    SUM(m.earned) AS earned,SUM(m.maximum) AS maximum
    FROM marks m JOIN works w ON w.id=m.work_id JOIN topics t ON t.id=m.topic_id
    WHERE w.id IN (SELECT value FROM json_each(?)) AND t.name<>? GROUP BY w.class_name,t.id
    ORDER BY w.class_name, 1.0*SUM(m.earned)/SUM(m.maximum), t.id`, JSON.stringify(ids), unclassifiedTopic);
  const byTopic = new Map(aggregate.map((row) => [JSON.stringify([row.className, row.id]), row]));
  for (const work of works) {
    for (const pupil of pending.get(work.id) ?? []) {
      for (const { assignedTopic: topic, earned, maximum } of pupil.marks) {
        if (!topic) continue;
        const key = JSON.stringify([work.className, topic.id]);
        if (!byTopic.has(key)) byTopic.set(key, { className: work.className, id: topic.id, name: topic.name,
          subject: topic.subject, total: 0, errors: 0, earned: 0, maximum: 0 });
        const row = byTopic.get(key);
        row.total++;
        row.errors += Number(earned < maximum);
        row.earned += earned;
        row.maximum += maximum;
      }
    }
  }
  return { works: works.map((work) => {
    const rows = [...(grouped.get(work.id) || []), ...(pending.get(work.id) || [])];
    return { ...work, submitted: rows.length, average: averageScore(rows.map((row) => row.score)) };
  }), topics: [...byTopic.values()].sort((a, b) => a.className.localeCompare(b.className, 'ru') ||
    a.earned / a.maximum - b.earned / b.maximum || a.id - b.id)
    .map((row) => ({ ...row, score: percent(row.earned, row.maximum) })) };
}
export function report(user, work) {
  const items = all(reportSQL, work.id, user.id);
  if (!items.length) return null;
  for (const item of items) {
    if (item.topic === unclassifiedTopic) {
      item.topic = null;
      item.topicId = null;
    }
  }
  const earned = items.reduce((sum, row) => sum + row.earned, 0);
  const maximum = items.reduce((sum, row) => sum + row.maximum, 0);
  const groups = new Map();
  for (const row of items.filter((item) => item.topicId !== null && item.earned < item.maximum)) {
    if (!groups.has(row.topicId)) groups.set(row.topicId, { id: row.topicId, name: row.topic, errors: [], lost: 0 });
    const topic = groups.get(row.topicId);
    topic.errors.push(row.number);
    topic.lost += row.maximum - row.earned;
  }
  return { work, items, earned, maximum, score: percent(earned, maximum), ege: egeScore(work, earned, maximum),
    topics: [...groups.values()].sort((a, b) => b.lost - a.lost) };
}
