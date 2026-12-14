import { createServer } from 'node:http';
import { createCodes, createLimiter, createTokens, normalizePhone } from './auth.mjs';
import { HttpError } from './mydoc.mjs';
import { createPasswords } from './passwords.mjs';

const MINUTE = 60_000;
const PATIENT_SESSION = 30 * 24 * 60 * MINUTE;
const DOCTOR_SESSION = 12 * 60 * MINUTE;
const PAGING = ['limit', 'page', 'cursor'];

/** Справочники: одинаковы для всех вошедших. */
const REFERENCE = {
  branches: [],
  users: [],
  services: [],
  countries: [],
  patientsources: [],
  compilereviews: ['branch_id'],
  bookingservices: ['branch_id', 'service_ids', 'staff_id'],
  bookingstaff: ['branch_id', 'service_ids'],
  bookingavailability: ['branch_id', 'service_ids', 'staff_id', 'datetime'],
};

/** Данные пациента: owner — параметр, который сервер всегда задаёт сам. */
const PATIENT = {
  patients: { owner: 'id', params: [] },
  journal: { owner: 'patient_id', params: ['branch_id', 'day', 'rec_status'] },
  patientseeing: { owner: 'patient_id', params: ['branch_id'] },
  journalpayments: { owner: 'client_id', params: ['branch_id', 'status'] },
  paymentchecks: { owner: 'patient_id', params: ['branch_id', 'status'] },
};

/** Врач читает картотеку, журнал и осмотры; менять ничего не может. */
const DOCTOR = {
  patients: ['id'],
  journal: ['branch_id', 'patient_id', 'master_id', 'day', 'rec_status'],
  patientseeing: ['branch_id', 'patient_id'],
};

const pick = (source, keys) =>
  Object.fromEntries(
    keys
      .filter((k) => source[k] !== undefined && source[k] !== '')
      .map((k) => [k, source[k]])
  );

/** Служебные поля MyDoc приложению не нужны. */
const HIDDEN = new Set(['token', 'username']);
const publicRow = (row) =>
  row && typeof row === 'object' && !Array.isArray(row)
    ? Object.fromEntries(Object.entries(row).filter(([k]) => !HIDDEN.has(k)))
    : row;
const publicData = (payload) => ({
  ...payload,
  Data: Array.isArray(payload.Data) ? payload.Data.map(publicRow) : publicRow(payload.Data),
});

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 10_000) throw new HttpError(413, 'Слишком большой запрос.');
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // ниже общий ответ
  }
  throw new HttpError(400, 'Некорректный запрос.');
}

/** Из ИИН следуют дата рождения и пол; контрольная цифра отсекает опечатки. */
export function parseIin(input) {
  const iin = String(input ?? '');
  if (!/^\d{12}$/.test(iin)) throw new HttpError(400, 'ИИН должен содержать 12 цифр.');
  const digits = [...iin].map(Number);
  const sum = (shift) =>
    digits.slice(0, 11).reduce((acc, d, i) => acc + d * (((i + shift) % 11) + 1), 0) % 11;
  const control = sum(0) === 10 ? sum(2) : sum(0);
  const century = { 1: 18, 2: 18, 3: 19, 4: 19, 5: 20, 6: 20 }[digits[6]];
  const [, yy, month, day] = iin.match(/^(\d{2})(\d{2})(\d{2})/);
  const year = century * 100 + Number(yy);
  const date = new Date(Date.UTC(year, month - 1, day));
  const valid =
    control === digits[11] &&
    century &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === Number(day) &&
    date <= new Date();
  if (!valid) throw new HttpError(400, 'Проверьте ИИН: в номере ошибка.');
  return { cl_iin: iin, cl_dob: `${day}.${month}.${year}`, cl_sex: String(digits[6] % 2) };
}

function validateRegistration(body) {
  const name = String(body.fio ?? '').trim().replace(/\s+/g, ' ');
  if (name.length > 200 || !/^[\p{L}\-']+( [\p{L}\-']+)+$/u.test(name)) {
    throw new HttpError(400, 'Укажите фамилию и имя полностью.');
  }
  return { cl_name: name, ...parseIin(body.iin) };
}

