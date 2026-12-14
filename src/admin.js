import { createHash, randomBytes } from 'node:crypto';
import { workbookSubject } from './subjects.js';
import { parse } from 'csv-parse/sync';
import { all, get, localHash, run, transaction } from './db.js';
import { meshBinding, publicUser } from './auth.js';
import { comparableName, resultMatches } from './names.js';
import { fipiMathLevels, fipiMathTemplate, fipiMathUrl, fipiTaskFromUrl, fipiTaskReference, fipiTaskUrl } from './fipi-math.js';
import { parseMaterialsFile } from './materials-file.js';
import { normalizeAnswer } from './answers.js';
import { assignSourceTopics } from './work-topics.js';
import { readResultsWorkbook, unclassifiedTopic, workbookClassPattern } from './results-xlsx.js';
import { getChatSettings, saveChatSettings } from './chat.js';

const loginPattern = /^[a-z0-9._-]{3,48}$/;
const text = (value, limit = 100) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const fail = (res, error, status = 400) => res.status(status).json({ error });
const codePattern = /^[\p{L}\p{N}_.-]{1,60}$/u;
const dateOkay = (date) => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
const validWork = (w) => codePattern.test(w.code) && w.title && w.subject && w.className &&
  dateOkay(w.date) && Number.isInteger(w.expected) && w.expected > 0 && w.expected <= 2000;
const sameWork = (a, b) => a.title === b.title && a.subject === b.subject && a.date === b.date &&
  a.className === b.className && a.expected === b.expected;
const workByCode = (code) => get('SELECT id,title,subject,date,class_name AS className,expected FROM works WHERE code=?', code);
const newWork = (w) => Number(run('INSERT INTO works(code,title,subject,date,class_name,expected) VALUES(?,?,?,?,?,?)',
  w.code, w.title, w.subject, w.date, w.className, w.expected).lastInsertRowid);
const audit = (user, what) => run('INSERT INTO audit(actor,operation) VALUES(?,?)', user.id, what);
const pendingCount = () => get('SELECT COUNT(*) AS n FROM pending.results').n;
const adminView = (row) => ({ ...publicUser(row), login: row.login, active: Boolean(row.active),
  oidcSub: row.oidc_sub });
const cleanWork = (body) => ({ code: text(body.code), title: text(body.title, 150), subject: text(body.subject),
  date: text(body.date), className: text(body.className, 24), expected: Number(body.expected) });

