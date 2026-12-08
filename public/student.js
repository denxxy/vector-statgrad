import { topicLesson } from './lessons.js';
import { aiReport, chart, date, egeResult, egeScaleLink, egeScaleText, empty, esc, filters, heading, icon, mean, panel, pct, primaryResult, stat, table, tag, uniq, word } from './ui.js';

export function studentHome(user, data, selection) {
  const completed = data.works.filter((work) => work.result);
  const latest = completed.at(-1);
  const practice = data.overall;
  const next = data.works.filter((work) => work.date >= data.today && !work.result);
  const chosen = completed.filter((work) => !selection.subject || selection.subject === work.subject);
  const series = chosen.map((work) => ({ label: date(work.date), value: work.result.score }));
  const avg = mean(completed.map((work) => work.result.score));
  const weak = data.plan.length;
  const name = user.name.split(' ')[0];
  return `${heading(`${name}, добрый день!`, user.className ? `${user.className} класс` : '')}
  ${latest ? `<section class="report-hero" aria-labelledby="latest-title">
    <div class="hero-copy">
      <span class="hero-context">Последняя работа</span>
      <h2 id="latest-title">${esc(latest.title)}</h2>
      <p>${date(latest.date, 'long')}</p>
      <a class="button hero-button" href="/cabinet/work/${latest.id}">Открыть отчёт</a>
    </div>
    <div class="hero-score"><small>Выполнение</small><strong>${latest.result.score}<span>%</span></strong>
      <progress max="100" value="${latest.result.score}" aria-label="Выполнение последней работы"></progress></div>
  </section>` : panel('Последний СтатГрад', '', empty('Здесь появится отчёт после загрузки первой работы.'))}
  <section class="stat-grid" aria-label="Сводка ученика">
    ${stat('Средний результат', pct(avg))}
    ${stat('Работы с результатом', completed.length)}
    ${stat('Темы для повторения', weak)}
  </section>
  <div class="dashboard-grid">
    ${panel('Динамика результатов', '', chart(series, { label: 'Динамика результатов' }),
      filters('subject', 'Все предметы', uniq(completed.map((w) => w.subject)), selection.subject), 'performance')}
    ${panel('Моя подготовка', '', practice.exercises ? `<div class="practice-summary"><strong>${practice.solved} из ${practice.exercises}</strong><p>заданий решено</p>
      <progress value="${practice.solved}" max="${practice.exercises}" aria-label="Решённые задания"></progress></div>
      <a class="button secondary wide" href="/cabinet/prepare">Продолжить подготовку</a>`
      : `${empty('Подборка появится после разбора работ.')}<a class="button secondary wide" href="/cabinet/prepare">Открыть материалы</a>`, '', 'practice-panel')}
  </div>
  <div class="dashboard-grid lower-grid">
    ${panel('Рекомендации по темам', '', data.plan.length ?
      `<div class="recommendations">${data.plan.slice(0, 3).map((topic) => topicRow(topic)).join('')}</div>` : empty('Тем для повторения пока нет.'),
    `<a class="text-link" href="/cabinet/prepare">Все темы</a>`)}
    ${panel('Ближайшие работы', '', next.length ? `<div class="schedule-list">${next.slice(0, 3).map((work) =>
      `<div class="schedule-item"><span class="date-tile"><b>${Number(work.date.slice(-2))}</b><small>${date(work.date).split(' ').at(-1)}</small></span>
      <div><strong>${esc(work.title)}</strong><small>${esc(work.className)} класс</small></div></div>`).join('')}</div>` : empty('Запланированных работ пока нет.'),
      `<a class="text-link" href="/cabinet/schedule">Расписание</a>`)}
  </div>`;
}

function topicRow(topic) {
  return `<a class="topic-row" href="/cabinet/topic/${topic.id}"><div><strong>${esc(topic.name)}</strong><small>${esc(topic.subject)}</small></div><small>${topic.errors} ${word(topic.errors, ['задание', 'задания', 'заданий'])} с потерей баллов</small></a>`;
}

