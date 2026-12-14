import { createApp } from './app.mjs';
import { normalizePhone } from './auth.mjs';
import { createMyDoc } from './mydoc.mjs';
import { createSms } from './sms.mjs';

const { env } = process;
if (!env.MYDOC_TOKEN) throw new Error('Не задан MYDOC_TOKEN');
if ((env.SESSION_SECRET ?? '').length < 32) {
  throw new Error('SESSION_SECRET должен быть от 32 символов');
}
if (env.DEMO_PHONE && !/^\d{6}$/.test(env.DEMO_CODE ?? '')) {
  throw new Error('DEMO_CODE: нужно 6 цифр');
}

const port = Number(env.PORT || 8080);
createApp({
  mydoc: createMyDoc({ token: env.MYDOC_TOKEN }),
  sendSms: createSms(env),
  secret: env.SESSION_SECRET,
  doctorPhones: JSON.parse(env.DOCTOR_PHONES || '{}'),
  demo: env.DEMO_PHONE
    ? { phone: normalizePhone(env.DEMO_PHONE), code: env.DEMO_CODE }
    : undefined,
  dailyLimit: Number(env.SMS_DAILY_LIMIT || 200),
  trustProxy: env.TRUST_PROXY === '1',
}).listen(port, () => console.log(`MyDoc server: порт ${port}, SMS: ${env.SMS_PROVIDER}`));