export function attachAdmin(app, requireUser) {
  app.use('/api/admin', requireUser, (req, res, next) => {
    if (req.user.role !== 'admin') return fail(res, 'Доступ к настройкам есть у администратора.', 403);
    next();
  });
  app.get('/api/admin/users', (_req, res) => res.json(all('SELECT * FROM users ORDER BY name').map(adminView)));
  app.get('/api/admin/audit', (_req, res) => res.json(all(`SELECT a.at,a.operation,u.name
    FROM audit a JOIN users u ON u.id=a.actor ORDER BY a.id DESC LIMIT 50`)));
  app.get('/api/admin/chat', (_req, res) => res.json(getChatSettings()));
  app.patch('/api/admin/chat', (req, res) => {
    const error = saveChatSettings(req.body, req.user.id);
    if (error) return fail(res, error);
    res.json(getChatSettings());
  });

  app.post('/api/admin/users', (req, res) => saveUser(req, res));
  app.patch('/api/admin/users/:id', (req, res) => {
    const id = Number(req.params.id);
    if (id === req.user.id) return fail(res, 'Свой пароль можно изменить в профиле.');
    const existing = get('SELECT * FROM users WHERE id=?', id);
    if (!existing) return fail(res, 'Учётная запись не найдена.', 404);
    return saveUser(req, res, existing);
  });

  app.post('/api/admin/works', (req, res) => {
    const w = cleanWork(req.body);
    if (!validWork(w)) return fail(res, 'Проверьте код, название, предмет, дату, класс и число участников.');
    const existing = workByCode(w.code);
    if (existing) return fail(res, 'Работа с таким кодом уже есть.', 409);
    const id = transaction(() => {
      const result = newWork(w);
      audit(req.user, 'Добавлена работа ' + w.code);
      return result;
    });
    res.status(201).json({ id });
  });

  app.get('/api/admin/results/pending', (_req, res) => res.json({ count: pendingCount() }));
  app.post('/api/admin/results', async (req, res) => {
    const preview = req.body.preview === true;
    if (Object.hasOwn(req.body, 'xlsx')) {
      try {
        const classOverride = text(req.body.classOverride, 25);
        if (classOverride && !workbookClassPattern.test(classOverride)) throw new Error('В поле класса укажите номер и буквы, например 11Б.');
        const workbook = await readResultsWorkbook(req.body.xlsx, classOverride);
        if (!req.accessCurrent()) return fail(res, 'Права доступа изменились. Обновите страницу.', 409);
        workbook.subject = text(req.body.subjectOverride) || workbook.subject ||
          workbookSubject(workbook.title, text(req.body.fileName, 255));
        const result = transaction(() => importWorkbook(req.user, workbook, preview), { preview });
        return res.json(result);
      } catch (error) {
        return fail(res, error.code ? 'Не удалось сохранить результаты XLSX.' : error.message);
      }
    }
    if (typeof req.body.csv !== 'string') return fail(res, 'Выберите файл Excel или CSV.');
    try {
      const input = req.body.csv;
      const csv = parse(input, { bom: true, columns: true, trim: true, skip_empty_lines: true,
        delimiter: input.split(/\r?\n/, 1)[0].includes(';') ? ';' : ',', max_record_size: 12000 });
      if (!csv.length || csv.length > 20000) throw new Error('В файле должно быть от 1 до 20 000 строк.');
      const count = transaction(() => importMarks(req.user, csv, preview), { preview });
      res.json({ rows: csv.length, works: count, preview });
    } catch (error) {
      res.status(400).json({ error: error.code ? 'CSV не удалось прочитать. Проверьте разделители и возьмите шаблон.' : error.message });
    }
  });

  app.get('/api/admin/materials/fipi-math', (_req, res) => res.json(fipiMathProgress()));
  app.get('/api/admin/materials/fipi-math/template', (_req, res) =>
    res.attachment('fipi-math-first-batch.json').json(fipiMathTemplate));

  app.get('/api/admin/materials/fipi-math/template.csv', (_req, res) => {
    const headers = ['fipiLevel', 'fipiId', 'topic', 'prompt', 'answer', 'hint', 'sourceUrl', 'permissionConfirmed'];
    const rows = fipiMathTemplate.exercises.map((row) =>
      headers.map((header) => '"' + String(row[header]).replaceAll('"', '""') + '"').join(';'));
    res.attachment('fipi-math-first-batch.csv').type('text/csv').send('\uFEFF' + [headers.join(';'), ...rows].join('\r\n'));
  });

  app.post('/api/admin/materials', (req, res) => {
    try {
      const { file, topics, exercises } = req.body;
      const batch = file === undefined ? { topics, exercises } : parseMaterialsFile(file);
      const preview = req.body.preview === true;
      const result = saveMaterials(batch, req.user, preview);
      res.json({ ...result, preview, fipiMath: fipiMathProgress() });
    } catch (error) {
      fail(res, error.code || error instanceof TypeError ? 'Проверьте формат материалов.' : error.message);
    }
  });
}

function saveMaterials({ topics, exercises, lines }, user, preview) {
  if (!Array.isArray(topics) || !Array.isArray(exercises) || topics.length > 200 || exercises.length > 1000 ||
      !(topics.length + exercises.length)) {
    throw new Error('Включите в файл до 200 тем и до 1000 заданий.');
  }
  const changes = { added: 0, updated: 0, unchanged: 0 };
  const seenFipiCodes = new Set();
  transaction(() => {
    for (const [index, row] of topics.entries()) {
      const values = [text(row?.subject), text(row?.topic), text(row?.theory, 8000), text(row?.example, 4000), safeUrl(row?.catalog)];
      if (values.slice(0, 4).some((value) => !value)) {
        throw new Error(`Тема ${index + 1}. Укажите предмет, название, теорию и пример.`);
      }
      run(`INSERT INTO topics(subject,name,theory,example,catalog) VALUES(?,?,?,?,?)
        ON CONFLICT(subject,name) DO UPDATE SET theory=excluded.theory,example=excluded.example,catalog=excluded.catalog`, ...values);
    }
    for (const [index, row] of exercises.entries()) {
      const position = lines?.[index] ? `Строка ${lines[index]}` : `Задание ${index + 1}`;
      try {
        changes[saveExercise(row, seenFipiCodes)]++;
      } catch (error) {
        if (error.code) throw error;
        throw new Error(`${position}. ${error.message}`);
      }
    }
    if (!preview) audit(user, `Импорт материалов: ${topics.length} тем, ${exercises.length} заданий`);
  }, { preview });
  return { topics: topics.length, exercises: exercises.length, ...changes };
}