export function resultsPage(data, selection, schedule = false) {
  const works = data.works.filter((work) => schedule ? work.date >= data.today && !work.result : work.result);
  const items = works.filter((work) => !selection.subject || work.subject === selection.subject);
  if (!schedule) items.reverse();
  return `${heading(schedule ? 'График СтатГрадов' : 'Мои результаты')}
    ${panel(schedule ? 'Предстоящие работы' : 'Диагностические работы', '',
      table(schedule ? 'Предстоящие работы' : 'Диагностические работы', ['Работа', 'Дата', 'Класс', ...(schedule ? ['Статус'] : ['Первичный балл', 'Баллы ЕГЭ', ''])], items.map((w) => [
        `<div class="cell-title"><strong>${esc(w.title)}</strong>${w.title === w.subject ? '' : `<small>${esc(w.subject)}</small>`}</div>`,
        date(w.date, 'long'), esc(w.className), ...(schedule ? [tag('Запланирована')]
          : [`<strong>${primaryResult(w.result.earned, w.result.maximum)}</strong>`, egeResult(w.result.ege),
            `<a class="text-link" href="/cabinet/work/${w.id}">Отчёт</a>`])
      ]), 'Работ в этой выборке пока нет.', { stackOnMobile: true }),
      filters('subject', 'Все предметы', uniq(works.map((w) => w.subject)), selection.subject), 'table-panel')}`;
}

export function preparation(data, catalog, selection) {
  const select = (items) => items.filter((t) => !selection.subject || t.subject === selection.subject);
  const subjects = uniq(catalog.map((topic) => topic.subject));
  const sections = selection.subject ? [selection.subject] : subjects;
  const generalCatalog = catalog.filter((topic) => !topic.profileUnit);
  const plan = select(data.plan);
  const firstTopics = plan.slice(0, 3);
  const otherTopics = plan.slice(firstTopics.length);
  return `${heading('Подготовка', '', filters('subject', 'Все предметы', subjects, selection.subject))}
    ${panel('Темы для повторения', '',
      plan.length ? `<div class="catalog-grid">${firstTopics.map((item) => topicCard(item, true)).join('')}</div>
        ${otherTopics.length ? `<details class="prep-more"><summary>Остальные темы (${otherTopics.length})</summary>
          <div class="catalog-grid">${otherTopics.map((item) => topicCard(item, true)).join('')}</div></details>` : ''}`
        : empty('В этой выборке пока нет тем для повторения.'))}
    ${!selection.subject || selection.subject === 'Математика' ? `<div class="topic-grid study-options">
      ${panel('Курс профильной математики', `${catalog.length - generalCatalog.length} тема по кодификатору ФИПИ.`,
        '<a class="button primary" href="/cabinet/profile-math">Открыть курс</a>')}
      ${panel('Банк ФИПИ по математике', '',
        '<div class="fipi-levels"><a class="button secondary" href="/cabinet/fipi/base">Базовый уровень</a><a class="button secondary" href="/cabinet/fipi/profile">Профильный уровень</a></div>')}
      </div>` : ''}
    ${panel('Задания по темам', '', sections.length ? `<div class="topic-subjects">${sections.map((subject) =>
      `<div><h3>${esc(subject)}</h3><div class="catalog-grid">${generalCatalog.filter((topic) => topic.subject === subject)
        .map((item) => topicCard(item)).join('')}</div></div>`).join('')}</div>` : empty('В этой выборке пока нет материалов.'))}`;
}

