import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { createApp } from './app.mjs';
import { createMyDoc } from './mydoc.mjs';
import { createMemoryStore } from './passwords.mjs';
import { createSms } from './sms.mjs';

const card = (id, phone, iin) => ({
  id, phone, iin, fio: `Пациент ${id}`, branch_id: 2, token: 'secret',
});
const JOURNAL = [
  { id: 50, patient_id: 1, branch_id: 19 },
  { id: 60, patient_id: 3, branch_id: 2 },
];
let calls;
let sms;
let base;
let clock;
let patients;
let passwordStore;
const servers = [];

beforeEach(async () => {
  calls = [];
  sms = [];
  passwordStore = createMemoryStore();
  clock = Date.now();
  patients = [
    card(1, '77010000001', '900515300123'),
    card(2, '+7 701 000 00 01', '1'),
    card(3, '77020000003', '910101300128'),
  ];
  const mydoc = {
    async get(path, params = {}) {
      calls.push(['GET', path, params]);
      if (path === '/patients') {
        return {
          IsSuccess: true,
          Data: patients.filter((p) => {
            if (params.id) return p.id === Number(params.id);
            if (params.iin) return p.iin === params.iin;
            return p.phone.replace(/\D/g, '').includes(params.phone ?? '');
          }),
        };
      }
      if (path === '/journal' && params.id) {
        return { Data: JOURNAL.filter((r) => r.id === Number(params.id)) };
      }
      if (path === '/branches') return { Data: [{ id: 2, name: 'MD' }] };
      if (path === '/countries') return { Data: [{ id: 1, code: 'KZ' }] };
      if (path === '/patientsources') return { Data: [{ id: 54, name: 'Интернет' }] };
      return { Data: [] };
    },
    async write(method, path, params, body) {
      calls.push([method, path, params, body]);
      if (path === '/patients') {
        patients.push(card(99, body.cl_phone, body.cl_iin));
        return { Data: { id: 99 } };
      }
      return { Data: { id: 7 } };
    },
  };
  const server = createApp({
    mydoc,
    passwordStore,
    secret: 'x'.repeat(32),
    now: () => clock,
    sendSms: async (phone, text) => sms.push({ phone, code: text.match(/\d{6}/)[0] }),
    doctorPhones: { 437: '+7 705 000 00 05' },
    demo: { phone: '77777888888', code: '112233' },
  }).listen(0);
  servers.push(server);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => servers.forEach((s) => { s.closeAllConnections(); s.close(); }));

const call = async (method, path, body, token) => {
  const r = await fetch(base + path, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json() };
};
const verifyPhone = async (phone, role = 'patient') => {
  assert.equal((await call('POST', '/auth/request', { phone, role })).status, 200);
  const { code } = sms.at(-1);
  return (await call('POST', '/auth/verify', { phone, role, code })).body;
};
const login = async () => {
  const { phone_token } = await verifyPhone('87010000001');
  return (await call('POST', '/auth/select', { phone_token, card_id: 1 })).body.token;
};

test('вход по SMS показывает только карты этого номера', async () => {
  const result = await verifyPhone('8 701 000 00 01');
  assert.equal(sms[0].phone, '77010000001');
  assert.deepEqual(result.cards.map((c) => c.id), [1, 2]);
  assert.equal(result.cards[0].token, undefined);
  const { phone_token } = result;
  assert.equal((await call('POST', '/auth/select', { phone_token, card_id: 3 })).status, 403);
});

test('код одноразовый, истекает и закрывается после 5 ошибок', async () => {
  const phone = '77010000001';
  const verify = async (code) => (await call('POST', '/auth/verify', { phone, code })).status;
  await verifyPhone(phone);
  assert.equal(await verify(sms[0].code), 400);
  clock += 61_000;
  await call('POST', '/auth/request', { phone });
  const wrong = sms[1].code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal(await verify(wrong), 400);
  assert.equal(await verify(sms[1].code), 429);
  clock += 61_000;
  await call('POST', '/auth/request', { phone });
  clock += 5 * 60_000 + 1;
  assert.equal(await verify(sms[2].code), 400);
});

test('частые запросы SMS ограничены', async () => {
  const request = async () =>
    (await call('POST', '/auth/request', { phone: '77010000001' })).status;
  assert.equal(await request(), 200);
  assert.equal(await request(), 429);
  for (let i = 0; i < 4; i++) {
    clock += 61_000;
    assert.equal(await request(), 200);
  }
  clock += 61_000;
  assert.equal(await request(), 429);
  assert.equal(sms.length, 5);
});

test('пациент не может прочитать чужие данные', async () => {
  const token = await login();
  for (const [path, owner] of [
    ['patients?id=3', 'id'],
    ['journal?patient_id=3', 'patient_id'],
    ['patientseeing?patient_id=3', 'patient_id'],
    ['journalpayments?client_id=3', 'client_id'],
    ['paymentchecks?patient_id=3', 'patient_id'],
  ]) {
    assert.equal((await call('GET', `/api/${path}&phone=7702`, null, token)).status, 200);
    assert.equal(calls.at(-1)[2][owner], 1);
    assert.equal(calls.at(-1)[2].phone, undefined);
  }
  for (const path of ['cashboxes', 'payments', 'constructor', 'journaldatalog']) {
    assert.equal((await call('GET', `/api/${path}`, null, token)).status, 403);
  }
});

test('без токена, с подделкой и после срока доступа нет', async () => {
  const token = await login();
  const [body, signature] = token.split('.');
  const claims = JSON.parse(Buffer.from(body, 'base64url'));
  const forged = Buffer.from(JSON.stringify({ ...claims, id: 3 })).toString('base64url');
  const { phone_token } = await verifyPhone('77020000003');
  for (const bad of [undefined, 'a.b', `${forged}.${signature}`, phone_token]) {
    assert.equal((await call('GET', '/api/branches', null, bad)).status, 401);
  }
  clock += 31 * 24 * 3_600_000;
  assert.equal((await call('GET', '/api/branches', null, token)).status, 401);
});

test('запись создаётся на себя, чужую отменить или перенести нельзя', async () => {
  const token = await login();
  const form = { branch_id: 2, cl_id: 3, cl_name: 'x', day: '2026-12-20' };
  await call('POST', '/api/appointments', form, token);
  assert.deepEqual(calls.at(-1)[3], { branch_id: 2, day: '2026-12-20', cl_id: 1 });
  const writes = () => calls.filter((c) => c[0] !== 'GET').length;
  const before = writes();
  assert.equal((await call('DELETE', '/api/appointments/60', null, token)).status, 404);
  assert.equal((await call('PATCH', '/api/appointments/60', { day: 'x' }, token)).status, 404);
  assert.equal(writes(), before);
  assert.equal((await call('DELETE', '/api/appointments/50', null, token)).status, 200);
  assert.equal(calls.at(-1)[2].branch_id, 19);
});

test('врач входит только со своего номера и ничего не меняет', async () => {
  const unknown = { phone: '77060000006', role: 'doctor' };
  assert.equal((await call('POST', '/auth/request', unknown)).status, 200);
  assert.equal(sms.length, 0);
  const { token, doctor_id } = await verifyPhone('77050000005', 'doctor');
  assert.equal(doctor_id, 437);
  assert.equal((await call('GET', '/api/journal?patient_id=3', null, token)).status, 200);
  assert.equal(calls.at(-1)[2].patient_id, '3');
  assert.equal((await call('DELETE', '/api/appointments/50', null, token)).status, 403);
  assert.equal((await call('GET', '/api/journalpayments?client_id=3', null, token)).status, 403);
});

test('регистрация не отдаёт чужую карту по ИИН', async () => {
  const { phone_token } = await verifyPhone('77030000009');
  const form = {
    phone_token, fio: 'Серик Айдана', iin: '910101300128', branch_id: 2,
  };
  const register = (changes) => call('POST', '/auth/register', { ...form, ...changes });
  assert.equal((await register({})).status, 409);
  assert.equal((await register({ iin: '950305400121' })).status, 400);
  assert.equal((await register({ fio: 'Серик' })).status, 400);
  assert.equal(calls.some((c) => c[0] === 'POST'), false);
  const ok = await register({ iin: '950305400120' });
  assert.equal(ok.body.patient.id, 99);
  const sent = calls.find((c) => c[0] === 'POST')[3];
  assert.equal(sent.cl_phone, '77030000009');
  assert.equal(sent.cl_dob, '05.03.1995');
  assert.equal(sent.cl_sex, '0');
  const own = await call('GET', '/api/patients', null, ok.body.token);
  assert.equal(own.body.Data[0].id, 99);
});

test('демо-код действует только для демо-номера пациента', async () => {
  const verify = async (phone, role) =>
    (await call('POST', '/auth/verify', { phone, code: '112233', role })).status;
  assert.equal(await verify('77777888888'), 200);
  assert.equal(await verify('77010000001'), 400);
  assert.equal(await verify('77777888888', 'doctor'), 400);
});

const PASSWORD = 'Верный-пароль-7';
const signIn = (phone, password, role) => call('POST', '/auth/login', { phone, password, role });

test('пароль задаётся после SMS и открывает только свои карты', async () => {
  const phone = '77010000001';
  const first = await verifyPhone(phone);
  assert.equal(first.has_password, false);
  const set = (password, password_token = first.password_token) =>
    call('POST', '/auth/password', { password_token, password });
  for (const weak of ['корот1', 'толькобуквы', '1234567890', 'a7010000001', undefined, 5]) {
    assert.equal((await set(weak)).status, 400);
  }
  assert.equal((await set(PASSWORD, first.phone_token)).status, 401);
  assert.equal((await set(PASSWORD)).status, 200);
  assert.ok(!(await passwordStore.get('patient', phone)).includes(PASSWORD));

  const ok = await signIn('8 701 000 00 01', PASSWORD);
  assert.deepEqual(ok.body.cards.map((c) => c.id), [1, 2]);
  assert.equal(ok.body.password_token, undefined);
  const { phone_token } = ok.body;
  assert.equal((await call('POST', '/auth/select', { phone_token, card_id: 1 })).status, 200);
  assert.equal((await call('POST', '/auth/select', { phone_token, card_id: 3 })).status, 403);

  const wrong = await signIn(phone, 'Неверный-пароль-7');
  const unknown = await signIn('77020000003', PASSWORD);
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong, unknown);
  assert.equal((await signIn(phone, undefined)).status, 401);
});

