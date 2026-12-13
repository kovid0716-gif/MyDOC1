import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppSession, PatientSeeingRecord } from '../types/mydoc';

const SESSION_KEY = '@mydoc_session_v1';
const LOCAL_PROTOCOLS_PREFIX = '@mydoc_local_protocols_v1_';

export const localStore = {
  async saveSession(session: AppSession): Promise<void> {
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session));
  },

  async getSession(): Promise<AppSession | null> {
    try {
      const raw = await AsyncStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as AppSession;
    } catch {
      return null;
    }
  },

  async clearSession(): Promise<void> {
    await AsyncStorage.removeItem(SESSION_KEY);
  },

  async getLocalProtocols(patientId: number): Promise<PatientSeeingRecord[]> {
    try {
      const raw = await AsyncStorage.getItem(`${LOCAL_PROTOCOLS_PREFIX}${patientId}`);
      if (!raw) return [];
      return JSON.parse(raw) as PatientSeeingRecord[];
    } catch {
      return [];
    }
  },

  async saveLocalProtocol(
    patientId: number,
    record: PatientSeeingRecord
  ): Promise<PatientSeeingRecord[]> {
    const existing = await localStore.getLocalProtocols(patientId);
    const updated = [record, ...existing];
    await AsyncStorage.setItem(
      `${LOCAL_PROTOCOLS_PREFIX}${patientId}`,
      JSON.stringify(updated)
    );
    return updated;
  },
};