export function profileMathPage({ sections, source, examTasks, trackProgress }, isStudent, taskNumber) {
  const topics = sections.flatMap((section) => section.topics);
  const completed = topics.filter((topic) => topic.exercises > 0 && topic.solved === topic.exercises).length;
  const task = examTasks.find(({ number }) => number === taskNumber);
  const visible = task ? sections.map((section) => ({ ...section,
    topics: section.topics.filter(({ code, name }) => task.matches.includes(code) || task.matches.includes(name))
  })) : sections;
  return `${isStudent ? `<a class="back" href="/cabinet/prepare">${icon('arrow-left')} Подготовка</a>` : ''}
    ${heading('Профильная математика', '', `<a class="text-link" href="${esc(source)}" target="_blank" rel="noopener noreferrer">Кодификатор ФИПИ ${icon('external-link')}</a>`)}
    <div class="profile-course">
      ${panel('Разделы курса', '', `
        <label class="field course-task"><span>Номер задания ЕГЭ 2027</span>
          <select name="examTask" data-filter><option value="">Все темы</option>${examTasks.map(({ number, label }) =>
          `<option value="${number}" ${number === taskNumber ? 'selected' : ''}>№ ${number}. ${esc(label)}</option>`).join('')}</select>
        </label>
        ${task ? '' : `<nav class="course-sections" aria-label="Разделы курса">${sections.map((section, index) =>
          `<a class="text-link" href="#course-section-${index + 1}">${esc(section.name)}</a>`).join('')}</nav>`}`,
        trackProgress ? `<span class="course-progress">Пройдено ${completed} из ${topics.length} тем</span>` : '')}
      ${visible.map((section, index) => section.topics.length ? `<div id="course-section-${index + 1}">${panel(section.name, '',
        `<ul class="course-topics">${section.topics.map((topic) => `<li><a href="/cabinet/topic/${topic.id}">
          <span class="course-code" aria-label="Код ФИПИ ${esc(topic.code)}">${esc(topic.code)}</span>
          <strong>${esc(topic.name)}</strong>
          ${trackProgress ? `<small>Решено ${topic.solved} из ${topic.exercises}</small>` : ''}
        </a></li>`).join('')}</ul>`)}</div>` : '').join('')}
    </div>`;
}

function courseTopicLinks(topics) {
  return `<ul class="course-related">${topics.map(({ id, name }) =>
    `<li><a class="text-link" href="/cabinet/topic/${id}">${esc(name)}</a></li>`).join('')}</ul>`;
}

const russianSentences = new Intl.Segmenter('ru', { granularity: 'sentence' });

function theoryParagraphs(text, renderText) {
  const paragraphs = [];
  for (const line of text.split(/\r?\n/)) {
    let paragraph = '';
    for (const { segment } of russianSentences.segment(line)) {
      const sentence = segment.trim();
      if (!sentence) continue;
      if (paragraph && paragraph.length + sentence.length > 205) {
        paragraphs.push(paragraph);
        paragraph = '';
      }
      paragraph = paragraph ? `${paragraph} ${sentence}` : sentence;
    }
    if (paragraph) paragraphs.push(paragraph);
  }
  return paragraphs.map((part) => `<p class="reading">${renderText(part)}</p>`).join('');
}

function theoryBlock(lesson, theory, example, renderText = esc, extra = {}) {
  const { details } = lesson ?? {};
  return `<div class="topic-theory${details ? ' topic-theory-long' : ''}">
    ${theory ? `<div><h3>Что запомнить</h3>${theoryParagraphs(theory, renderText)}</div>` : ''}
    ${details ? details.methods.map(([title, explanation, formula]) => `<div>
      <h3>${esc(title)}</h3>${theoryParagraphs(explanation, renderText)}
      ${formula ? `<p class="theory-formula">${renderText(formula)}</p>` : ''}
    </div>`).join('') : ''}
    ${lesson?.steps ? `<div><h3>Как решать</h3><ol>${lesson.steps.map((step) => `<li>${renderText(step)}</li>`).join('')}</ol></div>` : ''}
    ${example ? `<div class="example"><h3>${details ? 'Короткий пример' : 'Разобранный пример'}</h3>${theoryParagraphs(example, renderText)}</div>` : ''}
    ${details ? `<div class="theory-worked">
      <h3>Решение по шагам</h3><p class="reading theory-problem">${renderText(details.worked[0])}</p>
      <ol>${details.worked[1].map((step) => `<li>${theoryParagraphs(step, renderText)}</li>`).join('')}</ol>
    </div><div>
      <h3>Типичные ошибки</h3><ul>${details.pitfalls.map((pitfall) => `<li>${renderText(pitfall)}</li>`).join('')}</ul>
    </div>` : ''}
    ${extra.addedTheory || extra.addedExample ? `<div>
      <h3>Материалы учителя</h3>
      ${extra.addedTheory ? theoryParagraphs(extra.addedTheory, renderText) : ''}
      ${extra.addedExample ? `<div class="example"><h4>Пример</h4>${theoryParagraphs(extra.addedExample, renderText)}</div>` : ''}
    </div>` : ''}
  </div>`;
}

