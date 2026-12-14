// A failed module URL can stay cached for the lifetime of the tab.
const { default: katex } = await import('./vendor/katex-0.19.1.mjs')
  .catch(() => import('./vendor/katex-0.19.1.mjs?retry=1'));

const MAX_SOURCE = 2400;
// Bound generated markup, so short expressions don't exhaust a formula count.
const MAX_MATHML_CHARS = 1_000_000;
const MAX_CACHE_CHARS = 500_000;
const escaped = (value, at) => {
  let n = 0;
  while (at > n && value[at - n - 1] === '\\') n++;
  return n % 2 !== 0;
};
const pairs = [['$$', '$$', true], ['\\[', '\\]', true], ['\\(', '\\)', false], ['$', '$', false]];
const renderedChars = Symbol('mathChars');

function matchEnd(value, close, from, limit, singleDollar = false) {
  let i = from;
  while ((i = value.indexOf(close, i)) >= 0 && i < limit) {
    if (!escaped(value, i) && (!singleDollar ||
      (value[i - 1] !== '$' && value[i + 1] !== '$' && !/[0-9]/.test(value[i + 1] ?? '') &&
       !/\s/.test(value[i - 1] ?? '')))) return i;
    i += close.length;
  }
  return -1;
}

export function chatMath(md) {
  md.inline.ruler.before('escape', 'chat_math_inline', (s, silent) => {
    const from = s.pos;
    const pair = pairs.find(([open]) => s.src.startsWith(open, from));
    if (!pair || escaped(s.src, from)) return false;
    const [open, close, display] = pair;
    const at = from + open.length;
    const single = open === '$';
    if (single && (/\s/.test(s.src[at] ?? ' ') || s.src[from - 1] === '$')) return false;
    const nl = s.src.indexOf('\n', at);
    const limit = Math.min(s.posMax, at + MAX_SOURCE, nl < 0 ? s.posMax : nl);
    const end = matchEnd(s.src, close, at, limit, single);
    if (end < 0 || !s.src.slice(at, end).trim()) return false;
    if (!silent) {
      const t = s.push('chat_math', 'math', 0);
      t.content = s.src.slice(at, end).trim();
      t.markup = open;
      t.meta = { display, raw: s.src.slice(from, end + close.length) };
    }
    s.pos = end + close.length;
    return true;
  });

  md.block.ruler.before('fence', 'chat_math_block', (s, start, endLine, silent) => {
    if (s.sCount[start] - s.blkIndent >= 4) return false;
    const line = n => s.src.slice(s.bMarks[n] + s.tShift[n], s.eMarks[n]);
    const first = line(start);
    // Older instructions also produced a single dollar on its own line.
    const single = first.trim() === '$';
    const pair = single ? ['$', '$'] : pairs.slice(0, 2).find(([open]) => first.startsWith(open));
    if (!pair) return false;
    const [open, close] = pair;
    let acc = first.slice(open.length), end = -1, last = start, raw = first;
    while (last < endLine && acc.length <= MAX_SOURCE) {
      end = matchEnd(acc, close, 0, acc.length);
      if (end >= 0) {
        if (single && line(last).trim() !== '$') return false;
        break;
      }
      if (last + 1 >= endLine || last - start >= 34) break;
      const next = line(++last);
      raw += '\n' + next;
      acc += '\n' + next;
    }
    if (end < 0 || acc.slice(end + close.length).trim() || !acc.slice(0, end).trim()) return false;
    if (silent) return true;
    const t = s.push('chat_math', 'math', 0);
    t.block = true;
    t.map = [start, last + 1];
    t.content = acc.slice(0, end).trim();
    t.markup = open;
    t.meta = { display: true, raw };
    s.line = last + 1;
    return true;
  }, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });

  const cache = new Map();
  let cachedChars = 0;
  md.renderer.rules.chat_math = (tokens, index, _options, env) => {
    const t = tokens[index];
    const { display, raw } = t.meta;
    const esc = md.utils.escapeHtml;
    const fallback = () => '<span class="chat-math-source">' + esc(raw) + '</span>';
    const remaining = MAX_MATHML_CHARS - (env[renderedChars] || 0);
    if (remaining <= 0) return fallback();
    const k = (display ? 'd' : 'i') + t.content;
    let html = cache.get(k);
    if (!html) {
      try {
        html = katex.renderToString(t.content, { displayMode: display, output: 'mathml',
          throwOnError: true, trust: false, strict: 'ignore', maxExpand: 128, maxSize: 12 });
      } catch {
        return fallback();
      }
      if (html.length <= MAX_CACHE_CHARS) {
        while (cachedChars + html.length > MAX_CACHE_CHARS) {
          const oldest = cache.keys().next().value;
          cachedChars -= cache.get(oldest).length;
          cache.delete(oldest);
        }
        cache.set(k, html);
        cachedChars += html.length;
      }
    }
    if (html.length > remaining) return fallback();
    env[renderedChars] = (env[renderedChars] || 0) + html.length;
    return display ? '<span class="chat-math-display">' + html + '</span>' : html;
  };
}
