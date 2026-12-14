import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AppointmentJournalItem,
  BookingAvailabilityResult,
  BookingService,
  BookingSlot,
  BookingStaffMember,
  BranchPatient,
  Branch,
  Country,
  CreateAppointmentPayload,
  DoctorUser,
  JournalPayment,
  Patient,
  PatientSeeingDetailItem,
  PatientSeeingGroup,
  PatientSeeingRecord,
  PatientSource,
  PaymentCheck,
} from '../types/mydoc';
import {
  formatAlmatyDate,
  formatAlmatyDateTime,
  formatSecondsOfDay,
  formatShortTime,
  formatUnixDayToAlmaty,
  normalizeDigits,
  parseTimeToSecondsOfDay,
} from '../utils/almatyDate';

const BASE_URL = 'https://api.my-doc.kz/api';
const API_TOKEN = 'test-hkt-4c3a-8f1e-5d7c-9a2b4e6fqwee';
const MIN_REQUEST_INTERVAL_MS = 2100;

const CACHE_PREFIX = '@mydoc_cache_v5_';
// Справочники (филиалы, врачи, услуги) меняются редко; записи, пациенты и
// осмотры не кэшируются и всегда запрашиваются с сервера.
const CACHE_TTL_MS = 1000 * 60 * 60 * 6;
const REQUEST_TIMEOUT_MS = 20_000;
const PAGE_LIMIT = 100;
const MAX_PAGES = 20;

export interface QueueStatus {
  isSyncing: boolean;
  pendingCount: number;
}

type QueueListener = (status: QueueStatus) => void;

interface QueueTask<T> {
  execute: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

class ApiQueue {
  private queue: QueueTask<unknown>[] = [];
  private isProcessing = false;
  private lastCallTimestamp = 0;
  private listeners = new Set<QueueListener>();

  subscribe(listener: QueueListener): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getStatus(): QueueStatus {
    return {
      isSyncing: this.isProcessing || this.queue.length > 0,
      pendingCount: this.queue.length + (this.isProcessing ? 1 : 0),
    };
  }

  private notify() {
    const status = this.getStatus();
    this.listeners.forEach((cb) => cb(status));
  }

  enqueue<T>(execute: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        execute,
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.notify();
      if (!this.isProcessing) {
        void this.processNext();
      }
    });
  }

  private async processNext(): Promise<void> {
    if (this.queue.length === 0) {
      this.isProcessing = false;
      this.notify();
      return;
    }

    this.isProcessing = true;
    this.notify();

    const task = this.queue.shift();
    if (!task) {
      this.isProcessing = false;
      this.notify();
      return;
    }

    const now = Date.now();
    const elapsed = now - this.lastCallTimestamp;
    if (this.lastCallTimestamp > 0 && elapsed < MIN_REQUEST_INTERVAL_MS) {
      const waitMs = MIN_REQUEST_INTERVAL_MS - elapsed;
      await new Promise((r) => setTimeout(r, waitMs));
    }

    try {
      this.lastCallTimestamp = Date.now();
      const result = await task.execute();
      task.resolve(result);
    } catch (error) {
      task.reject(error);
    } finally {
      this.lastCallTimestamp = Date.now();
      await this.processNext();
    }
  }
}

export const apiQueue = new ApiQueue();

async function queuedRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
  } = {}
): Promise<T> {
  const { method = 'GET', body } = options;
  const url = `${BASE_URL}${path}`;

  return apiQueue.enqueue(async () => {
    const headers: Record<string, string> = {
      Authorization: API_TOKEN,
      Accept: 'application/json',
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response: Response;
    let text: string;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      text = await response.text();
    } catch {
      throw new Error(
        method === 'GET'
          ? 'Нет связи с сервером MyDoc. Проверьте интернет и нажмите «Обновить».'
          : 'Нет ответа от сервера MyDoc. Обновите список записей, прежде чем повторять действие.'
      );
    } finally {
      clearTimeout(timer);
    }

    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    if (!response.ok) {
      const errObj = parsed as Record<string, unknown> | null;
      const msg =
        (errObj && (errObj.Error || errObj.message || errObj.error || errObj.detail)) ||
        `HTTP ${response.status}: ${response.statusText}`;
      throw new Error(String(msg));
    }

    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      if (obj.IsSuccess === false) {
        throw new Error(String(obj.Error || 'Ошибка API MyDoc'));
      }
    }

    return parsed as T;
  });
}