function exerciseBank(url) {
  if (!url) return '';
  const domain = new URL(url).hostname;
  if (domain === 'fipi.ru' || domain.endsWith('.fipi.ru')) return 'ФИПИ';
  if (domain === 'reshuege.ru' || /(^|[.-])ege\.sdamgia\.ru$/.test(domain)) return 'Решу ЕГЭ';
  return '';
}

function catalogLink(topic, detailed = false) {
  if (!topic.catalog) return '';
  const bank = exerciseBank(topic.catalog);
  const label = bank || 'Каталог заданий';
  const text = detailed && bank === 'ФИПИ' ? 'Подборка ФИПИ'
    : detailed && bank === 'Решу ЕГЭ' ? 'Решать на «Решу ЕГЭ»' : label;
  return `<a class="${detailed ? 'resource' : 'text-link'}" href="${esc(topic.catalog)}"
    target="_blank" rel="noopener noreferrer" aria-label="${esc(text + ', ' + topic.name)}">
    ${text}${icon('external-link')}</a>`;
}

function topicCard(topic, priority = false) {
  const checkable = topic.checkable ?? topic.exercises;
  const available = checkable ? `Решено ${topic.solved} из ${checkable}` : topic.exercises ? 'Условия на сайте' : '';
  const level = priority ? 'h3' : 'h4';
  return `<article class="catalog-card"><a class="catalog-topic" href="/cabinet/topic/${topic.id}">
    ${priority ? `<small>${esc(topic.subject)}</small>` : ''}<${level}>${esc(topic.name)}</${level}>
    ${priority ? `<small>${pct(topic.score)} баллов по работам</small>` : ''}
    ${available ? `<small>${available}</small>` : ''}</a>
    ${catalogLink(topic)}</article>`;
}

function mathPrompt(prompt) {
  return esc(prompt).replace(
    /(?<=[\p{L}\p{N})\]])[ \t]*\^[ \t]*(?:\(((?:[^()\r\n]|\([^()\r\n]*\))+)\)|([+−-]?(?:\d+(?:[,.]\d+)?|\p{L})))/gu,
    '<sup>$1$2</sup>'
  );
}

function mathTheoryText(value) {
  return value.split('\n').map((line) => mathPrompt(line.replace(/[ \t]*([=≤≥≠∈∉→<>])[ \t]*/gu, ' $1 '))).join('\n');
}

function exerciseCards(exercises, { offset = 0, code = '', math = false } = {}) {
  if (!exercises.length) return empty('Задания по теме пока не добавлены.');
  return `<div class="exercises">${exercises.map((exercise, index) => {
    const number = offset + index + 1;
    return `<article class="exercise" aria-labelledby="exercise-${exercise.id}">
      <div class="exercise-head"><strong id="exercise-${exercise.id}">${code ? esc(exercise.topic) : `Задание ${number}`}</strong>
      <span data-solved="${exercise.id}">${exercise.solved ? tag('Решено', 'green') : ''}</span></div>
      <p class="reading">${math ? mathPrompt(exercise.prompt) : esc(exercise.prompt)}</p>
      ${exercise.sourceUrl ? `<a class="text-link exercise-source" href="${esc(exercise.sourceUrl)}" rel="noopener noreferrer" target="_blank">
        Источник: ${esc(exercise.source)} ${icon('external-link')}</a>` : ''}
      ${exercise.checkable ? `<form data-form="exercise" data-id="${exercise.id}" class="answer-form"><label class="field" for="answer-${exercise.id}"><span>Ответ<span class="sr-only"> на задание ${esc(code || number)}</span></span>
      <input id="answer-${exercise.id}" name="answer" maxlength="240" required></label><button class="button primary">Проверить</button>
      <p class="form-feedback" aria-live="polite"></p></form>` : ''}</article>`;
  }).join('')}</div>`;
}

