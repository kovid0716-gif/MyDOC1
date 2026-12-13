import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Calendar, Clock, X } from 'lucide-react-native';
import { mydocApi } from '../api/mydocApi';
import { COLORS, commonStyles } from '../theme/theme';
import { AppointmentJournalItem, BookingSlot } from '../types/mydoc';
import { formatShortTime, getUpcomingAlmatyDays } from '../utils/almatyDate';

interface RescheduleModalProps {
  visible: boolean;
  appointment: AppointmentJournalItem | null;
  branchId: number;
  onClose: () => void;
  onSuccess: () => void;
}

export const RescheduleModal: React.FC<RescheduleModalProps> = ({
  visible,
  appointment,
  branchId,
  onClose,
  onSuccess,
}) => {
  const days = useMemo(() => getUpcomingAlmatyDays(7), []);
  const [selectedDay, setSelectedDay] = useState(days[0].date);
  const [availableDates, setAvailableDates] = useState<string[]>([]);
  const [slots, setSlots] = useState<BookingSlot[]>([]);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible && appointment) {
      setSelectedDay(days[0].date);
      setAvailableDates([]);
      setSlots([]);
      setSelectedTime(null);
      setError(null);
    }
  }, [visible, appointment?.id, days]);

  useEffect(() => {
    if (!visible || !appointment) return;
    let active = true;

    const loadSlots = async () => {
      setLoadingSlots(true);
      setError(null);
      setSelectedTime(null);
      try {
        const services = await mydocApi.getBookingServices(branchId);
        const srv =
          (appointment.service_id
            ? services.find((s) => s.id === appointment.service_id)
            : undefined) ?? services[0];
        const srvId = appointment.service_id ?? srv?.id;
        if (srvId && appointment.master_id) {
          const fetched = await mydocApi.getBookingAvailabilityWithDates(
            branchId,
            srvId,
            appointment.master_id,
            selectedDay,
            srv?.duration
          );
          if (active) {
            setAvailableDates(fetched.available_dates);
            setSlots(fetched.slots.filter((s) => s.available));
          }
        } else if (active) {
          setSlots([]);
        }
      } catch (e) {
        if (active) {
          setSlots([]);
          setError(
            e instanceof Error ? e.message : 'Не удалось загрузить свободные слоты'
          );
        }
      } finally {
        if (active) setLoadingSlots(false);
      }
    };

    void loadSlots();
    return () => {
      active = false;
    };
  }, [visible, appointment, branchId, selectedDay]);

  const handleConfirm = async () => {
    if (!appointment || !selectedTime) return;
    setSubmitting(true);
    setError(null);
    try {
      await mydocApi.rescheduleAppointment(appointment.id, {
        branch_id: branchId,
        day: selectedDay,
        time_from: selectedTime,
      });
      onSuccess();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось перенести запись');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Перенос записи</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={20} color={COLORS.textSecondary} />
            </TouchableOpacity>
          </View>

          {appointment ? (
            <Text style={styles.subtitle}>
              {appointment.service_name ?? 'Приём специалиста'} •{' '}
              {appointment.doctor_name ?? 'Врач'}
            </Text>
          ) : null}

          <View style={styles.sectionLabelRow}>
            <Calendar size={16} color={COLORS.primaryDark} />
            <Text style={styles.sectionLabel}>Новая дата (Asia/Almaty)</Text>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.daysRow}
          >
            {(availableDates.length > 0
              ? Array.from(new Set([selectedDay, ...availableDates.slice(0, 14)])).map((dateStr) => {
                  const matched = days.find((d) => d.date === dateStr);
                  return matched ?? { date: dateStr, weekday: 'Доступно', label: dateStr };
                })
              : days
            ).map((d) => {
              const active = d.date === selectedDay;
              return (
                <TouchableOpacity
                  key={d.date}
                  style={[styles.dayChip, active && styles.dayChipActive]}
                  onPress={() => setSelectedDay(d.date)}
                >
                  <Text
                    style={[
                      styles.dayWeekday,
                      active && styles.dayTextActive,
                    ]}
                  >
                    {d.weekday}
                  </Text>
                  <Text
                    style={[styles.dayLabel, active && styles.dayTextActive]}
                  >
                    {d.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <View style={styles.sectionLabelRow}>
            <Clock size={16} color={COLORS.primaryDark} />
            <Text style={styles.sectionLabel}>Свободное время</Text>
          </View>

          {loadingSlots ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={COLORS.primary} />
              <Text style={commonStyles.mutedText}>Загружаем слоты из API...</Text>
            </View>
          ) : slots.length === 0 ? (
            <Text style={commonStyles.mutedText}>
              На выбранную дату свободных слотов в API нет.
            </Text>
          ) : (
            <View style={styles.slotsGrid}>
              {slots.map((slot) => {
                const active = selectedTime === slot.time_from;
                return (
                  <TouchableOpacity
                    key={slot.time_from}
                    style={[styles.slotChip, active && styles.slotChipActive]}
                    onPress={() => setSelectedTime(slot.time_from)}
                  >
                    <Text
                      style={[
                        styles.slotText,
                        active && styles.slotTextActive,
                      ]}
                    >
                      {formatShortTime(slot.time_from)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <TouchableOpacity
            style={[
              commonStyles.primaryButton,
              styles.confirmBtn,
              (!selectedTime || submitting) && { opacity: 0.55 },
            ]}
            disabled={!selectedTime || submitting}
            onPress={handleConfirm}
          >
            {submitting ? (
              <ActivityIndicator color={COLORS.white} />
            ) : (
              <Text style={commonStyles.primaryButtonText}>
                Подтвердить перенос
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtitle: {
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  sectionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  sectionLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  daysRow: {
    gap: 8,
    paddingVertical: 4,
  },
  dayChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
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
  loadingBox: {
    paddingVertical: 20,
    alignItems: 'center',
    gap: 8,
  },
  slotsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  slotChip: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    minHeight: 44,
    justifyContent: 'center',
  },
  slotChipActive: {
    backgroundColor: COLORS.primarySoft,
    borderColor: COLORS.primary,
  },
  slotText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  slotTextActive: {
    color: COLORS.primaryDark,
  },
  errorText: {
    color: COLORS.statusCancelledText,
    fontSize: 13,
    fontWeight: '600',
  },
  confirmBtn: {
    marginTop: 8,
  },
});
