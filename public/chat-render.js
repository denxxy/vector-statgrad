import { esc } from './ui.js';

const [{ default: MarkdownIt }, { chatMath }] = await Promise.all([
  import('/vendor/markdown-it.mjs').catch(() => import('/vendor/markdown-it.mjs?retry=1')),
  import('./chat-math.js').catch(() => import('./chat-math.js?retry=1'))
]);
const markdown = new MarkdownIt({ html: false, breaks: false });
markdown.use(chatMath);
const defaultFence = markdown.renderer.rules.fence;
const numberFormat = new Intl.NumberFormat('ru', { maximumSignificantDigits: 6 });
const number = (value) => numberFormat.format(value);
const scalar = (value) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e12;
const text = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const inRange = (value, min, max) => Array.isArray(value) && value.length >= min && value.length <= max;

markdown.validateLink = (url) => /^https:\/\/[^\s]+$/i.test(url) || /^\/cabinet\/[a-z\d][^\s\\]*$/i.test(url);
markdown.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
  const token = tokens[index];
  if (token.attrGet('href')?.startsWith('https://')) {
    token.attrSet('target', '_blank');
    token.attrSet('rel', 'noopener noreferrer');
  }
  return renderer.renderToken(tokens, index, options);
};
markdown.renderer.rules.image = (tokens, index) => esc(tokens[index].content);
markdown.renderer.rules.table_open = () => '<div class="chat-answer-table" tabindex="0" role="region" aria-label="Таблица в ответе"><table>';
markdown.renderer.rules.table_close = () => '</table></div>';

function descriptionCards(type, items) {
  if (!inRange(items, 2, 6)) return '';
  const descriptions = items.map((item) => [text(item?.label, 90), text(item?.detail, 260)]);
  if (descriptions.some(([label, detail]) => !label || !detail)) return '';
  if (type === 'steps') {
    return `<ol class="chat-steps">${descriptions.map(([label, detail]) =>
      `<li><strong>${esc(label)}</strong><p>${esc(detail)}</p></li>`).join('')}</ol>`;
  }
  return `<dl class="chat-comparison">${descriptions.map(([label, detail]) =>
    `<div><dt>${esc(label)}</dt><dd>${esc(detail)}</dd></div>`).join('')}</dl>`;
}

function barChart(items, unit) {
  if (!inRange(items, 2, 10)) return '';
  const rows = items.map((item) => ({ label: text(item?.label, 90), value: item?.value }));
  if (rows.some(({ label, value }) => !label || !scalar(value))) return '';
  const percentages = unit === '%' && rows.every(({ value }) => value >= 0 && value <= 100);
  const min = Math.min(0, ...rows.map(({ value }) => value));
  const max = percentages ? 100 : Math.max(0, ...rows.map(({ value }) => value));
  const scale = (value) => 400 * (value - min) / (max - min || 1);
  const zero = scale(0);
  const suffix = unit === '%' ? '%' : unit ? ' ' + unit : '';
  return `<ul class="chat-bars">${rows.map(({ label, value }) =>
    `<li><div><span>${esc(label)}</span><strong>${esc(number(value) + suffix)}</strong></div>
    <svg viewBox="0 0 400 8" preserveAspectRatio="none" aria-hidden="true">
      <rect width="400" height="8" rx="3" class="chat-chart-track"/>
      <rect x="${Math.min(zero, scale(value))}" width="${Math.abs(scale(value) - zero)}" height="8" rx="3" class="chat-chart-bar"/>
      ${min < 0 && max > 0 ? `<line x1="${zero}" x2="${zero}" y1="0" y2="8" class="chat-chart-zero"/>` : ''}
    </svg></li>`).join('')}</ul>`;
}