test('подбор пароля ограничен, вход по SMS при этом работает', async () => {
  const phone = '77010000001';
  const { password_token } = await verifyPhone(phone);
  await call('POST', '/auth/password', { password_token, password: PASSWORD });
  for (let i = 0; i < 10; i++) assert.equal((await signIn(phone, `bad${i}`)).status, 401);
  assert.equal((await signIn(phone, PASSWORD)).status, 429);
  clock += 61_000;
  assert.equal((await verifyPhone(phone)).has_password, true);
  clock += 15 * 60_000;
  assert.equal((await signIn(phone, PASSWORD)).status, 200);
});

test('пароль пациента не открывает кабинет врача', async () => {
  const phone = '77050000005';
  const patient = await verifyPhone(phone);
  await call('POST', '/auth/password', { password_token: patient.password_token, password: PASSWORD });
  assert.equal((await signIn(phone, PASSWORD, 'doctor')).status, 401);
  const doctor = await verifyPhone(phone, 'doctor');
  await call('POST', '/auth/password', { password_token: doctor.password_token, password: 'Врачебный-9' });
  const ok = await signIn(phone, 'Врачебный-9', 'doctor');
  assert.equal(ok.body.doctor_id, 437);
  assert.equal((await call('GET', '/api/patients', null, ok.body.token)).status, 200);
  // Номер убрали из списка врачей: пароль в базе остался, но не действует.
  await passwordStore.set('doctor', '77060000006', await passwordStore.get('doctor', phone));
  assert.equal((await signIn('77060000006', 'Врачебный-9', 'doctor')).status, 401);
});