function fipiMathProgress() {
  const counts = new Map(all('SELECT level, COUNT(*) AS n FROM fipi_math_exercises GROUP BY level')
    .map(({ level, n }) => [level, n]));
  return Object.entries(fipiMathLevels).map(([level, { label }]) => ({
    level, label, url: fipiMathUrl(level), published: counts.get(level) || 0,
    queued: fipiMathTemplate.exercises.filter((row) => row.fipiLevel === level).length
  }));
}

function saveExercise(row, seenFipiCodes) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Ожидается карточка задания.');
  const suppliedUrl = safeUrl(row.sourceUrl);
  const ref = fipiTaskReference(row, suppliedUrl);
  const subject = text(row.subject) || ref?.subject || '';
  if (ref && subject !== ref.subject) throw new Error(`Этот номер ФИПИ относится к предмету «${ref.subject}».`);
  const topicName = text(row.topic);
  const topic = get('SELECT id FROM topics WHERE subject=? AND name=?', subject, topicName);
  if (!topic) throw new Error(`Тема «${topicName || 'без названия'}» не найдена. Проверьте предмет и название темы.`);
  const sourceUrl = ref ? fipiTaskUrl(ref.project, ref.id) : suppliedUrl;
  const levelLabel = ref?.level ? `${fipiMathLevels[ref.level].label.toLowerCase()} уровень, ` : '';
  const source = ref ? `ФИПИ, ${levelLabel}№ ${ref.id}` : text(row.source);
  const [prompt, answer, hint] = [text(row.prompt, 8001), text(row.answer, 241), text(row.hint, 4001)];
  if (!prompt || Boolean(sourceUrl) !== Boolean(source)) {
    throw new Error('Укажите условие и оба поля источника для внешнего задания.');
  }
  if (!ref && (!answer || !hint)) {
    throw new Error('Укажите ответ и подсказку. В карточке с кодом ФИПИ эти поля можно оставить пустыми.');
  }
  if (prompt.length > 8000 || answer.length > 240 || hint.length > 4000) {
    throw new Error('Максимальная длина условия — 8000 символов, ответа — 240, подсказки — 4000.');
  }
  if (sourceUrl && row.permissionConfirmed !== true) throw new Error('Для внешнего задания подтвердите право на публикацию.');
  if (ref) {
    const key = `${ref.project}/${ref.id}`;
    if (seenFipiCodes.has(key)) throw new Error(`Номер ФИПИ ${ref.id} повторяется в одном банке.`);
    seenFipiCodes.add(key);
  }
  const lookup = `SELECT e.*,f.level,f.qid FROM exercises e
    LEFT JOIN fipi_math_exercises f ON f.exercise_id=e.id`;
  const byPrompt = get(lookup + ' WHERE e.topic_id=? AND e.prompt=?', topic.id, prompt);
  const byCode = ref?.level && get(lookup + ' WHERE f.level=? AND f.qid=?', ref.level, ref.id);
  const legacy = ref && !byCode ? all(lookup + ` JOIN topics t ON t.id=e.topic_id
    WHERE t.subject=? AND e.source_url IN (?,?)`, subject, sourceUrl, suppliedUrl || sourceUrl) : [];
  if (legacy.length > 1) throw new Error('Эта ссылка привязана к нескольким карточкам. Обновите записи перед импортом.');
  const existing = byCode || legacy[0] || byPrompt;
  if (byPrompt && existing.id !== byPrompt.id) {
    throw new Error('Такое условие уже есть у другой карточки этой темы.');
  }
  if (existing?.qid && (ref?.level !== existing.level || ref?.id !== existing.qid)) {
    throw new Error('Укажите прежний номер и уровень ФИПИ для этой карточки.');
  }
  const previousRef = existing && fipiTaskFromUrl(existing.source_url);
  if (previousRef && (ref?.project !== previousRef.project || ref.id !== previousRef.id)) {
    throw new Error('Укажите прежний источник ФИПИ для этой карточки.');
  }
  if (ref && existing && !byCode && !legacy.length) {
    throw new Error('Такое условие уже сохранено без этого номера ФИПИ. Укажите совпадающий источник или скорректируйте условие.');
  }

  const values = [topic.id, prompt, answer, hint, source, sourceUrl];
  if (existing && [existing.topic_id, existing.prompt, existing.answer, existing.hint, existing.source, existing.source_url]
    .every((value, index) => value === values[index]) && (!ref?.level || byCode)) return 'unchanged';

  if (existing && normalizeAnswer(existing.answer) !== normalizeAnswer(answer)) {
    run('DELETE FROM attempts WHERE exercise_id=?', existing.id);
  }
  const id = existing?.id ?? Number(run(`INSERT INTO exercises(topic_id,prompt,answer,hint,source,source_url)
    VALUES(?,?,?,?,?,?)`, ...values).lastInsertRowid);
  if (existing) run('UPDATE exercises SET topic_id=?,prompt=?,answer=?,hint=?,source=?,source_url=? WHERE id=?', ...values, id);
  if (ref?.level && !byCode) run('INSERT INTO fipi_math_exercises VALUES(?,?,?)', ref.level, ref.id, id);
  return existing ? 'updated' : 'added';
}

function safeUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch { /* The same message applies to an invalid URL. */ }
  throw new Error('Для источников нужны ссылки HTTPS.');
}

function saveUser(req, res, previous) {
  const row = req.body;
  const login = text(row.login, 49).toLowerCase();
  const name = text(row.name);
  const role = row.role;
  const className = text(row.className, 24);
  const headClass = text(row.headClass, 24);
  const sub = text(row.oidcSub, 256);
  const active = row.active !== false;
  const scopes = Array.isArray(row.scopes) ? row.scopes.map((item) => ({
    className: text(item?.className, 24), subject: text(item?.subject)
  })) : [];
  if (!loginPattern.test(login) || !name || !['student', 'teacher', 'admin'].includes(role) ||
    (role === 'student' && !className) || scopes.length > 100 || scopes.some((s) => !s.className || !s.subject)) {
    return fail(res, 'Проверьте логин, имя, роль, класс и назначения.');
  }
  const oldId = previous?.id || 0;
  if (get('SELECT id FROM users WHERE login=? AND id<>?', login, oldId) ||
      (sub && get('SELECT id FROM users WHERE oidc_sub=? AND id<>?', sub, oldId))) {
    return fail(res, 'Логин или идентификатор МЭШ уже привязан к другой записи.', 409);
  }
  if (previous?.role === 'student' && role !== 'student' && get('SELECT work_id FROM marks WHERE user_id=? LIMIT 1', oldId)) {
    return fail(res, 'Ученическая учётная запись связана с результатами. Для сотрудника создайте отдельную запись.');
  }
  if (row.removePassword === true && !sub && active && row.issuePassword !== true) {
    return fail(res, 'У активной записи должен быть хотя бы один способ входа.');
  }
  const temporary = row.issuePassword === true ? randomBytes(18).toString('base64url') : '';
  const password = temporary ? localHash(temporary) : row.removePassword ? '' : previous?.password || '';
  if (active && !sub && !password) return fail(res, 'Привяжите МЭШ или выпустите временный пароль.');
  const mustChange = temporary ? 1 : password ? previous?.must_change || 0 : 0;
  const values = [login, name, role, role === 'student' ? className : '', role === 'teacher' ? headClass : '',
    JSON.stringify(role === 'teacher' ? scopes : []), sub, sub ? meshBinding : '', password, Number(active), mustChange];
  const { id, linkedWorks } = transaction(() => {
    const nextId = previous ? previous.id : Number(run(`INSERT INTO users
      (login,name,role,class_name,head_class,scopes,oidc_sub,oidc_binding,password,active,must_change) VALUES(?,?,?,?,?,?,?,?,?,?,?)`, ...values).lastInsertRowid);
    if (previous) {
      run(`UPDATE users SET login=?,name=?,role=?,class_name=?,head_class=?,scopes=?,oidc_sub=?,oidc_binding=?,password=?,active=?,must_change=?
        WHERE id=?`, ...values, nextId);
      run('DELETE FROM sessions WHERE user_id=?', nextId);
    }
    audit(req.user, (previous ? 'Обновлена запись ' : 'Создана запись ') + login);
    const classes = new Set();
    if (previous?.role === 'student') classes.add(classKey(previous.class_name));
    if (role === 'student') classes.add(classKey(className));
    const linkedWorks = reconcilePending(classes);
    if (linkedWorks) audit(req.user, `Привязаны отложенные результаты. Работ ${linkedWorks}.`);
    return { id: nextId, linkedWorks };
  });
  res.status(previous ? 200 : 201).json({ user: adminView(get('SELECT * FROM users WHERE id=?', id)), temporary, linkedWorks });
}

