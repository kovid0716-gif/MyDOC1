import { createApp } from './app.mjs';
import { normalizePhone } from './auth.mjs';
import { createMyDoc } from './mydoc.mjs';
import { connectPgStore, createMemoryStore } from './passwords.mjs';
import { createSms } from './sms.mjs';

const { env } = process;
if (!env.MYDOC_TOKEN) throw new Error('Не задан MYDOC_TOKEN');
if ((env.SESSION_SECRET ?? '').length < 32) {
  throw new Error('SESSION_SECRET должен быть от 32 символов');
}
if (env.DEMO_PHONE && !/^\d{6}$/.test(env.DEMO_CODE ?? '')) {
  throw new Error('DEMO_CODE: нужно 6 цифр');
}

let doctorPhones;
try {
  doctorPhones = JSON.parse(env.DOCTOR_PHONES || '{}');
} catch {
  throw new Error('DOCTOR_PHONES: нужен формат {"437":"77010000000"}');
}

let passwordStore;
if (env.DATABASE_URL) passwordStore = connectPgStore(env.DATABASE_URL);
else if (env.NODE_ENV !== 'production') passwordStore = createMemoryStore();
else console.warn('DATABASE_URL не задан: вход по паролю выключен, работает вход по SMS');

const port = Number(env.PORT || 8080);
createApp({
  mydoc: createMyDoc({ token: env.MYDOC_TOKEN }),
  sendSms: createSms(env),
  passwordStore,
  secret: env.SESSION_SECRET,
  doctorPhones,
  demo: env.DEMO_PHONE
    ? { phone: normalizePhone(env.DEMO_PHONE), code: env.DEMO_CODE }
    : undefined,
  dailyLimit: Number(env.SMS_DAILY_LIMIT || 200),
  clientIpHeader: (env.CLIENT_IP_HEADER ?? '').toLowerCase(),
}).listen(port, () => console.log(`MyDoc server: порт ${port}, SMS: ${env.SMS_PROVIDER}`));
