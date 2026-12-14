const users = ['student', 'teacher', 'admin'];
const staff = ['teacher', 'admin'];
const admin = ['admin'];
const account = 'login name role className headClass oidcSub active scopes issuePassword removePassword';

// Only these operations accept browser writes. Object lookups stay scoped in the handlers.
const policies = [
  ['POST', /^\/login$/, null, 'login password'],
  ['POST', /^\/logout$/, null, ''],
  ['POST', /^\/demo$/, null, 'role'],
  ['POST', /^\/password$/, users, 'current password'],
  ['POST', /^\/feedback$/, users, 'section body'],
  ['POST', /^\/chat$/, users, 'messages stream cabinet tool threadId accountId attachments'],
  ['POST', /^\/exercises\/([1-9]\d*)$/, ['student'], 'answer'],
  ['POST', /^\/works\/([1-9]\d*)\/ai$/, ['student'], ''],
  ['POST', /^\/works\/([1-9]\d*)\/staff-ai$/, staff, '', 'mode'],
  ['POST', /^\/groups\/ai$/, staff, 'mode className subject'],
  ['POST', /^\/admin\/works$/, admin, 'code title subject date className expected'],
  ['POST', /^\/admin\/results$/, admin, 'csv xlsx fileName classOverride subjectOverride preview'],
  ['POST', /^\/admin\/materials$/, admin, 'file topics exercises preview'],
  ['POST', /^\/admin\/users$/, admin, account],
  ['PATCH', /^\/admin\/users\/([1-9]\d*)$/, admin, account],
  ['PATCH', /^\/admin\/feedback\/([1-9]\d*)$/, admin, 'resolved'],
  ['PATCH', /^\/admin\/chat$/, admin, 'endpoint model apiKey clearKey'],
  ['DELETE', /^\/chat\/history\/[a-f0-9-]{36}$/, users, '', 'account']
].map(([method, path, roles, fields, query]) => ({
  method, path, roles, fields: new Set(fields.split(' ').filter(Boolean)), query
}));

export function writePolicy(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const rule = policies.find(p => p.method === req.method && p.path.test(req.path));
  const missing = () => res.status(404).json({ error: 'Действие недоступно.' });
  if (!rule) return missing();
  const id = rule.path.exec(req.path)[1];
  if (id && !Number.isSafeInteger(Number(id))) return missing();
  if (rule.roles) {
    if (!req.user) return res.status(401).json({ error: 'Войдите в школьный кабинет.' });
    if (!rule.roles.includes(req.user.role)) return res.status(403).json({ error: 'Действие недоступно.' });
    if (req.user.must_change && req.path !== '/password')
      return res.status(403).json({ error: 'Сначала смените временный пароль.' });
  }
  const query = req.query;
  const body = req.body ?? {};
  if (typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !rule.fields.has(key)) ||
      Object.keys(query).some(key => key !== rule.query || typeof query[key] !== 'string') ||
      [body.mode, query.mode].some(mode => mode !== undefined && !['class', 'subject'].includes(mode))) {
    return res.status(400).json({ error: 'Проверьте поля формы и обновите страницу.' });
  }
  if (rule.roles && ((body.accountId !== undefined && body.accountId !== req.user.id) ||
      (query.account !== undefined && query.account !== String(req.user.id)))) {
    return res.status(409).json({ error: 'Учётная запись изменилась. Обновите страницу.' });
  }
  next();
}

export function sameAccess(before, current) {
  return Boolean(before && current && ['id', 'login', 'role', 'class_name', 'head_class', 'scopes', 'must_change']
    .every(field => before[field] === current[field]));
}
