import { writePolicy, sameAccess } from './write-policy.js';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import * as oidc from 'openid-client';
import { studentResults } from './analytics.js';
import { demo, get, localHash, run, transaction } from './db.js';
import { comparableName } from './names.js';

const scryptAsync = promisify(scrypt);
const production = process.env.NODE_ENV === 'production';
const base = new URL(process.env.APP_ORIGIN || 'http://localhost:4173');
const secure = base.protocol === 'https:';
export const meshEnabled = Boolean(process.env.MESH_ISSUER && process.env.MESH_CLIENT_ID && process.env.MESH_CLIENT_SECRET && secure);
export const meshBinding = meshEnabled
  ? createHash('sha256').update(JSON.stringify([new URL(process.env.MESH_ISSUER).href, process.env.MESH_CLIENT_ID])).digest('hex') : '';
const sid = secure ? '__Host-vector' : 'vector';
const dummy = localHash(randomBytes(24).toString('hex'));
const limits = new Map();
const tenMinutes = 600_000;

if (production && !secure) throw new Error('В production нужен HTTPS в APP_ORIGIN.');
if (base.href !== base.origin + '/') throw new Error('APP_ORIGIN должен содержать только origin.');

const hash = (token) => createHash('sha256').update(token).digest('hex');
const cookieValue = (req, key) => (req.get('cookie') || '').split(/;\s*/).find((part) => part.startsWith(key + '='))?.slice(key.length + 1);
const cookie = (maxAge) => ({ secure, httpOnly: true, sameSite: 'lax', path: '/', maxAge });
const profilePath = '/api/mos-profile';
const profileCookie = '__Secure-vector-mos-profile';
const profileCookieOptions = { ...cookie(), path: profilePath };
const lookup = (req, key = sid) => {
  const token = cookieValue(req, key);
  return token && /^[a-f0-9]{64}$/.test(token) ? hash(token) : '';
};
const passwordOkay = async (value, stored) => {
  const [expected, salt] = (stored || dummy).split(':');
  const actual = await scryptAsync(value, salt, 64);
  return timingSafeEqual(actual, Buffer.from(expected, 'hex'));
};
const takeAttempt = (key, max) => {
  const now = Date.now();
  const entry = limits.get(key);
  if (entry?.until > now) return ++entry.count <= max;
  if (limits.size > 20000) return false;
  limits.set(key, { count: 1, until: now + tenMinutes });
  return true;
};
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of limits) if (record.until <= now) limits.delete(key);
  run('DELETE FROM sessions WHERE expires <= ?', now);
  run('DELETE FROM oidc_flows WHERE expires <= ?', now);
  run('DELETE FROM mos_profiles WHERE expires <= ?', now);
}, tenMinutes).unref();

function startSession(req, res, userId) {
  const token = randomBytes(32).toString('hex');
  const age = 8 * 60 * 60 * 1000;
  transaction(() => {
    run('DELETE FROM sessions WHERE token = ?', lookup(req));
    run('INSERT INTO sessions VALUES(?,?,?)', hash(token), userId, Date.now() + age);
  });
  res.cookie(sid, token, cookie(age));
}

