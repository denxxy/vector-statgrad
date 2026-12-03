import { randomBytes } from 'node:crypto';
import { demo, get, localHash, run } from '../src/db.js';

if (demo || get("SELECT id FROM users WHERE role='admin' LIMIT 1")) {
  console.error('Первичная настройка доступна только в новой школьной базе.');
  process.exit(1);
}
const login = (process.argv[2] || 'admin').toLowerCase();
if (!/^[a-z0-9._-]{3,48}$/.test(login)) throw new Error('Недопустимый логин');
const password = randomBytes(18).toString('base64url');
run("INSERT INTO users(login,name,role,password,must_change) VALUES(?,?,'admin',?,1)",
  login, process.argv[3] || 'Администратор школы', localHash(password));
console.log('Логин: %s\nВременный пароль: %s', login, password);
