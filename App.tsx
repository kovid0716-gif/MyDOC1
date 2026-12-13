import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  Calendar,
  CalendarPlus,
  FileHeart,
  Home,
  User,
  Users,
} from 'lucide-react-native';
import { mydocApi } from './src/api/mydocApi';
import { BottomTabBar, TabItem } from './src/components/BottomTabBar';
import { SyncBanner } from './src/components/SyncBanner';
import { LoginScreen } from './src/screens/LoginScreen';
import { DoctorPatientsScreen } from './src/screens/doctor/DoctorPatientsScreen';
import { DoctorProfileScreen } from './src/screens/doctor/DoctorProfileScreen';
import { DoctorScheduleScreen } from './src/screens/doctor/DoctorScheduleScreen';
import { PatientDetailDoctorScreen } from './src/screens/doctor/PatientDetailDoctorScreen';
import { BookingScreen } from './src/screens/patient/BookingScreen';
import { MedicalRecordScreen } from './src/screens/patient/MedicalRecordScreen';
import { PatientHomeScreen } from './src/screens/patient/PatientHomeScreen';
import { PatientProfileScreen } from './src/screens/patient/PatientProfileScreen';
import { localStore } from './src/storage/localStore';
import { COLORS, commonStyles } from './src/theme/theme';
import {
  AppSession,
  Branch,
  DoctorTab,
  PatientTab,
} from './src/types/mydoc';

const PATIENT_TABS: TabItem<PatientTab>[] = [
  {
    key: 'home',
    label: 'Главная',
    renderIcon: (color) => <Home size={20} color={color} />,
  },
  {
    key: 'booking',
    label: 'Запись',
    renderIcon: (color) => <CalendarPlus size={20} color={color} />,
  },
  {
    key: 'medcard',
    label: 'Медкарта',
    renderIcon: (color) => <FileHeart size={20} color={color} />,
  },
  {
    key: 'profile',
    label: 'Профиль',
    renderIcon: (color) => <User size={20} color={color} />,
  },
];

const DOCTOR_TABS: TabItem<DoctorTab>[] = [
  {
    key: 'schedule',
    label: 'Расписание',
    renderIcon: (color) => <Calendar size={20} color={color} />,
  },
  {
    key: 'patients',
    label: 'Пациенты',
    renderIcon: (color) => <Users size={20} color={color} />,
  },
  {
    key: 'profile',
    label: 'Профиль',
    renderIcon: (color) => <User size={20} color={color} />,
  },
];

