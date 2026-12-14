import { reportForm, openReports } from './feedback.js';
import { chatFormats, chatPage, chatSettingsForm, chatTools, mountChat } from './chat.js';
import { aiReport, date, egeResult, empty, esc, heading, icon, labels, logo, panel, primaryResult, sortTable, table, tag } from './ui.js';
import { exercisePage, fipiPage, preparation, profileMathPage, reportPage, resultsPage, studentHome, topicPage } from './student.js';
import { importsPage, pupilPage, staffPage, staffWork, userForm, usersPage } from './staff.js';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const dialogBody = document.querySelector('#dialog-body');
const notice = document.querySelector('#notice');
let disposeChat;
let session;
let current;
let generation = 0;
let noticeTimer;
let mobile = false;
let filters = {};
let skipFocus = true;
let returnFocus;
const menus = {
  student: [['home', 'Обзор'], ['results', 'Мои результаты'], ['prepare', 'Подготовка'], ['schedule', 'График работ']],
  teacher: [['subject', 'Мой предмет'], ['class', 'Мой класс'], ['weak', 'Западающие темы']],
  admin: [['school', 'Аналитика школы'], ['attendance', 'График сдачи'],
    ['weak', 'Западающие темы'], ['users', 'Пользователи'], ['import', 'Работы и материалы']]
};
for (const items of Object.values(menus)) items.push(['chat', 'ИИ-чат']);
const homes = { student: 'home', teacher: 'subject', admin: 'school' };
const navIcons = {
  home: 'layout-dashboard', results: 'clipboard-check', prepare: 'book-open', schedule: 'calendar-days',
  subject: 'chart-no-axes-column-increasing', class: 'users-round', weak: 'target',
  school: 'layout-dashboard', attendance: 'calendar-days', users: 'users-round',
  import: 'upload', chat: 'message-circle'
};

async function api(url, data, method) {
  const res = await fetch(url, data === undefined ? {} : {
    method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  });
  const result = await res.json().catch(() => null);
  if (!res.ok) {
    const error = new Error(result?.error || 'Запрос не выполнен. Попробуйте ещё раз.');
    error.status = res.status;
    throw error;
  }
  return result;
}
const initials = (name) => name.split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('');
const navItem = ([id, label], active) => `<a href="/cabinet/${id}" class="nav-link ${id === active ? 'active' : ''}" ${id === active ? 'aria-current="page"' : ''}>
  ${icon(navIcons[id])}<span>${label}</span></a>`;

function shell(content, active) {
  const user = session.user;
  const items = menus[user.role].filter(([page]) => page !== 'class' || user.headClass);
  const isChat = active === 'chat';
  const roles = { student: 'Кабинет ученика', teacher: 'Кабинет учителя', admin: 'Кабинет администратора' };
  const roleOptions = Object.entries(labels).map(([role, label]) => `<option value="${role}" ${role === user.role ? 'selected' : ''}>${label}</option>`).join('');
  return `<div class="workspace">
    <aside class="sidebar ${mobile ? 'open' : ''}" id="sidebar">
      <div class="sidebar-head"><a class="brand-link" href="/cabinet/${homes[user.role]}" aria-label="Вектор, на главную">${logo()}</a>
        <button class="icon-button mobile-close" data-action="menu" aria-label="Закрыть меню">${icon('x')}</button></div>
      <nav class="navigation" aria-label="Кабинет">${items.map((item) => navItem(item, active)).join('')}</nav>
      <div class="sidebar-bottom">
        ${user.role === 'admin' ? `<button class="nav-link" data-action="reports">${icon('inbox')}<span>Обращения</span></button>` : ''}
        <button class="nav-link" data-action="report-bug">${icon('circle-alert')}<span>Сообщить об ошибке</span></button>
        <button class="nav-link" data-action="help">${icon('circle-help')}<span>Помощь</span></button>
        <button class="profile" data-action="profile" aria-label="Профиль"><span class="avatar" aria-hidden="true">${esc(initials(user.name))}</span><span class="profile-text">
          <strong>${esc(user.name)}</strong><small>${user.className ? esc(user.className) + ' класс' : labels[user.role]}</small></span>${icon('ellipsis')}</button>
      </div>
    </aside>
    ${mobile ? '<div data-action="menu" class="scrim" aria-hidden="true"></div>' : ''}
    <div class="workspace-body ${isChat ? 'is-chat' : ''}" ${mobile ? 'inert' : ''}>
      <header class="topbar"><div class="breadcrumbs">
        <button class="icon-button mobile-toggle" data-action="menu" aria-label="Меню" aria-controls="sidebar" aria-expanded="${mobile}">${icon('menu')}</button>
        ${isChat ? '<h1>ИИ-чат</h1>' : `<span class="cabinet-label">${roles[user.role]}</span><strong class="mobile-brand">Вектор</strong>`}</div>
        <div class="top-controls">${isChat ? chatTools(user.role === 'admin') : ''}${session.demo ? `<label class="demo-switch"><small>Демо</small>
          <select data-role aria-label="Демонстрационная роль">${roleOptions}</select>${icon('chevron-down')}</label>` : ''}
          <button class="icon-button top-avatar" data-action="profile" aria-label="Профиль"><span class="avatar">${esc(initials(user.name))}</span></button>
        </div></header>
      <main class="${isChat ? 'chat-main' : 'main-content'}" id="main" tabindex="-1">${content}</main>
    </div></div>`;
}