export function exercisePage(exercise) {
  const { topic, subject, topicId, lesson, related } = exercise;
  return heading(topic, subject) + panel('Задание для практики', '',
    exerciseCards([{ ...exercise, topic: 'Условие' }], { code: 'практики', math: subject === 'Математика' }),
    `<a class="text-link" href="/cabinet/topic/${topicId}">Теория и задания по теме</a>`)
    + (lesson ? panel('Теория к заданию', '', theoryBlock(lesson, lesson.rule, lesson.example, mathPrompt))
      : related?.length ? panel('Теория курса', '', courseTopicLinks(related)) : '');
}

export function fipiPage({ level, code, sourceUrl, exercise, topics, courseTopics, codes, position, total, previous, next }) {
  const path = `/cabinet/fipi/${level}`;
  const levelLink = (key, label) => `<a class="button ${key === level ? 'primary' : 'secondary'}" href="/cabinet/fipi/${key}"
    ${key === level ? 'aria-current="true"' : ''}>${label}</a>`;
  const pager = `<nav class="fipi-pager" aria-label="Порядок заданий">
    ${previous ? `<a class="text-link" href="${path}/${previous}" rel="prev">${icon('arrow-left')} Предыдущее</a>` : '<span></span>'}
    <span>${position} из ${total}</span>
    ${next ? `<a class="text-link" href="${path}/${next}" rel="next">Следующее ${icon('chevron-right')}</a>` : '<span></span>'}</nav>`;
  return `<a class="back" href="/cabinet/prepare">${icon('arrow-left')} Подготовка</a>
    ${heading('Банк ФИПИ по математике')}
    <div class="fipi-tools">
      <nav class="fipi-levels" aria-label="Уровень ЕГЭ">${levelLink('base', 'Базовый уровень')}${levelLink('profile', 'Профильный уровень')}</nav>
      <form class="fipi-find" data-form="fipi-find">
        <label class="field"><span>Код задания</span><input name="code" value="${esc(code)}" list="fipi-codes"
          required maxlength="6" pattern="[0-9A-Fa-f]{6}" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
        <datalist id="fipi-codes">${codes.map((id) => `<option value="${id}"></option>`).join('')}</datalist>
        <button class="button secondary">Найти</button>
        <p class="form-feedback" aria-live="polite"></p>
      </form>
    </div>
    ${level === 'profile' ? panel('Теория раздела', '', courseTopics?.length ? courseTopicLinks(courseTopics)
      : '<a class="text-link" href="/cabinet/profile-math">Найти тему в курсе профильной математики</a>') : ''}
    ${panel(`Задание № ${code}`, '', pager + (exercise ? exerciseCards([exercise], { code, math: true }) :
      `<a class="button secondary" href="${esc(sourceUrl)}" rel="noopener noreferrer" target="_blank">Открыть условие на ФИПИ ${icon('external-link')}</a>`) +
      `<div class="topic-resources">${(exercise ? [{ id: exercise.topicId, name: exercise.topic }] : topics).map(({ id, name }) =>
        `<a class="text-link" href="/cabinet/topic/${id}">${esc(name)} ${icon('chevron-right')}</a>`).join('')}</div>`)}`;
}

const fipiLevels = { base: 'Базовый уровень', profile: 'Профильный уровень' };

function fipiReferences(groups, isStudent) {
  const links = groups.filter(({ tasks }) => tasks.length).map(({ level, tasks }) => `
    <details class="bank-references"${tasks.length <= 24 ? ' open' : ''}>
      <summary>${level ? fipiLevels[level] : 'Коды заданий'} <small>${tasks.length}</small></summary>
      <ul class="bank-codes" aria-label="Коды заданий ФИПИ">${tasks.map(({ id, sourceUrl }) => `<li>${level && isStudent ?
        `<a href="/cabinet/fipi/${level}/${esc(id)}">${esc(id)}</a>` :
        `<a href="${esc(sourceUrl)}" rel="noopener noreferrer" target="_blank">${esc(id)} ${icon('external-link')}</a>`}</li>`).join('')}</ul>
    </details>`).join('');
  return links ? `<div class="bank-originals"><h3>Оригиналы на сайте ФИПИ</h3>${links}</div>` : '';
}