export function createApp({
  mydoc,
  sendSms,
  passwordStore,
  secret,
  doctorPhones = {},
  demo,
  dailyLimit = 200,
  clientIpHeader = '',
  now,
}) {
  const tokens = createTokens(secret, now);
  const registrations = createLimiter(3, 24 * 60 * MINUTE, now);
  const passwords = createPasswords({ store: passwordStore, now });
  const codes = createCodes({ secret, sendSms, dailyLimit, demo, now });
  const doctors = new Map(
    Object.entries(doctorPhones).map(([id, phone]) => [normalizePhone(phone), Number(id)])
  );

  const cardsByPhone = async (phone) => {
    const tail = phone.slice(-10);
    const { Data } = await mydoc.get('/patients', { phone: tail, limit: 100 });
    return (Data ?? []).filter(
      (p) => String(p.phone ?? '').replace(/\D/g, '').slice(-10) === tail
    );
  };

  const patientSession = (card) => ({
    token: tokens.issue(
      { type: 'session', role: 'patient', id: Number(card.id) },
      PATIENT_SESSION
    ),
    role: 'patient',
    patient: publicRow(card),
  });

  const readPhoneToken = (body) => {
    const claims = tokens.read(body.phone_token, 'phone');
    if (!claims) throw new HttpError(401, 'Время вышло. Войдите заново.');
    return claims;
  };

  const readAccount = (body) => {
    const role = body.role === 'doctor' ? 'doctor' : 'patient';
    const phone = normalizePhone(body.phone);
    return { role, phone, allowed: role === 'patient' || doctors.has(phone) };
  };

  /** Номер подтверждён (кодом или паролем): врач входит сразу, пациент выбирает карту. */
  const enter = async (role, phone) => {
    if (role === 'doctor') {
      const id = doctors.get(phone);
      return {
        token: tokens.issue({ type: 'session', role, id, phone }, DOCTOR_SESSION),
        role,
        doctor_id: id,
      };
    }
    const [cards, branches] = await Promise.all([cardsByPhone(phone), mydoc.get('/branches')]);
    return {
      phone_token: tokens.issue({ type: 'phone', phone }, 15 * MINUTE),
      cards: cards.map(publicRow),
      branches: branches.Data,
    };
  };

  const authRoutes = {
    async request(body, ip) {
      const { role, phone, allowed } = readAccount(body);
      await codes.request({ role, phone, ip, allowed });
      return { ok: true };
    },

    async verify(body, ip) {
      const { role, phone } = readAccount(body);
      const { isDemo } = codes.verify({ role, phone, code: body.code, ip });
      const [result, hasPassword] = await Promise.all([
        enter(role, phone),
        // Общему демо-номеру пароль не задаём: его сменил бы любой.
        isDemo ? null : passwords.exists(role, phone),
      ]);
      if (hasPassword === null) return result;
      return {
        ...result,
        has_password: hasPassword,
        password_token: tokens.issue({ type: 'password', role, phone }, 15 * MINUTE),
      };
    },

    async login(body, ip) {
      const { role, phone, allowed } = readAccount(body);
      await passwords.check({ role, phone, password: body.password, ip, allowed });
      return enter(role, phone);
    },

    /** Задать или сменить пароль можно только сразу после кода из SMS. */
    async password(body) {
      const claims = tokens.read(body.password_token, 'password');
      if (!claims) throw new HttpError(401, 'Время вышло. Подтвердите номер по SMS ещё раз.');
      await passwords.save(claims.role, claims.phone, body.password);
      return { ok: true };
    },

    async select(body) {
      const { phone } = readPhoneToken(body);
      const card = (await cardsByPhone(phone)).find(
        (p) => Number(p.id) === Number(body.card_id)
      );
      if (!card) throw new HttpError(403, 'Эта карта оформлена на другой номер.');
      return patientSession(card);
    },

    async register(body) {
      const { phone } = readPhoneToken(body);
      const form = validateRegistration(body);
      const { Data: branches } = await mydoc.get('/branches');
      const branch = branches.find((b) => Number(b.id) === Number(body.branch_id));
      if (!branch) throw new HttpError(400, 'Выберите филиал.');

      // MyDoc на известный ИИН возвращает существующую карту. Без этой проверки
      // по чужому ИИН можно было бы войти в чужую медкарту.
      const { Data: sameIin } = await mydoc.get('/patients', { iin: form.cl_iin, limit: 100 });
      if ((sameIin ?? []).some((p) => String(p.iin) === form.cl_iin)) {
        throw new HttpError(
          409,
          'Карта с этим ИИН уже есть в клинике. Обратитесь в регистратуру, чтобы привязать номер.'
        );
      }
      const [{ Data: countries }, { Data: sources }] = await Promise.all([
        mydoc.get('/countries'),
        mydoc.get('/patientsources'),
      ]);
      const country = countries.find((c) => c.code === 'KZ');
      const source = sources.find((s) => /интернет/i.test(s.name)) ?? sources[0];
      if (!country || !source) throw new HttpError(502, 'MyDoc не вернул справочники.');

      if (!registrations(phone)) {
        throw new HttpError(429, 'На этот номер сегодня уже оформлены 3 карты. Обратитесь в регистратуру.');
      }
      const created = await mydoc.write('POST', '/patients', {}, {
        ...form,
        branch_id: Number(branch.id),
        source: source.id,
        country_id: country.id,
        cl_phone: phone,
        cl_resident: 1,
      });
      const id = Number(created.Data?.id);
      const { Data } = await mydoc.get('/patients', { id });
      const card = (Data ?? []).find((p) => Number(p.id) === id);
      if (!card) throw new HttpError(502, 'Карта создана. Войдите ещё раз.');
      return patientSession(card);
    },
  };

  function authenticate(req) {
    const bearer = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    const session = tokens.read(bearer, 'session');
    // Врач, убранный из DOCTOR_PHONES, теряет доступ сразу.
    const revoked =
      session?.role === 'doctor' && doctors.get(session.phone) !== session.id;
    if (!session || revoked) throw new HttpError(401, 'Сеанс завершён. Войдите заново.');
    return session;
  }

  function readParams(session, resource, query) {
    if (Object.hasOwn(REFERENCE, resource)) {
      return pick(query, [...REFERENCE[resource], ...PAGING]);
    }
    if (session.role === 'patient' && Object.hasOwn(PATIENT, resource)) {
      const rule = PATIENT[resource];
      return { ...pick(query, [...rule.params, ...PAGING]), [rule.owner]: session.id };
    }
    if (session.role === 'doctor' && Object.hasOwn(DOCTOR, resource)) {
      return pick(query, [...DOCTOR[resource], ...PAGING]);
    }
    throw new HttpError(403, 'Нет доступа.');
  }

  async function handleApi(req, url) {
    const session = authenticate(req);
    const [resource, id, extra] = url.pathname.slice('/api/'.length).split('/');
    if (extra !== undefined) throw new HttpError(404, 'Не найдено.');

    if (req.method === 'GET' && id === undefined) {
      const params = readParams(session, resource, Object.fromEntries(url.searchParams));
      return publicData(await mydoc.get(`/${resource}`, params));
    }
    if (resource !== 'appointments' || session.role !== 'patient') {
      throw new HttpError(403, 'Нет доступа.');
    }

    const body = await readBody(req);
    if (req.method === 'POST' && id === undefined) {
      const fields = ['branch_id', 'master_id', 'service_ids', 'day', 'time_from', 'country_id', 'source'];
      return publicData(
        await mydoc.write('POST', '/appointments', {}, {
          ...pick(body, fields),
          cl_id: session.id,
        })
      );
    }
    if (!/^\d+$/.test(id ?? '') || !['PATCH', 'DELETE'].includes(req.method)) {
      throw new HttpError(404, 'Не найдено.');
    }
    const { Data } = await mydoc.get('/journal', { id });
    const own = (Data ?? []).find(
      (r) => String(r.id) === id && Number(r.patient_id) === session.id
    );
    if (!own) throw new HttpError(404, 'Запись не найдена.');
    if (req.method === 'PATCH') {
      const fields = ['day', 'time_from', 'master_id', 'service_ids'];
      return publicData(
        await mydoc.write('PATCH', `/appointments/${id}`, {}, pick(body, fields))
      );
    }
    return publicData(
      await mydoc.write('DELETE', `/appointments/${id}`, {
        branch_id: own.branch_id,
        comment: 'Отменено в приложении',
      })
    );
  }

  let warnedNoIpHeader = false;
  function clientIp(req) {
    if (!clientIpHeader) return req.socket.remoteAddress;
    // В списке адресов последний дописал ближайший прокси; начало клиент может подделать.
    const value = String(req.headers[clientIpHeader] ?? '').split(',').at(-1).trim();
    if (!value && !warnedNoIpHeader && req.url.startsWith('/auth/')) {
      warnedNoIpHeader = true;
      console.warn(`Нет заголовка ${clientIpHeader}: лимиты считаются на всех пользователей сразу`);
    }
    return value || req.socket.remoteAddress;
  }

  async function route(req) {
    const url = new URL(req.url, 'http://localhost');
    const ip = clientIp(req);
    const action = url.pathname.match(/^\/auth\/(\w+)$/)?.[1];
    if (url.pathname === '/health') return { ok: true };
    if (action && req.method === 'POST' && Object.hasOwn(authRoutes, action)) {
      return authRoutes[action](await readBody(req), ip);
    }
    if (url.pathname.startsWith('/api/')) return handleApi(req, url);
    throw new HttpError(404, 'Не найдено.');
  }

  return createServer(async (req, res) => {
    let status = 200;
    let payload;
    try {
      payload = await route(req);
    } catch (error) {
      status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error(error);
      payload = {
        IsSuccess: false,
        Error: status === 500 ? 'Внутренняя ошибка сервера.' : error.message,
      };
    }
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(JSON.stringify(payload));
  });
}