function login() {
  const status = new URLSearchParams(location.search).get('auth');
  const message = {
    'mesh-unavailable': 'Интеграция с МЭШ ещё не подключена.',
    'mesh-error': 'Не удалось войти через МЭШ. Попробуйте ещё раз.',
    'mesh-unlinked': 'Учётная запись МЭШ ещё не привязана. Свяжитесь с администратором школы.'
  }[status] || '';
  app.innerHTML = `<div class="auth-layout material-login">
    <section class="intro"><strong>ВЕКТОР　 /　 ШКОЛЬНАЯ АНАЛИТИКА</strong>
      <h2>Каждая работа —<br>шаг вперёд</h2>
      <p>Следите за результатами класса и отмечайте темы, к которым стоит вернуться.</p>
      <div class="columns" aria-hidden="true">${'<i></i>'.repeat(7)}</div>
    </section>
    <main id="main" class="auth-main" tabindex="-1">
      <div class="auth-card">${logo()}<div class="auth-heading"><h1>Вход в кабинет</h1><p>Используйте логин, который выдала школа.</p></div>
        <form class="stack-form login-form" data-form="login"><label class="field">Школьный логин<input name="login" placeholder="Введите логин" required maxlength="48" autocomplete="username" autocapitalize="off" spellcheck="false"></label>
          <label class="field">Пароль<input name="password" placeholder="Введите пароль" type="password" required maxlength="128" autocomplete="current-password"></label>
          <p class="form-feedback" aria-live="polite"></p><button class="button primary wide">Войти</button></form>
        <div class="auth-alternatives">
          ${message ? `<p class="form-feedback error" role="status">${esc(message)}</p>` : ''}
          ${session.meshEnabled ? `<a class="button secondary wide" href="/api/mos-profile/start">ФИО и результаты через mos.ru</a>
            <a class="button secondary wide" href="/api/mesh/start">Войти через МЭШ</a>` : ''}
          ${session.demo ? `<button class="text-link demo-login" data-action="show-demo">Открыть демо</button>` : ''}
        </div>
        <p class="login-note">Забыли пароль? Обратитесь к администратору школы.</p>
      </div>
    </main>
  </div>`;
}