export function topicPage(topic, isStudent) {
  const localLesson = topicLesson(topic.subject, topic.name);
  const lesson = topic.lesson || localLesson;
  const theory = lesson?.rule || topic.theory;
  const example = lesson?.example || topic.example;
  const video = localLesson?.video;
  const math = /математик/iu.test(topic.subject);
  const fipi = [];
  const reshuEge = [];
  const practice = [];
  const paired = new Set((topic.lesson?.practice || []).map(({ id }) => id));
  for (const exercise of topic.exercises) {
    if (paired.has(exercise.id)) continue;
    const bank = exerciseBank(exercise.sourceUrl);
    const group = bank === 'ФИПИ' ? fipi : bank === 'Решу ЕГЭ' ? reshuEge : practice;
    group.push(exercise);
  }
  const bankCount = fipi.length + reshuEge.length;
  const references = fipiReferences(topic.fipiReferences, isStudent);
  const guides = new Map();
  if (topic.catalog) guides.set(topic.catalog.split('#')[0], { url: topic.catalog });
  for (const { level, guideUrls } of topic.fipiReferences) {
    for (const url of guideUrls) guides.set(url.split('#')[0], { url, level });
  }
  const path = `/cabinet/topic/${topic.id}`;
  const pager = topic.pages > 1 ? `<nav class="fipi-pager" aria-label="Страницы текстовых заданий">
    ${topic.page > 1 ? `<a class="text-link" href="${path}?page=${topic.page - 1}" rel="prev">${icon('arrow-left')} Предыдущая</a>` : '<span></span>'}
    <span>${topic.page} из ${topic.pages}</span>
    ${topic.page < topic.pages ? `<a class="text-link" href="${path}?page=${topic.page + 1}" rel="next">Следующая ${icon('chevron-right')}</a>` : '<span></span>'}</nav>` : '';
  const details = topic.lesson?.details;
  const theoryContent = theory || example
    ? panel('Теория', '', theoryBlock(lesson, theory, example, math ? mathTheoryText : esc, lesson ? topic : {}),
      details ? '<a class="text-link" href="#topic-practice">К практике</a>' : '') : '';
  return `${topic.lesson ? `<a class="back" href="/cabinet/profile-math">${icon('arrow-left')} Профильная математика</a>`
    : isStudent ? `<a class="back" href="/cabinet/prepare">${icon('arrow-left')} Подготовка</a>` : ''}
    ${heading(topic.name, topic.lesson ? `Код ФИПИ ${topic.lesson.code}` : topic.subject)}
    ${details ? `<div id="detailed-theory" class="topic-section">${theoryContent}</div>
      <div id="topic-practice" class="topic-section">${panel('Практика по теме', '', exerciseCards(topic.lesson.practice, { math }))}</div>`
      : topic.lesson ? `<div class="course-pair">${theoryContent}
        ${panel('Практика по теме', '', exerciseCards(topic.lesson.practice, { math }))}</div>` : theoryContent}
    ${topic.related?.length ? panel('Темы курса', '', courseTopicLinks(topic.related)) : ''}
    ${video ? panel('Видеоурок', '', `<div class="topic-video">
      ${video.id ? `<div data-lesson-video><button type="button" class="button secondary" data-action="play-lesson"
        data-video-id="${esc(video.id)}" data-video-title="${esc(video.title)}">${icon('play')} ${esc(video.title)}</button></div>` : ''}
      <a class="text-link" href="${esc(video.url)}" target="_blank" rel="noopener noreferrer">
        ${esc(video.id ? 'Открыть на RUTUBE' : video.title)} ${icon('external-link')}</a>
      <small>${esc(video.source)}</small>
    </div>`) : ''}
    ${fipi.length || references ? panel('Задания ФИПИ', '', (fipi.length ? exerciseCards(fipi, { offset: topic.offset, math }) : '') + references) : ''}
    ${reshuEge.length ? panel('Задания «Решу ЕГЭ»', '', exerciseCards(reshuEge, { offset: topic.offset + fipi.length, math })) : ''}
    ${practice.length || !(bankCount || guides.size || references || topic.lesson) ? panel('Практика в Векторе', '', exerciseCards(practice, { offset: topic.offset + bankCount, math })) : ''}
    ${topic.lesson?.bankCodes.length && isStudent ? panel('Задания ФИПИ по разделу', '', `<ul class="bank-codes">
      ${topic.lesson.bankCodes.map((code) => `<li><a href="/cabinet/fipi/profile/${esc(code)}">${esc(code)}</a></li>`).join('')}</ul>`) : ''}
    ${pager}
    ${guides.size ? panel('Материалы по теме', '', `<div class="topic-resources">${[...guides.values()].map(({ url, level }) => {
      if (!level) return catalogLink({ ...topic, catalog: url }, true);
      return `<a class="resource" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Навигатор ФИПИ, ${fipiLevels[level].toLowerCase()} ${icon('external-link')}</a>`;
    }).join('')}</div>`) : ''}`;
}