function unwrapDataNode(raw: unknown): unknown {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    return obj.Data ?? obj.data ?? obj.items ?? obj.results ?? obj.list ?? obj;
  }
  return null;
}

function extractArray(raw: unknown): Record<string, unknown>[] {
  const node = unwrapDataNode(raw);
  if (Array.isArray(node)) return node as Record<string, unknown>[];
  if (node && typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    const candidate =
      obj.Data ?? obj.data ?? obj.items ?? obj.services ?? obj.slots ?? obj.list;
    if (Array.isArray(candidate)) return candidate as Record<string, unknown>[];
    if ('id' in obj || 'cl_id' in obj || 'patient_id' in obj) {
      return [obj];
    }
  }
  return [];
}

function getPagination(raw: unknown): Record<string, unknown> {
  const node = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).Pagination : null;
  return node && typeof node === 'object' ? (node as Record<string, unknown>) : {};
}

/** Загружает все страницы списка: и курсорную, и офсетную пагинацию MyDoc. */
async function fetchAll(
  path: string,
  params: Record<string, string | number | undefined> = {}
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  let cursor: string | undefined;
  let page = 1;
  for (let i = 0; i < MAX_PAGES; i++) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined) query.set(key, String(value));
    });
    query.set('limit', String(PAGE_LIMIT));
    if (cursor) query.set('cursor', cursor);
    else if (page > 1) query.set('page', String(page));

    const raw = await queuedRequest<unknown>(`${path}?${query.toString()}`);
    rows.push(...extractArray(raw));

    const pagination = getPagination(raw);
    if (pagination.HasMore === true && pagination.NextCursor) {
      cursor = String(pagination.NextCursor);
    } else if (Number(pagination.TotalPages ?? 0) > page) {
      page += 1;
    } else {
      break;
    }
  }
  return rows;
}

const inFlight = new Map<string, Promise<unknown>>();

async function getCachedOrFetch<T>(
  cacheKey: string,
  fetcher: () => Promise<T>,
  forceRefresh = false
): Promise<T> {
  const fullKey = `${CACHE_PREFIX}${cacheKey}`;
  if (!forceRefresh) {
    try {
      const cached = await AsyncStorage.getItem(fullKey);
      if (cached) {
        const parsed = JSON.parse(cached) as { timestamp: number; data: T };
        if (Date.now() - parsed.timestamp < CACHE_TTL_MS) {
          return parsed.data;
        }
      }
    } catch {
      // Ignore cache read error
    }
  }

  // Параллельные экраны ждут один и тот же запрос, а не дублируют его в очереди.
  const pending = inFlight.get(fullKey);
  if (pending) return pending as Promise<T>;
  const request = fetcher();
  inFlight.set(fullKey, request);
  let fresh: T;
  try {
    fresh = await request;
  } finally {
    inFlight.delete(fullKey);
  }
  try {
    await AsyncStorage.setItem(
      fullKey,
      JSON.stringify({ timestamp: Date.now(), data: fresh })
    );
  } catch {
    // Ignore cache write error
  }
  return fresh;
}

function mapPatient(r: Record<string, unknown>): Patient {
  const fio = String(
    r.fio ||
      r.fullname ||
      r.full_name ||
      [r.surname, r.name, r.patronymic].filter(Boolean).join(' ') ||
      `Пациент #${r.id ?? ''}`
  ).trim();
  return {
    id: Number(r.id ?? r.cl_id ?? r.patient_id ?? 0),
    fio,
    phone: String(r.phone ?? r.mobile ?? r.tel ?? ''),
    iin: String(r.iin ?? r.pin ?? ''),
    branch_id: r.branch_id ? Number(r.branch_id) : undefined,
    birth_date: r.dob ? String(r.dob) : r.birth_date ? String(r.birth_date) : undefined,
    email: r.email ? String(r.email) : undefined,
    sex: r.sex === null || r.sex === undefined || r.sex === '' ? undefined : Number(r.sex),
    address: [r.address, r.flat_num].filter(Boolean).map(String).join(', ') || undefined,
    registered_at: Number(r.createdate ?? 0) > 0
      ? formatUnixDayToAlmaty(Number(r.createdate))
      : undefined,
  };
}

