import { createHmac, randomBytes } from 'node:crypto';
import { all } from './db.js';
import { report } from './analytics.js';
import { comparableName } from './names.js';
import { pupilWorkGroups, userText, wantsPupilList } from './chat-pupils.js';
import { date, mean, pct, primaryResult } from '../public/ui.js';

const aliasKey = randomBytes(32);
const terms = (text) => text.toLocaleLowerCase('ru').replaceAll('ё', 'е').match(/\p{L}+(?:-\p{L}+)*/gu) || [];
const pupilKey = (person, className) => person.userId
  ? `user:${person.userId}` : `pending:${className}:${comparableName(person.name)}`;
const aliasFor = (viewer, key) => 'P-' + createHmac('sha256', aliasKey).update(`${viewer}:${key}`).digest('hex').slice(0, 12);
const analysisWords = /статград|результат|балл|оценк|ученик|написа|набрал|сравни|успева|ошиб|сложн|прогресс|динамик|повторить|подтянуть|неуда|провалил|справил|задани|разбери|анализ|расскажи\s+(?:о|про)\s+|(?:а|как)\s+у\s+|что\s+(?:там\s+)?по\s+/iu;
const followupWords = /^(?:а\s+|по\s+нему|по\s+ней|у\s+него|у\s+не[её]|почему|что\s+повторить)|\bP-[a-f0-9]{12}\b|(?<!\p{L})(?:он|она|ему|ей|его|е[её]|динамика|рекомендации)(?!\p{L})/iu;
const visibleNameText = (row) => row.name || row.nameKey || '';

function nameForms(word) {
  const endings = /[ая]$/u.test(word) ? ['ы', 'и', 'е', 'у', 'ю', 'ой', 'ей'] :
    /[йь]$/u.test(word) ? ['я', 'ю', 'ем', 'е'] : ['а', 'у', 'ом', 'е', 'ым'];
  const base = /[аяйь]$/u.test(word) ? word.slice(0, -1) : word;
  return new Set([word, ...endings.map((end) => base + end)]);
}

function roster(viewer, entries) {
  if (!entries.length) return [];
  const ids = JSON.stringify(entries.map(({ work }) => work.id));
  const linked = all(`SELECT DISTINCT m.user_id AS userId,u.name,w.class_name AS className
    FROM marks m JOIN users u ON u.id=m.user_id JOIN works w ON w.id=m.work_id
    WHERE m.work_id IN (SELECT value FROM json_each(?))`, ids);
  const pending = all(`SELECT DISTINCT p.display_name AS name,p.name_key AS nameKey,w.class_name AS className
    FROM pending.results p JOIN works w ON w.code=p.work_code WHERE w.id IN (SELECT value FROM json_each(?))`, ids);
  const people = new Map();
  const linkedByClassName = new Map();
  for (const row of linked) {
    const signature = JSON.stringify([row.className, comparableName(row.name)]);
    const ids = linkedByClassName.get(signature) || new Set();
    ids.add(pupilKey(row, row.className));
    linkedByClassName.set(signature, ids);
  }
  for (const row of [...linked, ...pending]) {
    const name = visibleNameText(row);
    if (!name) continue;
    const rawKey = pupilKey({ ...row, name }, row.className);
    const linkedKeys = linkedByClassName.get(JSON.stringify([row.className, comparableName(name)]));
    const key = !row.userId && linkedKeys?.size === 1 ? [...linkedKeys][0] : rawKey;
    if (!people.has(key)) people.set(key, {
      key, keys: new Set(), name, alias: aliasFor(viewer, key),
      words: terms(name).map((word) => ({ word, forms: nameForms(word) }))
    });
    people.get(key).keys.add(rawKey);
  }
  return [...people.values()];
}

function matches(text, people) {
  const words = new Set(terms(text));
  const explicitAliases = new Set(text.match(/\bP-[a-f0-9]{12}\b/g) || []);
  const ranked = people.map((person) => {
    const matched = person.words.flatMap(({ forms }) => [...forms].filter((form) => words.has(form)));
    const exact = person.words.filter(({ word }) => words.has(word)).length;
    const count = person.words.filter(({ forms }) => matched.some((word) => forms.has(word))).length;
    return { person, count, exact, signature: [...new Set(matched)].sort().join(' '), referenced: explicitAliases.has(person.alias) };
  });
  const strong = ranked.filter(({ count, referenced }) => referenced || count >= 2);
  if (strong.length) {
    // A full name takes precedence over another person's matching surname or its inflection.
    return strong.filter((item) => item.referenced || !strong.some((other) =>
      other.signature === item.signature && other.exact > item.exact)).map(({ person }) => person);
  }
  const single = ranked.filter(({ count, person }) => count &&
    person.words.some(({ word, forms }) => word.length >= 4 && [...forms].some((form) => words.has(form))));
  return single.filter((item) => !single.some((other) =>
    other.signature === item.signature && other.exact > item.exact)).map(({ person }) => person);
}

