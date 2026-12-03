import { all, get, run } from './db.js';
import { unclassifiedTopic } from './results-xlsx.js';

const source = 'https://sdamgia.online/documents/ege-2027/matematika/statgrad-30-09-2026-profilnyj-uroven-varianty.pdf';
const subject = 'Математика';
const title = 'Тренировочная работа по математике (профильный уровень) 11 класс';
const date = '2026-09-30';

// СтатГрад МА2610109–МА2610112. Привязка проверена по всем четырём вариантам.
const profile = [
  'Средняя линия трапеции',
  'Скалярное произведение векторов',
  'Площадь поверхности шара',
  'Вероятность',
  'Условная вероятность',
  'Математическое ожидание',
  'Логарифмические уравнения',
  'Преобразование квадратных корней',
  'Возрастание функции по графику',
  'Вычисления по формуле',
  'Задачи на движение',
  'Пересечение графиков функций',
  'Финансовая математика',
  'Тригонометрические уравнения',
  'Сечение призмы',
  'Дробно-рациональные неравенства',
  'Оптимизация с помощью производной',
  'Касательные к окружности',
  'Число корней уравнения с параметром',
  'Целые числа и доказательство'
].map((name, index) => ({
  name,
  number: String(index + 1),
  maximum: index < 13 ? 1 : [2, 3, 2, 2, 3, 4, 4][index - 13]
}));

const practice = {
  'Средняя линия трапеции': ['Основания трапеции равны 6 и 12. Найдите длину большего отрезка, на который диагональ делит среднюю линию.', '6', 'Диагональ делит среднюю линию на половины оснований.'],
  'Скалярное произведение векторов': ['Найдите скалярное произведение векторов (3; 2) и (4; −1).', '10', 'Сложите 3 × 4 и 2 × (−1).'],
  'Площадь поверхности шара': ['Площадь сферы равна 64. Найдите площадь сечения шара плоскостью через центр.', '16', 'Площадь центрального сечения в четыре раза меньше площади сферы.'],
  'Условная вероятность': ['Из 8 учеников, изучающих испанский, 2 играют в шахматы. Какова вероятность выбрать шахматиста случайным выбором среди изучающих испанский? Запишите десятичную дробь.', '0.25', 'Знаменатель — 8, поскольку выбор производится среди изучающих испанский.'],
  'Математическое ожидание': ['Случайная величина принимает значение 10 с вероятностью 0,3 и значение 0 с вероятностью 0,7. Найдите математическое ожидание.', '3', 'Сложите 10 × 0,3 и 0 × 0,7.'],
  'Логарифмические уравнения': ['Решите уравнение log₂(x − 1) = 4.', '17', 'Перепишите равенство в виде x − 1 = 2⁴.'],
  'Преобразование квадратных корней': ['Вычислите √12 × √3 / √9.', '2', 'Объедините под одним корнем выражение 12 × 3 / 9.'],
  'Возрастание функции по графику': ['Функция возрастает на интервалах от −3 до 1 и от 4 до 6. Сколько целых значений x лежит строго внутри этих интервалов?', '4', 'Посчитайте −2, −1, 0 и 5.'],
  'Задачи на движение': ['Два туриста прошли по 24 км. Скорости были 4 и 6 км/ч. На сколько часов дольше шёл первый?', '2', 'Вычтите 24/6 из 24/4.'],
  'Пересечение графиков функций': ['Найдите большую абсциссу пересечения графиков y = x² и y = 2x + 3.', '3', 'Решите уравнение x² − 2x − 3 = 0.'],
  'Тригонометрические уравнения': ['Сколько корней уравнения cos x = 0 находится на отрезке [0; 2π]?', '2', 'Проверьте π/2 и 3π/2.'],
  'Сечение призмы': ['Объём прямой призмы равен 84, а её высота равна 7. Найдите площадь сечения, параллельного основанию.', '12', 'Сечение имеет ту же площадь, что и основание.'],
  'Дробно-рациональные неравенства': ['Сколько целых чисел удовлетворяют неравенству (x − 4)/(x − 1) ≤ 0?', '3', 'Нужны целые значения из (1; 4].'],
  'Оптимизация с помощью производной': ['При каком x ≥ 0 функция f(x) = 14x − x² достигает максимума?', '7', 'Найдите ноль производной 14 − 2x и проверьте смену её знака.'],
  'Касательные к окружности': ['Расстояние от центра окружности до внешней точки равно 10, радиус равен 6. Найдите длину отрезка касательной от внешней точки до точки касания.', '8', 'Радиус образует прямой угол с касательной.'],
  'Число корней уравнения с параметром': ['При каком a уравнение (x − 2)(x − a) = 0 имеет ровно один различный корень?', '2', 'Корни 2 и a должны совпасть.'],
  'Целые числа и доказательство': ['Какую наименьшую нечётную сумму можно набрать, используя монеты по 2 и 5 рублей?', '5', 'Любая сумма только из монет по 2 чётна, поэтому нужна хотя бы одна монета по 5.']
};

export function assignSourceTopics(work, tasks) {
  if (work.subject !== subject || work.title !== title || work.date !== date ||
      tasks.length !== profile.length ||
      !profile.every(({ number, maximum }) => tasks.some((task) => String(task.number) === number && task.maximum === maximum))) return;
  for (const { number, name } of profile) {
    run(`INSERT INTO topics(subject,name,theory,example) VALUES(?,?,'','')
      ON CONFLICT(subject,name) DO NOTHING`, subject, name);
    const topic = get('SELECT id FROM topics WHERE subject=? AND name=?', subject, name);
    if (practice[name]) {
      run(`INSERT INTO exercises(topic_id,prompt,answer,hint) VALUES(?,?,?,?)
        ON CONFLICT(topic_id,prompt) DO NOTHING`, topic.id, ...practice[name]);
    }
    run(`INSERT INTO work_task_topics(work_id,number,topic_id,source_url) VALUES(?,?,?,?)
      ON CONFLICT(work_id,number) DO NOTHING`, work.id, number, topic.id, source);
  }
  run(`UPDATE marks SET topic_id=(SELECT t.topic_id FROM work_task_topics t WHERE t.work_id=marks.work_id AND t.number=marks.number)
    WHERE work_id=? AND topic_id IN (SELECT id FROM topics WHERE name=?)
      AND EXISTS (SELECT 1 FROM work_task_topics t WHERE t.work_id=marks.work_id AND t.number=marks.number)`,
    work.id, unclassifiedTopic);
}

export function assignExistingSourceTopics() {
  const works = all('SELECT id,code,title,date,subject FROM works WHERE subject=? AND title=? AND date=?', subject, title, date);
  for (const work of works) {
    const saved = all('SELECT DISTINCT number,maximum FROM marks WHERE work_id=?', work.id);
    const pending = all('SELECT DISTINCT marks FROM pending.results WHERE work_code=?', work.code)
      .map(({ marks }) => JSON.parse(marks).map(({ number, maximum }) => ({ number, maximum })));
    const tasks = [...new Map([...saved, ...pending.flat()].map((task) => [JSON.stringify(task), task])).values()];
    assignSourceTopics(work, tasks);
  }
}
