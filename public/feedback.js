import { esc } from './ui.js';
import { sections } from './feedback-sections.js';

export function reportForm(page) {
  const options = Object.entries(sections).map(([name, pages]) =>
    `<option ${pages.includes(page) ? 'selected' : ''}>${esc(name)}</option>`).join('');
  return `<form class="stack-form bug-report" data-form="report-bug">
    <label class="field">Раздел сайта<select name="section">${options}</select></label>
    <label class="field">Что пошло не так?
      <textarea name="body" required maxlength="3000" rows="6" placeholder="Что вы сделали, чего ожидали и что произошло?"></textarea>
      <small>Администратор увидит ваше имя. Не указывайте пароли и личные данные учеников.</small>
    </label>
    <p class="form-feedback" aria-live="polite"></p>
    <div class="form-actions dialog-actions">
      <button type="button" class="button secondary" data-action="close-dialog">Отмена</button>
      <button type="submit" class="button primary">Отправить</button>
    </div></form>`;
}

export function openReports({ modal, dialogBody, api }) {
  modal('Обращения', `<div class="stack-form reports">
    <label class="field">Статус<select><option value="0">Открытые</option><option value="1">Исправленные</option></select></label>
    <p role="status"></p><div class="report-list"></div>
    <button class="button secondary" hidden>Показать ещё</button></div>`);
  const root = dialogBody.querySelector('.reports');
  const filter = root.querySelector('select');
  const list = root.querySelector('.report-list');
  const status = root.querySelector('[role=status]');
  const more = root.querySelector('button');
  let cursor;

  async function load(append = false) {
    filter.disabled = more.disabled = true;
    status.textContent = 'Загрузка…';
    if (!append) {
      list.replaceChildren();
      cursor = undefined;
    }
    const resolved = filter.value === '1';
    try {
      const result = await api('/api/admin/feedback?resolved=' + filter.value + (cursor ? '&before=' + cursor : ''));
      for (const item of result.items) {
        const card = document.createElement('article');
        card.innerHTML = `<strong>№${item.id} · ${esc(item.section)}</strong>
          <small>${esc(item.name)} · ${new Date(item.created_at).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}</small>
          <p>${esc(item.body)}</p><button class="text-link">${resolved ? 'Открыть снова' : 'Отметить как исправленное'}</button>`;
        const button = card.querySelector('button');
        button.onclick = async () => {
          button.disabled = true;
          try {
            await api('/api/admin/feedback/' + item.id, { resolved: !resolved }, 'PATCH');
            if (!card.isConnected) return;
            card.remove();
            if (!list.childElementCount) await load();
          } catch (error) {
            button.disabled = false;
            status.textContent = error.message;
          }
        };
        list.append(card);
        cursor = item.id;
      }
      more.hidden = !result.more;
      more.textContent = 'Показать ещё';
      status.textContent = list.childElementCount ? '' : 'Обращений с таким статусом пока нет.';
    } catch (error) {
      status.textContent = error.message;
      more.hidden = false;
      more.textContent = 'Повторить';
    } finally {
      filter.disabled = more.disabled = false;
    }
  }
  filter.onchange = () => load();
  more.onclick = () => load(true);
  load();
}
