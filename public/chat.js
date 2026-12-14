import { chatArchive } from './chat-history.js';
import { esc, icon, table, egeResult } from './ui.js';
import { eventData } from './chat-stream.js';

export function chatTools(isAdmin) {
  return `<div class="chat-tools">
    <button class="button chat-tool" type="button" data-chat-history aria-label="История чатов" aria-haspopup="dialog" title="История чатов">
      ${icon('message-circle')} <span>История</span>
    </button>
    <button class="button chat-tool" type="button" data-new-chat hidden aria-label="Новый чат" title="Новый чат">
      ${icon('square-pen')} <span>Новый чат</span>
    </button>
    ${isAdmin ? `<button class="button chat-tool" type="button" data-action="chat-settings" aria-label="Настроить API" title="Настроить API">
      ${icon('settings-2')} <span>Настроить API</span>
    </button>` : ''}
  </div>`;
}

export function chatPage(role) {
  const resultPrompt = {
    student: 'Покажи мои последние результаты и сравни их на диаграмме.',
    teacher: 'Какие темы хуже всего получаются у моих классов? Покажи на диаграмме.',
    admin: 'Сравни участие классов в недавних работах на диаграмме.'
  }[role];
  return `<section class="chat-room" aria-label="Переписка">
      <div class="chat-log" role="region" aria-label="Сообщения">
        <div class="chat-thread">
          <button type="button" class="text-link earlier-turns" hidden>Показать предыдущие сообщения</button>
          <div class="chat-welcome">
            <img class="chat-mark" src="/mark.svg" alt="" width="56" height="56">
            <h2>С чем помочь?</h2>
            <div class="chat-prompts">
              <button type="button" class="button" data-prompt="Объясни, как решать квадратные уравнения на примере. Покажи связь с графиком параболы.">Объясни квадратные уравнения</button>
              <button type="button" class="button" data-prompt="Составь задачу на вероятность для подготовки к ЕГЭ и дай подсказку.">Дай задачу на вероятность</button>
              ${resultPrompt ? `<button type="button" class="button" data-prompt="${esc(resultPrompt)}" data-cabinet-prompt>Результаты из кабинета</button>` : ''}
            </div>
          </div>
        </div>
      </div>
      <div class="chat-compose">
        <form class="chat-form" aria-label="Сообщение">
          <div class="chat-files"></div>
          <label for="chat-question" class="sr-only">Ваш вопрос</label>
          <textarea name="question" id="chat-question" enterkeyhint="send" rows="2" maxlength="2000" placeholder="Напишите вопрос по учёбе"></textarea>
          <div class="chat-actions">
            <input type="file" multiple accept=".txt,.csv,.md,.json,.png,.jpg,.jpeg,.webp" hidden>
            <div class="chat-input-tools">
              <button class="button chat-tool" type="button" data-attach aria-label="Прикрепить файл" title="Прикрепить файл">${icon('paperclip')} <span>Прикрепить</span></button>
              <select class="study-mode" name="tool" aria-label="Инструмент чата">
                <option value="auto">Авто</option>
                <option value="math">Вычисления</option>
                <option value="study">База знаний</option>
                <option value="plot">График</option>
                <option value="animate">Анимация</option>
                <option value="web">Интернет</option>
              </select>
            </div>
            <div>
              <button class="button primary chat-send" type="submit" aria-label="Отправить" title="Отправить (Enter)">${icon('arrow-up')}</button>
              <button class="button secondary chat-send" type="button" data-stop hidden aria-label="Остановить" title="Остановить">${icon('square')}</button>
            </div>
          </div>
        </form>
        <div class="chat-notes">
          <p class="chat-privacy" id="chat-privacy">Не указывайте личные данные.</p>
          <span class="chat-keys">Enter — отправить · Shift+Enter — новая строка</span>
          <p role="status" class="chat-status"></p>
          <button type="button" class="text-link" data-action="chat-formats">Форматы файлов</button>
        </div>
      </div>
    </section>`;
}

