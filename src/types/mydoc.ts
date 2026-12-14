export type UserRole = 'patient' | 'doctor';

export interface Branch {
  id: number;
  name: string;
  address?: string;
  phone?: string;
}

export interface Patient {
  id: number;
  fio: string;
  phone: string;
  iin: string;
  branch_id?: number;
  birth_date?: string;
  email?: string;
  sex?: number; // 1 — мужской, 0 — женский
  address?: string;
  registered_at?: string;
}

export interface BranchPatient extends Patient {
  visits_count: number;
  last_visit?: string;
}

export interface DoctorUser {
  id: number;
  fullname: string;
  position?: string;
  phone?: string;
  branch_ids: number[];
}

export interface Country {
  id: number;
  name: string;
}

export interface PatientSource {
  id: number;
  name: string;
}

export interface AppointmentJournalItem {
  id: number;
  branch_id: number;
  patient_id?: number;
  patient_name?: string;
  patient_phone?: string;
  master_id?: number;
  doctor_name?: string;
  service_ids: number[];
  service_name?: string;
  day: string; // YYYY-MM-DD
  time_from: string; // HH:MM or HH:MM:SS
  time_to?: string;
  status: number; // 1-Ожидание, 2-Пришёл, 3-Не пришёл, 4-Подтвердил, 5-Предоплата
  is_cancelled: boolean; // rec_status = 0
  comment?: string;
  price?: number;
}

export interface BookingService {
  id: number;
  name: string;
  category_id?: number;
  category_name?: string;
  price?: number;
  min_price?: number;
  max_price?: number;
  duration?: number;
  branch_id?: number;
  first_date?: string;
}

export interface BookingStaffMember {
  id: number;
  fullname: string;
  specialty?: string;
  branch_id?: number;
  price?: number;
  duration?: number;
}

export interface BookingSlot {
  time_from: string; // e.g. "09:00" or "09:00:00"
  time_to?: string;
  available: boolean;
}

export interface BookingAvailabilityResult {
  slots: BookingSlot[];
  available_dates: string[];
}

export interface CreateAppointmentPayload {
  branch_id: number;
  master_id: number;
  service_ids: number;
  day: string;
  time_from: string;
  cl_id: number;
}

export interface PatientSeeingDetailItem {
  label?: string;
  name?: string;
  value?: string;
}

export interface PatientSeeingGroup {
  group_name: string;
  data: PatientSeeingDetailItem[];
}

export interface PatientSeeingRecord {
  id: number | string;
  patient_id: number;
  branch_id?: number;
  doctor_name?: string;
  service_name?: string;
  created_at: string;
  details: PatientSeeingGroup[];
  isLocalStub?: boolean;
}

export interface JournalPayment {
  id: number;
  client_id: number;
  branch_id: number;
  amount: number;
  is_income: boolean;
  payment_type?: string;
  created_at: string;
  comment?: string;
}

export interface PaymentCheck {
  id: number;
  patient_id: number;
  branch_id?: number;
  amount: number;
  url?: string;
  fiscal_number?: string;
  created_at: string;
}

export interface PatientSession {
  role: 'patient';
  patient: Patient;
  selectedBranchId: number;
}

export interface DoctorSession {
  role: 'doctor';
  doctor: DoctorUser;
  selectedBranchId: number;
}

export type AppSession = PatientSession | DoctorSession;

export type PatientTab = 'home' | 'booking' | 'medcard' | 'profile';
export type DoctorTab = 'schedule' | 'patients' | 'profile';

export const APPOINTMENT_STATUS_META: Record<
  number,
  { label: string; tone: 'confirmed' | 'pending' | 'prepaid' | 'cancelled' }
> = {
  1: { label: 'Ожидание', tone: 'pending' },
  2: { label: 'Пришёл', tone: 'confirmed' },
  3: { label: 'Не пришёл', tone: 'cancelled' },
  4: { label: 'Подтвердил', tone: 'confirmed' },
  5: { label: 'Предоплата', tone: 'prepaid' },
};