function ambiguousSelection(selected, text) {
  const words = new Set(terms(text));
  const signatures = selected.map((person) => text.includes(person.alias) ? person.alias :
    [...new Set(person.words.flatMap(({ forms }) => [...forms].filter((form) => words.has(form))))].sort().join(' '));
  return new Set(signatures).size < signatures.length;
}

export function mayAskAboutPupil(messages) {
  const prompts = userText(messages);
  const latest = prompts.at(-1) || '';
  const fullName = /^\s*\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?(?:\s+\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?){1,2}\s*[?.]?\s*$/u;
  return analysisWords.test(latest) || fullName.test(latest) || (prompts.length > 1 && followupWords.test(latest));
}

export function identifyPupilQuestion(user, entries, messages) {
  const prompts = userText(messages);
  const latest = prompts.at(-1) || '';
  const people = roster(user.id, entries);
  let matchText = latest;
  let selected = matches(matchText, people);
  const direct = selected.length > 0;
  if (!selected.length && followupWords.test(latest) && !wantsPupilList(messages)) {
    for (const earlier of prompts.slice(0, -1).reverse()) {
      selected = matches(earlier, people);
      if (selected.length) { matchText = earlier; break; }
    }
    if (!selected.length) {
      const recentReply = messages.filter(({ role }) => role === 'assistant').at(-1)?.content || '';
      const aliases = [...new Set(recentReply.match(/\bP-[a-f0-9]{12}\b/g) || [])];
      const position = /перв(?:ый|ого|ому)/iu.test(latest) ? 0 : /втор(?:ой|ого|ому)/iu.test(latest) ? 1 :
        /трет(?:ий|ьего|ьему)/iu.test(latest) ? 2 : aliases.length === 1 ? 0 : -1;
      if (aliases[position]) {
        matchText = aliases[position];
        selected = matches(matchText, people);
      }
    }
  }
  return selected.length ? { selected, inheritScope: !direct, ambiguous: ambiguousSelection(selected, matchText) } : null;
}

function titleFor(work) {
  return { title: work.title, subject: work.subject, className: work.className, date: work.date };
}

function taskDetails(person, work) {
  const items = person.userId ? report({ id: person.userId }, work)?.items : person.marks;
  return (items || []).map(({ number, earned, maximum, topic, assignedTopic }) =>
    ({ number, earned, maximum, topic: topic || assignedTopic?.name || null }));
}

function taskNumbers(text) {
  const found = new Set();
  const withoutWorkNumbers = text.replace(/работ[аеуые]\s*№\s*\d+/giu, '');
  for (const [, list, single] of withoutWorkNumbers.matchAll(/задани[еяйю]\s*(?:№\s*)?(\d+(?:\s*(?:,|и)\s*\d+)*)|№\s*(\d+)/giu)) {
    for (const number of (list || single).match(/\d+/g).slice(0, 20)) found.add(number);
  }
  return new Set([...found].slice(0, 20));
}

function topicTotals(tasks) {
  const topics = new Map();
  for (const { topic, earned, maximum } of tasks) {
    if (!topic || maximum <= 0) continue;
    const item = topics.get(topic) || { topic, earned: 0, maximum: 0, tasks: 0 };
    item.earned += earned;
    item.maximum += maximum;
    item.tasks++;
    topics.set(topic, item);
  }
  return [...topics.values()].map((item) => ({ ...item, score: Math.round(100 * item.earned / item.maximum) }))
    .sort((a, b) => a.score - b.score || a.topic.localeCompare(b.topic, 'ru'));
}

function compactProfile(person, work, stats, classTasks) {
  const taskAverages = new Map(classTasks.map(({ number, score }) => [String(number), score]));
  const tasks = taskDetails(person, work).map((task) => ({ ...task, classTaskScore: taskAverages.get(String(task.number)) }));
  return {
    ...titleFor(work), score: person.score, earned: person.earned, maximum: person.maximum,
    ege: person.ege, classAverage: stats.average, classMedian: stats.median, participants: stats.submitted,
    difference: stats.average == null ? null : person.score - stats.average,
    tasks
  };
}

