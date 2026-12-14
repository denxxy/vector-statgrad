import { aiReport, chart, date, egeResult, egeScaleLink, egeScaleText, empty, esc, filters, heading, icon, labels, mean, panel, pct, primaryResult, stat, table, tag, uniq } from './ui.js';

function workDetails(work) {
  const subject = work.title === work.subject ? '' : work.subject;
  const code = work.code.startsWith('xlsx-') ? '' : work.code;
  return [subject, code].filter(Boolean).join(' · ');
}

export function staffPage(user, data, selection, page) {
  const attendance = page === 'attendance';
  const topicPage = page === 'weak';
  const title = topicPage ? 'Западающие темы'
    : user.role === 'admin' ? (attendance ? 'График сдачи СтатГрадов' : 'Аналитика школы')
      : page === 'class' ? `Мой класс, ${user.headClass}` : 'Результаты по предметам';
  const controls = `<div class="filter-group">${filters('className', 'Все классы', uniq(data.works.map((work) => work.className)), selection.className)}
  ${filters('subject', 'Все предметы', uniq(data.works.map((work) => work.subject)), selection.subject)}</div>`;
  const filtered = (item) => (!selection.className || item.className === selection.className) && (!selection.subject || item.subject === selection.subject);
  const items = data.works.filter(filtered);
  const topics = data.topics.filter(filtered).filter((topic) => topic.errors);
  const completed = items.filter((work) => work.submitted);
  const due = items.filter((work) => work.date <= data.today || work.submitted);
  const submitted = due.reduce((sum, work) => sum + work.submitted, 0);
  const expected = due.reduce((sum, work) => sum + work.expected, 0);
  const scores = new Map();
  for (const work of (attendance || page === 'school' ? due : completed)) {
    if (!scores.has(work.date)) scores.set(work.date, { works: [], submitted: 0, expected: 0 });
    const row = scores.get(work.date);
    if (work.submitted) row.works.push(work.average);
    row.submitted += work.submitted;
    row.expected += work.expected;
  }
  const series = [...scores.entries()].map(([key, row]) => ({ label: date(key), value: attendance
    ? Math.round(row.submitted * 100 / row.expected) : mean(row.works),
    detail: attendance ? `${row.submitted} из ${row.expected}` : '' }));
  const avg = mean(completed.map((work) => work.average));
  const results = [...scores.entries()].filter(([,r]) => r.submitted).map(([key,row]) =>
    ({ label: date(key), value: mean(row.works.filter(v => v != null)) }));
  const participation = [...scores.entries()].filter(([,r]) => r.expected).map(([key,row]) =>
    ({ label: date(key), value: Math.round(row.submitted*100/row.expected), detail: row.submitted+' из '+row.expected }));
  const breakdown = uniq(completed.map(w=>w.subject)).map(subject=>({
    subject, value:mean(completed.filter(w=>w.subject===subject).map(w=>w.average))
  })).sort((a,b)=>b.value-a.value);
  const subjectPanel = panel('По предметам','',breakdown.length ? breakdown.map(({subject,value}) =>
    `<button class="subject-bar" data-pick-subject="${esc(subject===selection.subject?'':subject)}" aria-pressed="${subject===selection.subject}">
      <span>${esc(subject)}</span><strong>${pct(value)}</strong>
      <meter min="0" max="100" value="${Number(value)}" aria-hidden="true"></meter></button>`).join('') : empty('Ещё нет результатов.'),'','by-subject');
  const dynamics = panel('Динамика','',
    `<div data-plot="scores"><p>Среднее за период · ${pct(avg)}</p>${chart(results,{label:'Средний результат'})}</div>
    <div data-plot="attendance" hidden><p>Участие за период · ${expected?pct(Math.round(submitted*100/expected)):'—'}</p>
    ${chart(participation,{label:'Участие'})}</div>`,
    '<div class="segments"><button data-series="scores" aria-pressed="true">Результаты</button><button data-series="attendance" aria-pressed="false">Участие</button></div>', 'staff-chart');
  const classCount = uniq(items.map((work) => work.className)).length;
  const mode = page === 'class' ? 'class' : 'subject';
  const workContext = attendance ? 'attendance' : mode;
  let cumulative=0;
  const totalSeries = [...scores.values()].map(row => cumulative += row.works.length);
  const workingTable = table('Работы', ['Работа', 'Дата', 'Класс', 'Сдали', 'Средний результат', 'Детали'], [...items].reverse().map((work) => [
    `<div class="cell-title"><strong>${esc(work.title)}</strong>${workDetails(work) ? '<small>' + esc(workDetails(work)) + '</small>' : ''}</div>`,
    date(work.date, 'long'), esc(work.className), work.submitted ? `${work.submitted} / ${work.expected}` :
      tag(work.date > data.today ? 'Запланирована' : 'Ожидает результатов'),
    `<strong>${pct(work.average)}</strong>`,
    `<a class="text-link" href="/cabinet/work/${work.id}/${workContext}">Статистика</a>`
  ]), 'Работ в этой выборке пока нет.', { stackOnMobile: true });
  const topicPanel = panel('Темы по классам', 'Тема попадает в список, если в ней потеряли хотя бы один балл.',
    table('Темы по классам', ['Тема', 'Класс', 'Предмет', 'Задания с потерей баллов', 'Результат'], topics.map((topic) => [
      esc(topic.name), esc(topic.className), esc(topic.subject), `${topic.errors} / ${topic.total}`,
      `<strong>${pct(topic.score)}</strong>`
    ]), data.topics.some(filtered) ? 'В этой выборке нет тем с потерей баллов.' : 'Для выбранных работ пока нет данных по темам.', { stackOnMobile: true }), '', 'table-panel');
  const summary = panel('Сводный ИИ-разбор', 'Разбор учитывает выбранные класс и предмет.',
    `<div class="ai-report">
    <div data-ai-body tabindex="-1">${data.aiEnabled ? (completed.length
      ? '' : '<p>Разбор появится после загрузки результатов.</p>') : '<p>ИИ-провайдер пока не подключён.</p>'}</div>
    ${data.aiEnabled && completed.length ? `<form data-form="group-ai" data-mode="${mode}">
      <button class="button primary">Сформировать ИИ-разбор</button><p class="form-feedback" aria-live="polite"></p></form>` : ''}
    </div>`);
  return `${heading(title, page==='school' && items.length ? date(items[0].date,'long')+' — '+date(items.at(-1).date,'long') : '', user.role === 'admin' && !topicPage ? `<a class="button primary" href="/cabinet/import">${icon('upload')} Импорт результатов</a>` : '')}
    <div class="view-tools" role="group" aria-label="Фильтры результатов">${controls}</div>
    ${topicPage ? topicPanel : `
    <div class="stat-grid summary-grid" aria-label="Сводка результатов">
      ${stat(attendance ? 'Работы по расписанию' : 'Средний результат', attendance ? items.length : pct(avg), '', 'chart-no-axes-column-increasing', attendance ? [] : results.map(r=>r.value))}
      ${stat('Участие в работах', expected ? pct(Math.round(submitted * 100 / expected)) : '—', '', 'users-round', participation.map(r=>r.value))}
      ${stat(attendance ? 'Классы' : 'Работ с результатами', attendance ? classCount : completed.length, '', 'file-check-2', attendance ? [] : totalSeries)}
    </div>
    ${page === 'school' ? `<div class="overview">${dynamics}${subjectPanel}</div>` : panel(attendance ? 'Динамика участия' : 'Динамика результатов',
      attendance ? 'Доля учеников, по которым загружены результаты.' : '',
      chart(series, { bars: attendance, label: attendance ? 'Динамика участия' : 'Динамика результатов' }), '', 'staff-chart')}
    ${panel(attendance ? 'Расписание работ' : 'Результаты по работам', '', workingTable, '', 'table-panel')}
    ${attendance ? '' : topicPanel + summary}`}`;
}

