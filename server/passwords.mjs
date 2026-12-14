import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import pg from 'pg';
import { createLimiter } from './auth.mjs';
import { HttpError } from './mydoc.mjs';

const scryptAsync = promisify(scrypt);
const PARAMS = { N: 16384, r: 8, p: 5 };
const KEY_LENGTH = 32;
const WRONG = 'Неверный номер или пароль.';

const derive = (password, salt) =>
  scryptAsync(password.normalize('NFKC'), salt, KEY_LENGTH, PARAMS);

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `${salt.toString('base64url')}.${key.toString('base64url')}`;
}

async function matches(password, stored) {
  const [salt, key] = stored.split('.').map((part) => Buffer.from(part, 'base64url'));
  return timingSafeEqual(await derive(password, salt), key);
}

export function validatePassword(input, phone) {
  const password = typeof input === 'string' ? input : '';
  if (password.length < 8 || password.length > 128) {
    throw new HttpError(400, 'Пароль должен быть не короче 8 символов.');
  }
  if (!/\p{L}/u.test(password) || !/\d/.test(password)) {
    throw new HttpError(400, 'Используйте в пароле и буквы, и цифры.');
  }
  if (password.includes(phone.slice(-10))) {
    throw new HttpError(400, 'Не используйте в пароле свой номер телефона.');
  }
  return password;
}

/** Хеши паролей в PostgreSQL. Таблица создаётся при первом обращении. */
export function createPgStore(db) {
  let ready = null;
  const init = () => {
    ready ??= db
      .query(
        `CREATE TABLE IF NOT EXISTS login_passwords (
           role text NOT NULL,
           phone text NOT NULL,
           hash text NOT NULL,
           updated_at timestamptz NOT NULL DEFAULT now(),
           PRIMARY KEY (role, phone)
         )`
      )
      .catch((error) => {
        ready = null;
        throw error;
      });
    return ready;
  };
  return {
    async get(role, phone) {
      await init();
      const { rows } = await db.query(
        'SELECT hash FROM login_passwords WHERE role = $1 AND phone = $2',
        [role, phone]
      );
      return rows[0]?.hash ?? null;
    },
    async set(role, phone, hash) {
      await init();
      await db.query(
        `INSERT INTO login_passwords (role, phone, hash) VALUES ($1, $2, $3)
         ON CONFLICT (role, phone) DO UPDATE SET hash = EXCLUDED.hash, updated_at = now()`,
        [role, phone, hash]
      );
    },
  };
}

export function connectPgStore(connectionString) {
  const pool = new pg.Pool({ connectionString, max: 3, connectionTimeoutMillis: 8000 });
  // Без обработчика обрыв простаивающего соединения уронил бы сервер.
  pool.on('error', (error) => console.error('PostgreSQL:', error.message));
  return createPgStore(pool);
}

/** Для разработки без базы: пароли живут до перезапуска. */
export function createMemoryStore() {
  const hashes = new Map();
  return {
    get: async (role, phone) => hashes.get(`${role}:${phone}`) ?? null,
    set: async (role, phone, hash) => void hashes.set(`${role}:${phone}`, hash),
  };
}

export function createPasswords({ store, now }) {
  const perAccount = createLimiter(10, 15 * 60_000, now);
  const perIp = createLimiter(60, 3_600_000, now);
  let dummy;

  const guarded = async (action) => {
    if (!store) throw new HttpError(503, 'Вход по паролю недоступен. Войдите по коду из SMS.');
    try {
      return await action();
    } catch (error) {
      console.error('Хранилище паролей:', error.message);
      throw new HttpError(503, 'Вход по паролю временно недоступен. Войдите по коду из SMS.');
    }
  };

  return {
    /** null — хранилище недоступно; вход по SMS от этого ломаться не должен. */
    async exists(role, phone) {
      try {
        return (await guarded(() => store.get(role, phone))) !== null;
      } catch {
        return null;
      }
    },

    async check({ role, phone, password, ip, allowed }) {
      if (!perIp(ip) || !perAccount(`${role}:${phone}`)) {
        throw new HttpError(429, 'Слишком много попыток. Войдите по коду из SMS или подождите 15 минут.');
      }
      const input = typeof password === 'string' ? password.slice(0, 128) : '';
      const stored = await guarded(() => store.get(role, phone));
      // Хеш считаем и для неизвестного номера: время ответа не выдаёт, есть ли пароль.
      dummy ??= hashPassword(randomBytes(16).toString('hex'));
      const ok = await matches(input, stored ?? (await dummy));
      if (!stored || !ok || !allowed) throw new HttpError(401, WRONG);
    },

    async save(role, phone, input) {
      const hash = await hashPassword(validatePassword(input, phone));
      await guarded(() => store.set(role, phone, hash));
    },
  };
}
