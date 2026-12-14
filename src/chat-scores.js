import { workbookSubject } from './subjects.js';

const secondary = /вторичн|тестов\p{L}*\s+балл|балл\p{L}*\s+(?:по\s+шкале\s+)?егэ|стобалльн|100[- ]?балльн/iu;
const primary = /первичн|сыры[ех]\s+балл/iu;

export function scoreSubjects(text, names) {
  const lower = text.toLowerCase();
  const found = names.filter(subject => {
    const title = subject.toLowerCase();
    if (title === 'русский язык') return /русск/iu.test(text);
    if (title === 'английский язык') return /английск/iu.test(text);
    return lower.includes(title) || (title.length > 6 && lower.includes(title.slice(0, -2)));
  });
  if (found.length) return found;
  if (/русск/iu.test(text)) return ['Русский язык'];
  if (/английск/iu.test(text)) return ['Английский язык'];
  try { return [workbookSubject(text)]; } catch { return []; }
}

export function scoreQuestion(text) {
  if (/задани|критери|переведи|пересчитай|как\s+(?:перев|счит|рассчит)|что\s+такое|чем\s+отлич|шкала\s+перевода/iu.test(text)) return false;
  return ((secondary.test(text) || primary.test(text)) &&
    /балл|егэ|результат|статград|оценк|^(?:а )?(?:вторичн|первичн)\p{L}*[?.! ]*$/iu.test(text)) ||
    /сколько\s+(?:у\s+меня\s+)?балл|мои\s+балл|процент\p{L}*\s+выполнени/iu.test(text);
}

export function scoreThreshold(text) {
  const match = /(?<!\p{L})(не\s+более|не\s+выше|не\s+менее|не\s+ниже|ниже|меньше|менее|выше|больше|более|от|до)\s+(\d{1,3}(?:[.,]\d+)?)\s*(%|процент\p{L}*|(?:вторичн|первичн|тестов)\p{L}*(?:\s+балл\p{L}*)?|балл\p{L}*)/iu.exec(text);
  if (!match) return null;
  const [, op, raw, unit] = match;
  const kind = /%|процент/iu.test(unit) ? 'percent' : primary.test(unit) || (primary.test(text) && !secondary.test(text)) ? 'primary' : 'secondary';
  return { kind, value: Number(raw.replace(',', '.')), inclusive: /^(не\s|от|до)/iu.test(op),
    lower: /^(не\s+более|не\s+выше|ниже|меньше|менее|до)/iu.test(op) };
}

export function metric(row, kind) {
  if (kind === 'secondary') return row.ege?.outOf === 100 ? row.ege.value : null;
  return kind === 'primary' ? row.earned : row.score;
}

// Keep internal analytics and saved tables unchanged. Give the model unit-specific names.
const labels = new Map(Object.entries({
  score:'completionPercent', earned:'primaryPoints', average:'averagePercent', median:'medianPercent',
  averageByWork:'averagePercentByWork', classAverage:'classAveragePercent', classMedian:'classMedianPercent',
  classTaskScore:'classTaskPercent', difference:'differencePercentagePoints', change:'changePercentagePoints',
  minimum:'minimumPercent', distribution:'percentDistribution'
}));
export function scoreFacts(value) {
  if (Array.isArray(value)) return value.map(scoreFacts);
  if (!value || typeof value !== 'object') return value;
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === 'ege' || key === 'egeAverage') {
      const field = key === 'ege' ? 'secondaryPoints' : 'averageSecondaryPoints';
      result[field] = item?.outOf === 100 ? item.value : null;
      if (item?.outOf === 5) result[key === 'ege' ? 'gradeOutOf5' : 'averageGradeOutOf5'] = item.value;
      if (item) { result.scaleYear = item.year; result.estimated = item.estimate; }
    } else {
      const label = key === 'maximum' ? ('earned' in value ? 'primaryMaximum' : 'maximumPercent') : labels.get(key) || key;
      result[label] = scoreFacts(item);
    }
  }
  return result;
}