async function mosProfile() {
  const status = new URLSearchParams(location.search).get('auth');
  let message = new Map([
    ['unavailable', 'Получение ФИО из mos.ru ещё не подключено.'],
    ['error', 'Не удалось получить ФИО из mos.ru. Попробуйте ещё раз.'],
    ['missing', 'mos.ru не передал ФИО из профиля.']
  ]).get(status);
  let name;
  if (!message) {
    try { ({ name } = await api('/api/mos-profile')); }
    catch (error) { message = error.message; }
  }
  let results = '';
  if (name) {
    try {
      const { works } = await api('/api/mos-profile/results');
      results = table('Мои результаты', ['Работа', 'Первичный балл', 'Баллы ЕГЭ'], works.map((work) => [
        `<div class="cell-title"><strong>${esc(work.title)}</strong><small>${date(work.date, 'long')}</small></div>`,
        primaryResult(work.result.earned, work.result.maximum), egeResult(work.result.ege)
      ]), 'По вашей записи в базе пока нет результатов.');
    } catch (error) {
      results = `<p role="status">${esc(error.message)}</p>`;
    }
  }
  app.innerHTML = `<div class="auth-layout single"><main class="auth-main" id="main" tabindex="-1">${logo()}
    <div class="auth-card"><h1>ФИО из mos.ru</h1>
      ${name ? `<p class="reading">${esc(name)}</p><a class="text-link" href="/api/mos-profile/download">Скачать ФИО</a>
        ${panel('Мои результаты', '', results)}`
        : `<p role="status">${esc(message)}</p>${status === 'unavailable' ? '' : '<a class="button primary" href="/api/mos-profile/start">Попробовать ещё раз</a>'}`}
      <a class="text-link" href="/">Вернуться к входу</a>
    </div></main></div>`;
}

function passwordForm(forced = false) {
  return `<form class="stack-form" data-form="password" data-forced="${forced}">
    <label class="field">Текущий пароль<input name="current" type="password" autocomplete="current-password" maxlength="128" required></label>
    <label class="field">Новый пароль<input name="password" type="password" autocomplete="new-password" minlength="14" maxlength="128" required><small>От 14 символов.</small></label>
    <button class="button primary">Изменить пароль</button><p class="form-feedback" aria-live="polite"></p>
  </form>`;
}

function forcedPassword() {
  app.innerHTML = `<div class="auth-layout single"><main class="auth-main" id="main">${logo()}<div class="auth-card">
    <h1>Новый пароль</h1><p>Смените временный пароль, чтобы открыть кабинет.</p>
    ${passwordForm(true)}<button class="text-link" data-action="logout">Выйти</button></div></main></div>`;
}