export const chatFormats = `<dl class="chat-formats">
  <div><dt>Текст</dt><dd>TXT, CSV, MD и JSON. До 64 КБ и 4 000 символов на файл.</dd></div>
  <div><dt>Изображения</dt><dd>PNG, JPEG и WebP. До 2 МБ на файл. Изображения доступны только для предпросмотра.</dd></div>
</dl><p>До 3 вложений. Файлы можно перетащить в поле сообщения.</p>`;

export function chatSettingsForm({ endpoint, model, hasKey, defaultConfigured }) {
  return `<form class="stack-form chat-settings" data-form="chat-settings">
    <p>Настройка действует для всех пользователей чата.</p>
    <label class="field">Адрес API
      <input name="endpoint" type="url" required maxlength="2048" spellcheck="false" placeholder="https://api.example.com/v1" value="${esc(endpoint)}">
      <small>Публичный HTTPS-адрес Chat Completions или базовый адрес с /v1.</small>
    </label>
    <label class="field">Идентификатор модели
      <input name="model" maxlength="200" required spellcheck="false" value="${esc(model)}">
    </label>
    <label class="field">API-ключ
      <input name="apiKey" type="password" maxlength="2048" autocomplete="new-password">
      <small>${hasKey ? 'Оставьте поле пустым, чтобы сохранить ключ для текущего адреса.' : 'Заполните, если провайдер требует ключ.'}</small>
    </label>
    ${hasKey ? '<label class="check"><input type="checkbox" name="clearKey"> Удалить сохранённый ключ</label>' : ''}
    ${endpoint && !defaultConfigured ? '<p class="chat-setting-note">Без этого адреса ИИ-чат будет недоступен. Серверный API не настроен.</p>' : ''}
    <p class="form-feedback" aria-live="polite"></p>
    <div class="form-actions">
      ${endpoint ? '<button class="button chat-tool" type="submit" value="reset" formnovalidate>Вернуть серверные настройки</button>' : ''}
      <button class="button primary" type="submit" value="save">Сохранить</button>
    </div>
  </form>`;
}

