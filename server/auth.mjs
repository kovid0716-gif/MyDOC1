import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpError } from './mydoc.mjs';

const CODE_TTL = 5 * 60_000;
const RESEND_MS = 60_000;
const HOUR = 3_600_000;
const MAX_ATTEMPTS = 5;

export function normalizePhone(input) {
  let digits = String(input ?? '').replace(/\D/g, '');
  if (digits.length === 11 && digits[0] === '8') digits = `7${digits.slice(1)}`;
  if (digits.length === 10) digits = `7${digits}`;
  if (!/^7\d{10}$/.test(digits)) {
    throw new HttpError(400, 'Введите номер в формате +7 7XX XXX XX XX.');
  }
  return digits;
}

const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

export function createTokens(secret, now = Date.now) {
  const sign = (body) => createHmac('sha256', secret).update(body).digest('base64url');
  return {
    issue(claims, ttlMs) {
      const json = JSON.stringify({ ...claims, exp: now() + ttlMs });
      const body = Buffer.from(json).toString('base64url');
      return `${body}.${sign(body)}`;
    },
    read(token, type) {
      const [body, signature] = String(token ?? '').split('.');
      if (!body || !signature || !same(signature, sign(body))) return null;
      const claims = JSON.parse(Buffer.from(body, 'base64url').toString());
      return claims.type === type && claims.exp > now() ? claims : null;
    },
  };
}

/** Скользящее окно: не больше max событий за period на ключ. */
export function createLimiter(max, period, now = Date.now) {
  const hits = new Map();
  return (key) => {
    const t = now();
    if (hits.size > 10_000) {
      for (const [k, list] of hits) if (list.at(-1) <= t - period) hits.delete(k);
    }
    const recent = (hits.get(key) ?? []).filter((x) => x > t - period);
    if (recent.length >= max) return false;
    recent.push(t);
    hits.set(key, recent);
    return true;
  };
}

/** Одноразовые коды живут в памяти: сервер должен работать в одном экземпляре. */
export function createCodes({ secret, sendSms, dailyLimit, demo, now = Date.now }) {
  const codes = new Map();
  const perPhone = createLimiter(5, HOUR, now);
  const perIp = createLimiter(20, HOUR, now);
  const verifyPerIp = createLimiter(60, HOUR, now);
  const daily = createLimiter(dailyLimit, 24 * HOUR, now);
  const hash = (key, code) =>
    createHmac('sha256', secret).update(`${key}:${code}`).digest('hex');
  const isDemo = (role, phone) =>
    role === 'patient' && Boolean(demo) && phone === demo.phone;

  return {
    /** allowed=false: ответ тот же, но SMS не уходит — номер врача не подобрать. */
    async request({ role, phone, ip, allowed }) {
      const key = `${role}:${phone}`;
      const t = now();
      for (const [k, c] of codes) if (c.expires <= t) codes.delete(k);
      if (!perIp(ip)) {
        throw new HttpError(429, 'Слишком много запросов. Попробуйте через час.');
      }
      if (isDemo(role, phone)) return;
      const previous = codes.get(key);
      if (previous && previous.sentAt + RESEND_MS > t) {
        throw new HttpError(429, 'Код уже отправлен. Повторить можно через минуту.');
      }
      if (!perPhone(phone)) {
        throw new HttpError(429, 'Слишком много кодов на этот номер. Попробуйте через час.');
      }
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      codes.set(key, {
        hash: allowed ? hash(key, code) : null,
        sentAt: t,
        expires: t + CODE_TTL,
        attempts: 0,
      });
      if (!allowed) return;
      try {
        if (!daily('all')) throw new HttpError(503, 'Отправка SMS временно недоступна.');
        await sendSms(phone, `MyDoc: код для входа ${code}. Никому его не сообщайте.`);
      } catch (error) {
        codes.delete(key);
        throw error;
      }
    },

    verify({ role, phone, code, ip }) {
      if (!verifyPerIp(ip)) {
        throw new HttpError(429, 'Слишком много попыток. Попробуйте через час.');
      }
      if (isDemo(role, phone)) {
        if (!same(code, demo.code)) throw new HttpError(400, 'Неверный код.');
        return { isDemo: true };
      }
      const key = `${role}:${phone}`;
      const entry = codes.get(key);
      if (!entry || entry.expires <= now()) {
        throw new HttpError(400, 'Код истёк. Запросите новый.');
      }
      entry.attempts += 1;
      if (entry.attempts > MAX_ATTEMPTS) {
        throw new HttpError(429, 'Попытки закончились. Запросите новый код.');
      }
      if (!entry.hash || !same(hash(key, String(code ?? '')), entry.hash)) {
        throw new HttpError(400, 'Неверный код.');
      }
      codes.delete(key);
      return { isDemo: false };
    },
  };
}