export function reportPage(result) {
  const { work, items, topics, ai, aiEnabled } = result;
  const hasUnclassifiedLoss = items.some((item) => !item.topicId && item.earned < item.maximum);
  return `<a class="back" href="/cabinet/results">${icon('arrow-left')} Мои результаты</a>
  ${heading(work.title, `${date(work.date, 'long')}, ${work.className} класс`, result.ege ? egeScaleLink(result.ege) : '')}
  <div class="stat-grid">
    ${stat('Первичный балл', primaryResult(result.earned, result.maximum), `${pct(result.score)} выполнения`)}
    ${result.ege ? stat('Баллы ЕГЭ', egeResult(result.ege), egeScaleText(result.ege)) : stat('Темы для повторения', topics.length)}
    ${stat('Задания на полный балл', `${items.filter((r) => r.earned === r.maximum).length} из ${items.length}`)}
  </div>
  ${panel('ИИ-разбор ошибок', '',
    `<div class="ai-report">
      <div data-ai-body tabindex="-1">${ai ? aiReport(ai) : aiEnabled ? '' : '<p>ИИ-провайдер пока не подключён.</p>'}</div>
      ${aiEnabled && !ai ? `<form data-form="ai" data-id="${work.id}"><button class="button primary">Сформировать ИИ-разбор</button><p class="form-feedback" aria-live="polite"></p></form>` : ''}
    </div>`)}
  ${panel('Темы для повторения', '', topics.length ? `<div class="recommendations">${topics.map((item) =>
    `<a class="topic-row" href="/cabinet/topic/${item.id}"><div><strong>${esc(item.name)}</strong>
    <small>Задания ${esc(item.errors.join(', '))}</small></div>
    <small>Потеряно ${item.lost} б.</small></a>`).join('')}</div>`
    : empty(hasUnclassifiedLoss ? 'В загруженных результатах темы заданий не указаны.' : 'Все задания выполнены на полный балл.'),
    hasUnclassifiedLoss ? '<a class="button secondary" href="/cabinet/prepare">Выбрать тему</a>' : '')}
  ${panel('Баллы по заданиям', '', table('Баллы по заданиям', ['Задание', 'Тема', 'Баллы', 'Статус'], items.map((item) => [
    '№ ' + esc(item.number), item.topicId ? `<a class="text-link" href="/cabinet/topic/${item.topicId}">${esc(item.topic)}</a>` : '—',
    `${item.earned} / ${item.maximum}`, item.earned === item.maximum ? tag('Полный балл', 'green') : tag(item.topicId ? 'Повторить тему' : 'Потеря баллов', 'amber')
  ]), 'Баллы ещё не загружены.', { stackOnMobile: true }), '', 'table-panel')}`;
}
