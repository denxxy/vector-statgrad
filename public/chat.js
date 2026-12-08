import { esc, icon, table } from './ui.js';
import { eventData } from './chat-stream.js';

export function chatTools(isAdmin) {
  return `<div class="chat-tools">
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
          <textarea name="question" id="chat-question" rows="2" maxlength="2000" placeholder="Напишите вопрос по учёбе"></textarea>
          <div class="chat-actions">
            <input type="file" multiple accept=".txt,.csv,.md,.json,.png,.jpg,.jpeg,.webp" hidden>
            <div class="chat-input-tools">
              <button class="button chat-tool" type="button" data-attach aria-label="Прикрепить файл" title="Прикрепить файл">${icon('paperclip')} <span>Прикрепить</span></button>
              <label class="chat-context-option"><input name="cabinet" type="checkbox"${role !== 'student' ? ' checked' : ''} aria-describedby="chat-privacy"> Данные кабинета</label>
            </div>
            <div>
              <button class="button primary chat-send" type="submit" aria-label="Отправить" title="Отправить">${icon('arrow-up')}</button>
              <button class="button secondary chat-send" type="button" data-stop hidden aria-label="Остановить" title="Остановить">${icon('square')}</button>
            </div>
          </div>
        </form>
        <div class="chat-notes">
          <p class="chat-privacy" id="chat-privacy">Не указывайте личные данные.</p>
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

export function mountChat(root, confirmReset) {
  const form = root.querySelector('.chat-form');
  const input = form.elements.question;
  const cabinet = form.elements.cabinet;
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
  let files = [], history = [], controller, reading = false, disposed = false;
  const renderer = import('./chat-render.js').catch(() => null);

  function showPrivacy() {
    privacy.textContent = cabinet.checked ? 'Для анализа ИИ использует данные, доступные вашей роли.' : 'Не указывайте личные данные.';
  }
  cabinet.onchange = showPrivacy;
  showPrivacy();
  for (const prompt of welcome.querySelectorAll('[data-prompt]')) {
    prompt.onclick = () => {
      if (!input.value.trim()) {
        input.value = prompt.dataset.prompt;
        if (prompt.hasAttribute('data-cabinet-prompt')) {
          cabinet.checked = true;
          showPrivacy();
        }
      }
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    };
  }
  input.onkeydown = (event) => {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.isComposing) return;
    event.preventDefault();
    form.requestSubmit(send);
  };
  newChat.onclick = () => confirmReset(() => {
    controller?.abort();
    history = [];
    files = [];
    input.value = '';
    fileList();
    showStatus('');
    for (const row of thread.querySelectorAll('.chat-row')) row.remove();
    syncThread();
    input.focus({ preventScroll: true });
  });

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
    if (controller || reading) return;
    if (!list.length) return;
    if (files.length + list.length > 3) { showStatus('Можно прикрепить до трёх файлов.', 'error'); return; }
    reading = true;
    send.disabled = attachButton.disabled = newChat.disabled = true;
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
    finally { reading = false; send.disabled = attachButton.disabled = newChat.disabled = false; }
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
  function row(label, value, className, filenames = []) {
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
    thread.append(row);
    syncThread();
    log.scrollTop = log.scrollHeight;
    return { row, body };
  }

  const cabinetLink = (href) => typeof href === 'string' && /^\/cabinet\/[a-z\d][^\s\\]*$/i.test(href);
  const fipiLink = (href) => typeof href === 'string' && /^https:\/\/(?:doc|ege)\.fipi\.ru\/[^\s\\]+$/i.test(href);

  function showSources(reply, sources, notice) {
    const links = document.createElement('nav');
    links.className = 'chat-sources';
    links.setAttribute('aria-label', 'Источники ответа');
    for (const source of sources) {
      if ((!cabinetLink(source?.href) && !fipiLink(source?.href)) || typeof source.label !== 'string') continue;
      const link = document.createElement('a');
      link.className = 'text-link';
      link.href = source.href;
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
      const rowData = entry.rows.map(({ name, earned, maximum, score, pending, href, tasks }) => [
        !pending && cabinetLink(href) ? `<a class="text-link" href="${esc(href)}">${esc(name)}</a>` : esc(name),
        `${esc(earned)} / ${esc(maximum)}`, `${esc(score)}%`,
        ...(showsTasks ? [tasks?.map(({ number, earned, maximum }) => `№ ${esc(number)}: ${esc(earned)} / ${esc(maximum)}`).join('<br>') || '—'] : []),
        pending ? 'Ждёт привязки' : 'Привязан'
      ]);
      group.innerHTML = `<summary><strong>${esc(label)}</strong> <span>${esc(counts)}</span></summary>
        <div class="chat-pupil-group">
          ${cabinetLink(entry.href) ? `<a class="text-link" href="${esc(entry.href)}">${esc(entry.title)}</a>` : ''}
          ${table('Индивидуальные результаты, ' + label, ['Ученик', 'Баллы', 'Выполнение', ...(showsTasks ? ['Задания'] : []), 'Учётная запись'],
            rowData, 'Нет результатов по указанному условию.')}
        </div>`;
      section.append(group);
    }
    reply.after(section);
  }

  stop.onclick = () => controller?.abort();
  form.onsubmit = async event => {
    event.preventDefault();
    if (controller || reading) return;
    const question = input.value.trim();
    const texts = files.filter(file => file.text);
    if (!question && !texts.length) {
      showStatus('Введите вопрос или приложите текстовый файл.', 'error');
      input.focus();
      return;
    }
    const content = [question || 'Объясни содержимое вложения.', ...texts.map((f,i) => 'Текст вложения ' + (i+1) + '\n' + f.text)].join('\n\n');
    const useCabinet = cabinet.checked;
    const previous = history.filter((turn) => useCabinet || !turn.cabinet).slice(-4).flatMap((turn) =>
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
    cabinet.disabled = true;
    files = []; fileList();
    attachButton.disabled = true; send.hidden = true; stop.hidden = false;
    newChat.disabled = true;
    if (moveFocus) stop.focus({ preventScroll: true });
    showStatus('Запрос отправлен.');
    let answer = '', frame = 0, complete = false, renderAnswer, contextNotice, followOnFinish;
    let sources = [];
    const pupilTables = new Map();
    const identities = new Map();
    const displayNames = (value) => value.replace(/\[\[(P-[a-f0-9]{12})\]\]|\b(P-[a-f0-9]{12})\b/gi,
      (reference, bracketed, plain) => identities.get((bracketed || plain).toLowerCase()) || reference);
    function render(streaming) {
      if (renderAnswer) reply.innerHTML = renderAnswer(answer, streaming);
      else reply.textContent = answer;
      if (identities.size) {
        const walker = document.createTreeWalker(reply, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) walker.currentNode.nodeValue = displayNames(walker.currentNode.nodeValue);
      }
    }
    function paint() {
      frame = 0;
      const follow = log.scrollHeight - log.clientHeight - log.scrollTop < 50;
      render(true);
      if (follow) log.scrollTop = log.scrollHeight;
    }
    try {
      renderAnswer = (await renderer)?.renderChatAnswer;
      const response = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stream: true, messages, cabinet: useCabinet }), signal });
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
        if (part.done) { complete = true; break; }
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
      history = [...history.slice(-11), { question: content, answer, cabinet: useCabinet }];
      showStatus('Ответ готов.', 'success');
      const copy = document.createElement('button');
      copy.className = 'button chat-tool chat-copy';
      copy.type = 'button';
      copy.innerHTML = icon('copy') + ' Копировать';
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(displayNames(answer));
          showStatus('Ответ скопирован.', 'success');
        } catch { showStatus('Не удалось скопировать ответ.', 'error'); }
      };
      reply.after(copy);
      showSources(reply, sources, contextNotice);
      showPupilTables(reply, pupilTables);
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
        input.readOnly = attachButton.disabled = cabinet.disabled = send.hidden = newChat.disabled = false;
        stop.hidden = true;
        if (moveFocus) input.focus({ preventScroll: true });
      }
      controller = null;
    }
  };
  return () => {
    disposed = true;
    controller?.abort();
  };
}