function pendingMarks(marks) {
  const scores = marks.map(({ earned, maximum }) => {
    const result = primaryResult(earned, maximum);
    if (earned == null || !(maximum > 0)) return esc(result);
    const [status, label] = earned === 0 ? ['zero', 'Ноль баллов']
      : earned >= maximum ? ['full', 'Полный балл'] : ['partial', 'Частичный балл'];
    return `<strong class="mark-score ${status}">${esc(result)}<span class="sr-only"> (${label})</span></strong>`;
  });
  return `<details class="pending-marks"><summary>Баллы по заданиям</summary>
    ${table('Баллы по заданиям', ['Задание', ...marks.map(({ number }) => `№ ${number}`)],
      marks.length ? [['Баллы', ...scores]] : [], 'Баллов по заданиям пока нет.')}</details>`;
}

export function staffWork(workResult, context, user) {
  const { work, students, pendingStudents, tasks, stats, ai, aiEnabled } = workResult;
  const back = user.role === 'admin'
    ? (context === 'attendance' || context === 'import' ? context : 'school')
    : context === 'class' ? 'class' : 'subject';
  const head = { attendance: 'График сдачи', import: 'Работы и материалы', school: 'Аналитика школы',
    class: 'Мой класс', subject: 'Мой предмет' }[back];
  const workContext = back === 'school' ? 'subject' : back;
  const bands = ['0–19%', '20–39%', '40–59%', '60–79%', '80–100%'];
  const distribution = `<ul class="work-distribution" aria-label="Результаты по интервалам">
    ${stats.distribution.map((count, i) => `<li><span>${bands[i]}</span>
      <meter aria-label="${bands[i]}" min="0" max="${stats.submitted}" value="${count}">${count}</meter>
      <strong>${count}<span class="sr-only"> учеников</span></strong></li>`).join('')}</ul>`;
  const range = stats.minimum === stats.maximum ? pct(stats.minimum) : `${stats.minimum}–${pct(stats.maximum)}`;
  const pupilRows = [...students, ...pendingStudents].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const scale = pupilRows.find((row) => row.ege)?.ege;
  const summary = `<div class="ai-report">
    <div data-ai-body tabindex="-1">${ai ? aiReport(ai) : !aiEnabled ? '<p>ИИ-провайдер пока не подключён.</p>'
      : !stats.submitted ? '<p>Разбор появится после загрузки результатов.</p>' : ''}</div>
    ${aiEnabled && stats.submitted && !ai ? `<form data-form="work-ai" data-id="${work.id}" data-mode="${workContext === 'class' ? 'class' : 'subject'}">
      <button class="button primary">Сформировать ИИ-разбор</button><p class="form-feedback" aria-live="polite"></p></form>` : ''}</div>`;
  return `<a class="back" href="/cabinet/${back}">${icon('arrow-left')} ${head}</a>`
    + heading(work.title, [work.className + ' класс', date(work.date, 'long'), workDetails(work)].filter(Boolean).join(', '))
    + `<div class="stat-grid" aria-label="Сводка работы">
      ${stat('Загружено результатов', `${stats.submitted} из ${work.expected}`, stats.pending ? `Ждут привязки ${stats.pending}` : '')}
      ${stat('Средний первичный балл', primaryResult(stats.primaryAverage, stats.primaryMaximum, true),
        stats.average !== null ? `${pct(stats.average)} выполнения` : '')}
      ${stats.egeAverage ? stat('Средний балл ЕГЭ', egeResult(stats.egeAverage), egeScaleText(stats.egeAverage))
        : stat('Разброс результатов', range, stats.median !== null ? `Медиана ${pct(stats.median)}` : '')}
    </div>`
    + panel('ИИ-анализ работы', '', summary)
    + panel('Результаты учеников', '', table('Результаты учеников', ['Ученик', 'Первичный балл', 'Баллы ЕГЭ', 'Выполнение'], pupilRows.map((row) => [
      `<div class="cell-title"><strong>${esc(row.name)}</strong>${row.userId ? '' : '<small>Ждёт привязки</small>'}</div>` + (
      row.userId ? `<a class="text-link" href="/cabinet/pupil/${work.id}/${workContext}/${row.userId}">Баллы по заданиям</a>` :
        pendingMarks(row.marks)),
      primaryResult(row.earned, row.maximum), egeResult(row.ege), `<strong>${pct(row.score)}</strong>`
    ]), 'Результаты ещё не загружены.', { stackOnMobile: true }), scale ? egeScaleLink(scale) : '', 'table-panel work-pupil-table')
    + panel('Распределение результатов', stats.egeAverage ? `Медиана ${pct(stats.median)}. Разброс ${range}.` : '',
      stats.submitted ? distribution : empty('Результаты этой работы ещё не загружены.'))
    + panel('Статистика по заданиям', '', table('Статистика по заданиям',
      ['№', 'Тема', 'Средний %', 'Полный балл', 'Частично', 'Ноль баллов'], tasks.map((task) => [
        esc(task.number), esc(task.topic || '—'), `<strong>${pct(task.score)}</strong>`,
        `${task.full} из ${task.total}`, task.partial, task.zero
      ]), 'Баллы по заданиям появятся после загрузки.', {
        sortValues: tasks.map(({ number, topic, score, full, partial, zero }) => [number, topic, score, full, partial, zero])
      }), '', 'table-panel work-task-table');
}