export function publicUser(row) {
  return { id: row.id, name: row.name, role: row.role, className: row.class_name,
    headClass: row.head_class, scopes: JSON.parse(row.scopes), mustChange: Boolean(row.must_change), hasPassword: Boolean(row.password) };
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Войдите в школьный кабинет.' });
  if (req.user.must_change) return res.status(403).json({ error: 'Сначала смените временный пароль.' });
  next();
}
export function attachAuth(app) {
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const expected = demo ? `http://${req.get('host')}` : base.origin;
      if (req.get('origin') !== expected || !req.is('application/json')) {
        return res.status(403).json({ error: 'Запрос отклонён.' });
      }
    }
    next();
  });
  attachMosAuth(app);
  app.use('/api', (req, res, next) => {
    const loadUser = () => get(`SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token=? AND s.expires>? AND u.active=1`, lookup(req), Date.now());
    req.user = loadUser();
    req.accessCurrent = () => sameAccess(req.user, loadUser());
    next();
  });
  app.use('/api', writePolicy);

  app.get('/api/session', (req, res) => {
    if (demo && !req.user && req.query.preview === '1') {
      req.user = get("SELECT * FROM users WHERE login='anna' AND active=1");
      if (req.user) startSession(req, res, req.user.id);
    }
    res.json({ demo, meshEnabled, user: req.user ? publicUser(req.user) : null });
  });
  app.post('/api/login', async (req, res) => {
    const login = typeof req.body.login === 'string' ? req.body.login.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!takeAttempt('ip:' + req.ip, 150) || !takeAttempt('login:' + login.slice(0, 48), 9)) {
      return res.status(429).json({ error: 'Слишком много попыток. Повторите через 10 минут.' });
    }
    const row = get('SELECT * FROM users WHERE login=? AND active=1', login.slice(0, 49));
    const valid = await passwordOkay(password.slice(0, 129), row?.password);
    if (!row?.password || !valid || login.length > 48 || password.length > 128 ||
        !get('SELECT id FROM users WHERE id=? AND active=1 AND password=? AND login=?', row.id, row.password, login)) {
      return res.status(401).json({ error: 'Неверный логин или пароль.' });
    }
    limits.delete('login:' + login);
    startSession(req, res, row.id);
    res.json(publicUser(row));
  });
  app.post('/api/logout', (req, res) => {
    run('DELETE FROM sessions WHERE token=?', lookup(req));
    res.clearCookie(sid, cookie());
    res.json({ ok: true });
  });
  app.post('/api/demo', (req, res) => {
    if (!demo) return res.sendStatus(404);
    const login = { student: 'anna', teacher: 'teacher', admin: 'admin' }[req.body.role];
    if (typeof login !== 'string') return res.sendStatus(400);
    const row = get('SELECT * FROM users WHERE login=? AND active=1', login);
    if (!row) return res.status(404).json({ error: 'Демонстрационная учётная запись отключена.' });
    startSession(req, res, row.id);
    res.json(publicUser(row));
  });
  app.post('/api/password', async (req, res) => {
    if (!req.user || !takeAttempt('change:' + req.user.id, 9)) return res.sendStatus(403);
    const { current, password } = req.body;
    if (typeof current !== 'string' || typeof password !== 'string' || password.length < 14 || password.length > 128) {
      return res.status(400).json({ error: 'Новый пароль должен содержать от 14 до 128 символов.' });
    }
    if (!req.user.password || !await passwordOkay(current.slice(0, 129), req.user.password)) {
      return res.status(400).json({ error: 'Текущий пароль введён неверно.' });
    }
    if (current === password) return res.status(400).json({ error: 'Укажите новый пароль.' });
    if (!req.accessCurrent()) return res.status(409).json({ error: 'Войдите заново.' });
    const updated = transaction(() => {
      const result = run('UPDATE users SET password=?,must_change=0 WHERE id=? AND password=?',
        localHash(password), req.user.id, req.user.password);
      if (result.changes) run('DELETE FROM sessions WHERE user_id=?', req.user.id);
      return result.changes;
    });
    if (!updated) return res.status(409).json({ error: 'Пароль уже изменился. Войдите заново.' });
    startSession(req, res, req.user.id);
    res.json(publicUser({ ...req.user, must_change: 0 }));
  });
}

function profileName(claims, userInfo) {
  const read = (key) => {
    for (const value of [userInfo?.[key], claims[key]]) {
      if (typeof value !== 'string') continue;
      const name = value.replace(/\s+/g, ' ').trim();
      if (name) return name;
    }
    return '';
  };
  const family = read('family_name');
  const given = read('given_name');
  const middle = read('middle_name');
  const parts = family && given ? [family, given, middle].filter(Boolean).join(' ') : '';
  return (middle && parts) || read('name') || parts;
}


