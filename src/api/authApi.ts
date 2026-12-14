import * as SecureStore from 'expo-secure-store';

/** Адрес сервера MyDoc (папка server). Токен MyDoc хранится на нём, а не в приложении. */
export const SERVER_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');

// Сервер держит общую очередь к MyDoc, а на бесплатном хостинге ещё и просыпается около минуты.
const REQUEST_TIMEOUT_MS = 100_000;
const TOKEN_KEY = 'mydoc_session_token';

let sessionToken: string | null = null;
let onSessionExpired: (() => void) | null = null;

export function setSessionExpiredHandler(handler: (() => void) | null): void {
  onSessionExpired = handler;
}

export async function restoreSessionToken(): Promise<boolean> {
  sessionToken = await SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
  return sessionToken !== null;
}

export async function saveSessionToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
  sessionToken = token;
}

export async function clearSessionToken(): Promise<void> {
  sessionToken = null;
  await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
}

export async function serverRequest<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown } = {}
): Promise<T> {
  if (!SERVER_URL) {
    throw new Error('Не задан адрес сервера: укажите EXPO_PUBLIC_API_URL.');
  }
  const { method = 'GET', body } = options;
  const usedToken = path.startsWith('/api/') ? sessionToken : null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${SERVER_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(usedToken ? { Authorization: `Bearer ${usedToken}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    text = await response.text();
  } catch {
    throw new Error(
      path.startsWith('/api/') && method !== 'GET'
        ? 'Нет ответа от сервера. Обновите список записей, прежде чем повторять действие.'
        : 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.'
    );
  } finally {
    clearTimeout(timer);
  }

  let parsed: { IsSuccess?: boolean; Error?: unknown } | null = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Ответ не от нашего сервера, например страница ошибки хостинга.
  }
  if (response.status === 401 && usedToken && usedToken === sessionToken) {
    onSessionExpired?.();
  }
  if (!response.ok || !parsed || parsed.IsSuccess === false) {
    throw new Error(String(parsed?.Error ?? `Ошибка сервера (HTTP ${response.status})`));
  }
  return parsed as T;
}

type Row = Record<string, unknown>;
type Role = 'patient' | 'doctor';

/** Приходит только после кода из SMS и разрешает задать пароль. */
interface PasswordOffer {
  has_password?: boolean;
  password_token?: string;
}
export interface PhoneVerified extends PasswordOffer {
  phone_token: string;
  cards: Row[];
  branches: Row[];
}
export interface PatientAuth {
  token: string;
  patient: Row;
}
export interface DoctorAuth extends PasswordOffer {
  token: string;
  doctor_id: number;
}

const post = <T>(path: string, body: unknown) => serverRequest<T>(path, { method: 'POST', body });

export const authApi = {
  requestCode: (role: Role, phone: string) => post<{ ok: true }>('/auth/request', { role, phone }),
  verifyPatient: (phone: string, code: string) =>
    post<PhoneVerified>('/auth/verify', { role: 'patient', phone, code }),
  verifyDoctor: (phone: string, code: string) =>
    post<DoctorAuth>('/auth/verify', { role: 'doctor', phone, code }),
  loginPatient: (phone: string, password: string) =>
    post<PhoneVerified>('/auth/login', { role: 'patient', phone, password }),
  loginDoctor: (phone: string, password: string) =>
    post<DoctorAuth>('/auth/login', { role: 'doctor', phone, password }),
  setPassword: (passwordToken: string, password: string) =>
    post<{ ok: true }>('/auth/password', { password_token: passwordToken, password }),
  selectCard: (phoneToken: string, cardId: number) =>
    post<PatientAuth>('/auth/select', { phone_token: phoneToken, card_id: cardId }),
  register: (phoneToken: string, form: { fio: string; iin: string; branch_id: number }) =>
    post<PatientAuth>('/auth/register', { phone_token: phoneToken, ...form }),
};
