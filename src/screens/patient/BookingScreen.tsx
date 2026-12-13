import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  Stethoscope,
} from 'lucide-react-native';
import { mydocApi } from '../../api/mydocApi';
import { ClinicHeader } from '../../components/ClinicHeader';
import { EmptyState } from '../../components/EmptyState';
import { COLORS, commonStyles } from '../../theme/theme';
import {
  BookingService,
  BookingSlot,
  BookingStaffMember,
  Branch,
  Patient,
} from '../../types/mydoc';
import {
  formatKzt,
  formatShortTime,
  getUpcomingAlmatyDays,
} from '../../utils/almatyDate';

interface BookingScreenProps {
  patient: Patient;
  branches: Branch[];
  selectedBranchId: number;
  onSelectBranch: (branchId: number) => void;
  onBookedSuccess: () => void;
}

export const BookingScreen: React.FC<BookingScreenProps> = ({
  patient,
  branches,
  selectedBranchId,
  onSelectBranch,
  onBookedSuccess,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // Step 1: Services
  const [services, setServices] = useState<BookingService[]>([]);
  const [serviceQuery, setServiceQuery] = useState('');
  const [selectedService, setSelectedService] = useState<BookingService | null>(
    null
  );

  // Step 2: Staff
  const [staff, setStaff] = useState<BookingStaffMember[]>([]);
  const [selectedStaff, setSelectedStaff] = useState<BookingStaffMember | null>(
    null
  );

  // Step 3: Date & Slot
  const days = useMemo(() => getUpcomingAlmatyDays(7), []);
  const [selectedDay, setSelectedDay] = useState(days[0].date);
  const [availableDates, setAvailableDates] = useState<string[]>([]);
  const [slots, setSlots] = useState<BookingSlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<BookingSlot | null>(null);

  // Step 4: Comment & submit
  const [comment, setComment] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset booking wizard whenever branch changes
  useEffect(() => {
    setStep(1);
    setServiceQuery('');
    setSelectedService(null);
    setSelectedStaff(null);
    setSelectedSlot(null);
    setAvailableDates([]);
    setSlots([]);
    setComment('');
    setError(null);
    void loadServices();
  }, [selectedBranchId]);

  const loadServices = async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const list = await mydocApi.getBookingServices(selectedBranchId, forceRefresh);
      setServices(list);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Не удалось загрузить услуги филиала'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSelectService = async (service: BookingService) => {
    setSelectedService(service);
    setSelectedStaff(null);
    setSelectedSlot(null);
    setStep(2);
    setLoading(true);
    setError(null);
    try {
      const list = await mydocApi.getBookingStaff(selectedBranchId, service.id);
      setStaff(list);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Не удалось загрузить врачей по услуге'
      );
    } finally {
      setLoading(false);
    }
  };

  const loadAvailability = async (
    serviceId: number,
    staffId: number,
    day: string,
    autoFallbackToAvailable = false,
    durationMinutes?: number
  ) => {
    setLoading(true);
    setError(null);
    setSelectedSlot(null);
    try {
      const res = await mydocApi.getBookingAvailabilityWithDates(
        selectedBranchId,
        serviceId,
        staffId,
        day,
        durationMinutes
      );
      setAvailableDates(res.available_dates);
      const availSlots = res.slots.filter((s) => s.available);
      if (
        autoFallbackToAvailable &&
        availSlots.length === 0 &&
        res.available_dates.length > 0 &&
        res.available_dates[0] !== day
      ) {
        const nextDay = res.available_dates[0];
        setSelectedDay(nextDay);
        const nextRes = await mydocApi.getBookingAvailabilityWithDates(
          selectedBranchId,
          serviceId,
          staffId,
          nextDay,
          durationMinutes
        );
        setAvailableDates(nextRes.available_dates);
        setSlots(nextRes.slots.filter((s) => s.available));
      } else {
        setSlots(availSlots);
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Не удалось загрузить свободные слоты'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSelectStaff = async (member: BookingStaffMember) => {
    if (!selectedService) return;
    setSelectedStaff(member);
    setAvailableDates([]);
    setSlots([]);
    setStep(3);
    await loadAvailability(
      selectedService.id,
      member.id,
      selectedDay,
      true,
      selectedService.duration
    );
  };

  const handleSelectDay = async (day: string) => {
    setSelectedDay(day);
    if (selectedService && selectedStaff) {
      await loadAvailability(
        selectedService.id,
        selectedStaff.id,
        day,
        false,
        selectedService.duration
      );
    }
  };

  const handleConfirmBooking = async () => {
    if (!selectedService || !selectedStaff || !selectedSlot) return;
    setSubmitting(true);
    setError(null);
    try {
      await mydocApi.createAppointment({
        branch_id: selectedBranchId,
        master_id: selectedStaff.id,
        service_ids: selectedService.id,
        day: selectedDay,
        time_from: selectedSlot.time_from,
        cl_id: patient.id,
        comment: comment.trim() || undefined,
      });

      Alert.alert(
        'Запись создана',
        `Вы записаны на ${selectedDay} в ${formatShortTime(
          selectedSlot.time_from
        )}.`,
        [{ text: 'К записям', onPress: onBookedSuccess }]
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Не удалось подтвердить запись'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const filteredServices = services.filter((s) => {
    const q = serviceQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      (s.category_name ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <View style={commonStyles.screen}>
      <ClinicHeader
        title="Онлайн-запись"
        subtitle={`Шаг ${step} из 4 • Пошаговый выбор`}
        badgeText={`ID ${patient.id}`}
        branches={branches}
        selectedBranchId={selectedBranchId}
        onSelectBranch={onSelectBranch}
      />

      {/* Stepper Bar */}
      <View style={styles.stepperBar}>
        {[1, 2, 3, 4].map((num) => (
          <View
            key={num}
            style={[
              styles.stepSegment,
              num <= step && styles.stepSegmentActive,
            ]}
          />
        ))}
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {step > 1 ? (
          <TouchableOpacity
            style={styles.backRow}
            onPress={() => {
              setError(null);
              setStep((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3) : 1));
            }}
          >
            <ArrowLeft size={16} color={COLORS.primaryDark} />
            <Text style={styles.backText}>Назад к шагу {step - 1}</Text>
          </TouchableOpacity>
        ) : null}

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {/* STEP 1: Services */}
        {step === 1 ? (
          <View style={{ gap: 12 }}>
            <View style={styles.sectionHeaderRow}>
              <Text style={commonStyles.sectionTitle}>1. Выберите услугу</Text>
              <TouchableOpacity
                style={styles.refreshPill}
                onPress={() => void loadServices(true)}
              >
                <RefreshCw size={14} color={COLORS.primaryDark} />
                <Text style={styles.refreshPillText}>Обновить</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.searchRow}>
              <Search size={18} color={COLORS.textSecondary} />
              <TextInput
                style={styles.searchInput}
                value={serviceQuery}
                onChangeText={setServiceQuery}
                placeholder="Поиск услуги или направления..."
                placeholderTextColor={COLORS.textMuted}
              />
            </View>

            {loading ? (
              <ActivityIndicator
                size="large"
                color={COLORS.primary}
                style={{ marginTop: 24 }}
              />
            ) : filteredServices.length === 0 ? (
              <EmptyState
                icon={<Stethoscope size={24} color={COLORS.primaryDark} />}
                title="Услуги не найдены"
                description="Попробуйте изменить поисковый запрос или выбрать другой филиал."
              />
            ) : (
              filteredServices.map((srv) => (
                <TouchableOpacity
                  key={String(srv.id)}
                  style={[commonStyles.card, styles.listCard]}
                  onPress={() => void handleSelectService(srv)}
                  activeOpacity={0.8}
                >
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={styles.categoryBadge}>
                      {srv.category_name ?? 'Медицинская услуга'}
                    </Text>
                    <Text style={styles.itemTitle}>{srv.name}</Text>
                    {srv.duration ? (
                      <Text style={commonStyles.mutedText}>
                        Длительность: {srv.duration} мин
                      </Text>
                    ) : null}
                  </View>
                  {srv.price !== undefined ? (
                    <Text style={styles.priceText}>{formatKzt(srv.price)}</Text>
                  ) : null}
                </TouchableOpacity>
              ))
            )}
          </View>
        ) : null}

        {/* STEP 2: Doctors */}
        {step === 2 ? (
          <View style={{ gap: 12 }}>
            <View style={styles.sectionHeaderRow}>
              <Text style={commonStyles.sectionTitle}>2. Выберите врача</Text>
              {selectedService ? (
                <TouchableOpacity
                  style={styles.refreshPill}
                  onPress={() => void handleSelectService(selectedService)}
                >
                  <RefreshCw size={14} color={COLORS.primaryDark} />
                  <Text style={styles.refreshPillText}>Обновить</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            <Text style={commonStyles.mutedText}>
              Услуга: {selectedService?.name}
            </Text>

            {loading ? (
              <ActivityIndicator
                size="large"
                color={COLORS.primary}
                style={{ marginTop: 24 }}
              />
            ) : staff.length === 0 ? (
              <EmptyState
                icon={<Stethoscope size={24} color={COLORS.primaryDark} />}
                title="Нет доступных врачей"
                description="Для выбранной услуги в этом филиале врачи пока не назначены."
              />
            ) : (
              staff.map((doc) => (
                <TouchableOpacity
                  key={String(doc.id)}
                  style={[commonStyles.card, styles.listCard]}
                  onPress={() => void handleSelectStaff(doc)}
                  activeOpacity={0.8}
                >
                  <View style={styles.avatar}>
                    <Stethoscope size={20} color={COLORS.primaryDark} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>{doc.fullname}</Text>
                    <Text style={commonStyles.mutedText}>
                      {doc.specialty ?? 'Врач-специалист'}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))
            )}
          </View>
        ) : null}

        {/* STEP 3: Date & Slots */}
        {step === 3 ? (
          <View style={{ gap: 14 }}>
            <View style={styles.sectionHeaderRow}>
              <Text style={commonStyles.sectionTitle}>
                3. Выберите дату и время
              </Text>
              {selectedService && selectedStaff ? (
                <TouchableOpacity
                  style={styles.refreshPill}
                  onPress={() =>
                    void loadAvailability(
                      selectedService.id,
                      selectedStaff.id,
                      selectedDay,
                      false,
                      selectedService.duration
                    )
                  }
                >
                  <RefreshCw size={14} color={COLORS.primaryDark} />
                  <Text style={styles.refreshPillText}>Обновить</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            <Text style={commonStyles.mutedText}>
              {selectedStaff?.fullname} • {selectedService?.name}
            </Text>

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
                    onPress={() => void handleSelectDay(d.date)}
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

            {loading ? (
              <ActivityIndicator
                size="large"
                color={COLORS.primary}
                style={{ marginTop: 24 }}
              />
            ) : slots.length === 0 ? (
              <EmptyState
                icon={<Calendar size={24} color={COLORS.primaryDark} />}
                title="Свободных слотов на этот день нет"
                description="Выберите другую дату в ленте выше."
              />
            ) : (
              <View style={styles.slotsGrid}>
                {slots.map((slot) => {
                  const active = selectedSlot?.time_from === slot.time_from;
                  return (
                    <TouchableOpacity
                      key={slot.time_from}
                      style={[styles.slotChip, active && styles.slotChipActive]}
                      onPress={() => {
                        setSelectedSlot(slot);
                        setStep(4);
                      }}
                    >
                      <Clock
                        size={14}
                        color={active ? COLORS.primaryDark : COLORS.textSecondary}
                      />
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
          </View>
        ) : null}

        {/* STEP 4: Confirmation */}
        {step === 4 ? (
          <View style={{ gap: 14 }}>
            <Text style={commonStyles.sectionTitle}>4. Подтверждение записи</Text>

            <View style={[commonStyles.card, styles.summaryCard]}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Пациент</Text>
                <Text style={styles.summaryValue}>{patient.fio}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Услуга</Text>
                <Text style={styles.summaryValue}>{selectedService?.name}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Врач</Text>
                <Text style={styles.summaryValue}>
                  {selectedStaff?.fullname}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Дата и время</Text>
                <Text style={[styles.summaryValue, { color: COLORS.primaryDark }]}>
                  {selectedDay} • {formatShortTime(selectedSlot?.time_from)}
                </Text>
              </View>
              {selectedService?.price !== undefined ? (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Стоимость</Text>
                  <Text style={styles.summaryValue}>
                    {formatKzt(selectedService.price)}
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={{ gap: 6 }}>
              <Text style={styles.inputLabel}>Комментарий для клиники</Text>
              <TextInput
                style={[commonStyles.input, { minHeight: 84, paddingTop: 12 }]}
                value={comment}
                onChangeText={setComment}
                placeholder="Жалобы или пожелания (необязательно)"
                placeholderTextColor={COLORS.textMuted}
                multiline
                textAlignVertical="top"
              />
            </View>

            <TouchableOpacity
              style={[commonStyles.primaryButton, submitting && { opacity: 0.7 }]}
              onPress={() => void handleConfirmBooking()}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <>
                  <CheckCircle2 size={18} color={COLORS.white} />
                  <Text style={commonStyles.primaryButtonText}>
                    Подтвердить запись
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  stepperBar: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  stepSegment: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
  },
  stepSegmentActive: {
    backgroundColor: COLORS.primary,
  },
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 28,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  backText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primaryDark,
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
  searchRow: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  listCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  categoryBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  priceText: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.primaryDark,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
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
    backgroundColor: COLORS.white,
    alignItems: 'center',
    minWidth: 76,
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
  slotsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  slotChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    minHeight: 46,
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
  summaryCard: {
    gap: 12,
  },
  summaryRow: {
    gap: 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.background,
    paddingBottom: 8,
  },
  summaryLabel: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  summaryValue: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  refreshPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: COLORS.primarySoft,
  },
  refreshPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
});