function lineChart(data, title) {
  if (!inRange(data.points, 2, 32) || data.points.some((point) => !scalar(point?.x) || !scalar(point?.y))) return '';
  const points = [...data.points].sort((a, b) => a.x - b.x);
  const xLabel = text(data.xLabel, 34) || 'x';
  const yLabel = text(data.yLabel, 34) || 'y';
  const xMin = points[0].x;
  const xMax = points.at(-1).x;
  const yMin = Math.min(...points.map(({ y }) => y));
  const yMax = Math.max(...points.map(({ y }) => y));
  const xStart = 66, xEnd = 414, yTop = 34, yBottom = 195;
  const scaleX = (value) => xMin === xMax ? (xStart + xEnd) / 2 : xStart + (xEnd - xStart) * (value - xMin) / (xMax - xMin);
  const scaleY = (value) => yMin === yMax ? (yTop + yBottom) / 2 : yBottom - (yBottom - yTop) * (value - yMin) / (yMax - yMin);
  const ticks = (min, max) => min === max ? [min] : Array.from({ length: 5 }, (_, i) => min + (max - min) * i / 4);
  const coordinates = points.map(({ x, y }) => scaleX(x).toFixed(2) + ',' + scaleY(y).toFixed(2)).join(' ');
  return `<svg class="chat-line" viewBox="0 0 440 250" role="img" aria-label="${esc(title + '. ' + yLabel + ' по ' + xLabel)}">
    <text x="66" y="18">${esc(yLabel)}</text>
    ${ticks(yMin, yMax).map((value) => {
      const y = scaleY(value);
      return `<line class="chat-chart-grid" x1="${xStart}" x2="${xEnd}" y1="${y}" y2="${y}"/>
        <text x="60" y="${y + 4}" text-anchor="end">${esc(number(value))}</text>`;
    }).join('')}
    ${ticks(xMin, xMax).map((value) => `<text x="${scaleX(value)}" y="217" text-anchor="middle">${esc(number(value))}</text>`).join('')}
    ${xMin < 0 && xMax > 0 ? `<line class="chat-chart-zero" x1="${scaleX(0)}" x2="${scaleX(0)}" y1="${yTop}" y2="${yBottom}"/>` : ''}
    ${yMin < 0 && yMax > 0 ? `<line class="chat-chart-zero" x1="${xStart}" x2="${xEnd}" y1="${scaleY(0)}" y2="${scaleY(0)}"/>` : ''}
    <polyline class="chat-chart-line" points="${coordinates}"/>
    ${points.length <= 12 ? points.map(({ x,y }) => `<circle class="chat-chart-dot" cx="${scaleX(x)}" cy="${scaleY(y)}" r="3"/>`).join('') : ''}
    <text x="414" y="240" text-anchor="end">${esc(xLabel)}</text>
  </svg><details class="chat-chart-values"><summary>Значения графика</summary>
    <table><thead><tr><th scope="col">${esc(xLabel)}</th><th scope="col">${esc(yLabel)}</th></tr></thead>
      <tbody>${points.map(({ x,y }) => `<tr><td>${esc(number(x))}</td><td>${esc(number(y))}</td></tr>`).join('')}</tbody></table>
  </details>`;
}

function visual(code) {
  let data;
  try { data = JSON.parse(code); } catch { return ''; }
  const title = text(data?.title, 120);
  if (!title) return '';
  let body;
  switch (data.type) {
    case 'steps': case 'comparison': body = descriptionCards(data.type, data.items); break;
    case 'bar': body = barChart(data.items, text(data.unit, 14)); break;
    case 'line': body = lineChart(data, title); break;
    default: return '';
  }
  return body ? `<figure class="chat-visual"><figcaption>${esc(title)}</figcaption>${body}</figure>` : '';
}

markdown.renderer.rules.fence = (tokens, index, options, env, renderer) => {
  const token = tokens[index];
  if (token.info.trim() !== 'vector-visual') return defaultFence(tokens, index, options, env, renderer);
  if (env.streaming) return '';
  return visual(token.content) || '<p class="chat-visual-error">Графику не удалось отобразить.</p>';
};

export function renderChatAnswer(value, streaming = false) {
  return markdown.render(value, { streaming });
}
