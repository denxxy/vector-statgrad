// Рособрнадзор, решения комиссии 2026 года, таблицы 5 и 6.
const sourceUrl = 'https://mathb.ege.sdamgia.ru/get_file?id=268747#page=1';
const profile = [0, 6, 11, 17, 22, 27, 34, 40, 46, 52, 58, 64, 70, 72, 74, 76, 78,
  80, 82, 84, 86, 88, 90, 92, 94, 95, 96, 97, 98, 99, 100, 100, 100];
const russian = [0, 3, 5, 8, 10, 12, 15, 17, 20, 22, 24, 27, 29, 32, 34, 36, 37, 39,
  40, 42, 43, 45, 46, 48, 49, 51, 52, 54, 55, 57, 58, 60, 61, 63, 64, 66, 67, 69, 70,
  72, 73, 75, 78, 81, 83, 86, 89, 91, 94, 97, 100];
const computing = [0, 7, 14, 20, 27, 34, 40, 43, 46, 48, 51, 54, 56, 59, 62,
  64, 67, 70, 72, 75, 78, 80, 83, 85, 88, 90, 93, 95, 98, 100];
const base = [2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5];

export function egeScore(work, earned, maximum) {
  if (!Number.isInteger(earned) || earned < 0 || earned > maximum) return null;
  const math = work.subject === 'Математика';
  const isBasic = math && /базов[а-яё]*/iu.test(work.title);
  const estimate = math && !isBasic && maximum === 33 && /профил[а-яё]*/iu.test(work.title);
  const table = math ? (isBasic ? base : profile)
    : work.subject === 'Русский язык' ? russian : work.subject === 'Информатика' ? computing : null;
  if (!table || (!estimate && maximum !== table.length - 1)) return null;

  let value = table[earned];
  if (estimate) {
    // Scale the fraction to the 2026 maximum, interpolating between adjacent primary scores.
    const position = earned * (table.length - 1) / maximum;
    const low = Math.floor(position);
    value = Math.round(table[low] + (position - low) * (table[Math.ceil(position)] - table[low]));
  }
  return { value, outOf: isBasic ? 5 : 100, estimate, year: 2026, sourceUrl };
}
