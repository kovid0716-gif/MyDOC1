const BASE_URL = 'https://api.my-doc.kz/api';
const INTERVAL_MS = 2100; // лимит MyDoc: один запрос в 2 секунды
const TIMEOUT_MS = 20_000;
const MAX_QUEUE = 40;
const CACHE_MS = 10 * 60_000;
const CACHEABLE = new Set([
  '/branches',
  '/compilereviews',
  '/users',
  '/services',
  '/countries',
  '/patientsources',
]);

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Единственная очередь к MyDoc: лимит общий для всех пользователей приложения. */
export function createMyDoc({ token, fetchImpl = fetch, intervalMs = INTERVAL_MS }) {
  let tail = Promise.resolve();
  let pending = 0;
  let lastAt = 0;
  const cache = new Map();

  async function send(method, path, params, body) {
    const query = new URLSearchParams(params).toString();
    let response;
    let data;
    try {
      response = await fetchImpl(`${BASE_URL}${path}${query ? `?${query}` : ''}`, {
        method,
        headers: {
          Authorization: token,
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      data = await response.json();
    } catch {
      throw new HttpError(502, 'MyDoc не отвечает. Обновите данные и попробуйте ещё раз.');
    }
    if (response.status === 401 || response.status === 403) {
      // 401 приложению значил бы «войдите заново», а проблема в токене сервера.
      throw new HttpError(502, 'MyDoc отклонил запрос сервера.');
    }
    if (!response.ok || data?.IsSuccess === false) {
      throw new HttpError(
        response.ok ? 422 : response.status,
        String(data?.Error ?? 'Ошибка MyDoc')
      );
    }
    return data;
  }

  function enqueue(task) {
    if (pending >= MAX_QUEUE) {
      throw new HttpError(503, 'Сервис перегружен. Попробуйте через минуту.');
    }
    pending += 1;
    const run = tail.then(async () => {
      const wait = lastAt + intervalMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      try {
        return await task();
      } finally {
        lastAt = Date.now();
        pending -= 1;
      }
    });
    tail = run.catch(() => undefined);
    return run;
  }

  return {
    async get(path, params = {}) {
      if (!CACHEABLE.has(path)) return enqueue(() => send('GET', path, params));
      const key = `${path}?${new URLSearchParams(params)}`;
      const hit = cache.get(key);
      if (hit && hit.expires > Date.now()) return hit.value;
      const value = enqueue(() => send('GET', path, params));
      cache.set(key, { value, expires: Date.now() + CACHE_MS });
      value.catch(() => cache.delete(key));
      if (cache.size > 500) cache.delete(cache.keys().next().value);
      return value;
    },
    async write(method, path, params, body) {
      return enqueue(() => send(method, path, params, body));
    },
  };
}