function attachMosAuth(app) {
  let provider;
  const configuration = async () => {
    provider ??= oidc.discovery(new URL(process.env.MESH_ISSUER), process.env.MESH_CLIENT_ID,
      process.env.MESH_CLIENT_SECRET).then((config) => {
      oidc.enableNonRepudiationChecks(config);
      return config;
    }).catch((error) => { provider = undefined; throw error; });
    return provider;
  };
  const redirectUri = new URL('/api/mesh/callback', base).href;
  const failure = (purpose, code) => purpose === 'profile' ? '/mos-profile?auth=' + code : '/?auth=mesh-' + code;
  const start = (purpose) => async (req, res) => {
    if (!meshEnabled) return res.redirect(failure(purpose, 'unavailable'));
    if (!takeAttempt('oidc:' + req.ip, 30)) return res.redirect(failure(purpose, 'error'));
    try {
      const config = await configuration();
      const verifier = oidc.randomPKCECodeVerifier();
      const state = purpose === 'profile' ? 'profile.' + oidc.randomState() : oidc.randomState();
      const nonce = oidc.randomNonce();
      const token = randomBytes(32).toString('hex');
      const params = { scope: 'openid', redirect_uri: redirectUri, state, nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier), code_challenge_method: 'S256' };
      if (purpose === 'profile') {
        const metadata = config.serverMetadata();
        if (metadata.claims_parameter_supported) {
          const names = { family_name: null, given_name: null, middle_name: null, name: null };
          params.claims = JSON.stringify(metadata.userinfo_endpoint ? { userinfo: names } : { id_token: names });
        } else {
          params.scope = 'openid profile';
        }
      }
      const target = oidc.buildAuthorizationUrl(config, params);
      run('INSERT INTO oidc_flows(token,verifier,state,nonce,expires,purpose) VALUES(?,?,?,?,?,?)',
        hash(token), verifier, state, nonce, Date.now() + tenMinutes, purpose);
      if (purpose === 'profile') {
        run('DELETE FROM mos_profiles WHERE token=?', lookup(req, profileCookie));
        res.clearCookie(profileCookie, profileCookieOptions);
      }
      res.cookie('vector_oidc', token, cookie(tenMinutes));
      res.redirect(target.href);
    } catch {
      res.redirect(failure(purpose, 'error'));
    }
  };
  app.get('/api/mesh/start', start('login'));
  app.get(profilePath + '/start', start('profile'));
  const loadProfile = (req, res, next) => {
    const profile = get('SELECT name,oidc_sub,oidc_binding FROM mos_profiles WHERE token=? AND expires>?',
      lookup(req, profileCookie), Date.now());
    if (!profile) return res.status(404).json({ error: 'Данные профиля истекли. Получите ФИО заново.' });
    res.locals.mosProfile = profile;
    next();
  };
  app.get(profilePath, loadProfile, (_req, res) => res.json({ name: res.locals.mosProfile.name }));
  app.get(profilePath + '/download', loadProfile, (_req, res) => {
    res.attachment('fio.txt').type('text/plain').send(res.locals.mosProfile.name + '\n');
  });
  app.get(profilePath + '/results', loadProfile, (_req, res) => {
    const profile = res.locals.mosProfile;
    const student = meshEnabled && profile.oidc_binding === meshBinding && profile.oidc_sub
      ? get(`SELECT id,name FROM users WHERE oidc_sub=? AND oidc_binding=?
          AND role='student' AND active=1 AND must_change=0`, profile.oidc_sub, meshBinding) : null;
    if (!student || comparableName(student.name) !== comparableName(profile.name)) {
      return res.status(403).json({ error: 'Для доступа к результатам аккаунт mos.ru должен быть связан с записью ученика с тем же ФИО.' });
    }
    res.json({ works: studentResults(student) });
  });
  app.get('/api/mesh/callback', async (req, res) => {
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const purposeHint = state.startsWith('profile.') ? 'profile' : 'login';
    if (!meshEnabled) return res.redirect(failure(purposeHint, 'unavailable'));
    const flow = get('DELETE FROM oidc_flows WHERE token=? AND state=? AND expires>? RETURNING *',
      lookup(req, 'vector_oidc'), state, Date.now());
    if (!flow) return res.redirect(failure(purposeHint, 'error'));
    res.clearCookie('vector_oidc', cookie());
    try {
      const config = await configuration();
      const tokens = await oidc.authorizationCodeGrant(config,
        new URL(redirectUri + (req.originalUrl.includes('?') ? '?' + req.originalUrl.split('?').slice(1).join('?') : '')),
        { pkceCodeVerifier: flow.verifier, expectedState: flow.state, expectedNonce: flow.nonce });
      const claims = tokens.claims();
      const sub = claims?.sub;
      if (flow.purpose === 'profile') {
        if (typeof sub !== 'string' || !sub) return res.redirect(failure(flow.purpose, 'error'));
        const userInfo = config.serverMetadata().userinfo_endpoint
          ? await oidc.fetchUserInfo(config, tokens.access_token, sub) : undefined;
        const name = profileName(claims, userInfo);
        if (!name) return res.redirect(failure(flow.purpose, 'missing'));
        const token = randomBytes(32).toString('hex');
        run('INSERT INTO mos_profiles(token,name,expires,oidc_sub,oidc_binding) VALUES(?,?,?,?,?)',
          hash(token), name, Date.now() + tenMinutes, sub, meshBinding);
        res.cookie(profileCookie, token, { ...profileCookieOptions, maxAge: tenMinutes });
        return res.redirect('/mos-profile');
      }
      const row = typeof sub === 'string' && sub
        ? get('SELECT * FROM users WHERE oidc_sub=? AND oidc_binding=? AND active=1', sub, meshBinding) : null;
      if (!row) return res.redirect('/?auth=mesh-unlinked');
      startSession(req, res, row.id);
      res.redirect('/');
    } catch {
      res.redirect(failure(flow.purpose, 'error'));
    }
  });
}