export default function App() {
  const [bootstrapping, setBootstrapping] = useState(true);
  const [session, setSession] = useState<AppSession | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);

  const [patientTab, setPatientTab] = useState<PatientTab>('home');
  const [doctorTab, setDoctorTab] = useState<DoctorTab>('schedule');
  const [doctorSelectedPatient, setDoctorSelectedPatient] = useState<{
    id: number;
    name?: string;
  } | null>(null);

  useEffect(() => {
    const init = async () => {
      try {
        const saved = await localStore.getSession();
        if (saved) {
          setSession(saved);
        }
        const loadedBranches = await mydocApi.getBranches(true);
        if (loadedBranches.length > 0) {
          setBranches(loadedBranches);
        }
        if (saved?.role === 'patient') {
          const freshPatient = await mydocApi.getPatientById(saved.patient.id).catch(() => null);
          if (freshPatient) {
            const validBranch =
              freshPatient.branch_id &&
              (loadedBranches.length === 0 || loadedBranches.some((b) => b.id === freshPatient.branch_id))
                ? freshPatient.branch_id
                : saved.selectedBranchId;
            const updated: AppSession = {
              role: 'patient',
              patient: freshPatient,
              selectedBranchId: validBranch,
            };
            setSession(updated);
            await localStore.saveSession(updated);
          }
        } else if (saved?.role === 'doctor') {
          const freshDocs = await mydocApi.getUsers(true).catch(() => []);
          const freshDoc = freshDocs.find((d) => d.id === saved.doctor.id);
          if (freshDoc) {
            const updated: AppSession = {
              ...saved,
              doctor: freshDoc,
            };
            setSession(updated);
            await localStore.saveSession(updated);
          }
        }
      } catch {
        // Fallback if offline on initial start
      } finally {
        setBootstrapping(false);
      }
    };
    void init();
  }, []);

  const handleSyncAll = async (): Promise<void> => {
    await mydocApi.clearCache();
    const loadedBranches = await mydocApi.getBranches(true);
    setBranches(loadedBranches);
    if (session?.role === 'patient') {
      const freshPatient = await mydocApi.getPatientById(session.patient.id).catch(() => null);
      if (freshPatient) {
        const updated: AppSession = { ...session, patient: freshPatient };
        setSession(updated);
        await localStore.saveSession(updated);
      }
      await Promise.allSettled([
        mydocApi.getJournal({
          branch_id: session.selectedBranchId,
          patient_id: session.patient.id,
          forceRefresh: true,
        }),
        mydocApi.getBookingServices(session.selectedBranchId, true),
        mydocApi.getPatientSeeing(session.patient.id, session.selectedBranchId, true),
        mydocApi.getJournalPayments(session.patient.id, session.selectedBranchId, true),
        mydocApi.getPaymentChecks(session.patient.id),
      ]);
    } else if (session?.role === 'doctor') {
      const freshDocs = await mydocApi.getUsers(true).catch(() => []);
      const freshDoc = freshDocs.find((d) => d.id === session.doctor.id);
      if (freshDoc) {
        const updated: AppSession = { ...session, doctor: freshDoc };
        setSession(updated);
        await localStore.saveSession(updated);
      }
      await mydocApi.getPatientsList(50, true).catch(() => []);
    }
  };

  const handleAuthenticated = async (newSession: AppSession) => {
    setSession(newSession);
    setPatientTab('home');
    setDoctorTab('schedule');
    setDoctorSelectedPatient(null);
    await localStore.saveSession(newSession);
    if (branches.length === 0) {
      try {
        const loaded = await mydocApi.getBranches(true);
        setBranches(loaded);
      } catch {
        // Ignore
      }
    }
  };

  const handleSelectBranch = async (branchId: number) => {
    if (!session) return;
    const updated: AppSession = { ...session, selectedBranchId: branchId };
    setSession(updated);
    await localStore.saveSession(updated);
  };

  const handleLogout = async () => {
    await localStore.clearSession();
    setSession(null);
    setDoctorSelectedPatient(null);
  };

  if (bootstrapping) {
    return (
      <SafeAreaProvider>
        <View style={styles.splash}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" backgroundColor={COLORS.white} />
      {!session ? (
        <View style={commonStyles.screen}>
          <SyncBanner />
          <LoginScreen onAuthenticated={(s) => void handleAuthenticated(s)} />
        </View>
      ) : (
        <SafeAreaView style={commonStyles.screen} edges={['top']}>
          <SyncBanner />

          {session.role === 'patient' ? (
            <>
              <View style={{ flex: 1 }}>
                {patientTab === 'home' ? (
                  <PatientHomeScreen
                    patient={session.patient}
                    branches={branches}
                    selectedBranchId={session.selectedBranchId}
                    onSelectBranch={(id) => void handleSelectBranch(id)}
                    onOpenBooking={() => setPatientTab('booking')}
                  />
                ) : null}

                {patientTab === 'booking' ? (
                  <BookingScreen
                    patient={session.patient}
                    branches={branches}
                    selectedBranchId={session.selectedBranchId}
                    onSelectBranch={(id) => void handleSelectBranch(id)}
                    onBookedSuccess={() => setPatientTab('home')}
                  />
                ) : null}

                {patientTab === 'medcard' ? (
                  <MedicalRecordScreen
                    patient={session.patient}
                    branches={branches}
                    selectedBranchId={session.selectedBranchId}
                    onSelectBranch={(id) => void handleSelectBranch(id)}
                  />
                ) : null}

                {patientTab === 'profile' ? (
                  <PatientProfileScreen
                    patient={session.patient}
                    branches={branches}
                    selectedBranchId={session.selectedBranchId}
                    onSelectBranch={(id) => void handleSelectBranch(id)}
                    onSyncAll={handleSyncAll}
                    onLogout={() => void handleLogout()}
                  />
                ) : null}
              </View>

              <BottomTabBar
                tabs={PATIENT_TABS}
                activeTab={patientTab}
                onSelectTab={setPatientTab}
              />
            </>
          ) : doctorSelectedPatient ? (
            <PatientDetailDoctorScreen
              patientId={doctorSelectedPatient.id}
              fallbackName={doctorSelectedPatient.name}
              doctor={session.doctor}
              selectedBranchId={session.selectedBranchId}
              onBack={() => setDoctorSelectedPatient(null)}
            />
          ) : (
            <>
              <View style={{ flex: 1 }}>
                {doctorTab === 'schedule' ? (
                  <DoctorScheduleScreen
                    doctor={session.doctor}
                    branches={branches}
                    selectedBranchId={session.selectedBranchId}
                    onSelectBranch={(id) => void handleSelectBranch(id)}
                    onOpenPatient={(id, name) =>
                      setDoctorSelectedPatient({ id, name })
                    }
                  />
                ) : null}

                {doctorTab === 'patients' ? (
                  <DoctorPatientsScreen
                    doctor={session.doctor}
                    branches={branches}
                    selectedBranchId={session.selectedBranchId}
                    onSelectBranch={(id) => void handleSelectBranch(id)}
                    onOpenPatient={(id, name) =>
                      setDoctorSelectedPatient({ id, name })
                    }
                  />
                ) : null}

                {doctorTab === 'profile' ? (
                  <DoctorProfileScreen
                    doctor={session.doctor}
                    branches={branches}
                    selectedBranchId={session.selectedBranchId}
                    onSelectBranch={(id) => void handleSelectBranch(id)}
                    onSyncAll={handleSyncAll}
                    onLogout={() => void handleLogout()}
                  />
                ) : null}
              </View>

              <BottomTabBar
                tabs={DOCTOR_TABS}
                activeTab={doctorTab}
                onSelectTab={setDoctorTab}
              />
            </>
          )}
        </SafeAreaView>
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