function parseServiceDurationMinutes(r: Record<string, unknown>): number | undefined {
  const keys = [
    'duration',
    'seance_length',
    'time_duration',
    'service_time',
    'duration_minutes',
    'minutes',
    'time',
    'length',
  ];
  for (const key of keys) {
    const raw = r[key];
    if (raw === undefined || raw === null) continue;
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      return raw >= 300 ? Math.max(1, Math.round(raw / 60)) : raw;
    }
    const s = String(raw).trim();
    if (!s) continue;
    if (/^\d+$/.test(s)) {
      const n = Number(s);
      if (n > 0) return n >= 300 ? Math.max(1, Math.round(n / 60)) : n;
    }
    const m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (m) {
      const total = Number(m[1]) * 60 + Number(m[2]);
      if (total > 0) return total;
    }
  }
  return undefined;
}

function cleanHtmlText(input: string): string {
  return input
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Разбирает PHP serialize(); длины строк в нём заданы в байтах UTF-8. */
function phpUnserialize(input: string): unknown {
  let pos = 0;
  const readUntil = (stop: string): string => {
    const end = input.indexOf(stop, pos);
    if (end < 0) throw new Error('Повреждённый протокол');
    const part = input.slice(pos, end);
    pos = end + stop.length;
    return part;
  };
  const readBytes = (length: number): string => {
    const start = pos;
    let bytes = 0;
    while (bytes < length && pos < input.length) {
      const code = input.codePointAt(pos) ?? 0;
      bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
      pos += code > 0xffff ? 2 : 1;
    }
    return input.slice(start, pos);
  };
  const readValue = (): unknown => {
    const type = input[pos];
    pos += 2;
    if (type === 'N') return null;
    if (type === 'i' || type === 'd' || type === 'b') return Number(readUntil(';'));
    if (type === 's') {
      const value = readBytes(Number(readUntil(':"')));
      pos += 2; // закрывающие ";
      return value;
    }
    if (type === 'a') {
      const count = Number(readUntil(':{'));
      const result: Record<string, unknown> = {};
      for (let i = 0; i < count; i++) {
        const key = String(readValue());
        result[key] = readValue();
      }
      pos += 1; // }
      return result;
    }
    throw new Error('Неизвестный формат протокола');
  };
  return readValue();
}

/**
 * Поля протокола: [0] — подпись, [1] — тип, [2] — шаблон, [5] — значение врача.
 * Незаполненное поле пропускаем: текст шаблона нельзя выдавать за заключение.
 */
function parsePhpSerializedEntries(serialized: string): PatientSeeingDetailItem[] {
  let rows: unknown;
  try {
    rows = phpUnserialize(serialized);
  } catch {
    return [{ value: 'Не удалось прочитать раздел протокола' }];
  }
  return Object.values((rows ?? {}) as Record<string, unknown>).flatMap((entry) => {
    const row = (entry ?? {}) as Record<string, unknown>;
    const raw = cleanHtmlText(String(row['5'] ?? ''));
    const parts = raw.split('|').map((part) => part.trim()).filter(Boolean);
    const value = row['1'] === 'mkb' ? parts[0] ?? '' : parts.join(', ');
    if (!value || value === '0') return [];
    return [{ label: cleanHtmlText(String(row['0'] ?? '')) || undefined, value }];
  });
}

const NON_MEDICAL_POSITION = /^(администратор|оператор)/i;

export const mydocApi = {
  async clearCache(): Promise<void> {
    try {
      const keys = await AsyncStorage.getAllKeys();
      const cacheKeys = keys.filter((k) => k.startsWith('@mydoc_cache_'));
      if (cacheKeys.length > 0) {
        await AsyncStorage.multiRemove(cacheKeys);
      }
    } catch {
      // Ignore cache clear failure
    }
  },

  async getBranches(forceRefresh = false): Promise<Branch[]> {
    return getCachedOrFetch(
      'branches',
      async () => {
        const raw = await queuedRequest<unknown>('/branches');
        return extractArray(raw).map((r) => ({
          id: Number(r.id),
          name: String(r.name ?? r.title ?? `Филиал #${r.id}`),
          address: r.address
            ? String(r.address)
            : r.short_name
            ? String(r.short_name)
            : undefined,
          phone: r.phone ? String(r.phone) : undefined,
        }));
      },
      forceRefresh
    );
  },

  /**
   * Врачи клиник. /compilereviews отдаёт действующих сотрудников, которые ведут
   * приём в конкретном филиале, вместе с должностью. /userpositions для этого не
   * подходит: второй филиал в нём отсутствует, хотя врачи там принимают.
   */
  async getUsers(forceRefresh = false): Promise<DoctorUser[]> {
    return getCachedOrFetch(
      'doctors',
      async () => {
        const branches = await mydocApi.getBranches(forceRefresh);
        const doctors = new Map<number, DoctorUser>();
        for (const branch of branches) {
          const raw = await queuedRequest<unknown>(`/compilereviews?branch_id=${branch.id}`);
          extractArray(raw).forEach((r) => {
            const id = Number(r.id ?? 0);
            const fullname = String(r.fullname ?? '').trim();
            const position = String(r.position ?? '').trim();
            if (!id || !fullname || NON_MEDICAL_POSITION.test(position)) return;
            const known = doctors.get(id);
            if (!known) {
              doctors.set(id, {
                id,
                fullname,
                position: position || undefined,
                branch_ids: [branch.id],
              });
            } else if (!known.branch_ids.includes(branch.id)) {
              known.branch_ids.push(branch.id);
            }
          });
        }
        return Array.from(doctors.values()).sort((a, b) =>
          a.fullname.localeCompare(b.fullname, 'ru')
        );
      },
      forceRefresh
    );
  },

  /** Имена всех сотрудников, включая администраторов: они тоже ведут осмотры. */
  async getStaffNames(forceRefresh = false): Promise<Record<number, string>> {
    return getCachedOrFetch(
      'staff_names',
      async () => {
        const names: Record<number, string> = {};
        (await fetchAll('/users')).forEach((r) => {
          const name = String(r.fullname ?? '').trim();
          if (name) names[Number(r.id)] = name;
        });
        return names;
      },
      forceRefresh
    );
  },

  async getCountries(forceRefresh = false): Promise<Country[]> {
    return getCachedOrFetch(
      'countries',
      async () => {
        const raw = await queuedRequest<unknown>('/countries');
        return extractArray(raw).map((r) => ({
          id: Number(r.id ?? 1),
          name: String(r.name ?? r.title ?? 'Казахстан'),
        }));
      },
      forceRefresh
    );
  },

  async getPatientSources(forceRefresh = false): Promise<PatientSource[]> {
    return getCachedOrFetch(
      'patientsources',
      async () => {
        const raw = await queuedRequest<unknown>('/patientsources');
        return extractArray(raw).map((r) => ({
          id: Number(r.id ?? 53),
          name: String(r.name ?? r.title ?? 'Мобильное приложение'),
        }));
      },
      forceRefresh
    );
  },

  /** Все карты с этим номером: в MyDoc один телефон бывает у нескольких пациентов. */
  async findPatientsByPhone(phoneInput: string): Promise<Patient[]> {
    const tail10 = normalizeDigits(phoneInput).slice(-10);
    if (tail10.length !== 10) return [];
    const rows = await fetchAll('/patients', { phone: tail10 });
    return rows
      .map(mapPatient)
      .filter((p) => normalizeDigits(p.phone).slice(-10) === tail10);
  },

  async findPatientByIin(iinInput: string): Promise<Patient | null> {
    const iin = normalizeDigits(iinInput);
    if (iin.length !== 12) return null;
    const rows = await fetchAll('/patients', { iin });
    return rows.map(mapPatient).find((p) => normalizeDigits(p.iin) === iin) ?? null;
  },

  async getPatientById(patientId: number): Promise<Patient | null> {
    const raw = await queuedRequest<unknown>(`/patients?id=${patientId}`);
    return extractArray(raw).map(mapPatient).find((p) => p.id === patientId) ?? null;
  },

  async getPatientsList(): Promise<Patient[]> {
    return (await fetchAll('/patients')).map(mapPatient);
  },

  /**
   * Картотека филиала: пациенты, зарегистрированные в филиале, и те, кто был в нём
   * на приёме. Карта у подписчика общая, поэтому во втором филиале пациенты
   * находятся только через журнал.
   */
  async getBranchPatients(branchId: number): Promise<BranchPatient[]> {
    const [patients, journal] = await Promise.all([
      mydocApi.getPatientsList(),
      fetchAll('/journal', { branch_id: branchId, rec_status: 1 }),
    ]);
    const visits = new Map<number, { count: number; last: string }>();
    const today = formatAlmatyDate();
    journal.forEach((r) => {
      const pid = Number(r.patient_id ?? 0);
      if (!pid) return;
      const day = formatUnixDayToAlmaty(Number(r.day ?? 0));
      const entry = visits.get(pid) ?? { count: 0, last: '' };
      entry.count += 1;
      if (day <= today && day > entry.last) entry.last = day;
      visits.set(pid, entry);
    });
    return patients
      .filter((p) => p.branch_id === branchId || visits.has(p.id))
      .map((p) => ({
        ...p,
        visits_count: visits.get(p.id)?.count ?? 0,
        last_visit: visits.get(p.id)?.last || undefined,
      }))
      .sort(
        (a, b) =>
          (b.last_visit ?? '').localeCompare(a.last_visit ?? '') ||
          a.fio.localeCompare(b.fio, 'ru')
      );
  },

  async getJournal(params: {
    branch_id?: number;
    patient_id?: number;
    master_id?: number;
    day?: string;
  }): Promise<AppointmentJournalItem[]> {
    const [rawItems, staffNames, services, patients] = await Promise.all([
      fetchAll('/journal', params),
      mydocApi.getStaffNames().catch((): Record<number, string> => ({})),
      mydocApi.getServicesCatalog().catch(() => [] as BookingService[]),
      params.master_id !== undefined
        ? mydocApi.getPatientsList().catch(() => [] as Patient[])
        : Promise.resolve([] as Patient[]),
    ]);
    const servicesMap = new Map(services.map((s) => [s.id, s]));
    const patientsMap = new Map(patients.map((p) => [p.id, p]));

    return rawItems.map((r) => {
      const details = (
        Array.isArray(r.details) ? (r.details as Record<string, unknown>[]) : []
      ).filter((d) => Number(d.detail_status ?? 1) === 1);
      const serviceIds = details
        .map((d) => Number(d.service_id ?? 0))
        .filter((id) => id > 0);
      const serviceNames = serviceIds.map(
        (id) => servicesMap.get(id)?.name ?? `Услуга #${id}`
      );
      const masterId = Number(r.master_id ?? 0) || undefined;
      const patientId = Number(r.patient_id ?? 0) || undefined;
      const patient = patientId ? patientsMap.get(patientId) : undefined;
      const comment = String(r.comment ?? '').trim();

      return {
        id: Number(r.id ?? 0),
        branch_id: Number(r.branch_id ?? params.branch_id ?? 0),
        patient_id: patientId,
        patient_name: patient?.fio,
        patient_phone: patient?.phone,
        master_id: masterId,
        doctor_name: masterId ? staffNames[masterId] : undefined,
        service_ids: serviceIds,
        service_name: Array.from(new Set(serviceNames)).join(', ') || undefined,
        day: formatUnixDayToAlmaty(Number(r.day ?? 0)),
        time_from: formatSecondsOfDay(Number(r.timefrom ?? 0)),
        time_to: r.timeto ? formatSecondsOfDay(Number(r.timeto)) : undefined,
        status: Number(r.status ?? 1),
        is_cancelled: Number(r.rec_status ?? 1) === 0,
        // «Api» — служебная отметка, которую MyDoc ставит записям из приложения.
        comment: comment && comment !== 'Api' ? comment : undefined,
        price: details.length
          ? details.reduce((sum, d) => sum + Number(d.cost ?? 0), 0)
          : undefined,
      };
    });
  },

  /** Полный справочник услуг всех доступных филиалов. */
  async getServicesCatalog(forceRefresh = false): Promise<BookingService[]> {
    return getCachedOrFetch(
      'services_catalog',
      async () =>
        (await fetchAll('/services')).map((r) => ({
          id: Number(r.id ?? 0),
          name: cleanHtmlText(String(r.name ?? `Услуга #${r.id}`)),
          price: r.cost !== undefined ? Number(r.cost) : undefined,
          duration: parseServiceDurationMinutes(r),
          branch_id: r.branch_id ? Number(r.branch_id) : undefined,
        })),
      forceRefresh
    );
  },

  /** Услуги, на которые сейчас есть свободные окна. Не кэшируется. */
  async getBookingServices(branchId: number): Promise<BookingService[]> {
    const raw = await queuedRequest<unknown>(`/bookingservices?branch_id=${branchId}`);
    const node = (unwrapDataNode(raw) ?? {}) as Record<string, unknown>;
    const categories = new Map(
      (Array.isArray(node.categories) ? (node.categories as Record<string, unknown>[]) : []).map(
        (c) => [Number(c.id), String(c.name ?? '')]
      )
    );
    const services = Array.isArray(node.services)
      ? (node.services as Record<string, unknown>[])
      : [];
    return services.map((r) => ({
      id: Number(r.id ?? 0),
      name: String(r.name ?? `Услуга #${r.id}`),
      category_id: Number(r.cat_id ?? 0) || undefined,
      category_name: categories.get(Number(r.cat_id ?? 0)) || undefined,
      price: r.cost !== undefined ? Number(r.cost) : undefined,
      min_price: r.minCost !== undefined ? Number(r.minCost) : undefined,
      max_price: r.maxCost !== undefined ? Number(r.maxCost) : undefined,
      duration: parseServiceDurationMinutes(r),
      branch_id: branchId,
      first_date: r.first_date ? String(r.first_date) : undefined,
    }));
  },

  async getBookingStaff(branchId: number, serviceId: number): Promise<BookingStaffMember[]> {
    const raw = await queuedRequest<unknown>(
      `/bookingstaff?branch_id=${branchId}&service_ids=${serviceId}`
    );
    return extractArray(raw).map((r) => ({
      id: Number(r.id ?? r.staff_id ?? r.master_id ?? 0),
      fullname: String(r.fullname ?? r.name ?? r.fio ?? `Врач #${r.id}`),
      specialty: r.position ? String(r.position) : undefined,
      branch_id: branchId,
      price: r.cost === null || r.cost === undefined ? undefined : Number(r.cost),
      duration: parseServiceDurationMinutes(r),
    }));
  },

  async getBookingAvailabilityWithDates(
    branchId: number,
    serviceIds: number | number[],
    staffId: number,
    datetime: string,
    serviceDurationMinutes?: number
  ): Promise<BookingAvailabilityResult> {
    const cleanDay = datetime.trim().slice(0, 10);
    const ids = Array.isArray(serviceIds) ? serviceIds.join(',') : String(serviceIds);
    const nowHHMM = formatAlmatyDateTime().slice(11, 16);
    const isToday = cleanDay === formatAlmatyDate();
    const raw = await queuedRequest<unknown>(
      `/bookingavailability?branch_id=${branchId}&service_ids=${ids}&staff_id=${staffId}&datetime=${encodeURIComponent(
        cleanDay
      )}`
    );
    const node = unwrapDataNode(raw);
    const result: BookingSlot[] = [];
    const seen = new Set<string>();
    const addSlot = (rawTime: string) => {
      const hhmm = formatShortTime(rawTime);
      if (isToday && hhmm <= nowHHMM) return;
      if (/^\d{2}:\d{2}$/.test(hhmm) && !seen.has(hhmm)) {
        seen.add(hhmm);
        result.push({ time_from: hhmm, available: true });
      }
    };

    if (node && typeof node === 'object' && !Array.isArray(node)) {
      const obj = node as Record<string, unknown>;
      const apiMin = Number(obj.min_duration ?? 0);
      const serviceStepSec =
        serviceDurationMinutes && serviceDurationMinutes > 0
          ? serviceDurationMinutes * 60
          : 0;
      const stepSeconds = Math.max(300, serviceStepSec, apiMin) || 1800;
      const slotsArr = Array.isArray(obj.slots) ? obj.slots : [];
      for (const item of slotsArr) {
        if (typeof item === 'string') {
          addSlot(item);
        } else if (item && typeof item === 'object') {
          const s = item as Record<string, unknown>;
          if (s.from !== undefined && s.to !== undefined) {
            const fromSec =
              typeof s.from === 'number'
                ? s.from
                : /^\d+$/.test(String(s.from))
                ? Number(s.from)
                : parseTimeToSecondsOfDay(String(s.from));
            const toSec =
              typeof s.to === 'number'
                ? s.to
                : /^\d+$/.test(String(s.to))
                ? Number(s.to)
                : parseTimeToSecondsOfDay(String(s.to));
            if (fromSec !== null && toSec !== null && fromSec < toSec) {
              let cursor = fromSec;
              while (cursor + stepSeconds <= toSec && result.length < 48) {
                addSlot(formatSecondsOfDay(cursor));
                cursor += stepSeconds;
              }
            } else if (fromSec !== null) {
              addSlot(formatSecondsOfDay(fromSec));
            }
          } else {
            const t = String(
              s.from_time ?? s.time_from ?? s.start_time ?? s.time ?? s.from ?? ''
            );
            if (t) addSlot(t);
          }
        }
      }
      const available_dates = Array.isArray(obj.available_dates)
        ? obj.available_dates.map((d) => String(d)).filter(Boolean)
        : [];
      return { slots: result, available_dates };
    } else if (Array.isArray(node)) {
      for (const item of node) {
        if (typeof item === 'string') {
          addSlot(item);
        } else if (item && typeof item === 'object') {
          const s = item as Record<string, unknown>;
          const t = String(s.time_from ?? s.from_time ?? s.time ?? '');
          if (t) addSlot(t);
        }
      }
      return { slots: result, available_dates: [] };
    }
    return { slots: [], available_dates: [] };
  },

  async createAppointment(payload: CreateAppointmentPayload): Promise<unknown> {
    const [countries, sources] = await Promise.all([
      mydocApi.getCountries(),
      mydocApi.getPatientSources(),
    ]);
    const country = countries.find((c) => c.name === 'Казахстан') ?? countries[0];
    const source = sources.find((s) => /интернет/i.test(s.name)) ?? sources[0];
    if (!country || !source) {
      throw new Error('Не удалось загрузить справочники MyDoc. Повторите попытку.');
    }

    const timeFrom = formatShortTime(payload.time_from);
    if (!/^\d{2}:\d{2}$/.test(timeFrom)) {
      throw new Error('time_from должен быть в формате HH:MM.');
    }

    const body = {
      ...payload,
      service_ids: String(payload.service_ids),
      day: payload.day.trim().slice(0, 10),
      country_id: country.id,
      source: source.id,
      time_from: timeFrom,
    };

    return queuedRequest<unknown>('/appointments', {
      method: 'POST',
      body,
    });
  },

  async rescheduleAppointment(
    appointmentId: number,
    payload: { master_id: number; service_ids: number[]; day: string; time_from: string }
  ): Promise<unknown> {
    const timeFrom = formatShortTime(payload.time_from);
    if (!/^\d{2}:\d{2}$/.test(timeFrom)) {
      throw new Error('time_from должен быть в формате HH:MM.');
    }
    return queuedRequest<unknown>(`/appointments/${appointmentId}`, {
      method: 'PATCH',
      body: {
        master_id: payload.master_id,
        service_ids: payload.service_ids.join(','),
        day: payload.day.trim().slice(0, 10),
        time_from: timeFrom,
      },
    });
  },

  async cancelAppointment(
    appointmentId: number,
    branchId: number,
    comment = 'Отменено в приложении'
  ): Promise<unknown> {
    const query = new URLSearchParams({
      branch_id: String(branchId),
      comment,
    });
    return queuedRequest<unknown>(`/appointments/${appointmentId}?${query.toString()}`, {
      method: 'DELETE',
    });
  },

  async getPatientSeeing(patientId: number, branchId?: number): Promise<PatientSeeingRecord[]> {
    // В документации путь /patient-seeing, но сервер отвечает только на /patientseeing.
    const [rows, staffNames] = await Promise.all([
      fetchAll('/patientseeing', { patient_id: patientId, branch_id: branchId }),
      mydocApi.getStaffNames().catch((): Record<number, string> => ({})),
    ]);
    const items = rows
      .filter((r) => Number(r.status ?? 1) !== 0)
      .sort((a, b) => Number(b.create_date ?? 0) - Number(a.create_date ?? 0));

    return items.map((r, idx) => {
      const rawDetails = Array.isArray(r.details) ? (r.details as Record<string, unknown>[]) : [];
      const details: PatientSeeingGroup[] = rawDetails.map((grp) => {
        let items: PatientSeeingDetailItem[] = [];
        if (Array.isArray(grp.data)) {
          items = (grp.data as Record<string, unknown>[]).map((d) => ({
            label: d.label ? String(d.label) : d.name ? String(d.name) : undefined,
            name: d.name ? String(d.name) : undefined,
            value: d.value !== undefined ? String(d.value) : '',
          }));
        } else if (typeof grp.data === 'string') {
          items = parsePhpSerializedEntries(grp.data);
        }

        return {
          group_name: String(grp.group_name ?? grp.title ?? 'Осмотр'),
          data: items,
        };
      });

      const createTs = Number(r.create_date ?? 0);
      const createdAt =
        createTs > 0
          ? formatAlmatyDateTime(new Date(createTs * 1000)).slice(0, 16)
          : String(r.last_update_time ?? '');
      const userId = Number(r.user_id ?? 0);

      return {
        id: Number(r.id ?? idx + 1),
        patient_id: Number(r.patient_id ?? patientId),
        branch_id: r.branch_id ? Number(r.branch_id) : branchId,
        doctor_name:
          (r.doctor_name
            ? String(r.doctor_name)
            : r.master_name
            ? String(r.master_name)
            : undefined) ?? (userId ? staffNames[userId] : undefined),
        service_name: r.service_name
          ? String(r.service_name)
          : details[0]?.group_name ?? 'Осмотр врача',
        created_at: createdAt,
        details: details.filter((g) => g.data.length > 0),
      };
    });
  },

  async getJournalPayments(clientId: number, branchId: number): Promise<JournalPayment[]> {
    const [rows, staffNames] = await Promise.all([
      fetchAll('/journalpayments', { client_id: clientId, branch_id: branchId, status: 1 }),
      mydocApi.getStaffNames().catch((): Record<number, string> => ({})),
    ]);

    return rows
      .sort((a, b) => Number(b.date_added ?? 0) - Number(a.date_added ?? 0))
      .map((r) => {
        const opType = String(r.operation_type ?? '');
        const doctor = staffNames[Number(r.master_id ?? 0)];
        const comment = String(r.comment ?? '').trim();
        return {
          id: Number(r.id ?? 0),
          client_id: Number(r.client_id ?? clientId),
          branch_id: Number(r.branch_id ?? branchId),
          amount: Number(r.money ?? 0),
          is_income: opType === 'income',
          payment_type:
            opType === 'income' ? 'Оплата' : opType === 'refund' ? 'Возврат' : 'Расход',
          created_at: formatUnixDayToAlmaty(Number(r.date ?? r.date_added ?? 0)),
          comment: comment || (doctor ? `Врач: ${doctor}` : undefined),
        };
      });
  },

  async getPaymentChecks(patientId: number, branchId: number): Promise<PaymentCheck[]> {
    const rows = await fetchAll('/paymentchecks', {
      patient_id: patientId,
      branch_id: branchId,
      status: 1,
    });
    return rows.map((r) => ({
      id: Number(r.id ?? 0),
      patient_id: Number(r.patient_id ?? patientId),
      branch_id: r.branch_id ? Number(r.branch_id) : undefined,
      amount: Number(r.money ?? 0),
      url: r.url ? String(r.url) : undefined,
      fiscal_number: r.number ? String(r.number) : undefined,
      created_at: formatUnixDayToAlmaty(Number(r.time ?? 0)),
    }));
  },
};