export function mountChat(root, options) {
  const form = root.querySelector('.chat-form');
  const input = form.elements.question;
  const tool = form.elements.tool;
  const privacy = root.querySelector('.chat-privacy');
  const picker = form.querySelector('input[type=file]');
  const attachButton = form.querySelector('[data-attach]');
  const log = root.querySelector('.chat-log');
  const thread = log.querySelector('.chat-thread');
  const welcome = log.querySelector('.chat-welcome');
  const tray = form.querySelector('.chat-files');
  const status = root.querySelector('.chat-status');
  const send = form.querySelector('[type=submit]');
  const stop = form.querySelector('[data-stop]');
  const newChat = root.querySelector('[data-new-chat]');
  const browse = root.querySelector('[data-chat-history]');
  const earlier = root.querySelector('.earlier-turns');
  let files = [], history = [], controller, reading = false, disposed = false;
  let threadId = null, before = null, loading = false;
  const archive = chatArchive(options, {
    current: () => threadId, reset: () => resetThread(), select: id => openThread(id)
  });
  browse.onclick = archive.show;
  const renderer = import('./chat-render.js')
    .catch(() => import('./chat-render.js?retry=1'))
    .catch(() => null);

  function showPrivacy() {
    if (tool.value !== 'auto') {
      privacy.textContent = ({
        math: 'Введите выражение или уравнение с x. Например, x^2 + 30x − 400 = 0.',
        study: 'Поиск по материалам ФИПИ и курсу Вектора.',
        plot: 'Введите многочлен, например y = x^2 − 4. График откроется в GeoGebra.',
        animate: 'Введите многочлен, например y = x^2 − 4. Manim покажет построение.',
        web: 'Текст этого вопроса получат поисковики. До 200 символов, без личных данных и файлов.'
      })[tool.value];
      return;
    }
    privacy.textContent = 'Для вопросов о результатах автоматически учитываются доступные вам работы.';
  }
  tool.onchange = showPrivacy;
  showPrivacy();
  for (const prompt of welcome.querySelectorAll('[data-prompt]')) {
    prompt.onclick = () => {
      if (!input.value.trim()) {
        input.value = prompt.dataset.prompt;
        if (prompt.hasAttribute('data-cabinet-prompt')) {
          tool.value = 'auto';
          showPrivacy();
        }
      }
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    };
  }
  input.onkeydown = (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat && !send.disabled && !controller && !loading) form.requestSubmit(send);
  };
  function chooseThread(id) {
    threadId = id;
    archive.remember(id);
  }
  function resetThread() {
    chooseThread(null);
    before = null;
    earlier.hidden = true;
    history = [];
    tool.value = 'auto'; tool.onchange();
    files = [];
    input.value = '';
    fileList();
    showStatus('');
    for (const row of thread.querySelectorAll('.chat-row')) row.remove();
    syncThread();
  }
  function canSwitch() {
    return !input.value.trim() && !files.length || window.confirm('Удалить неотправленное сообщение и сменить чат?');
  }
  newChat.onclick = () => {
    if (!canSwitch()) return;
    resetThread();
    input.focus({ preventScroll: true });
  };

  function syncThread() {
    const empty = !thread.querySelector('.chat-row');
    welcome.hidden = !empty;
    newChat.hidden = empty;
    if (empty) log.removeAttribute('tabindex');
    else log.tabIndex = 0;
  }

  function showStatus(message, state = '') {
    status.textContent = message;
    status.dataset.state = state;
  }

  function fileList() {
    tray.replaceChildren();
    for (const file of files) {
      const chip = document.createElement('div');
      chip.className = 'chat-chip';
      if (file.preview) {
        const img = new Image();
        img.alt = '';
        img.src = file.preview;
        chip.append(img);
      }
      const name = document.createElement('span');
      name.className = 'chat-file-name';
      name.textContent = file.name;
      if (file.preview) {
        const note = document.createElement('small');
        note.textContent = 'Предпросмотр';
        name.append(note);
      }
      chip.append(name);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'icon-button';
      remove.innerHTML = icon('x');
      remove.setAttribute('aria-label', 'Удалить ' + file.name);
      remove.onclick = () => {
        files = files.filter(item => item !== file);
        fileList();
        attachButton.focus();
      };
      chip.append(remove);
      tray.append(chip);
    }
  }
  async function attach(list) {
    if (controller || reading || loading) return;
    if (!list.length) return;
    if (files.length + list.length > 3) { showStatus('Можно прикрепить до трёх файлов.', 'error'); return; }
    reading = true;
    send.disabled = attachButton.disabled = browse.disabled = newChat.disabled = true;
    try {
      const batch = [];
      for (const file of list) {
        const ext = file.name.split('.').pop().toLowerCase();
        const image = ['png','jpg','jpeg','webp'].includes(ext);
        if (!image && !['txt','csv','md','json'].includes(ext)) throw Error('Этот формат не поддерживается.');
        if (file.size > (image ? 2097152 : 65536)) throw Error('Файл превышает допустимый размер.');
        if (image) {
          if (!['image/png','image/jpeg','image/webp'].includes(file.type)) throw Error('Неизвестный формат изображения.');
          const preview = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(Error('Не удалось прочитать изображение.'));
            reader.readAsDataURL(file);
          });
          const imageCheck = new Image(); imageCheck.src = preview;
          try { await imageCheck.decode(); }
          catch { throw Error('Не удалось открыть изображение.'); }
          batch.push({ name: file.name, preview });
        } else {
          let text;
          try { text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); }
          catch { throw Error('Сохраните текст в кодировке UTF-8.'); }
          if (!text.trim() || text.includes('\0') || text.length > 4000) throw Error('Нужен текст длиной от 1 до 4 000 символов.');
          if (ext === 'json') { try { JSON.parse(text); } catch { throw Error('Не удалось прочитать JSON.'); } }
          batch.push({ name: file.name, text });
        }
      }
      files.push(...batch);
      fileList();
      showStatus('');
    } catch (error) { showStatus(error.message, 'error'); }
    finally { reading = false; send.disabled = attachButton.disabled = browse.disabled = newChat.disabled = false; }
  }
  attachButton.onclick = () => picker.click();
  picker.onchange = () => {
    const selected = [...picker.files];
    picker.value = '';
    attach(selected);
  };
  form.ondragover = event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = controller || reading ? 'none' : 'copy';
    form.classList.toggle('dragging', !controller && !reading);
  };
  form.ondragleave = event => {
    if (!form.contains(event.relatedTarget)) form.classList.remove('dragging');
  };
  form.ondrop = event => {
    form.classList.remove('dragging');
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    attach([...event.dataTransfer.files]);
  };
  function row(label, value, className, filenames = [], target = thread) {
    const row = document.createElement('article');
    row.className = 'chat-row ' + className;
    const content = document.createElement('div');
    content.className = 'chat-row-content';
    const author = document.createElement('strong');
    author.textContent = label;
    const body = document.createElement(className === 'from-model' ? 'div' : 'p');
    body.className = 'chat-message';
    body.textContent = value;
    if (className === 'from-model') {
      const avatar = new Image(32, 32);
      avatar.src = '/mark.svg';
      avatar.alt = '';
      row.append(avatar);
    }
    content.append(author, body);
    row.append(content);
    if (filenames.length) {
      const list = document.createElement('ul');
      list.className = 'chat-sent-files';
      for (const filename of filenames) {
        const item = document.createElement('li');
        item.textContent = filename;
        list.append(item);
      }
      content.append(list);
    }
    target.append(row);
    if (target === thread) {
      syncThread();
      log.scrollTop = log.scrollHeight;
    }
    return { row, body };
  }

  const cabinetLink = (href) => typeof href === 'string' && /^\/cabinet\/[a-z\d][^\s\\]*$/i.test(href);
  const fipiLink = (href) => typeof href === 'string' && /^https:\/\/(?:doc|ege)\.fipi\.ru\/[^\s\\]+$/i.test(href);

  function showStudyTools(reply, media, movie) {
    if (!media) return;
    const panel = document.createElement('div');
    panel.className = 'study-result';
    panel.textContent = media.tools.join(' · ');
    if (media.check) {
      const verified = document.createElement('span');
      verified.textContent = media.check;
      panel.append(verified);
    }
    if (media.graph) {
      const link = document.createElement('a');
      link.href = 'https://www.geogebra.org/graphing?lang=ru&command=' + encodeURIComponent('f(x)=' + media.graph);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'text-link';
      link.textContent = 'Открыть график в GeoGebra ↗';
      panel.append(link);
    }
    if (media.notice) panel.append(document.createTextNode(media.notice));
    if (movie) {
      const clip = document.createElement('video');
      clip.controls = true;
      clip.playsInline = true;
      clip.src = 'data:video/mp4;base64,' + movie;
      clip.setAttribute('aria-label', 'Построение графика ' + media.graph);
      panel.append(clip);
    }
    reply.after(panel);
  }

  function showSources(reply, sources, notice) {
    const links = document.createElement('nav');
    links.className = 'chat-sources';
    links.setAttribute('aria-label', 'Источники ответа');
    for (const source of sources) {
      if (typeof source?.label !== 'string') continue;
      if (source.course) {
        const label = document.createElement('span');
        label.textContent = source.label;
        links.append(label);
        continue;
      }
      if (!cabinetLink(source.href) && !fipiLink(source.href) && !(source.web && /^https:\/\//i.test(source.href))) continue;
      const link = document.createElement('a');
      link.className = 'text-link';
      link.href = source.href;
      if (source.web) { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
      link.textContent = source.label;
      links.append(link);
    }
    if (links.childElementCount) reply.after(links);
    if (typeof notice === 'string') {
      const info = document.createElement('p');
      info.className = 'chat-context-notice';
      info.textContent = notice;
      reply.after(info);
    }
  }

  function showPupilTables(reply, tables) {
    if (!tables.size) return;
    const section = document.createElement('section');
    section.className = 'chat-pupil-tables';
    const heading = document.createElement('h3');
    heading.textContent = 'Индивидуальные результаты';
    section.append(heading);
    for (const [index, entry] of [...tables.values()].entries()) {
      const group = document.createElement('details');
      group.open = index === 0;
      const label = `${entry.className}, ${entry.date}`;
      const counts = entry.rows.length === entry.submitted ? `${entry.submitted} результатов`
        : `${entry.rows.length} из ${entry.submitted} результатов`;
      const showsTasks = entry.rows.some(({ tasks }) => tasks?.length);
      const rowData = entry.rows.map(({ name, earned, maximum, score, ege, pending, href, tasks }) => [
        !pending && cabinetLink(href) ? `<a class="text-link" href="${esc(href)}">${esc(name)}</a>` : esc(name),
        `${esc(earned)} / ${esc(maximum)}`, `${esc(score)}%`, esc(egeResult(ege)),
        ...(showsTasks ? [tasks?.map(({ number, earned, maximum }) => `№ ${esc(number)}: ${esc(earned)} / ${esc(maximum)}`).join('<br>') || '—'] : []),
        pending ? 'Ждёт привязки' : 'Привязан'
      ]);
      group.innerHTML = `<summary><strong>${esc(label)}</strong> <span>${esc(counts)}</span></summary>
        <div class="chat-pupil-group">
          ${cabinetLink(entry.href) ? `<a class="text-link" href="${esc(entry.href)}">${esc(entry.title)}</a>` : ''}
          ${table('Индивидуальные результаты, ' + label, ['Ученик', 'Первичные баллы', 'Выполнение', 'Вторичные / оценка', ...(showsTasks ? ['Задания'] : []), 'Учётная запись'],
            rowData, 'Нет результатов по указанному условию.')}
        </div>`;
      section.append(group);
    }
    reply.after(section);
  }

  const displayNames = (value, identities) => value.replace(/\[\[(P-[a-f0-9]{12})\]\]|\b(P-[a-f0-9]{12})\b/gi,
    (reference, bracketed, plain) => identities.get((bracketed || plain).toLowerCase()) || reference);
  function draw(reply, answer, renderAnswer, identities, streaming) {
    if (renderAnswer) reply.innerHTML = renderAnswer(answer, streaming);
    else reply.textContent = answer;
    if (identities.size) {
      const walker = document.createTreeWalker(reply, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) walker.currentNode.nodeValue = displayNames(walker.currentNode.nodeValue, identities);
    }
  }

  function decorate(reply, answer, identities, sources, contextNotice, media, movie, pupilTables) {
    const copy = document.createElement('button');
    copy.className = 'button chat-tool chat-copy';
    copy.type = 'button';
    copy.innerHTML = icon('copy') + ' Копировать';
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(displayNames(answer, identities));
        showStatus('Ответ скопирован.', 'success');
      } catch { showStatus('Не удалось скопировать ответ.', 'error'); }
    };
    reply.after(copy);
    showSources(reply, sources, contextNotice);
    showStudyTools(reply, media, movie);
    showPupilTables(reply, pupilTables);
  }

  async function openThread(id, older = false) {
    if (controller || reading || loading || (!older && !canSwitch())) return;
    loading = true;
    browse.disabled = earlier.disabled = newChat.disabled = input.readOnly = send.disabled = attachButton.disabled = true;
    showStatus('Загружаем переписку…');
    try {
      const [page, module] = await Promise.all([archive.read(id, older ? before : null), renderer]);
      if (disposed) return;
      const batch = document.createDocumentFragment();
      for (const turn of page.turns) {
        row('Вы', turn.question, 'from-user', turn.filenames, batch);
        const { body } = row('Вектор', turn.answer, 'from-model', [], batch);
        const identities = new Map((turn.pupilIdentities || []).map(({ alias, name }) => [alias.toLowerCase(), name]));
        draw(body, turn.answer, module?.renderChatAnswer, identities, false);
        const tables = new Map((turn.pupilTables || []).map(table => [table.href, table]));
        decorate(body, turn.answer, identities, turn.sources || [], turn.contextNotice, turn.media, turn.media?.movie, tables);
      }
      const offset = log.scrollHeight - log.scrollTop;
      if (!older) {
        resetThread();
        chooseThread(id);
        history = page.turns.filter(t => t.question.trim()).slice(-12)
          .map(({ question, answer, cabinet }) => ({ question, answer, cabinet }));
        thread.append(batch);
      } else earlier.after(batch);
      before = page.before;
      earlier.hidden = !before;
      syncThread();
      log.scrollTop = older ? log.scrollHeight - offset : log.scrollHeight;
      showStatus('');
    } catch (error) {
      if (error.status === 404 && id === archive.previous()) archive.remember(null);
      showStatus(error.message, 'error');
    } finally {
      loading = false;
      browse.disabled = earlier.disabled = newChat.disabled = input.readOnly = send.disabled = attachButton.disabled = false;
    }
  }
  earlier.onclick = () => openThread(threadId, true);
  const last = archive.previous();
  if (last) openThread(last);

  stop.onclick = () => controller?.abort();
  form.onsubmit = async event => {
    event.preventDefault();
    if (controller || reading || loading) return;
    const question = input.value.trim();
    const texts = files.filter(file => file.text);
    if (!question && !texts.length) {
      showStatus('Введите вопрос или приложите текстовый файл.', 'error');
      input.focus();
      return;
    }
    const content = [question || 'Объясни содержимое вложения.', ...texts.map((f,i) => 'Текст вложения ' + (i+1) + '\n' + f.text)].join('\n\n');
    const mode = tool.value;
    if (mode === 'web' && (files.length || content.length > 200)) {
      showStatus('Для поиска в интернете нужен вопрос до 200 символов без вложений.', 'error');
      return;
    }
    const useCabinet = mode === 'auto';
    const previous = mode === 'web' ? [] : history.filter((turn) => useCabinet || !turn.cabinet).slice(-4).flatMap((turn) =>
      [{ role: 'user', content: turn.question }, { role: 'assistant', content: turn.answer }]);
    const messages = [...previous, { role: 'user', content }];
    const { row: sent } = row('Вы', question, 'from-user', texts.map(file => file.name));
    const { row: assistant, body: reply } = row('Вектор', 'Готовлю ответ…', 'from-model');
    controller = new AbortController();
    const signal = controller.signal;
    const draft = { question: input.value, files };
    const moveFocus = document.activeElement === send;
    input.value = '';
    input.readOnly = true;
    files = []; fileList();
    attachButton.disabled = true; send.hidden = true; stop.hidden = false;
    browse.disabled = earlier.disabled = newChat.disabled = true;
    if (moveFocus) stop.focus({ preventScroll: true });
    showStatus('Запрос отправлен.');
    let answer = '', frame = 0, complete = false, renderAnswer, contextNotice, followOnFinish;
    let sources = [], media, movie = '', unsaved = false, sensitive = false;
    tool.disabled = true;
    const pupilTables = new Map();
    const identities = new Map();
    const render = streaming => draw(reply, answer, renderAnswer, identities, streaming);
    function paint() {
      frame = 0;
      const follow = log.scrollHeight - log.clientHeight - log.scrollTop < 50;
      render(true);
      if (follow) log.scrollTop = log.scrollHeight;
    }
    try {
      renderAnswer = (await renderer)?.renderChatAnswer;
      const response = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stream: true, messages, tool: mode, threadId, accountId: options.accountId,
          ...(texts.length && { attachments: { names: texts.map(file => file.name), questionLength: question.length } })
        }), signal });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw Error(result?.error || 'Сервер чата не принял запрос. Попробуйте ещё раз.');
      }
      if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
        throw Error('Сервер чата вернул ответ в другом формате. Попробуйте ещё раз.');
      }
      for await (const raw of eventData(response.body)) {
        const part = JSON.parse(raw);
        if (part.error) throw Error(part.error);
        if (part.done) {
          complete = true;
          if (!disposed && part.threadId) chooseThread(part.threadId);
          unsaved = !part.threadId;
          sensitive = part.sensitive;
          break;
        }
        if (part.media) media = part.media;
        if (part.movie) movie += part.movie;
        if (Array.isArray(part.sources)) sources = part.sources;
        if (Array.isArray(part.pupilIdentities)) for (const { alias, name } of part.pupilIdentities) {
          if (/^P-[a-f0-9]{12}$/i.test(alias) && typeof name === 'string') identities.set(alias.toLowerCase(), name);
        }
        if (part.contextNotice) contextNotice = part.contextNotice;
        if (cabinetLink(part.pupilTable?.href)) {
          pupilTables.set(part.pupilTable.href, { ...part.pupilTable, rows: [] });
        }
        if (Array.isArray(part.pupilRows?.rows)) {
          pupilTables.get(part.pupilRows.href)?.rows.push(...part.pupilRows.rows);
        }
        if (typeof part.replace === 'string' || part.delta) {
          answer = typeof part.replace === 'string' ? part.replace : answer + part.delta;
          if (!frame) frame = requestAnimationFrame(paint);
        }
      }
      if (!complete) throw Error('Связь прервалась. Отправьте вопрос ещё раз.');
      followOnFinish = log.scrollHeight - log.clientHeight - log.scrollTop < 50;
      history = [...history.slice(-11), { question: content, answer, cabinet: sensitive }];
      if (unsaved) showStatus('Ответ получен, но сохранить переписку не удалось.', 'error');
      else if (renderAnswer) showStatus('Ответ готов.', 'success');
      else showStatus('Не удалось загрузить оформление формул. Ответ показан как текст. Обновите страницу для следующих ответов.', 'error');
      decorate(reply, answer, identities, sources, contextNotice, media, movie, pupilTables);
      if (mode === 'web') tool.value = 'auto';
    } catch (error) {
      if (!disposed) {
        if (signal.aborted) showStatus('Генерация остановлена.');
        else showStatus(error instanceof TypeError ? 'Не удалось получить ответ от сервера чата. Отправьте вопрос ещё раз.' : error.message, 'error');
        if (!answer) {
          assistant.remove();
          sent.remove();
          syncThread();
        }
        input.value = draft.question;
        files = draft.files;
        fileList();
      }
    } finally {
      cancelAnimationFrame(frame);
      if (!disposed) {
        const follow = followOnFinish ?? (log.scrollHeight - log.clientHeight - log.scrollTop < 50);
        render(!complete);
        if (follow) log.scrollTop = log.scrollHeight;
        const moveFocus = document.activeElement === stop;
        input.readOnly = attachButton.disabled = send.hidden = browse.disabled = earlier.disabled = newChat.disabled = false;
        tool.disabled = false; tool.onchange();
        stop.hidden = true;
        if (moveFocus) input.focus({ preventScroll: true });
      }
      controller = null;
    }
  };
  return () => {
    disposed = true;
    archive.dispose();
    controller?.abort();
  };
}