function destination() {
  const [page, id, context, pupil] = location.pathname.replace(/^\/cabinet\/?/, '').split('/');
  const user = session.user;
  const valid = menus[user.role].some(([key]) => key === page && (key !== 'class' || user.headClass)) ||
    (['work', 'exercise'].includes(page) && /^\d+$/.test(id)) ||
    (page === 'pupil' && user.role !== 'student' && /^\d+$/.test(id) && /^\d+$/.test(pupil)) ||
    (page === 'topic' && /^\d+$/.test(id)) || page === 'profile-math' ||
    (page === 'fipi' && user.role === 'student' && ['base', 'profile'].includes(id) &&
      (!context || /^[0-9a-f]{6}$/i.test(context)));
  return { page: valid ? page : homes[user.role], id, context, pupil };
}
async function loadView(route) {
  const user = session.user;
  const { page, id, context, pupil } = route;
  const mode = context === 'class' ? 'class' : 'subject';
  if (page === 'chat') return { route };
  if (page === 'profile-math') return { route, payload: await api('/api/profile-math') };
  if (page === 'exercise') return { route, payload: await api(`/api/exercises/${id}`) };
  if (page === 'work') return { route, payload: await api(`/api/works/${id}?mode=${mode}`) };
  if (page === 'pupil') return { route, payload: await api(`/api/works/${id}/students/${pupil}?mode=${mode}`) };
  if (page === 'topic') {
    const pageNumber = new URLSearchParams(location.search).get('page') ?? '1';
    return { route, payload: await api(`/api/topics/${id}?page=${encodeURIComponent(pageNumber)}`) };
  }
  if (page === 'fipi') return { route, payload: await api(`/api/fipi-math/${id}${context ? `/${context}` : ''}`) };
  if (page === 'import') {
    const [payload, extra] = await Promise.all([api('/api/admin/materials/fipi-math'), api('/api/admin/results/pending')]);
    return { route, payload, extra };
  }
  if (page === 'users') {
    const [users, audit] = await Promise.all([api('/api/admin/users'), api('/api/admin/audit')]);
    return { route, payload: users, extra: audit };
  }
  const [payload, extra] = await Promise.all([api(`/api/dashboard?mode=${page === 'class' ? 'class' : 'subject'}`),
    page === 'prepare' ? api('/api/topics') : Promise.resolve(null)]);
  return { route, payload, extra, role: user.role };
}
function activePage(route) {
  if (['exercise', 'topic', 'profile-math'].includes(route.page)) return session.user.role === 'student' ? 'prepare' : homes[session.user.role];
  if (route.page === 'fipi') return 'prepare';
  if (route.page === 'work' || route.page === 'pupil') {
    if (session.user.role === 'admin' && ['attendance', 'import'].includes(route.context)) return route.context;
    return session.user.role === 'student' ? 'results' :
      route.context === 'class' ? 'class' : homes[session.user.role];
  }
  return route.page;
}
function paint(view, focusFilter = '') {
  const { route, payload, extra } = view;
  const user = session.user;
  const { page, context } = route;
  let content;
  switch (page) {
    case 'chat': content = chatPage(user.role); break;
    case 'home': content = studentHome(user, payload, filters); break;
    case 'results': case 'schedule': content = resultsPage(payload, filters, page === 'schedule'); break;
    case 'prepare': content = preparation(payload, extra, filters); break;
    case 'profile-math': content = profileMathPage(payload, user.role === 'student', filters.examTask); break;
    case 'exercise': content = exercisePage(payload); break;
    case 'topic': content = topicPage(payload, user.role === 'student'); break;
    case 'fipi': content = fipiPage(payload); break;
    case 'work': content = user.role === 'student' ? reportPage(payload) : staffWork(payload, context, user); break;
    case 'pupil': content = pupilPage(payload, context); break;
    case 'users': content = usersPage(payload, extra, user, filters); break;
    case 'import': content = importsPage(payload, extra.count); break;
    default: content = staffPage(user, payload, filters, page);
  }
  app.innerHTML = shell(content, activePage(route));
  if (page === 'chat') disposeChat = mountChat(app, { accountId: user.id, api, modal, dialog, dialogBody });
  restoreChecklist(app);
  if (focusFilter) document.querySelector(`select[name="${focusFilter}"]`)?.focus({ preventScroll: true });
}

async function refresh({ reset = true, focus = false } = {}) {
  disposeChat?.();
  disposeChat = undefined;
  const version = ++generation;
  if (!session.user) { login(); return; }
  if (session.user.mustChange) { forcedPassword(); return; }
  const route = destination();
  if (reset) filters = {};
  mobile = false;
  try {
    const view = await loadView(route);
    if (version !== generation) return;
    current = { ...view, path: location.pathname + location.search };
    paint(current);
    if (reset) {
      const target = location.hash ? document.getElementById(location.hash.slice(1)) : null;
      if (target) target.scrollIntoView();
      else window.scrollTo(0, 0);
    }
    if (focus && !skipFocus) document.querySelector('#main')?.focus({ preventScroll: true });
    skipFocus = false;
  } catch (error) {
    if (version !== generation) return;
    if (error.status === 401) {
      session.user = null;
      login();
      return;
    }
    app.innerHTML = shell(heading('Страница недоступна', error.message) +
      panel('Кабинет', '', `<a class="button secondary" href="/cabinet/${homes[session.user.role]}">Вернуться на главную</a>`), activePage(route));
  }
}
function goHome(user) {
  hideNotice();
  session.user = user;
  filters = {};
  current = undefined;
  history.replaceState(null, '', '/cabinet/' + homes[user.role]);
  return refresh();
}
function checklistKey(checkbox) {
  return 'vector:checklist:' + JSON.stringify([session.user.id, location.pathname,
    filters.className || '', filters.subject || '', checkbox.dataset.reviewItem]);
}
function restoreChecklist(container) {
  try {
    for (const checkbox of container.querySelectorAll('[data-review-item]')) {
      checkbox.checked = localStorage.getItem(checklistKey(checkbox)) === '1';
    }
  } catch { /* The checklist remains usable if browser storage is unavailable. */ }
}