function chosenTasks(tasks, numbers, limit) {
  if (!numbers.size) return tasks.slice(0, limit);
  const requested = tasks.filter(({ number }) => numbers.has(String(number)));
  return [...requested, ...tasks.filter(({ number }) => !numbers.has(String(number)))].slice(0, limit);
}

function scoreSummary(people) {
  const scores = people.map(({ score }) => score).sort((a, b) => a - b);
  const middle = Math.floor(scores.length / 2);
  return {
    count: scores.length, average: mean(scores),
    median: !scores.length ? null : scores.length % 2 ? scores[middle] : Math.round((scores[middle - 1] + scores[middle]) / 2),
    minimum: scores[0] ?? null, maximum: scores.at(-1) ?? null
  };
}

function populationSummary(groups) {
  const classes = new Map();
  for (const { entry: { work }, stats, allPupils, people } of groups) {
    const key = JSON.stringify([work.className, work.subject]);
    const group = classes.get(key) || { className: work.className, subject: work.subject,
      works: 0, expected: 0, pending: 0, comparable: [], selected: [] };
    group.works++;
    group.expected += work.expected;
    group.pending += stats.pending;
    group.comparable.push(...allPupils);
    group.selected.push(...people);
    classes.set(key, group);
  }
  const dates = groups.map(({ entry }) => entry.work.date).sort();
  return {
    dateRange: dates.length ? [dates[0], dates.at(-1)] : null,
    results: scoreSummary(groups.flatMap(({ people }) => people)),
    benchmarks: [...classes.values()].map(({ comparable, selected, ...group }) =>
      ({ ...group, classResults: scoreSummary(comparable), selectedResults: scoreSummary(selected) }))
  };
}

