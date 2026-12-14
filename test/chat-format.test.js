import assert from 'node:assert/strict';
import { test } from 'node:test';
import MarkdownIt from 'markdown-it';
import { chatMath } from '../public/chat-math.js';
import { polishRussian } from '../src/chat-language.js';

const md = new MarkdownIt({ html: false }).use(chatMath);
const signal = new AbortController().signal;

test('renders inline and display math in the boat problem, including legacy delimiters', () => {
  const html = md.render(String.raw`Умножаем обе части на $(20 - x)(20 + x)$:

$$D = 900 + 1600 = 2500, \quad \sqrt{D} = 50$$

$$x = \frac{-30 + 50}{2} = 10$$

Второй корень $x = -40$ — не подходит.`);
  assert.equal(html.match(/<math\b/g).length, 4);
  assert.match(html, /<msqrt>/);
  assert.match(html, /<mfrac>/);
  assert.doesNotMatch(html, /chat-math-source|\$/);
  for (const formula of ['$\nx^2\n$', '$$\nx^2\n$$', '\\[x^2\\]', '\\(x^2\\)']) {
    assert.match(md.render(formula), /<msup>/);
  }
});

test('a long solution still typesets the final answer and its fraction', () => {
  const steps = Array.from({ length: 120 }, (_, i) => `Шаг $t_{${i}} = 3$.`).join('\n\n');
  const source = steps + '\n\n> **Ответ:** $a = 2$ или $a > \\dfrac{10}{3}$.';
  for (const streaming of [true, false]) {
    const html = md.render(source, { streaming });
    const answer = html.split('<blockquote>')[1];
    assert.equal(answer.match(/<math\b/g)?.length, 2);
    assert.match(answer, /<mfrac>/);
    assert.doesNotMatch(html, /chat-math-source|\$/);
  }
});

test('math respects code, incomplete streams, currency and escaped text', () => {
  for (const source of ['`$x$`', '```js\n$x$\n```', 'Цена $20 и $30', '$$x^2', '$\nx\n$20']) {
    assert.doesNotMatch(md.render(source, { streaming: true }), /<math\b/);
  }
  assert.doesNotMatch(md.render('$$\\invalid{<b>текст<\/b>}$$'), /<b>/);
});

test('repairs mixed alphabets without editing code, formulas, links, or pupil aliases', async () => {
  const answer = 'Поcле этого прoверим $x$ и `prоgram`. Python, sin(x), file.py, https://example.com и [[P-abcdef123456]].\n' +
    '$$\\text{current value} = 42$$\n```vector-visual\n{"title":"steps"}\n```';
  let calls = 0;
  const text = await polishRussian(answer, () => { calls++; }, signal);
  assert.equal(calls, 0);
  assert.equal(text, answer.replace('Поcле этого прoверим', 'После этого проверим'));
});

test('only accepts local Cyrillic substitutions and keeps the answer on editor failure', async () => {
  const answer = 'Они stayed на месте. Отметь unsure-моменты. Итог $x=10$.';
  let input;
  const editor = (edits) => (messages) => {
    input = JSON.parse(messages[1].content);
    return Response.json({ choices: [{ message: { content: JSON.stringify(edits) } }] });
  };
  assert.equal(await polishRussian(answer, editor(['остались', 'непонятные моменты']), signal),
    'Они остались на месте. Отметь непонятные моменты. Итог $x=10$.');
  assert.deepEqual(input.map(x => x.word), ['stayed', 'unsure-моменты']);
  assert.equal(await polishRussian(answer, editor(['изменить 10', '<b>']), signal), answer);
  assert.equal(await polishRussian(answer, editor(['часть']), signal), answer);
  assert.equal(await polishRussian(answer, () => { throw Error(); }, signal), answer);
});