function feedback(form, message, tone = 'error') {
  const area = form.querySelector('.form-feedback');
  if (area) { area.textContent = message; area.className = 'form-feedback ' + tone; }
}
function hideNotice() {
  clearTimeout(noticeTimer);
  notice.hidden = true;
}
function toast(message, error = false) {
  hideNotice();
  notice.classList.toggle('toast-error', error);
  notice.innerHTML = icon(error ? 'circle-alert' : 'circle-check') + '<span>' + esc(message) + '</span>';
  notice.hidden = false;
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 4800);
}
function modal(title, content) {
  document.querySelector('#dialog-title').textContent = title;
  dialogBody.innerHTML = content;
  if (!dialog.open) {
    returnFocus = document.activeElement;
    dialog.showModal();
  }
}
dialog.addEventListener('close', () => returnFocus?.focus());
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close();
});
document.querySelector('#close-dialog').addEventListener('click', () => dialog.close());

window.addEventListener('popstate', () => {
  if (session && current?.path !== location.pathname + location.search) refresh({ focus: true });
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && mobile && !dialog.open) document.querySelector('.mobile-close')?.click();
});
matchMedia('(max-width: 880px)').addEventListener('change', (event) => {
  if (!event.matches && mobile) document.querySelector('.mobile-close')?.click();
});
document.addEventListener('click', async (event) => {
  const sortButton = event.target.closest('button[data-sort-column]');
  if (sortButton) {
    sortTable(sortButton);
    return;
  }
  if (event.target.closest('.skip')) {
    event.preventDefault();
    document.querySelector('#main')?.focus();
    return;
  }
  const link = event.target.closest('a[href^="/cabinet/"]');
  if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0) {
    event.preventDefault();
    if (location.pathname === link.pathname && location.search === link.search && current?.route.page === 'chat') {
      if (mobile) document.querySelector('.mobile-close')?.click();
      return;
    }
    if (location.pathname !== link.pathname || location.search !== link.search) history.pushState(null, '', link.pathname + link.search);
    if (session) refresh({ focus: true });
    return;
  }
  const button = event.target.closest('[data-action]');
  if (!button || !session) return;
  switch (button.dataset.action) {
    case 'play-lesson': {
      const { videoId, videoTitle } = button.dataset;
      if (!/^[a-f0-9]{32}$/.test(videoId)) break;
      const frame = document.createElement('iframe');
      frame.className = 'lesson-player';
      frame.title = videoTitle;
      frame.allow = 'autoplay; fullscreen; picture-in-picture';
      frame.allowFullscreen = true;
      frame.referrerPolicy = 'no-referrer';
      frame.src = `https://rutube.ru/play/embed/${videoId}/?autoplay=1`;
      button.replaceWith(frame);
      frame.focus();
      break;
    }
    case 'menu': {
      mobile = !mobile;
      const sidebar = document.querySelector('#sidebar');
      sidebar.classList.toggle('open', mobile);
      document.querySelector('.workspace-body').inert = mobile;
      const toggle = document.querySelector('.mobile-toggle');
      toggle?.setAttribute('aria-expanded', String(mobile));
      document.querySelector('.scrim')?.remove();
      if (mobile) sidebar.insertAdjacentHTML('afterend', '<div class="scrim" data-action="menu" aria-hidden="true"></div>');
      (mobile ? sidebar.querySelector('.nav-link') : toggle)?.focus();
      break;
    }
    case 'report-bug':
      if (mobile) document.querySelector('.mobile-close')?.click();
      modal('Сообщить об ошибке', reportForm(current?.route.page));
      break;
    case 'reports':
      if (mobile) document.querySelector('.mobile-close')?.click();
      openReports({ modal, dialogBody, api });
      break;
    case 'help':
      modal('Помощь', `<div class="help-content"><p>Данные работ и расписание загружает администратор.</p>
      <p>За новым паролем, изменением класса или привязкой МЭШ обратитесь к администратору школы.</p>
      ${session.demo ? '<p>В демо-режиме в верхней панели можно переключиться между тремя ролями. Здесь используются учебные данные.</p>' : ''}</div>`);
      break;
    case 'profile': {
      const row = session.user;
      modal('Мой профиль', `<div class="profile-summary"><span class="avatar">${esc(initials(row.name))}</span>
      <div><strong>${esc(row.name)}</strong><p>${row.className ? esc(row.className) + ' класс' : labels[row.role]}</p></div></div>
      <div class="form-actions">${row.hasPassword
        ? `<button class="button secondary" data-action="password-form">Сменить пароль</button>` : ''}
      <button class="button secondary" data-action="logout">Выйти</button></div>`);
      break;
    }
    case 'password-form': modal('Смена пароля', passwordForm()); break;
    case 'close-dialog': dialog.close(); break;
    case 'chat-formats': modal('Форматы файлов', chatFormats); break;
    case 'chat-settings':
      if (button.dataset.busy) break;
      button.dataset.busy = 'true';
      try {
        const settings = await api('/api/admin/chat');
        if (button.isConnected) modal('API ИИ-чата', chatSettingsForm(settings));
      } catch (error) { toast(error.message, true); }
      finally { delete button.dataset.busy; }
      break;
    case 'logout':
      try {
        await api('/api/logout', {});
        dialog.close();
        hideNotice();
        session.user = null;
        current = undefined;
        sessionStorage.setItem('vector-logged-out', '1');
        history.replaceState(null, '', '/');
        refresh();
      } catch (error) { toast(error.message, true); }
      break;
    case 'show-demo':
      try { await goHome(await api('/api/demo', { role: 'student' })); } catch (error) { toast(error.message, true); }
      break;
    case 'create-user': modal('Добавить пользователя', userForm()); break;
    case 'edit-user': {
      const row = current?.payload.find((item) => item.id === Number(button.dataset.id));
      if (row) modal('Настройки пользователя', userForm(row));
      break;
    }
  }
});
document.addEventListener('change', async (event) => {
  const target = event.target;
  const userForm = target.closest('form[data-form="user"]');
  if (userForm && target.name === 'role') {
    for (const fields of userForm.querySelectorAll('[data-user-role]')) {
      fields.hidden = fields.disabled = fields.dataset.userRole !== target.value;
    }
    return;
  }
  if (target.matches('[data-review-item]')) {
    try {
      const key = checklistKey(target);
      if (target.checked) localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
    } catch { /* Storage is optional for checking an item. */ }
    return;
  }
  const resultsForm = target.closest('form[data-form="results-import"]');
  if (resultsForm && target.matches('input[type="file"]')) {
    resultsForm.querySelector('[data-xlsx-options]').hidden = !/\.xlsx$/i.test(target.files[0]?.name || '');
    resultsForm.elements.classOverride.value = '';
    if (resultsForm.elements.subjectOverride) resultsForm.elements.subjectOverride.value = '';
  }
  if (resultsForm) {
    feedback(resultsForm, '');
    resultsForm.querySelector('[data-import-work]').hidden = true;
  }
  if (target.matches('[data-filter]') && current) {
    filters[target.name] = target.value;
    paint(current, target.name);
  }
  if (target.matches('[data-role]')) {
    target.disabled = true;
    try { await goHome(await api('/api/demo', { role: target.value })); }
    catch (error) {
      target.value = session.user.role;
      toast(error.message, true);
    } finally { target.disabled = false; }
  }
});
document.addEventListener('submit', async (event) => {
  const form = event.target.closest('[data-form]');
  if (!form) return;
  event.preventDefault();
  const submit = event.submitter || form.querySelector('button[type="submit"],button:not([type])');
  if (submit?.disabled || form.dataset.busy) return;
  const buttons = form.querySelectorAll('button[type="submit"]:enabled,button:not([type]):enabled');
  form.dataset.busy = 'true';
  buttons.forEach((button) => { button.disabled = true; });
  feedback(form, '');
  try {
    const data = Object.fromEntries(new FormData(form));
    switch (form.dataset.form) {
      case 'report-bug': {
        const result = await api('/api/feedback', data);
        if (form.isConnected && dialog.open) dialog.close();
        toast(`Обращение №${result.id} отправлено администратору.`);
        break;
      }
      case 'fipi-find': {
        const code = data.code.toUpperCase();
        const { level, codes } = current.payload;
        if (!codes.includes(code)) throw new Error('В этом уровне нет задания с таким кодом.');
        const path = `/cabinet/fipi/${level}/${code}`;
        if (location.pathname !== path) {
          history.pushState(null, '', path);
          await refresh({ focus: true });
        }
        break;
      }
      case 'login': await goHome(await api('/api/login', data)); break;
      case 'password':
        session.user = await api('/api/password', { current: data.current, password: data.password });
        if (form.dataset.forced === 'true') await goHome(session.user);
        else dialog.close();
        toast('Пароль изменён.');
        break;
      case 'chat-settings': {
        const reset = submit?.value === 'reset';
        await api('/api/admin/chat', reset ? { endpoint: '' } : { ...data, clearKey: data.clearKey === 'on' }, 'PATCH');
        if (form.isConnected && dialog.open) dialog.close();
        toast(reset ? 'Серверные настройки восстановлены.' : 'Настройки API сохранены.');
        break;
      }
      case 'exercise': {
        const result = await api('/api/exercises/' + form.dataset.id, { answer: data.answer });
        feedback(form, result.correct ? 'Верно. ' + result.hint : 'Попробуйте ещё раз. ' + result.hint, result.correct ? 'success' : 'error');
        const status = form.closest('.exercise')?.querySelector('[data-solved]');
        if (result.correct && status) status.innerHTML = tag('Решено', 'green');
        break;
      }
      case 'ai': case 'group-ai': case 'work-ai': {
        feedback(form, 'Составляем разбор…', 'muted');
        const { id, mode, form: kind } = form.dataset;
        const result = kind === 'group-ai' ? await api('/api/groups/ai', { mode, className: filters.className || '', subject: filters.subject || '' })
          : await api(`/api/works/${id}/${kind === 'work-ai' ? `staff-ai?mode=${mode}` : 'ai'}`, {});
        if (form.isConnected) {
          const body = form.parentElement.querySelector('[data-ai-body]');
          body.innerHTML = aiReport(result.report);
          restoreChecklist(body);
          body.focus({ preventScroll: true });
          form.remove();
          if (kind !== 'group-ai') current.payload.ai = result.report;
        }
        break;
      }
      case 'user': {
        const scopes = (data.scopes || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
          const [className, subject] = line.split(':').map((part) => part.trim());
          if (!className || !subject) throw new Error('Укажите класс и предмет через двоеточие.');
          return { className, subject };
        });
        const id = form.dataset.id;
        const result = await api('/api/admin/users' + (id ? '/' + id : ''), { ...data, scopes,
          active: data.active === 'on', issuePassword: data.issuePassword === 'on', removePassword: data.removePassword === 'on' }, id ? 'PATCH' : 'POST');
        if (result.temporary) modal('Временный пароль', `<p>Передайте пароль лично пользователю. При первом входе потребуется его сменить.</p>
          <label class="field">Логин<input readonly value="${esc(result.user.login)}"></label>
          <label class="field">Временный пароль<input readonly value="${esc(result.temporary)}"></label>`);
        else dialog.close();
        await refresh({ reset: false });
        toast(result.linkedWorks ? `Учётная запись сохранена. Привязано результатов ${result.linkedWorks}.` : 'Учётная запись сохранена.');
        break;
      }
      case 'results-import': case 'materials-import': {
        if (data.file.size > 4_000_000) throw new Error('Размер файла должен быть меньше 4 МБ.');
        if (form.dataset.form === 'results-import') {
          const statsLink = form.querySelector('[data-import-work]');
          statsLink.hidden = true;
          const preview = submit?.value === 'preview';
          const isXlsx = /\.xlsx$/i.test(data.file.name);
          if (isXlsx && data.file.size > 3_500_000) throw new Error('XLSX-файл должен быть не больше 3,5 МБ.');
          const contents = isXlsx ? { xlsx: await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.onerror = () => reject(new Error('Не удалось прочитать файл.'));
            reader.readAsDataURL(data.file);
          }) } : { csv: await data.file.text() };
          if (isXlsx) {
            contents.classOverride = data.classOverride;
            contents.subjectOverride = data.subjectOverride;
            contents.fileName = data.file.name;
          }
          const result = await api('/api/admin/results', { ...contents, preview });
          if (!preview) {
            form.reset();
            form.querySelector('[data-xlsx-options]').hidden = true;
          }
          const totals = isXlsx
            ? `${result.work.subject}, ${result.work.className}, ${date(result.work.date, 'long')}. Учеников ${result.pupils}, заданий ${result.tasks}, оценок ${result.rows}. ${preview ? 'Будет привязано' : 'Привязано'} ${result.linked}. ${preview ? 'Будет ожидать привязки' : 'Ожидает привязки'} ${result.pending}.`
            : `Работ ${result.works}, оценок ${result.rows}.`;
          if (isXlsx && !preview && form.isConnected) {
            current.extra.count = result.pendingTotal;
            const pending = form.querySelector('[data-results-pending]');
            pending.querySelector('strong').textContent = result.pendingTotal;
            pending.hidden = !result.pendingTotal;
            statsLink.querySelector('a').href = `/cabinet/work/${result.work.id}/import`;
            statsLink.hidden = false;
          }
          feedback(form, `${preview ? 'Файл проверен.' : 'Результаты загружены.'} ${totals}`, 'success');
          break;
        }
        const imported = await api('/api/admin/materials', {
          file: { name: data.file.name, contents: await data.file.text() }, preview: submit?.value === 'preview'
        });
        if (!imported.preview) {
          form.reset();
          if (form.isConnected && current?.route.page === 'import') {
            current.payload = imported.fipiMath;
            for (const cell of document.querySelectorAll('[data-fipi-published]')) {
              const row = imported.fipiMath.find((entry) => entry.level === cell.dataset.fipiPublished);
              if (row) cell.textContent = row.published;
            }
          }
        }
        const summary = `Новые: ${imported.added}. Обновления: ${imported.updated}. Без изменений: ${imported.unchanged}.`;
        const status = imported.preview ? 'Файл проверен. Данные не записаны.' : `Сохранено тем: ${imported.topics}.`;
        feedback(form, status + ' ' + summary, 'success');
        break;
      }
      case 'work-create':
        await api('/api/admin/works', data);
        form.reset();
        feedback(form, 'Работа добавлена в расписание.', 'success');
        break;
    }
  } catch (error) { feedback(form, error.message); }
  finally {
    delete form.dataset.busy;
    buttons.forEach((button) => { button.disabled = false; });
  }
});

try {
  if (/^\/mos-profile\/?$/i.test(location.pathname)) {
    await mosProfile();
  } else {
    const authStatus = new URLSearchParams(location.search).has('auth');
    const homeVisit = !sessionStorage.getItem('vector-logged-out') && !authStatus;
    session = await api('/api/session' + (homeVisit ? '?preview=1' : ''));
    await refresh();
  }
} catch (error) {
  app.innerHTML = `<main id="main" class="boot">${logo()}${empty(error.message)}<a class="button primary" href="/">Повторить загрузку</a></main>`;
}

document.addEventListener('click', event => {
  const subject = event.target.closest('[data-pick-subject]');
  if (subject) {
    const select = document.querySelector('select[data-filter][name="subject"]');
    select.value = subject.dataset.pickSubject;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const toggle = event.target.closest('[data-series]');
  if (!toggle) return;
  const panel = toggle.closest('.staff-chart');
  panel.querySelectorAll('[data-series]').forEach(b => b.setAttribute('aria-pressed',String(b===toggle)));
  panel.querySelectorAll('[data-plot]').forEach(plot => plot.hidden = plot.dataset.plot !== toggle.dataset.series);
});
