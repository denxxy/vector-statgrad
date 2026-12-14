import { topicLesson } from './lessons.js';

export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
export const icon = (name) => `<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="/interface-icons.svg#${name}"></use></svg>`;
export const labels = { student: 'Ученик', teacher: 'Учитель', admin: 'Администратор' };
export const pct = (n) => n === null || n === undefined ? '—' : `${n}%`;
const primaryFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 8 });
const averageFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
export const primaryResult = (earned, maximum, average = false) => {
  if (earned === null || earned === undefined) return '—';
  const formatted = (average ? averageFormat : primaryFormat).format(earned);
  return maximum == null ? formatted : `${formatted} / ${primaryFormat.format(maximum)}`;
};
export const egeResult = (ege) => ege ? `${ege.estimate ? '≈ ' : ''}${averageFormat.format(ege.value)} / ${ege.outOf}` : '—';
export const egeScaleText = (ege) => ege.estimate ? `Ориентир по шкале ${ege.year} года` : `Шкала ЕГЭ ${ege.year} года`;
export const egeScaleLink = (ege) => `<a class="text-link" href="${esc(ege.sourceUrl)}" target="_blank" rel="noopener noreferrer">${egeScaleText(ege)} ${icon('external-link')}</a>`;
export const date = (value, style = 'short') => new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'UTC', ...(style === 'long' ? { day: 'numeric', month: 'long', year: 'numeric' }
    : style === 'month' ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'short' })
}).format(new Date(value + 'T12:00:00Z')).replace(/ г\.$/, '').replace(/\.$/, '');
export const mean = (values) => values.length ? Math.round(values.reduce((sum, n) => sum + n, 0) / values.length) : null;
export const word = (n, variants) => variants[n % 100 >= 11 && n % 100 <= 14 ? 2 : n % 10 === 1 ? 0 : n % 10 >= 2 && n % 10 <= 4 ? 1 : 2];
export const empty = (message) => `<div class="blank"><p>${esc(message)}</p></div>`;
export const filters = (name, title, values, active = '') => `<label class="select"><span class="sr-only">${esc(title)}</span>
  <select name="${name}" data-filter><option value="">${esc(title)}</option>
  ${values.map((value) => `<option value="${esc(value)}" ${value === active ? 'selected' : ''}>${esc(value)}</option>`).join('')}</select>
  ${icon('chevron-down')}</label>`;
export const uniq = (items) => [...new Set(items)].sort((a, b) => a.localeCompare(b, 'ru'));
export const tag = (text, tone = 'neutral') => `<span class="tag ${tone}">${esc(text)}</span>`;
export const logo = () => '<span class="brand"><img src="/mark.svg" width="38" height="38" alt=""><strong>Вектор</strong></span>';
export const heading = (title, text, action = '') => `<div class="page-heading">
  <div><h1>${esc(title)}</h1>${text ? `<p>${esc(text)}</p>` : ''}</div>${action}</div>`;
export const panel = (title, description, body, action = '', extra = '') => `<section class="panel ${extra}">
  <div class="panel-head"><div><h2>${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : ''}</div>${action}</div>${body}</section>`;
export function table(label, columns, rows, blank = 'Данных пока нет.', { stackOnMobile = false, sortValues } = {}) {
  if (!rows.length) return empty(blank);
  const renderHeading = (name, index) => {
    if (!sortValues) return `<th scope="col" role="columnheader">${esc(name)}</th>`;
    return `<th scope="col" role="columnheader"${index === 0 ? ' aria-sort="ascending"' : ''}>
      <button type="button" class="table-sort" data-sort-column="${index}">${esc(name)}
        <span class="sort-indicator" aria-hidden="true"></span>
      </button></th>`;
  };
  const renderCell = (cell, index) => {
    if (index === 0) return `<th role="rowheader" scope="row">${cell}</th>`;
    if (!stackOnMobile) return `<td role="cell">${cell}</td>`;
    const name = columns[index];
    return `<td role="cell"${name ? '' : ' class="table-action"'}>
      ${name ? `<span class="mobile-cell-label" aria-hidden="true">${esc(name)}</span>` : ''}
      <div class="cell-value">${cell}</div></td>`;
  };
  return `<div class="table-wrap ${stackOnMobile ? 'table-stack' : ''}" tabindex="0" role="region" aria-label="${esc(label)}">
    <table role="table" aria-label="${esc(label)}"><thead role="rowgroup"><tr role="row">
    ${columns.map(renderHeading).join('')}</tr></thead><tbody role="rowgroup">
    ${rows.map((row, index) => {
      const sortData = sortValues ? ` data-sort-values="${esc(JSON.stringify(sortValues[index]))}" data-sort-order="${index}"` : '';
      return `<tr role="row"${sortData}>${row.map(renderCell).join('')}</tr>`;
    }).join('')}
    </tbody></table></div>`;
}

