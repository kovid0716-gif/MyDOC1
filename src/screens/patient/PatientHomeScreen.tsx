import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Calendar,
  CalendarPlus,
  RefreshCw,
  XCircle,
} from 'lucide-react-native';
import { mydocApi } from '../../api/mydocApi';
import { ClinicHeader } from '../../components/ClinicHeader';
import { EmptyState } from '../../components/EmptyState';
import { RescheduleModal } from '../../components/RescheduleModal';
import { VisitCard } from '../../components/VisitCard';
import { COLORS, commonStyles } from '../../theme/theme';
import { AppointmentJournalItem, Branch, Patient } from '../../types/mydoc';
import {
  formatAlmatyDateTime,
  formatDateRu,
  formatShortTime,
} from '../../utils/almatyDate';

interface PatientHomeScreenProps {
  patient: Patient;
  branches: Branch[];
  selectedBranchId: number;
  onSelectBranch: (branchId: number) => void;
  onOpenBooking: () => void;
}

export const PatientHomeScreen: React.FC<PatientHomeScreenProps> = ({
  patient,
  branches,
  selectedBranchId,
  onSelectBranch,
  onOpenBooking,
}) => {
  const [appointments, setAppointments] = useState<AppointmentJournalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] =
    useState<AppointmentJournalItem | null>(null);
  const [cancellingId, setCancellingId] = useState<number | null>(null);

  const loadJournal = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const list = await mydocApi.getJournal({
          branch_id: selectedBranchId,
          patient_id: patient.id,
        });
        const sorted = [...list].sort((a, b) =>
          `${a.day} ${a.time_from}`.localeCompare(`${b.day} ${b.time_from}`)
        );
        setAppointments(sorted);
      } catch (e) {
        setError(
          e instanceof Error ? e.message : 'Не удалось загрузить записи'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedBranchId, patient.id]
  );

  useEffect(() => {
    void loadJournal();
  }, [loadJournal]);

  const handleCancel = (item: AppointmentJournalItem) => {
    Alert.alert(
      'Отмена записи',
      `Отменить приём ${formatDateRu(item.day)} в ${formatShortTime(item.time_from)}?`,
      [
        { text: 'Нет', style: 'cancel' },
        {
          text: 'Да, отменить',
          style: 'destructive',
          onPress: async () => {
            setCancellingId(item.id);
            try {
              await mydocApi.cancelAppointment(
                item.id,
                selectedBranchId,
                'Отменено в приложении'
              );
              await loadJournal(true);
            } catch (e) {
              Alert.alert(
                'Ошибка',
                e instanceof Error ? e.message : 'Не удалось отменить запись'
              );
            } finally {
              setCancellingId(null);
            }
          },
        },
      ]
    );
  };

  // Записи отсортированы по возрастанию; сравниваем со временем Алматы.
  const now = formatAlmatyDateTime().slice(0, 16);
  const isUpcoming = (a: AppointmentJournalItem) =>
    !a.is_cancelled &&
    (a.status === 1 || a.status === 4 || a.status === 5) &&
    `${a.day} ${a.time_from}` > now;
  const upcoming = appointments.filter(isUpcoming);
  const history = appointments.filter((a) => !isUpcoming(a)).reverse();

  return (
    <View style={commonStyles.screen}>
      <ClinicHeader
        title={`Здравствуйте, ${patient.fio}`}
        subtitle={patient.phone || 'Личный кабинет пациента'}
        badgeText={patient.iin ? `ИИН ${patient.iin}` : `ID ${patient.id}`}
        branches={branches}
        selectedBranchId={selectedBranchId}
        onSelectBranch={onSelectBranch}
      />

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadJournal(true)}
            tintColor={COLORS.primary}
          />
        }
      >
        {/* Quick Booking Hero Card */}
        <TouchableOpacity
          style={styles.heroCard}
          onPress={onOpenBooking}
          activeOpacity={0.9}
        >
          <View style={styles.heroIconWrap}>
            <CalendarPlus size={26} color={COLORS.primaryDark} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.heroTitle}>Записаться на приём</Text>
            <Text style={styles.heroSubtitle}>
              Выбор услуги, врача и свободного слота в выбранном филиале
            </Text>
          </View>
        </TouchableOpacity>

        <View style={styles.sectionHeader}>
          <Text style={commonStyles.sectionTitle}>Предстоящие записи</Text>
          <TouchableOpacity
            onPress={() => void loadJournal(true)}
            style={styles.refreshBtn}
          >
            <RefreshCw size={15} color={COLORS.primaryDark} />
            <Text style={styles.refreshBtnText}>Обновить</Text>
          </TouchableOpacity>
        </View>

        {error ? (
          <View style={[commonStyles.card, styles.errorCard]}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={commonStyles.mutedText}>
              Загружаем расписание филиала...
            </Text>
          </View>
        ) : error && appointments.length === 0 ? null : (
          <>
            {upcoming.length === 0 ? (
              <EmptyState
                icon={<Calendar size={26} color={COLORS.primaryDark} />}
                title="Предстоящих записей нет"
                description="Выберите другой филиал сверху или запишитесь к врачу."
                actionLabel="Записаться онлайн"
                onAction={onOpenBooking}
              />
            ) : (
              upcoming.map((item) => (
                <VisitCard key={String(item.id)} visit={item}>
                  <View style={styles.actionsRow}>
                    <TouchableOpacity
                      style={[commonStyles.secondaryButton, { flex: 1 }]}
                      onPress={() => setRescheduleTarget(item)}
                      activeOpacity={0.8}
                    >
                      <Text style={commonStyles.secondaryButtonText}>Перенести</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.cancelBtn, { flex: 1 }]}
                      onPress={() => handleCancel(item)}
                      disabled={cancellingId === item.id}
                      activeOpacity={0.8}
                    >
                      {cancellingId === item.id ? (
                        <ActivityIndicator
                          size="small"
                          color={COLORS.statusCancelledText}
                        />
                      ) : (
                        <>
                          <XCircle size={16} color={COLORS.statusCancelledText} />
                          <Text style={styles.cancelBtnText}>Отменить</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                </VisitCard>
              ))
            )}

            <Text style={commonStyles.sectionTitle}>
              История приёмов ({history.length})
            </Text>
            {history.length === 0 ? (
              <Text style={commonStyles.mutedText}>
                В этом филиале у вас ещё не было приёмов.
              </Text>
            ) : (
              history.map((item) => <VisitCard key={String(item.id)} visit={item} />)
            )}
          </>
        )}
      </ScrollView>

      <RescheduleModal
        visible={rescheduleTarget !== null}
        appointment={rescheduleTarget}
        branchId={selectedBranchId}
        onClose={() => setRescheduleTarget(null)}
        onSuccess={() => void loadJournal(true)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 28,
  },
  heroCard: {
    backgroundColor: COLORS.primary,
    borderRadius: 18,
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 4,
  },
  heroIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.white,
  },
  heroSubtitle: {
    fontSize: 13,
    color: COLORS.primarySoft,
    marginTop: 3,
    lineHeight: 18,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: COLORS.primarySoft,
  },
  refreshBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
  loadingCard: {
    paddingVertical: 36,
    alignItems: 'center',
    gap: 10,
  },
  errorCard: {
    backgroundColor: COLORS.statusCancelledBg,
    borderColor: COLORS.statusCancelledBg,
  },
  errorText: {
    color: COLORS.statusCancelledText,
    fontSize: 13,
    fontWeight: '600',
  },
  apptCard: {
    gap: 10,
  },
  apptTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  apptId: {
    fontSize: 12,
    color: COLORS.textMuted,
    fontWeight: '600',
  },
  serviceTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaText: {
    fontSize: 14,
    color: COLORS.textSecondary,
    fontWeight: '500',
  },
  dateTimeText: {
    fontSize: 14,
    color: COLORS.primaryDark,
    fontWeight: '700',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  cancelBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: COLORS.statusCancelledBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
  },
  cancelBtnText: {
    color: COLORS.statusCancelledText,
    fontSize: 14,
    fontWeight: '700',
  },
});