export function readPersonStatistics(user, entries, messages, query, named) {
  const selected = named?.selected || (query?.name ? matches(query.name, roster(user.id, entries)) : []);
  if (query?.name && !selected.length) {
    return { facts: [], sources: [], pupilTables: [], pupilIdentities: [],
      statistics: { unresolved: true, totalResults: 0 } };
  }
  const matchedByKey = new Map(selected.flatMap((person) => [...person.keys].map((key) => [key, person])));
  const groups = pupilWorkGroups(entries, messages, query?.work,
    matchedByKey.size ? (person, work) => matchedByKey.has(pupilKey(person, work.className)) : undefined, named?.inheritScope);
  const identities = new Map();
  const profiles = new Map();
  const sources = [];
  const wantsNames = matchedByKey.size > 0;
  const requestedTasks = taskNumbers([userText(messages).at(-1), query?.work].filter(Boolean).join(' '));
  const cohort = groups.map(({ entry, stats, tasks, people, allPupils, table }, groupIndex) => {
    const { work, mode } = entry;
    if (groupIndex < 6) sources.push({ label: `${work.className} · ${work.title} · ${date(work.date)}`, href: table.href });
    const scores = people.map((person) => {
      const key = pupilKey(person, work.className);
      const matched = matchedByKey.get(key);
      const alias = matched?.alias || aliasFor(user.id, key);
      identities.set(alias, { alias, name: matched?.name || person.name });
      return { alias, score: person.score, earned: person.earned, maximum: person.maximum };
    });
    const taskScores = requestedTasks.size ? people.flatMap((person, index) => {
      const selectedTasks = taskDetails(person, work).filter(({ number }) => requestedTasks.has(String(number)));
      table.rows[index].tasks = selectedTasks;
      return selectedTasks.map(({ number, earned, maximum }) => ({ alias: scores[index].alias, number, earned, maximum }));
    }) : [];
    // Each named profile includes all matching works. For a cohort, inspect the first
    // few ranked results per work, with distribution and topic totals for every record.
    for (const [index, person] of (wantsNames ? people : people.slice(0, 4)).entries()) {
      const { alias } = scores[index];
      if (!profiles.has(alias)) profiles.set(alias, []);
      profiles.get(alias).push(compactProfile(person, work, stats, tasks));
      if (wantsNames && person.userId) {
        sources.unshift({ label: `Баллы по заданиям · ${date(work.date)}`,
          href: `/cabinet/pupil/${work.id}/${mode}/${person.userId}` });
      }
    }
    return {
      ...titleFor(work), direction: table.direction, participation: { submitted: stats.submitted, expected: work.expected, pending: stats.pending },
      classStats: { average: stats.average, median: stats.median, minimum: stats.minimum, maximum: stats.maximum,
        distribution: stats.distribution, primaryAverage: stats.primaryAverage, egeAverage: stats.egeAverage },
      selectedResults: scoreSummary(people), totalCompared: allPupils.length,
      scores: scores.slice(0, 80), totalScores: scores.length,
      topics: topicTotals(tasks), tasks: chosenTasks(tasks, requestedTasks, 24).map(({ number, topic, score, full, partial, zero, total }) =>
        ({ number, topic, score, full, partial, zero, total })),
      ...(requestedTasks.size && { individualTaskScores: taskScores.slice(0, 100), totalIndividualTaskScores: taskScores.length })
    };
  });
  const profileFacts = [...profiles.entries()].map(([alias, works]) => {
    const chronological = [...works].sort((a, b) => a.date.localeCompare(b.date));
    const review = topicTotals(works.flatMap(({ tasks }) => tasks));
    const latest = chronological.at(-1);
    const earliest = chronological[0];
    const bySubject = new Map(), taskTotals = new Map();
    for (const work of chronological) {
      if (!bySubject.has(work.subject)) bySubject.set(work.subject, []);
      bySubject.get(work.subject).push(work);
      for (const task of work.tasks) {
        const key = JSON.stringify([work.subject, task.number]);
        const total = taskTotals.get(key) || { subject: work.subject, number: task.number, earned: 0, maximum: 0, count: 0 };
        total.earned += task.earned;
        total.maximum += task.maximum;
        total.count++;
        taskTotals.set(key, total);
      }
    }
    const tasksByNumber = [...taskTotals.values()].map((task) => ({ ...task, score: Math.round(100 * task.earned / task.maximum) }))
      .sort((a, b) => a.score - b.score || b.count - a.count);
    return { alias, totalWorks: works.length, ownScores: scoreSummary(works),
      earliest: { date: earliest.date, score: earliest.score, subject: earliest.subject },
      latest: { date: latest.date, score: latest.score, subject: latest.subject },
      change: works.length > 1 && earliest.subject === latest.subject ? latest.score - earliest.score : null,
      bySubject: [...bySubject.entries()].slice(0, 10).map(([subject, results]) => ({
        subject, ...scoreSummary(results), first: { date: results[0].date, score: results[0].score },
        last: { date: results.at(-1).date, score: results.at(-1).score }
      })),
      weakestTopics: review.filter((topic) => topic.score < 100).slice(0, 8),
      strongestTopics: review.filter((topic) => topic.score > 0).slice(-5).reverse(),
      lowestTaskScores: tasksByNumber.filter(({ score }) => score < 100).slice(0, 12),
      ...(requestedTasks.size && { requestedTaskTotals: tasksByNumber.filter(({ number }) => requestedTasks.has(String(number))).slice(0, 24) }),
      works: chronological.slice(wantsNames ? -8 : -3).reverse().map(({ tasks, ...work }) =>
        ({ ...work, totalTasks: tasks.length, tasks: chosenTasks(tasks, requestedTasks, wantsNames ? 30 : 12) }))
    };
  });

  const unresolved = Boolean(query?.name && !selected.length);
  const activeAliases = new Set(profileFacts.map(({ alias }) => alias));
  const activeSelection = selected.filter(({ alias }) => activeAliases.has(alias));
  const ambiguous = activeSelection.length > 1 && (named?.ambiguous || (query?.name && ambiguousSelection(activeSelection, query.name)));
  const cohortCount = Math.min(cohort.length, 8);
  const fullStats = {
    named: wantsNames, unresolved, ambiguous, totalWorks: groups.length,
    totalResults: cohort.reduce((count, item) => count + item.totalScores, 0),
    acrossScope: populationSummary(groups),
    ...(!wantsNames && {
      reviewedTopics: topicTotals(groups.flatMap(({ tasks }) => tasks)).slice(0, 15),
      cohort: cohort.slice(0, cohortCount).map(({ scores, topics, tasks, ...item }) => ({
        ...item, scores: scores.slice(0, Math.max(12, Math.floor(85 / cohortCount))),
        topics: topics.slice(0, 12), tasks: tasks.slice(0, 24)
      }))
    }), profiles: profileFacts.slice(0, wantsNames ? 8 : 6)
  };
  const usedAliases = new Set([
    ...(fullStats.cohort || []).flatMap(({ scores }) => scores.map(({ alias }) => alias)),
    ...(fullStats.cohort || []).flatMap(({ individualTaskScores }) => (individualTaskScores || []).map(({ alias }) => alias)),
    ...fullStats.profiles.map(({ alias }) => alias)
  ]);
  return {
    facts: [{ resource: 'individual-statistics', result: fullStats }],
    pupilTables: ambiguous ? [] : groups.map(({ table }) => table),
    pupilIdentities: ambiguous ? [] : [...identities.values()].filter(({ alias }) => usedAliases.has(alias)),
    redact: selected, statistics: fullStats,
    sources: ambiguous ? [] : [...new Map(sources.map((source) => [source.href, source])).values()].slice(0, 6)
  };
}