const classKey = (name) => name.toLocaleUpperCase('ru').replace(/[\s\-–]+/gu, '');

const classRoster = (group) => all("SELECT id,name,class_name,active FROM users WHERE role='student'")
  .filter((user) => classKey(user.class_name) === group);
const savedLayout = (workId) => all('SELECT DISTINCT number,topic_id AS topic,maximum FROM marks WHERE work_id=?', workId);
const pendingLayout = (workCode) => {
  const row = get('SELECT marks FROM pending.results WHERE work_code=? LIMIT 1', workCode);
  return row ? JSON.parse(row.marks) : [];
};

function sameTaskNumbers(layout, tasks) {
  return !layout.length || (layout.length === tasks.length &&
    tasks.every((task) => layout.some((row) => row.number === task.number && row.maximum === task.maximum)));
}

function checkTaskNumbers(layout, tasks) {
  if (!sameTaskNumbers(layout, tasks)) {
    throw new Error('Номера или максимумы заданий отличаются от уже сохранённых для этой работы.');
  }
}

function topicMap(workId, subject, layout) {
  const topics = new Map(all('SELECT number,topic_id FROM work_task_topics WHERE work_id=?', workId)
    .map(({ number, topic_id }) => [number, topic_id]));
  const unclassified = get('SELECT id FROM topics WHERE subject=? AND name=?', subject, unclassifiedTopic)?.id;
  for (const { number, topic } of layout) {
    if (topic !== unclassified || !topics.has(number)) topics.set(number, topic);
  }
  if (layout.length) return topics;
  run(`INSERT INTO topics(subject,name,theory,example) VALUES(?,?,?,?)
    ON CONFLICT(subject,name) DO NOTHING`, subject, unclassifiedTopic, '', '');
  topics.set('', get('SELECT id FROM topics WHERE subject=? AND name=?', subject, unclassifiedTopic).id);
  return topics;
}

function publishMarks(workId, userId, marks, topics) {
  run('DELETE FROM marks WHERE work_id=? AND user_id=?', workId, userId);
  for (const mark of marks) {
    const topic = topics ? topics.get(mark.number) ?? topics.get('') : mark.topic;
    run('INSERT INTO marks VALUES(?,?,?,?,?,?)', workId, userId, mark.number, topic, mark.earned, mark.maximum);
  }
}

function fitExpected(workId, minimum = 0) {
  const submitted = get('SELECT COUNT(DISTINCT user_id) AS n FROM marks WHERE work_id=?', workId).n;
  const pending = get('SELECT COUNT(*) AS n FROM pending.results WHERE work_code=(SELECT code FROM works WHERE id=?)', workId).n;
  const expected = Math.max(minimum, submitted + pending);
  run('UPDATE works SET expected=? WHERE id=? AND expected<?', expected, workId, expected);
}

