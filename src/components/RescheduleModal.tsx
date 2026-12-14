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
import {
  formatDateRu,
  formatShortTime,
  getUpcomingAlmatyDays,
  parseTimeToSecondsOfDay,
  toDayChip,
} from '../utils/almatyDate';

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
        const from = parseTimeToSecondsOfDay(appointment.time_from);
        const to = parseTimeToSecondsOfDay(appointment.time_to);
        const durationMinutes =
          from !== null && to !== null && to > from ? (to - from) / 60 : undefined;
        if (appointment.service_ids.length > 0 && appointment.master_id) {
          const fetched = await mydocApi.getBookingAvailabilityWithDates(
            branchId,
            appointment.service_ids,
            appointment.master_id,
            selectedDay,
            durationMinutes
          );
          if (active) {
            setAvailableDates(fetched.available_dates);
            // Сегодня приёма нет — сразу открываем ближайший доступный день.
            const firstDate = fetched.available_dates[0];
            if (selectedDay === days[0].date && firstDate && firstDate > selectedDay) {
              setSelectedDay(firstDate);
              return;
            }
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
    if (!appointment?.master_id || !selectedTime) return;
    setSubmitting(true);
    setError(null);
    try {
      await mydocApi.rescheduleAppointment(appointment.id, {
        master_id: appointment.master_id,
        service_ids: appointment.service_ids,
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
              {'\n'}Сейчас: {formatDateRu(appointment.day)},{' '}
              {formatShortTime(appointment.time_from)}
            </Text>
          ) : null}

          <View style={styles.sectionLabelRow}>
            <Calendar size={16} color={COLORS.primaryDark} />
            <Text style={styles.sectionLabel}>Новая дата</Text>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.daysRow}
          >
            {(availableDates.length > 0
              ? Array.from(new Set([selectedDay, ...availableDates.slice(0, 14)])).sort().map((dateStr) => {
                  const matched = days.find((d) => d.date === dateStr);
                  return matched ?? toDayChip(dateStr);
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
              <Text style={commonStyles.mutedText}>Загружаем свободное время...</Text>
            </View>
          ) : slots.length === 0 ? (
            <Text style={commonStyles.mutedText}>
              На эту дату свободного времени нет. Выберите другую.
            </Text>
          ) : (
            <ScrollView
              style={styles.slotsScroll}
              contentContainerStyle={styles.slotsGrid}
            >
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
            </ScrollView>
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
    paddingBottom: 36,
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
  slotsScroll: {
    flexGrow: 0,
    maxHeight: 220,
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