export function localPersonAnalysis({ statistics: data }) {
  if (data.ambiguous) return 'Нашёл несколько учеников с таким именем. Уточните класс или полное имя, чтобы выбрать нужные результаты.';
  if (data.unresolved || !data.totalResults) return 'В доступных работах по этому запросу нет индивидуальных результатов. Уточните имя, класс или дату.';
  if (data.named) return data.profiles.slice(0, 4).map((person) => {
    const latest = person.works[0];
    const difference = latest.difference == null ? '' : ` Среднее по работе — ${pct(latest.classAverage)}, разница — ${latest.difference > 0 ? '+' : ''}${latest.difference} п. п.`;
    const topics = person.weakestTopics.slice(0, 3).map(({ topic, score }) => `${topic} (${pct(score)})`).join(', ');
    const dynamics = person.change == null ? '' : ` По крайним работам по одному предмету: ${pct(person.earliest.score)} → ${pct(person.latest.score)}.`;
    const requested = person.requestedTaskTotals?.slice(0, 6).map(({ number, subject, earned, maximum }) =>
      `№ ${number} (${subject}): ${primaryResult(earned, maximum)} баллов`).join(', ');
    const lowest = person.lowestTaskScores.slice(0, 3).map(({ number, subject, score }) =>
      `№ ${number} (${subject}, ${pct(score)})`).join(', ');
    return [`### [[${person.alias}]]`,
      `Работ с результатами: ${person.totalWorks}. Среднее выполнение — ${pct(person.ownScores.average)}. Последняя работа (${date(latest.date, 'long')}): ${primaryResult(latest.earned, latest.maximum)} баллов, ${pct(latest.score)}.${difference}${dynamics}`,
      requested && `**Баллы по указанным заданиям**\n\n${requested}.`,
      topics ? `**Темы с наибольшей долей потерянных баллов**\n\n${topics}.` :
        lowest && `**Задания с наибольшей долей потерянных баллов**\n\n${lowest}.`
    ].filter(Boolean).join('\n\n');
  }).join('\n\n');
  const groups = data.cohort.slice(0, 4).filter(({ scores }) => scores.length).map(({ className, scores, classStats }) => {
    const first = scores[0];
    return `- **${className}** · [[${first.alias}]] — ${primaryResult(first.earned, first.maximum)} баллов (${pct(first.score)}). Среднее по работе — ${pct(classStats.average)}.`;
  });
  const topics = data.reviewedTopics.filter(({ score }) => score < 100).slice(0, 3).map(({ topic, score }) => `${topic} (${pct(score)})`);
  return [`### Индивидуальные результаты\n\nУчтено ${data.totalResults} результатов по ${data.totalWorks} работам.`,
    groups.join('\n'), topics.length ? `**Темы с наибольшей долей потерянных баллов по работам**\n\n${topics.join(', ')}.` : ''].filter(Boolean).join('\n\n');
}

export function redactNames(messages, selected) {
  return messages.map(({ role, content }) => ({
    role,
    content: selected.reduce((text, person) => {
      const pattern = person.words.flatMap(({ forms }) => [...forms]).filter((word) => word.length >= 3)
        .sort((a, b) => b.length - a.length).join('|').replaceAll('е', '[её]');
      if (!pattern) return text;
      const names = new RegExp(`(?<![\\p{L}\\d-])(?:${pattern})(?:\\s+(?:${pattern}))*(?![\\p{L}\\d-])`, 'giu');
      return text.replace(names, `[[${person.alias}]]`);
    }, content)
  }));
}