export function reconcilePending(classes = new Set(all('SELECT DISTINCT class_key FROM pending.results').map((row) => row.class_key))) {
  let attached = 0;
  for (const group of classes) {
    const roster = classRoster(group);
    if (!roster.length) continue;
    const pending = all(`SELECT w.id AS workId,w.code,w.subject,p.name_key AS nameKey,p.display_name AS name,p.marks
      FROM pending.results p JOIN works w ON w.code=p.work_code WHERE p.class_key=?`, group);
    const works = new Map();
    for (const row of pending) {
      if (!works.has(row.workId)) works.set(row.workId, []);
      works.get(row.workId).push(row);
    }
    for (const [workId, rows] of works) {
      const matches = resultMatches(rows, roster);
      for (const [index, { code, nameKey, marks, subject }] of rows.entries()) {
        const user = matches[index];
        if (!user || get('SELECT 1 FROM marks WHERE work_id=? AND user_id=? LIMIT 1', workId, user.id)) continue;
        const parsed = JSON.parse(marks);
        const layout = savedLayout(workId);
        if (!sameTaskNumbers(layout, parsed)) continue;
        publishMarks(workId, user.id, parsed, topicMap(workId, subject, layout));
        run('DELETE FROM pending.results WHERE work_code=? AND name_key=?', code, nameKey);
        fitExpected(workId);
        attached++;
      }
    }
  }
  return attached;
}

function importWorkbook(actor, { title, date, className, subject: suppliedSubject, tasks, pupils }, preview) {
  const knownSubject = suppliedSubject && all('SELECT subject FROM topics UNION SELECT subject FROM works')
    .find((row) => row.subject.toLocaleLowerCase('ru') === suppliedSubject.toLocaleLowerCase('ru'));
  const subject = knownSubject?.subject || suppliedSubject;
  const normalizedClass = classKey(className);
  const roster = classRoster(normalizedClass);
  const classes = new Set(roster.map((user) => user.class_name));
  const w = cleanWork({ title, date, subject, className: classes.size === 1 ? roster[0].class_name : normalizedClass,
    expected: Math.max(pupils.length, roster.filter((user) => user.active).length) });
  w.code = 'xlsx-' + createHash('sha256').update(JSON.stringify([w.title, w.date, w.subject, normalizedClass])).digest('hex').slice(0, 24);
  if (!validWork(w)) throw new Error('Проверьте название, дату и класс работы.');

  const works = all(`SELECT id,code,class_name FROM works WHERE title=? AND date=? AND subject=?`, w.title, w.date, w.subject)
    .filter((work) => classKey(work.class_name) === normalizedClass);
  if (works.length > 1) throw new Error('В расписании несколько работ с таким названием, датой и классом. Уточните название работы в Excel.');
  const workId = works[0]?.id ?? newWork(w);
  const workCode = works[0]?.code ?? w.code;
  const layout = savedLayout(workId);
  checkTaskNumbers(layout, tasks);
  checkTaskNumbers(pendingLayout(workCode), tasks);
  assignSourceTopics({ ...w, id: workId }, tasks);

  const incoming = pupils.map((pupil) => ({ ...pupil, nameKey: comparableName(pupil.name) }));
  const names = new Set();
  for (const { line, nameKey } of incoming) {
    if (names.has(nameKey)) throw new Error(`Строка ${line}: в файле повторяется имя ученика.`);
    names.add(nameKey);
  }
  const previous = all('SELECT name_key AS nameKey,display_name AS name FROM pending.results WHERE work_code=? AND class_key=?',
    workCode, normalizedClass).filter(({ nameKey }) => !names.has(nameKey));
  const matchedPupils = resultMatches([...incoming, ...previous], roster);
  let linked = 0;
  let topics;
  for (const [index, pupil] of incoming.entries()) {
    const { nameKey } = pupil;
    const marks = tasks.map(({ number, maximum }, i) => ({ number, maximum, earned: pupil.scores[i] }));
    const user = matchedPupils[index];
    if (user) {
      topics ??= topicMap(workId, subject, layout);
      publishMarks(workId, user.id, marks, topics);
      run('DELETE FROM pending.results WHERE work_code=? AND name_key=?', workCode, nameKey);
      linked++;
    } else {
      run(`INSERT INTO pending.results(work_code,class_key,name_key,display_name,marks) VALUES(?,?,?,?,?)
        ON CONFLICT(work_code,name_key) DO UPDATE SET display_name=excluded.display_name,marks=excluded.marks`,
      workCode, normalizedClass, nameKey, pupil.name, JSON.stringify(marks));
    }
  }
  fitExpected(workId, pupils.length);
  const pending = pupils.length - linked;
  const rows = pupils.length * tasks.length;
  if (!preview) audit(actor, `Импорт XLSX. Оценок ${rows}. Привязано результатов ${linked}. В ожидании ${pending}.`);
  return { works: 1, work: { id: workId, title: w.title, date: w.date, subject, className: works[0]?.class_name ?? w.className },
    pupils: pupils.length, tasks: tasks.length, rows, linked, pending, pendingTotal: pendingCount(), preview };
}

