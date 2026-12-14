import { esc, icon } from './ui.js';

const date = new Intl.DateTimeFormat('ru', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
});

export function chatArchive({ accountId, api, modal, dialog, dialogBody }, { select, current, reset }) {
  const key = 'vector.chat.' + accountId;
  const path = (id = '') => '/api/chat/history' + (id ? '/' + encodeURIComponent(id) : '') + '?account=' + accountId;
  let disposed = false;

  function remember(id) {
    try {
      if (id) sessionStorage.setItem(key, id);
      else sessionStorage.removeItem(key);
    } catch { /* The server history still works with browser storage disabled. */ }
  }

  async function show() {
    modal('История чатов', `<div class="chat-archive">
      <input class="archive-filter" type="search" aria-label="Поиск по названию" placeholder="Поиск по названию" autofocus>
      <p role="status">Загружаем чаты…</p>
      <div class="archive-list"></div>
    </div>`);
    const panel = dialogBody.querySelector('.chat-archive');
    const filter = panel.querySelector('input');
    const list = panel.querySelector('.archive-list');
    const status = panel.querySelector('[role=status]');
    const active = () => !disposed && dialog.open && panel.isConnected;
    let threads;
    try {
      ({ threads } = await api(path()));
    } catch (error) {
      status.textContent = error.message;
      return;
    }
    if (!active()) return;

    function display() {
      const match = filter.value.trim().toLowerCase();
      const items = threads.filter(item => item.title.toLowerCase().includes(match));
      filter.hidden = !threads.length;
      status.textContent = !threads.length ? 'Здесь появятся чаты после первого ответа.' :
        !items.length ? 'Чаты с таким названием не найдены.' : '';
      list.replaceChildren();
      for (const { id, title, updatedAt } of items) {
        const row = document.createElement('div');
        row.className = 'archive-row';
        row.innerHTML = `<button type="button" class="archive-open" ${id === current() ? 'aria-current="true"' : ''}>
          ${icon('message-circle')}<span><strong>${esc(title)}</strong>
          <small>${date.format(updatedAt)}${id === current() ? ' · Открыт' : ''}</small></span></button>
          <button type="button" class="archive-delete" aria-label="Удалить чат «${esc(title)}»">Удалить</button>`;
        row.querySelector('.archive-open').onclick = () => {
          dialog.close();
          if (current() !== id) select(id);
        };
        row.querySelector('.archive-delete').onclick = () => {
          modal('Удалить чат?', `<div class="chat-archive"><p>Переписку «${esc(title)}» нельзя будет восстановить.</p>
            <p role="status"></p><div class="form-actions dialog-actions">
              <button type="button" class="button secondary" data-back>Отмена</button>
              <button type="button" class="button primary" data-remove>Удалить</button>
            </div></div>`);
          const back = dialogBody.querySelector('[data-back]');
          const remove = dialogBody.querySelector('[data-remove]');
          const notice = dialogBody.querySelector('[role=status]');
          back.focus();
          function returnToList() {
            modal('История чатов', '');
            dialogBody.replaceChildren(panel);
            filter.focus();
          }
          back.onclick = returnToList;
          remove.onclick = async () => {
            remove.disabled = back.disabled = true;
            try {
              await api(path(id), {}, 'DELETE');
              if (disposed) return;
              if (id === current()) reset();
              threads = threads.filter(item => item.id !== id);
              if (dialog.open && remove.isConnected) {
                display();
                returnToList();
              }
            } catch (error) {
              notice.textContent = error.message;
              remove.disabled = back.disabled = false;
            }
          };
        };
        list.append(row);
      }
    }
    filter.oninput = display;
    display();
  }
  return {
    show, remember,
    previous() { try { return sessionStorage.getItem(key); } catch { return null; } },
    read: (id, before) => api(path(id) + (before ? '&before=' + before : '')),
    dispose() {
      disposed = true;
      if (dialogBody.querySelector('.chat-archive')) {
        dialog.close();
        dialogBody.replaceChildren();
      }
    }
  };
}