export function pupilPage(result, context) {
  const mode = ['class', 'attendance', 'import'].includes(context) ? context : 'subject';
  return `<a class="back" href="/cabinet/work/${result.work.id}/${mode}">${icon('arrow-left')} Результаты работы</a>
    ${heading(result.name, `${result.work.title}, ${date(result.work.date, 'long')}`, result.ege ? egeScaleLink(result.ege) : '')}
    <div class="stat-grid" aria-label="Результат ученика">
      ${stat('Первичный балл', primaryResult(result.earned, result.maximum))}
      ${stat('Баллы ЕГЭ', egeResult(result.ege), result.ege ? egeScaleText(result.ege) : '')}
      ${stat('Выполнение', pct(result.score))}
    </div>
    ${panel('Баллы по заданиям', '', table('Баллы по заданиям', ['Задание', 'Тема', 'Баллы'], result.items.map((row) =>
      ['№ ' + esc(row.number), esc(row.topic || '—'), `${row.earned} / ${row.maximum}`])), '', 'table-panel')}`;
}

export function usersPage(users, audit, user, selection) {
  const filtered = users.filter((row) => !selection.role || labels[row.role] === selection.role);
  return `${heading('Пользователи', '',
    `<button class="button primary" data-action="create-user">${icon('user-plus')} Добавить пользователя</button>`)}
    ${panel('Учётные записи', '', table('Учётные записи', ['Имя и логин', 'Роль', 'Класс', 'Статус', ''], filtered.map((row) => [
      `<div class="cell-title"><strong>${esc(row.name)}</strong><small>${esc(row.login)}</small></div>`,
      labels[row.role], esc(row.className || row.headClass || '—'), row.active ? tag('Активна', 'green') : tag('Отключена'),
      row.id !== user.id ? `<button class="text-link" data-action="edit-user" data-id="${row.id}">Настроить</button>` : ''
    ]), 'Нет пользователей с выбранной ролью.', { stackOnMobile: true }), filters('role', 'Все роли', Object.values(labels), selection.role), 'table-panel')}
    ${panel('Журнал изменений', '', table('Журнал изменений', ['Дата и время (UTC)', 'Администратор', 'Действие'], audit.map((row) => [
      esc(row.at), esc(row.name), esc(row.operation)
    ])), '', 'table-panel')}`;
}