function importMarks(actor, csv, preview) {
  const grouped = new Map();
  const seen = new Set();
  for (const [i, row] of csv.entries()) {
    const error = (reason) => new Error(`Строка ${row.line ?? i + 2}: ${reason}`);
    const w = cleanWork({ code: row.work_code, title: row.title, subject: row.subject,
      date: row.date, className: row.class, expected: row.expected });
    if (!validWork(w)) throw error('неверные данные работы.');
    const login = text(row.login, 49).toLowerCase();
    const user = get("SELECT id,class_name FROM users WHERE login=? AND role='student'", login);
    if (!user || user.class_name !== w.className) throw error('ученик отсутствует в указанном классе.');
    const topic = get('SELECT id FROM topics WHERE subject=? AND name=?', w.subject, text(row.topic));
    if (!topic) throw error('добавьте тему и теорию в каталог материалов.');
    const number = text(row.task, 24);
    const maximum = Number(row.max);
    const earned = Number(row.score);
    if (!number || !row.score || !Number.isFinite(earned) || !Number.isFinite(maximum) ||
      maximum <= 0 || maximum > 10000 || earned < 0 || earned > maximum) throw error('проверьте номер задания и баллы.');
    const key = JSON.stringify([w.code, user.id, number]);
    if (seen.has(key)) throw error('задание ученика продублировано.');
    seen.add(key);
    if (!grouped.has(w.code)) grouped.set(w.code, { w, pupils: new Map() });
    const group = grouped.get(w.code);
    if (!sameWork(group.w, w)) throw error('данные одной работы должны совпадать.');
    if (!group.pupils.has(user.id)) group.pupils.set(user.id, []);
    group.pupils.get(user.id).push({ number, topic: topic.id, earned, maximum });
  }
  for (const { w, pupils } of grouped.values()) {
    const existing = workByCode(w.code);
    if (existing && !sameWork(existing, w)) throw new Error(`Данные работы ${w.code} отличаются от сохранённых.`);
    const workId = existing?.id || newWork(w);
    for (const [userId, marks] of pupils) {
      publishMarks(workId, userId, marks);
    }
    const saved = all('SELECT user_id,number,topic_id,maximum FROM marks WHERE work_id=? ORDER BY number', workId);
    const layouts = new Map();
    for (const row of saved) {
      if (!layouts.has(row.user_id)) layouts.set(row.user_id, []);
      layouts.get(row.user_id).push([row.number, row.topic_id, row.maximum]);
    }
    if (new Set([...layouts.values()].map((layout) => JSON.stringify(layout))).size > 1) {
      throw new Error(`Работа ${w.code}: во всех результатах должны совпадать номера, темы и максимумы заданий.`);
    }
    checkTaskNumbers(pendingLayout(w.code), savedLayout(workId));
    if (layouts.size > w.expected) throw new Error(`У работы ${w.code} число результатов превышает число участников.`);
  }
  if (!preview) audit(actor, `Импорт результатов: ${grouped.size} работ, ${csv.length} оценок`);
  return grouped.size;
}
