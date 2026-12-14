const ALMATY_OFFSET_MS = 5 * 60 * 60 * 1000;

export function getAlmatyDate(baseDate: Date = new Date()): Date {
  const utcMs = baseDate.getTime() + baseDate.getTimezoneOffset() * 60 * 1000;
  return new Date(utcMs + ALMATY_OFFSET_MS);
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function formatAlmatyDate(baseDate: Date = new Date()): string {
  const d = getAlmatyDate(baseDate);
  const year = d.getFullYear();
  const month = pad2(d.getMonth() + 1);
  const day = pad2(d.getDate());
  return `${year}-${month}-${day}`;
}

export function formatAlmatyDateTime(baseDate: Date = new Date()): string {
  const d = getAlmatyDate(baseDate);
  const datePart = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const timePart = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  return `${datePart} ${timePart}`;
}

export function formatUnixDayToAlmaty(unixSeconds: number): string {
  if (!unixSeconds || unixSeconds <= 0) return '';
  return formatAlmatyDate(new Date(unixSeconds * 1000));
}

export function formatSecondsOfDay(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600) % 24;
  const m = Math.floor((safe % 3600) / 60);
  return `${pad2(h)}:${pad2(m)}`;
}

const WEEKDAYS_RU = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const MONTHS_RU = [
  'янв',
  'фев',
  'мар',
  'апр',
  'май',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
];

/** «2026-12-15» → «15 дек 2026». */
export function formatDateRu(date?: string): string {
  // Даты рождения MyDoc отдаёт и как 2000-01-31, и как 31.01.2000.
  const iso = (date ?? '').replace(/^(\d{2})\.(\d{2})\.(\d{4})$/, '$3-$2-$1');
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return date || '—';
  return `${Number(match[3])} ${MONTHS_RU[Number(match[2]) - 1]} ${match[1]}`;
}

/** «2026-12-11 09:51» → «11 дек 2026, 09:51». */
export function formatDateTimeRu(value?: string): string {
  const time = (value ?? '').slice(11, 16);
  return time ? `${formatDateRu(value)}, ${time}` : formatDateRu(value);
}

/** Подпись дня для ленты дат: «Ср» + «15 дек». */
export function toDayChip(date: string): DayChipOption {
  const [year, month, day] = date.split('-').map(Number);
  const weekday = WEEKDAYS_RU[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return { date, weekday, label: `${day} ${MONTHS_RU[month - 1]}` };
}

export interface DayChipOption {
  date: string;
  label: string;
  weekday: string;
}

export function getUpcomingAlmatyDays(count = 7): DayChipOption[] {
  const result: DayChipOption[] = [];
  const now = new Date();
  for (let i = 0; i < count; i++) {
    const target = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);
    const almaty = getAlmatyDate(target);
    const dateStr = formatAlmatyDate(target);
    const label = `${almaty.getDate()} ${MONTHS_RU[almaty.getMonth()]}`;
    const weekday = i === 0 ? 'Сегодня' : i === 1 ? 'Завтра' : WEEKDAYS_RU[almaty.getDay()];
    result.push({ date: dateStr, label, weekday });
  }
  return result;
}

export function normalizeDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function normalizeTimeToHHMMSS(time: string): string {
  const trimmed = time.trim();
  if (/^\d{2}:\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{2}:\d{2}$/.test(trimmed)) return `${trimmed}:00`;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    const parts = trimmed.split(' ')[1];
    return parts.length === 5 ? `${parts}:00` : parts;
  }
  return trimmed;
}

export function parseTimeToSecondsOfDay(time?: string): number | null {
  if (!time) return null;
  const match = time.trim().match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  const s = match[3] ? Number(match[3]) : 0;
  if (h < 0 || h > 23 || m < 0 || m > 59 || s < 0 || s > 59) return null;
  return h * 3600 + m * 60 + s;
}

export function formatShortTime(time?: string): string {
  if (!time) return '—';
  const match = time.trim().match(/(\d{1,2}):(\d{2})/);
  if (!match) return time.trim();
  const h = Number(match[1]);
  const m = Number(match[2]);
  return `${pad2(Math.min(23, Math.max(0, h)))}:${pad2(Math.min(59, Math.max(0, m)))}`;
}

export function formatKzt(amount?: number | string | null): string {
  if (amount === undefined || amount === null || amount === '') return '0 ₸';
  const num = typeof amount === 'number' ? amount : Number(String(amount).replace(/[^\d.-]/g, ''));
  if (Number.isNaN(num)) return `${amount} ₸`;
  return `${Math.round(num)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₸`;
}