const tableCollator = new Intl.Collator('ru', { numeric: true });

export function sortTable(button) {
  const column = Number(button.dataset.sortColumn);
  const table = button.closest('table');
  const header = button.closest('th');
  const body = table.tBodies[0];
  const ascending = header.getAttribute('aria-sort') !== 'ascending';
  const rows = Array.from(body.rows, (row) => ({
    row, value: JSON.parse(row.dataset.sortValues)[column], order: Number(row.dataset.sortOrder)
  }));
  rows.sort((a, b) => {
    if (a.value == null && b.value == null) return a.order - b.order;
    if (a.value == null) return 1;
    if (b.value == null) return -1;
    const compared = typeof a.value === 'number' && typeof b.value === 'number'
      ? a.value - b.value : tableCollator.compare(a.value, b.value);
    return (ascending ? compared : -compared) || a.order - b.order;
  });
  table.tHead.querySelector('[aria-sort]')?.removeAttribute('aria-sort');
  header.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
  body.append(...rows.map(({ row }) => row));
}
function sparkline(values) {
  const data = values.slice(-12).filter(Number.isFinite);
  if (data.length < 2) return '';
  const min = Math.min(...data), range = Math.max(...data) - min;
  const points = data.map((v,i) => [3+i*104/(data.length-1),range ? 33-(v-min)*29/range : 18]);
  return `<svg class="mini-line" aria-hidden="true" viewBox="0 0 110 37"><polyline points="${points.join(' ')}" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
export const stat = (title, value, note = "", symbol = "", trend = []) => `<div class="stat panel">
  ${sparkline(trend)}<p>${symbol ? icon(symbol) : ""}${esc(title)}</p><strong>${esc(value)}</strong>${note ? `<small>${esc(note)}</small>` : ''}</div>`;

export function chart(series, { bars = false, label = 'Динамика' } = {}) {
  if (!series.length) return empty('График появится после загрузки результатов.');
  const points = series.slice(-12);
  const compact = points.length <= 6 && label !== 'Динамика';
  const xStart = 58;
  const xEnd = compact ? 452 : 675;
  const yStart = 15;
  const yEnd = 151;
  const band = (xEnd - xStart) / points.length;
  const xs = points.map((_, i) => bars ? xStart + band * (i + 0.5)
    : points.length === 1 ? (xStart + xEnd) / 2 : xStart + 10 + i * (xEnd - xStart - 20) / (points.length - 1));
  const ys = points.map(({ value }) => yEnd - Math.min(100, Math.max(0, value)) * (yEnd - yStart) / 100);
  const path = xs.reduce((result, x, i) => {
    if (!i) return `M${x},${ys[i]}`;
    const midpoint = (x + xs[i - 1]) / 2;
    return result + ` C${midpoint},${ys[i - 1]} ${midpoint},${ys[i]} ${x},${ys[i]}`;
  }, '');
  const desc = points.map((item) => `${item.label} — ${pct(item.value)}${item.detail ? ', ' + item.detail : ''}`).join('; ');
  return `<div class="chart ${compact ? 'compact' : ''}">
  <svg viewBox="0 -22 ${xEnd+29} 217" role="img" aria-label="${esc(label + '. ' + desc)}">
  ${[100, 75, 50, 25, 0].map((p) => {
    const y = yEnd - p * (yEnd - yStart) / 100;
    return `<line x1="${xStart}" y1="${y}" x2="${xEnd}" y2="${y}" class="gridline"></line>
      <text x="0" y="${y + 4}" class="axis-mark">${p}%</text>`;
  }).join('')}
  ${bars ? points.map((p, i) => `<rect x="${xs[i] - Math.min(20, band * .3)}" y="${ys[i]}" width="${Math.min(40, band * .6)}" height="${Math.max(1, yEnd - ys[i])}" rx="5" class="chart-bar"><title>${esc(p.label + ' · ' + (p.detail || pct(p.value)))}</title></rect>`).join('')
    : `<path d="${path} L${xs.at(-1)},${yEnd} L${xs[0]},${yEnd} Z" class="trend-area"></path>
      <path d="${path}" class="trend"></path>
      ${points.map((p, i) => `<circle class="point ${i === points.length - 1 ? 'last' : ''}" cx="${xs[i]}" cy="${ys[i]}" r="4.3"><title>${esc(p.label + ' · ' + pct(p.value))}</title></circle><text class="value-mark" x="${xs[i]}" y="${ys[i]-13}" text-anchor="middle">${pct(p.value)}</text>`).join('')}`}
  ${points.map((p, i) => points.length > 7 && i !== points.length - 1 && (i % 2 || i === points.length - 2) ? '' :
    `<text class="axis-mark" x="${xs[i]}" y="175" text-anchor="middle">${esc(p.short || p.label)}</text>`).join('')}
  </svg></div>`;
}

export function aiReport({ metrics, gaps, unmapped }) {
  const values = metrics.map(({ label, value, max, percent }) =>
    `<div><dt>${esc(label)}</dt><dd>${esc(percent ? pct(value) : primaryResult(value, max, true))}</dd></div>`).join('');
  const items = gaps.map((gap) => {
    const lesson = topicLesson(gap.subject, gap.topic);
    const topicUrl = Number.isSafeInteger(gap.topicId) ? `/cabinet/topic/${gap.topicId}` : '';
    const task = gap.task ? `${gap.task.includes(',') ? 'Задания' : 'Задание'} № ${gap.task}` : '';
    const title = gap.topic;
    const result = gap.earned !== undefined
      ? [primaryResult(gap.earned, gap.maximum), gap.errors && `заданий с потерей баллов: ${gap.errors}`]
      : [pct(gap.score), `ноль баллов: ${gap.zero} из ${gap.total}`];
    const steps = gap.steps ?? lesson?.steps ??
      ['Выпиши правило по теме и разбери один пример.', 'Реши похожее задание и проверь каждый шаг.'];
    const key = JSON.stringify([gap.task ?? '', gap.subject, gap.topic, gap.earned, gap.maximum, gap.score, gap.zero, gap.total, gap.errors]);
    return `<li class="review-item">
      <label class="review-check"><input type="checkbox" data-review-item="${esc(key)}"><strong>${esc(title)}</strong></label>
      <p class="review-result">${[gap.topic && task, ...result].filter(Boolean).map(esc).join(' · ')}</p>
      <ol class="review-steps">${steps.map((step) => `<li>${esc(step)}</li>`).join('')}</ol>
      <div class="review-actions">
        ${topicUrl ? `<a class="button secondary" href="${topicUrl}">Теория${lesson?.video ? ' и видео' : ''}</a>` : ''}
        ${Number.isSafeInteger(gap.exerciseId)
          ? `<a class="button secondary" href="/cabinet/exercise/${gap.exerciseId}">Открыть задание</a>` : ''}
      </div>
    </li>`;
  }).join('');
  const missing = unmapped ? `<p class="review-result">Заданий с потерей баллов без указанной темы: ${unmapped}.</p>` : '';
  return `<dl class="ai-metrics">${values}</dl>` + (items
    ? `<h3>Чек-лист повторения</h3><ul class="review-list">${items}</ul>${missing}`
    : unmapped ? `<p>Для чек-листа нужны темы заданий.</p>${missing}`
      : '<p>Заданий с потерей баллов нет.</p>');
}
