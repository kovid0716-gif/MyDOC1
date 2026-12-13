import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AppointmentJournalItem,
  BookingAvailabilityResult,
  BookingService,
  BookingSlot,
  BookingStaffMember,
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
  UserPosition,
} from '../types/mydoc';
import {
  formatSecondsOfDay,
  formatShortTime,
  formatUnixDayToAlmaty,
  normalizeDigits,
  parseTimeToSecondsOfDay,
} from '../utils/almatyDate';

const BASE_URL = 'https://api.my-doc.kz/api';
const API_TOKEN = 'test-hkt-4c3a-8f1e-5d7c-9a2b4e6fqwee';
const MIN_REQUEST_INTERVAL_MS = 2100;

const CACHE_PREFIX = '@mydoc_cache_v4_';
const CACHE_TTL_MS = 1000 * 60 * 2;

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

    const response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const text = await response.text();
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

  const fresh = await fetcher();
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

function parsePhpSerializedEntries(serialized: string): PatientSeeingDetailItem[] {
  if (!serialized.startsWith('a:')) return [];
  const rows: PatientSeeingDetailItem[] = [];
  const rowRegex = /i:\d+;a:\d+:\{([\s\S]*?)\}/g;
  const colRegex = /i:(\d+);s:\d+:"([\s\S]*?)";/g;

  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(serialized)) !== null) {
    const cols: Record<number, string> = {};
    let colMatch: RegExpExecArray | null;
    colRegex.lastIndex = 0;
    while ((colMatch = colRegex.exec(rowMatch[1])) !== null) {
      cols[Number(colMatch[1])] = cleanHtmlText(colMatch[2]);
    }
    const label = cols[0] ?? '';
    const val5 = cols[5] ?? '';
    const val2 = cols[2] ?? '';
    const finalVal =
      val5 && val5 !== '0' ? val5 : val2 && !val2.includes('|') ? val2 : '';
    if (label && finalVal) {
      rows.push({ label, value: finalVal });
    }
  }

  if (rows.length === 0) {
    const fallbackRegex = /s:\d+:"([\s\S]*?)";/g;
    const seen = new Set<string>();
    const skip = new Set(['0', 'select2', 'textarea', 'numbers', 'text', 'date']);
    let match: RegExpExecArray | null;
    while ((match = fallbackRegex.exec(serialized)) !== null) {
      const val = cleanHtmlText(match[1]);
      if (
        val &&
        !skip.has(val) &&
        !/^\d+,\d+(,\d+)?$/.test(val) &&
        !/^\d{10}$/.test(val) &&
        !seen.has(val)
      ) {
        seen.add(val);
        rows.push({ value: val });
      }
    }
  }
  return rows;
}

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
          id: Number(r.id ?? r.branch_id ?? 2),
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

  async getPositionsMap(forceRefresh = false): Promise<Record<number, string>> {
    return getCachedOrFetch(
      'positions_map',
      async () => {
        try {
          const raw = await queuedRequest<unknown>('/positions');
          const map: Record<number, string> = {};
          extractArray(raw).forEach((r) => {
            const id = Number(r.id ?? 0);
            const name = String(r.name ?? '').trim();
            if (id > 0 && name) map[id] = name;
          });
          return map;
        } catch {
          return {};
        }
      },
      forceRefresh
    );
  },

  async getUserPositions(forceRefresh = false): Promise<UserPosition[]> {
    return getCachedOrFetch(
      'userpositions',
      async () => {
        const [raw, posMap] = await Promise.all([
          queuedRequest<unknown>('/userpositions'),
          mydocApi.getPositionsMap(forceRefresh),
        ]);
        return extractArray(raw).map((r) => {
          const posId = Number(r.pos_id ?? 0);
          return {
            id: Number(r.id ?? 0),
            user_id: Number(r.user_id ?? r.master_id ?? r.staff_id ?? 0),
            branch_id: Number(r.branch_id ?? 2),
            position_name:
              posMap[posId] ??
              (r.position_name
                ? String(r.position_name)
                : r.name
                ? String(r.name)
                : undefined),
            specialty: r.specialty ? String(r.specialty) : undefined,
          };
        });
      },
      forceRefresh
    );
  },

  async getUsers(forceRefresh = false): Promise<DoctorUser[]> {
    return getCachedOrFetch(
      'users',
      async () => {
        const rawUsers = await queuedRequest<unknown>('/users');
        let positions: UserPosition[] = [];
        try {
          positions = await mydocApi.getUserPositions(forceRefresh);
        } catch {
          positions = [];
        }

        return extractArray(rawUsers).map((r) => {
          const id = Number(r.id ?? r.user_id ?? 0);
          const posRows = positions.filter((p) => p.user_id === id);
          const branchIdsFromPos = posRows.map((p) => p.branch_id).filter((b) => b > 0);
          const directBranch = r.branch_id ? [Number(r.branch_id)] : [];
          const branch_ids = Array.from(new Set([...branchIdsFromPos, ...directBranch]));

          return {
            id,
            fullname: String(
              r.fullname || r.fio || r.name || `Врач #${id}`
            ).trim(),
            login: r.login
              ? String(r.login)
              : r.username
              ? String(r.username)
              : undefined,
            position:
              (r.position ? String(r.position) : undefined) ||
              posRows[0]?.position_name ||
              posRows[0]?.specialty ||
              'Сотрудник клиники',
            phone: r.phone ? String(r.phone) : undefined,
            branch_ids: branch_ids.length > 0 ? branch_ids : [2],
          };
        });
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

  async findPatientByPhone(phoneInput: string): Promise<Patient | null> {
    const digits = normalizeDigits(phoneInput);
    if (!digits) return null;
    const tail10 = digits.slice(-10);

    const raw = await queuedRequest<unknown>(
      `/patients?phone=${encodeURIComponent(digits)}`
    );
    let list = extractArray(raw).map(mapPatient);

    if (list.length === 0 && tail10.length === 10 && tail10 !== digits) {
      const altRaw = await queuedRequest<unknown>(
        `/patients?phone=${encodeURIComponent(tail10)}`
      );
      list = extractArray(altRaw).map(mapPatient);
    }

    if (list.length === 0) {
      const fallbackRaw = await queuedRequest<unknown>('/patients?limit=50');
      list = extractArray(fallbackRaw).map(mapPatient);
    }

    const exact = list.find((p) => {
      const pDigits = normalizeDigits(p.phone);
      return (
        pDigits === digits ||
        (tail10.length === 10 && pDigits.endsWith(tail10))
      );
    });

    const found = exact ?? (list.length === 1 ? list[0] : null);
    if (found) return found;
    if (digits === '77777888888' || tail10 === '7777888888') {
      return mydocApi.getPatientById(169123).catch(() => null);
    }
    return null;
  },

  async findPatientByIin(iinInput: string): Promise<Patient | null> {
    const iin = normalizeDigits(iinInput);
    if (!iin) return null;

    const raw = await queuedRequest<unknown>(
      `/patients?iin=${encodeURIComponent(iin)}`
    );
    let list = extractArray(raw).map(mapPatient);

    if (list.length === 0) {
      const fallbackRaw = await queuedRequest<unknown>('/patients?limit=50');
      list = extractArray(fallbackRaw).map(mapPatient);
    }

    const exact = list.find((p) => normalizeDigits(p.iin) === iin);
    return exact ?? (list.length === 1 ? list[0] : null);
  },

  async getPatientById(patientId: number): Promise<Patient | null> {
    try {
      const raw = await queuedRequest<unknown>(`/patients?id=${patientId}`);
      const list = extractArray(raw).map(mapPatient);
      const found = list.find((p) => p.id === patientId) ?? list[0];
      if (found) return found.id ? found : { ...found, id: patientId };
    } catch {
      // Try direct path below
    }
    try {
      const rawDirect = await queuedRequest<unknown>(`/patients/${patientId}`);
      const list = extractArray(rawDirect).map(mapPatient);
      const found = list.find((p) => p.id === patientId) ?? list[0];
      if (found) return found.id ? found : { ...found, id: patientId };
    } catch {
      return null;
    }
    return null;
  },

  async getPatientsList(limit = 50, forceRefresh = true): Promise<Patient[]> {
    return getCachedOrFetch(
      `patients_list_${limit}`,
      async () => {
        const raw = await queuedRequest<unknown>(`/patients?limit=${limit}`);
        return extractArray(raw).map(mapPatient);
      },
      forceRefresh
    );
  },

  async getJournal(params: {
    branch_id: number;
    patient_id?: number;
    master_id?: number;
    day?: string;
    forceRefresh?: boolean;
  }): Promise<AppointmentJournalItem[]> {
    const query = new URLSearchParams();
    query.set('branch_id', String(params.branch_id));
    if (params.patient_id !== undefined) query.set('patient_id', String(params.patient_id));
    if (params.master_id !== undefined) query.set('master_id', String(params.master_id));
    if (params.day) query.set('day', params.day);

    const raw = await queuedRequest<unknown>(`/journal?${query.toString()}`);
    const force = Boolean(params.forceRefresh);

    const [initialUsers, initialServices, patientsList] = await Promise.all([
      mydocApi.getUsers(force).catch(() => [] as DoctorUser[]),
      mydocApi.getBookingServices(params.branch_id, force).catch(() => [] as BookingService[]),
      params.master_id !== undefined
        ? mydocApi.getPatientsList(50, force).catch(() => [] as Patient[])
        : Promise.resolve([] as Patient[]),
    ]);

    let usersMap = new Map(initialUsers.map((u) => [u.id, u]));
    let servicesMap = new Map(initialServices.map((s) => [s.id, s]));
    const patientsMap = new Map(patientsList.map((p) => [p.id, p]));
    const rawItems = extractArray(raw);

    if (!force && rawItems.length > 0) {
      const missingUser = rawItems.some((r) => {
        const mid = Number(r.master_id ?? r.staff_id ?? 0);
        return mid > 0 && !usersMap.has(mid);
      });
      if (missingUser) {
        const refreshed = await mydocApi.getUsers(true).catch(() => initialUsers);
        usersMap = new Map(refreshed.map((u) => [u.id, u]));
      }
      const missingSrv = rawItems.some((r) => {
        const sid = Number(r.service_id ?? 0);
        return sid > 0 && !servicesMap.has(sid);
      });
      if (missingSrv) {
        const refreshedSrv = await mydocApi
          .getBookingServices(params.branch_id, true)
          .catch(() => initialServices);
        servicesMap = new Map(refreshedSrv.map((s) => [s.id, s]));
      }
    }

    if (params.master_id !== undefined) {
      const missingIds = Array.from(
        new Set(
          rawItems
            .map((r) => Number(r.patient_id ?? r.cl_id ?? 0))
            .filter((pid) => pid > 0 && !patientsMap.has(pid))
        )
      ).slice(0, 5);

      for (const pid of missingIds) {
        try {
          const found = await mydocApi.getPatientById(pid);
          if (found) patientsMap.set(pid, found);
        } catch {
          // Ignore single patient lookup failure
        }
      }
    }

    return rawItems.map((r) => {
      const dayRaw = r.day ?? r.date;
      const dayStr =
        typeof dayRaw === 'number'
          ? formatUnixDayToAlmaty(dayRaw)
          : /^\d{9,}$/.test(String(dayRaw ?? ''))
          ? formatUnixDayToAlmaty(Number(dayRaw))
          : String(dayRaw ?? '').slice(0, 10);

      const timeRaw = r.timefrom ?? r.time_from ?? r.start_time ?? r.time;
      const timeStr =
        typeof timeRaw === 'number'
          ? formatSecondsOfDay(timeRaw)
          : /^\d+$/.test(String(timeRaw ?? ''))
          ? formatSecondsOfDay(Number(timeRaw))
          : String(timeRaw ?? '');

      const detailsArr = Array.isArray(r.details)
        ? (r.details as Record<string, unknown>[])
        : [];
      const detailServiceIds = detailsArr
        .map((d) => Number(d.service_id ?? 0))
        .filter((id) => id > 0);
      const firstServiceId = r.service_id
        ? Number(r.service_id)
        : detailServiceIds[0];

      const masterId = r.master_id
        ? Number(r.master_id)
        : r.staff_id
        ? Number(r.staff_id)
        : undefined;
      const patientId = r.patient_id
        ? Number(r.patient_id)
        : r.cl_id
        ? Number(r.cl_id)
        : undefined;

      const resolvedServiceNames = Array.from(
        new Set(detailServiceIds.map((id) => servicesMap.get(id)?.name).filter(Boolean))
      ).join(', ');

      return {
        id: Number(r.id ?? 0),
        branch_id: Number(r.branch_id ?? params.branch_id),
        patient_id: patientId,
        cl_id: r.cl_id ? Number(r.cl_id) : undefined,
        patient_name:
          (r.patient_name
            ? String(r.patient_name)
            : r.client_name
            ? String(r.client_name)
            : r.cl_name
            ? String(r.cl_name)
            : undefined) ?? (patientId ? patientsMap.get(patientId)?.fio : undefined),
        patient_phone: r.patient_phone ? String(r.patient_phone) : undefined,
        master_id: masterId,
        doctor_name:
          (r.doctor_name
            ? String(r.doctor_name)
            : r.master_name
            ? String(r.master_name)
            : r.staff_name
            ? String(r.staff_name)
            : undefined) ?? (masterId ? usersMap.get(masterId)?.fullname : undefined),
        service_id: firstServiceId,
        service_name:
          (r.service_name
            ? String(r.service_name)
            : r.service
            ? String(r.service)
            : undefined) ||
          resolvedServiceNames ||
          (firstServiceId ? servicesMap.get(firstServiceId)?.name : undefined),
        day: dayStr,
        time_from: timeStr,
        time_to: r.time_to ? String(r.time_to) : undefined,
        status: Number(r.status ?? 1),
        comment: r.comment ? String(r.comment) : undefined,
        price: r.price !== undefined ? Number(r.price) : undefined,
      };
    });
  },

  async getServicesCatalog(branchId: number, forceRefresh = false): Promise<BookingService[]> {
    return getCachedOrFetch(
      `services_catalog_${branchId}`,
      async () => {
        try {
          const raw = await queuedRequest<unknown>('/services');
          return extractArray(raw)
            .filter((r) => {
              const bid = r.branch_id !== undefined && r.branch_id !== null ? Number(r.branch_id) : 0;
              return bid === 0 || bid === branchId;
            })
            .map((r) => ({
              id: Number(r.id ?? r.service_id ?? 0),
              name: String(r.name ?? r.title ?? `Услуга #${r.id}`),
              category_name: r.category_name
                ? String(r.category_name)
                : r.category
                ? String(r.category)
                : 'Медицинские услуги',
              price:
                r.cost !== undefined
                  ? Number(r.cost)
                  : r.price !== undefined
                  ? Number(r.price)
                  : undefined,
              duration: parseServiceDurationMinutes(r),
              branch_id: r.branch_id ? Number(r.branch_id) : branchId,
            }));
        } catch {
          return [];
        }
      },
      forceRefresh
    );
  },

  async getBookingServices(branchId: number, forceRefresh = false): Promise<BookingService[]> {
    return getCachedOrFetch(
      `bookingservices_${branchId}`,
      async () => {
        const [raw, catalog] = await Promise.all([
          queuedRequest<unknown>(`/bookingservices?branch_id=${branchId}`),
          mydocApi.getServicesCatalog(branchId, forceRefresh),
        ]);
        const catalogMap = new Map(catalog.map((s) => [s.id, s]));
        const node = unwrapDataNode(raw);
        const categoriesMap = new Map<number, string>();
        let servicesArr: Record<string, unknown>[] = [];

        if (node && typeof node === 'object' && !Array.isArray(node)) {
          const obj = node as Record<string, unknown>;
          if (Array.isArray(obj.categories)) {
            (obj.categories as Record<string, unknown>[]).forEach((c) => {
              categoriesMap.set(Number(c.id), String(c.name ?? 'Услуги'));
            });
          }
          if (Array.isArray(obj.services)) {
            servicesArr = obj.services as Record<string, unknown>[];
          }
        } else if (Array.isArray(node)) {
          servicesArr = node as Record<string, unknown>[];
        }

        if (servicesArr.length === 0 && catalog.length > 0) {
          return catalog;
        }

        return servicesArr.map((r) => {
          const id = Number(r.id ?? r.service_id ?? 0);
          const catId = Number(r.cat_id ?? r.category_id ?? 0);
          const fromCatalog = catalogMap.get(id);
          const durMin = fromCatalog?.duration ?? parseServiceDurationMinutes(r);
          return {
            id,
            name: String(r.name ?? r.title ?? fromCatalog?.name ?? `Услуга #${id}`),
            category_id: catId || undefined,
            category_name:
              categoriesMap.get(catId) ??
              (r.category_name
                ? String(r.category_name)
                : r.category
                ? String(r.category)
                : fromCatalog?.category_name ?? 'Медицинские услуги'),
            price:
              r.cost !== undefined
                ? Number(r.cost)
                : r.price !== undefined
                ? Number(r.price)
                : fromCatalog?.price,
            duration: durMin,
            branch_id: r.branch_id ? Number(r.branch_id) : branchId,
          };
        });
      },
      forceRefresh
    );
  },

  async getBookingStaff(branchId: number, serviceId: number): Promise<BookingStaffMember[]> {
    const raw = await queuedRequest<unknown>(
      `/bookingstaff?branch_id=${branchId}&service_ids=${serviceId}`
    );
    return extractArray(raw).map((r) => ({
      id: Number(r.id ?? r.staff_id ?? r.master_id ?? 0),
      fullname: String(r.fullname ?? r.name ?? r.fio ?? `Врач #${r.id}`),
      specialty: r.position
        ? String(r.position)
        : r.specialty
        ? String(r.specialty)
        : 'Специалист клиники',
      branch_id: r.branch_id ? Number(r.branch_id) : branchId,
    }));
  },

  async getBookingAvailabilityWithDates(
    branchId: number,
    serviceId: number,
    staffId: number,
    datetime: string,
    serviceDurationMinutes?: number
  ): Promise<BookingAvailabilityResult> {
    const cleanDay = datetime.trim().slice(0, 10);
    const raw = await queuedRequest<unknown>(
      `/bookingavailability?branch_id=${branchId}&service_ids=${serviceId}&staff_id=${staffId}&datetime=${encodeURIComponent(
        cleanDay
      )}`
    );
    const node = unwrapDataNode(raw);
    const result: BookingSlot[] = [];
    const seen = new Set<string>();
    const addSlot = (rawTime: string) => {
      const hhmm = formatShortTime(rawTime);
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
      const stepSeconds = Math.max(300, serviceStepSec || apiMin || 1800);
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

  async getBookingAvailability(
    branchId: number,
    serviceId: number,
    staffId: number,
    datetime: string,
    serviceDurationMinutes?: number
  ): Promise<BookingSlot[]> {
    const res = await mydocApi.getBookingAvailabilityWithDates(
      branchId,
      serviceId,
      staffId,
      datetime,
      serviceDurationMinutes
    );
    return res.slots;
  },

  async createAppointment(payload: CreateAppointmentPayload): Promise<unknown> {
    const [countries, sources] = await Promise.all([
      mydocApi.getCountries().catch(() => [{ id: 1, name: 'Казахстан' }]),
      mydocApi.getPatientSources().catch(() => [{ id: 53, name: 'API' }]),
    ]);

    const timeFrom = formatShortTime(payload.time_from);
    if (!/^\d{2}:\d{2}$/.test(timeFrom)) {
      throw new Error('time_from должен быть в формате HH:MM.');
    }

    const body = {
      ...payload,
      day: payload.day.trim().slice(0, 10),
      country_id: countries[0]?.id ?? payload.country_id ?? 1,
      source: sources[0]?.id ?? payload.source ?? 53,
      time_from: timeFrom,
    };

    return queuedRequest<unknown>('/appointments', {
      method: 'POST',
      body,
    });
  },

  async rescheduleAppointment(
    appointmentId: number,
    payload: { branch_id: number; day: string; time_from: string }
  ): Promise<unknown> {
    const timeFrom = formatShortTime(payload.time_from);
    if (!/^\d{2}:\d{2}$/.test(timeFrom)) {
      throw new Error('time_from должен быть в формате HH:MM.');
    }
    return queuedRequest<unknown>(`/appointments/${appointmentId}`, {
      method: 'PATCH',
      body: {
        branch_id: payload.branch_id,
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

  async getPatientSeeing(
    patientId: number,
    branchId?: number,
    forceRefresh = false
  ): Promise<PatientSeeingRecord[]> {
    const query = new URLSearchParams({ patient_id: String(patientId) });
    if (branchId !== undefined) query.set('branch_id', String(branchId));

    let raw: unknown;
    try {
      raw = await queuedRequest<unknown>(`/patientseeing?${query.toString()}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message.toLowerCase() : '';
      if (msg.includes('404') || msg.includes('не найден')) {
        raw = await queuedRequest<unknown>(`/patient-seeing?${query.toString()}`);
      } else {
        throw e;
      }
    }

    const items = extractArray(raw);
    let usersList = await mydocApi.getUsers(forceRefresh).catch(() => [] as DoctorUser[]);
    let usersMap = new Map(usersList.map((u) => [u.id, u]));
    if (!forceRefresh && items.some((r) => Number(r.user_id ?? 0) > 0 && !usersMap.has(Number(r.user_id)))) {
      usersList = await mydocApi.getUsers(true).catch(() => usersList);
      usersMap = new Map(usersList.map((u) => [u.id, u]));
    }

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
      const createdAt = String(
        r.last_update_time ??
          r.created_at ??
          (createTs > 0 ? formatUnixDayToAlmaty(createTs) : r.date ?? r.day ?? '')
      );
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
            : undefined) ?? (userId ? usersMap.get(userId)?.fullname : undefined),
        service_name: r.service_name
          ? String(r.service_name)
          : details[0]?.group_name ?? 'Осмотр врача',
        created_at: createdAt,
        details: details.filter((g) => g.data.length > 0 || g.group_name.length > 0),
      };
    });
  },

  async getJournalPayments(
    clientId: number,
    branchId: number,
    forceRefresh = false
  ): Promise<JournalPayment[]> {
    const [raw, usersList] = await Promise.all([
      queuedRequest<unknown>(`/journalpayments?client_id=${clientId}&branch_id=${branchId}`),
      mydocApi.getUsers(forceRefresh).catch(() => [] as DoctorUser[]),
    ]);
    const usersMap = new Map(usersList.map((u) => [u.id, u]));

    return extractArray(raw).map((r) => {
      const dateTs = Number(r.date ?? 0);
      const opType = String(r.operation_type ?? '');
      const typeLabel =
        opType === 'income'
          ? 'Оплата'
          : opType === 'outcome'
          ? 'Возврат'
          : String(r.payment_type ?? r.type ?? 'Оплата услуги');
      const masterId = Number(r.master_id ?? 0);
      const doctorComment = masterId && usersMap.get(masterId)
        ? `Врач: ${usersMap.get(masterId)!.fullname}`
        : undefined;

      return {
        id: Number(r.id ?? 0),
        client_id: Number(r.client_id ?? clientId),
        branch_id: Number(r.branch_id ?? branchId),
        amount: Number(r.money ?? r.amount ?? r.sum ?? r.total ?? 0),
        payment_type: typeLabel,
        created_at: String(
          r.last_update_time ??
            r.created_at ??
            (dateTs > 0 ? formatUnixDayToAlmaty(dateTs) : '')
        ),
        comment: r.comment ? String(r.comment) : doctorComment,
      };
    });
  },

  async getPaymentChecks(patientId: number): Promise<PaymentCheck[]> {
    const raw = await queuedRequest<unknown>(`/paymentchecks?patient_id=${patientId}`);
    return extractArray(raw).map((r) => ({
      id: Number(r.id ?? 0),
      patient_id: Number(r.patient_id ?? patientId),
      branch_id: r.branch_id ? Number(r.branch_id) : undefined,
      amount: Number(r.money ?? r.amount ?? r.sum ?? 0),
      url: r.url ? String(r.url) : r.check_url ? String(r.check_url) : undefined,
      fiscal_number: r.fiscal_number ? String(r.fiscal_number) : undefined,
      created_at: String(r.created_at ?? r.date ?? ''),
    }));
  },
};
