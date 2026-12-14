import { HttpError } from './mydoc.mjs';

const MOBIZON_URL = 'https://api.mobizon.kz/service/message/sendSmsMessage';

export function createSms(env, fetchImpl = fetch) {
  if (env.SMS_PROVIDER === 'mobizon') {
    if (!env.MOBIZON_API_KEY) throw new Error('Не задан MOBIZON_API_KEY');
    const query = new URLSearchParams({
      output: 'json',
      api: 'v1',
      apiKey: env.MOBIZON_API_KEY,
    });
    return async (phone, text) => {
      const form = new URLSearchParams({ recipient: phone, text });
      if (env.MOBIZON_FROM) form.set('from', env.MOBIZON_FROM);
      form.set('params[validity]', '60');
      let result;
      try {
        const response = await fetchImpl(`${MOBIZON_URL}?${query}`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(15_000),
        });
        result = await response.json();
      } catch {
        throw new HttpError(502, 'SMS-сервис не отвечает. Попробуйте позже.');
      }
      if (result?.code !== 0) {
        console.error('Mobizon error', result?.code, result?.message);
        throw new HttpError(502, 'Не удалось отправить SMS. Попробуйте позже.');
      }
      if (result.data?.status === 1) console.warn('Mobizon: SMS ожидает модерации');
    };
  }
  if (env.SMS_PROVIDER === 'console' && env.NODE_ENV !== 'production') {
    return async (phone, text) => console.log(`[SMS не отправлено] +${phone}: ${text}`);
  }
  throw new Error('SMS_PROVIDER: укажите mobizon (или console вне production)');
}
