import { numbers } from './numbers.js';
import { applications, equations } from './equations.js';
import { analysis, functions } from './functions.js';
import { probability, sets } from './probability.js';
import { geometry } from './geometry.js';
import { algebraDetails } from './deep-dive/algebra.js';
import { analysisDetails } from './deep-dive/analysis.js';
import { geometryDetails } from './deep-dive/geometry.js';
import { probabilityDetails } from './deep-dive/probability.js';

export const profileCourseSubject = 'Математика';
export const profileCourseSource = 'https://fipi.ru/ege/demoversii-specifikacii-kodifikatory';
export const profileCourseSections = [
  'Числа и вычисления',
  'Уравнения и неравенства',
  'Функции и графики',
  'Начала математического анализа',
  'Множества и логика',
  'Вероятность и статистика',
  'Геометрия'
];

export const profileCourse = [...numbers, ...equations, ...applications, ...functions, ...analysis, ...sets, ...probability, ...geometry]
  .map(([code, name, rule, example, steps, practice]) => ({ code, name, rule, example, steps, practice }))
  .sort((a, b) => a.code.localeCompare(b.code, 'ru', { numeric: true }));

const byName = new Map(profileCourse.map((unit) => [unit.name, unit]));
const details = new Map(Object.entries({ ...algebraDetails, ...analysisDetails, ...geometryDetails, ...probabilityDetails }));
export const courseUnit = (name) => byName.get(name);
export const courseDetails = (name) => details.get(name);
export function publicCourseUnit(unit) {
  return { code: unit.code, rule: unit.rule, example: unit.example, steps: unit.steps };
}

// Broad labels used by the school catalogue and the FIPI preparation guides.
const relatedCodes = new Map(Object.entries({
  'Алгебраические преобразования': ['1.3', '1.4', '1.5', '1.6', '1.8'],
  'Текстовые задачи': ['2.1'],
  'Уравнения': ['2.1', '2.2', '2.3', '2.4', '2.9'],
  'Логарифмические уравнения': ['2.4'],
  'Преобразование квадратных корней': ['1.3'],
  'Задачи с параметром': ['2.10'],
  'Неравенства': ['2.5', '2.6', '2.7', '2.8', '2.9'],
  'Производная и её применение': ['4.1', '4.2'],
  'Функции и графики': ['3.1', '3.2', '3.3', '3.4', '3.5', '3.6'],
  'Возрастание функции по графику': ['3.2'],
  'Пересечение графиков функций': ['3.2'],
  'Числа, уравнения, неравенства и функции': ['1.2', '2.1', '2.5', '3.2'],
  'Арифметика': ['1.1', '1.2', '1.7'],
  'Доли, проценты и отношения': ['1.2', '3.8'],
  'Логика и комбинаторика': ['5.2', '6.3'],
  'Сравнение величин': ['1.2', '1.7'],
  'Практико-ориентированные задачи': ['2.1', '3.8', '4.2'],
  'Алгебра и арифметика': ['1.1', '1.2', '1.8'],
  'Графики, диаграммы и таблицы': ['3.2', '6.1'],
  'Свойства чисел': ['1.1', '1.7'],
  'Наилучший выбор': ['2.1', '4.2'],
  'Планиметрия': ['7.1'],
  'Скалярное произведение векторов': ['7.5']
}));

export function relatedCourseUnits(name) {
  const codes = relatedCodes.get(name);
  if (codes) return profileCourse.filter(({ code }) => codes.includes(code));
  const unit = courseUnit(name);
  return unit ? [unit] : [];
}