test('сбой базы не мешает входу по SMS, демо-номеру пароль не задать', async () => {
  passwordStore.get = async () => { throw new Error('база недоступна'); };
  const result = await verifyPhone('77010000001');
  assert.equal(result.cards.length, 2);
  assert.equal(result.password_token, undefined);
  assert.equal((await signIn('77010000001', PASSWORD)).status, 503);
  const demo = await call('POST', '/auth/verify', { phone: '77777888888', code: '112233' });
  assert.equal(demo.status, 200);
  assert.equal(demo.body.password_token, undefined);
});

test('лимит считается по заголовку IP от прокси, подделка начала списка не помогает', async () => {
  const server = createApp({
    mydoc: {}, secret: 'x'.repeat(32), sendSms: async () => {}, clientIpHeader: 'x-forwarded-for',
  }).listen(0);
  servers.push(server);
  await new Promise((r) => server.once('listening', r));
  const request = async (n, forwarded) =>
    (await fetch(`http://127.0.0.1:${server.address().port}/auth/request`, {
      method: 'POST',
      headers: { 'X-Forwarded-For': forwarded },
      body: JSON.stringify({ phone: `770100001${String(n).padStart(2, '0')}` }),
    })).status;
  for (let i = 0; i < 20; i++) assert.equal(await request(i, `1.1.1.${i}, 9.9.9.9`), 200);
  assert.equal(await request(20, '2.2.2.2, 9.9.9.9'), 429);
  assert.equal(await request(21, '8.8.8.8'), 200);
});

test('Mobizon: формат запроса и ошибка', async () => {
  let sent;
  const reply = (code) => async (url, init) => {
    sent = { url, body: init.body };
    return { json: async () => ({ code, data: { status: 2 } }) };
  };
  const env = { SMS_PROVIDER: 'mobizon', MOBIZON_API_KEY: 'k&y' };
  await createSms(env, reply(0))('77010000001', 'код 123456');
  assert.match(sent.url, /^https:\/\/api\.mobizon\.kz\/.*apiKey=k%26y$/);
  assert.equal(sent.body.get('recipient'), '77010000001');
  await assert.rejects(createSms(env, reply(1))('7', 'x'));
  assert.throws(() => createSms({ SMS_PROVIDER: 'console', NODE_ENV: 'production' }));
});

test('очередь MyDoc держит паузу и кэширует справочники', async () => {
  const times = [];
  const mydoc = createMyDoc({
    token: 't',
    intervalMs: 50,
    fetchImpl: async () => {
      times.push(Date.now());
      return { ok: true, status: 200, json: async () => ({ IsSuccess: true, Data: [] }) };
    },
  });
  await Promise.all([
    mydoc.get('/branches'), mydoc.get('/branches'), mydoc.get('/journal'), mydoc.get('/journal'),
  ]);
  assert.equal(times.length, 3);
  assert.ok(times[1] - times[0] >= 45 && times[2] - times[1] >= 45);
});
