import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Calendar, ChevronRight, Clock, RefreshCw, User } from 'lucide-react-native';
import { mydocApi } from '../../api/mydocApi';
import { ClinicHeader } from '../../components/ClinicHeader';
import { EmptyState } from '../../components/EmptyState';
import { StatusPill } from '../../components/StatusPill';
import { COLORS, commonStyles } from '../../theme/theme';
import {
  AppointmentJournalItem,
  Branch,
  DoctorUser,
} from '../../types/mydoc';
import {
  formatDateRu,
  formatShortTime,
  getUpcomingAlmatyDays,
} from '../../utils/almatyDate';

interface DoctorScheduleScreenProps {
  doctor: DoctorUser;
  branches: Branch[];
  selectedBranchId: number;
  onSelectBranch: (branchId: number) => void;
  onOpenPatient: (patientId: number, fallbackName?: string) => void;
}

export const DoctorScheduleScreen: React.FC<DoctorScheduleScreenProps> = ({
  doctor,
  branches,
  selectedBranchId,
  onSelectBranch,
  onOpenPatient,
}) => {
  const days = useMemo(() => getUpcomingAlmatyDays(7), []);
  const [selectedDay, setSelectedDay] = useState(days[0].date);
  const [appointments, setAppointments] = useState<AppointmentJournalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const doctorBranches = branches.filter((b) =>
    doctor.branch_ids.includes(b.id)
  );
  const visibleBranches =
    doctorBranches.length > 0 ? doctorBranches : branches;

  const loadSchedule = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const list = await mydocApi.getJournal({
          branch_id: selectedBranchId,
          master_id: doctor.id,
          day: selectedDay,
        });
        const sorted = list.filter((a) => !a.is_cancelled).sort((a, b) =>
          a.time_from.localeCompare(b.time_from)
        );
        setAppointments(sorted);
      } catch (e) {
        setError(
          e instanceof Error ? e.message : 'Не удалось загрузить расписание'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedBranchId, doctor.id, selectedDay]
  );

  useEffect(() => {
    void loadSchedule();
  }, [loadSchedule]);

  return (
    <View style={commonStyles.screen}>
      <ClinicHeader
        title={doctor.fullname}
        subtitle={doctor.position ?? 'Кабинет врача'}
        badgeText={`Врач ID ${doctor.id}`}
        branches={visibleBranches}
        selectedBranchId={selectedBranchId}
        onSelectBranch={onSelectBranch}
      />

      <View style={styles.daysBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.daysRow}
        >
          {days.map((d) => {
            const active = d.date === selectedDay;
            return (
              <TouchableOpacity
                key={d.date}
                style={[styles.dayChip, active && styles.dayChipActive]}
                onPress={() => setSelectedDay(d.date)}
              >
                <Text
                  style={[styles.dayWeekday, active && styles.dayTextActive]}
                >
                  {d.weekday}
                </Text>
                <Text style={[styles.dayLabel, active && styles.dayTextActive]}>
                  {d.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadSchedule(true)}
            tintColor={COLORS.primary}
          />
        }
      >
        <View style={styles.sectionHeaderRow}>
          <Text style={commonStyles.sectionTitle}>
            Приёмы на {formatDateRu(selectedDay)}{loading ? '' : ` (${appointments.length})`}
          </Text>
          <TouchableOpacity
            style={styles.refreshBtn}
            onPress={() => void loadSchedule(true)}
          >
            <RefreshCw size={14} color={COLORS.primaryDark} />
            <Text style={styles.refreshBtnText}>Обновить</Text>
          </TouchableOpacity>
        </View>

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={commonStyles.mutedText}>
              Загружаем журнал записей...
            </Text>
          </View>
        ) : appointments.length === 0 ? (
          <EmptyState
            icon={<Calendar size={24} color={COLORS.primaryDark} />}
            title="На выбранную дату записей нет"
            description="Выберите другую дату или переключите филиал в шапке экрана."
          />
        ) : (
          appointments.map((item) => {
            const pid = item.patient_id;
            return (
              <TouchableOpacity
                key={String(item.id)}
                style={[commonStyles.card, styles.apptCard]}
                disabled={!pid}
                onPress={() => {
                  if (pid) onOpenPatient(pid, item.patient_name);
                }}
                activeOpacity={0.8}
              >
                <View style={styles.topRow}>
                  <View style={styles.timeBadge}>
                    <Clock size={14} color={COLORS.primaryDark} />
                    <Text style={styles.timeText}>
                      {formatShortTime(item.time_from)}
                      {item.time_to ? `–${formatShortTime(item.time_to)}` : ''}
                    </Text>
                  </View>
                  <StatusPill statusCode={item.status} />
                </View>

                <View style={styles.patientRow}>
                  <User size={16} color={COLORS.textSecondary} />
                  <Text style={styles.patientName}>
                    {item.patient_name ?? `Пациент #${pid ?? '—'}`}
                  </Text>
                  {pid ? (
                    <ChevronRight size={18} color={COLORS.textMuted} />
                  ) : null}
                </View>

                <Text style={commonStyles.mutedText}>
                  {item.service_name ?? 'Приём специалиста'}
                </Text>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  daysBar: {
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingVertical: 10,
  },
  daysRow: {
    paddingHorizontal: 16,
    gap: 8,
  },
  dayChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    minWidth: 74,
  },
  dayChipActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  dayWeekday: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  dayLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  dayTextActive: {
    color: COLORS.white,
  },
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 28,
  },
  errorBox: {
    backgroundColor: COLORS.statusCancelledBg,
    borderRadius: 12,
    padding: 12,
  },
  errorText: {
    color: COLORS.statusCancelledText,
    fontSize: 13,
    fontWeight: '600',
  },
  loadingWrap: {
    paddingVertical: 36,
    alignItems: 'center',
    gap: 10,
  },
  apptCard: {
    gap: 8,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  timeText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.primaryDark,
  },
  patientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  patientName: {
    flex: 1,
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
});