const field = (label, name, value = '', attributes = '') => `<label class="field">${label}<input name="${name}" value="${esc(value)}" ${attributes}></label>`;
export function userForm(row = {}) {
  const role = row.role || 'student';
  return `<form class="stack-form user-form" data-form="user" data-id="${row.id || ''}">
    <div class="fields-two">${field('Имя и фамилия', 'name', row.name, 'required maxlength="100"')}${field('Школьный логин', 'login', row.login, 'required pattern="[a-zA-Z0-9._\\-]{3,48}" autocomplete="off"')}</div>
    <div class="field"><label for="user-role">Роль</label><select id="user-role" name="role">${Object.entries(labels).map(([key, value]) =>
      `<option value="${key}" ${key === role ? 'selected' : ''}>${value}</option>`).join('')}</select></div>
    <fieldset class="role-fields" data-user-role="student" ${role === 'student' ? '' : 'hidden disabled'}>
      ${field('Класс ученика', 'className', row.className, 'required placeholder="11А" maxlength="24"')}
    </fieldset>
    <fieldset class="role-fields" data-user-role="teacher" ${role === 'teacher' ? '' : 'hidden disabled'}>
      ${field('Класс классного руководителя', 'headClass', row.headClass, 'placeholder="11А" maxlength="24"')}
      <label class="field">Предметы и классы учителя<textarea rows="2" name="scopes">${esc(row.scopes?.map((scope) => scope.className + ': ' + scope.subject).join('\n'))}</textarea><small>Одно назначение на строку в формате «11А: Математика».</small></label>
    </fieldset>
    <fieldset class="account-settings"><legend>Доступ к кабинету</legend>
      ${field('Идентификатор МЭШ', 'oidcSub', row.oidcSub, 'maxlength="256" autocomplete="off"')}
      <label class="check"><input type="checkbox" name="active" ${row.active !== false ? 'checked' : ''}> Учётная запись активна</label>
      <label class="check"><input type="checkbox" name="issuePassword" ${row.id ? '' : 'checked'}> Выдать временный пароль</label>
      ${row.hasPassword ? '<label class="check"><input type="checkbox" name="removePassword"> Отключить вход по паролю</label>' : ''}
    </fieldset>
    <div class="form-actions"><button class="button primary">Сохранить</button><p class="form-feedback" aria-live="polite"></p></div>
  </form>`;
}

export function importsPage(fipiMath, pendingCount) {
  return `${heading('Работы и материалы')}
    <div class="topic-grid import-cards">
      ${panel('Импорт результатов', '',
      `<form class="stack-form" data-form="results-import"><div class="form-actions">
      <a class="text-link" href="/templates/results.xlsx" download>Скачать шаблон Excel</a>
      <a class="text-link" href="/templates/results.csv" download>Скачать шаблон CSV</a></div>
      <label class="field">Файл результатов<input name="file" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-describedby="results-formats" required></label>
      <small id="results-formats">CSV по шаблону или XLSX с фамилией, именем и баллами по заданиям. Поддерживаются критерии (24 К1) и устная часть (УЧ 4 К2).</small>
      <div data-xlsx-options hidden>
        <label class="field">Предмет
          <input name="subjectOverride" maxlength="100" placeholder="Определить автоматически">
          <small>Заполните, если предмет указан неверно или его нет в файле.</small>
        </label>
        <label class="field">Класс для импорта XLSX
        <input name="classOverride" placeholder="Например, 11Б" maxlength="24">
        <small>Оставьте пустым, чтобы взять класс из файла.</small></label></div>
      <small data-results-pending ${pendingCount ? '' : 'hidden'}>Ожидают привязки <strong>${esc(pendingCount)}</strong></small>
      <div class="form-actions"><button type="submit" class="button secondary" value="preview">Проверить результаты</button>
      <button type="submit" class="button primary">Загрузить результаты</button></div><p class="form-feedback" aria-live="polite"></p>
      <div data-import-work hidden><a class="text-link">Статистика загруженной работы</a></div></form>`)}
      ${panel('Импорт материалов', '',
      `<form class="stack-form" data-form="materials-import"><a class="text-link" href="/templates/materials.json" download>Скачать шаблон JSON</a>
      <div class="field"><label for="materials-file">Файл материалов</label>
        <input id="materials-file" name="file" type="file" accept=".json,.csv,.tsv,application/json,text/csv,text/tab-separated-values" aria-describedby="materials-source" required>
        <small id="materials-source">JSON, CSV или TSV. Для внешних заданий заполните поле разрешения на публикацию.</small></div>
      <div class="form-actions"><button type="submit" class="button secondary" value="preview">Проверить файл</button>
      <button type="submit" class="button primary">Загрузить материалы</button></div><p class="form-feedback" aria-live="polite"></p></form>`)}
    </div>
    ${panel('Новая работа', '',
    `<form class="stack-form" data-form="work-create"><div class="fields-two">
      ${field('Код работы', 'code', '', 'required placeholder="MA-2026-12-11A" maxlength="60"')}${field('Название', 'title', '', 'required maxlength="150"')}
      ${field('Предмет', 'subject', '', 'required maxlength="100"')}${field('Дата', 'date', '', 'required type="date"')}
      ${field('Класс', 'className', '', 'required placeholder="11А" maxlength="24"')}${field('Число участников', 'expected', '', 'required type="number" min="1" max="2000"')}</div>
      <button class="button primary">Добавить в расписание</button><p class="form-feedback" aria-live="polite"></p></form>`, '', 'form-panel')}
    ${panel('Банк ФИПИ по математике', '',
      table('Загрузка банка ФИПИ', ['Уровень', 'В первой партии', 'Опубликовано по коду'], fipiMath.map((row) => [
        `<a class="text-link" href="${esc(row.url)}" target="_blank" rel="noopener noreferrer">${esc(row.label)}</a>`,
        esc(row.queued), `<strong data-fipi-published="${esc(row.level)}">${esc(row.published)}</strong>`
      ]), 'Нет данных о публикациях.', { stackOnMobile: true }), '<div class="form-actions"><a class="text-link" href="/api/admin/materials/fipi-math/template" download>Шаблон ФИПИ JSON</a><a class="text-link" href="/api/admin/materials/fipi-math/template.csv" download>Шаблон ФИПИ CSV</a></div>', 'table-panel')}`;
}
