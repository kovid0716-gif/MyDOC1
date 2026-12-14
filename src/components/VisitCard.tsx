import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Building2, Clock, Stethoscope } from 'lucide-react-native';
import { COLORS, commonStyles } from '../theme/theme';
import { AppointmentJournalItem } from '../types/mydoc';
import { formatDateRu, formatKzt, formatShortTime } from '../utils/almatyDate';
import { StatusPill } from './StatusPill';

interface VisitCardProps {
  visit: AppointmentJournalItem;
  branchName?: string;
  /** Кнопки действий под карточкой (перенос, отмена). */
  children?: React.ReactNode;
}

/** Одна запись журнала MyDoc: услуга, врач, время, статус и стоимость. */
export const VisitCard: React.FC<VisitCardProps> = ({
  visit,
  branchName,
  children,
}) => (
  <View style={[commonStyles.card, styles.card]}>
    <View style={styles.top}>
      {visit.is_cancelled ? (
        <StatusPill labelOverride="Отменена" toneOverride="cancelled" />
      ) : (
        <StatusPill statusCode={visit.status} />
      )}
      <Text style={styles.id}>№{visit.id}</Text>
    </View>

    <Text style={styles.service}>{visit.service_name ?? 'Услуга не указана'}</Text>

    <View style={styles.row}>
      <Clock size={15} color={COLORS.primaryDark} />
      <Text style={styles.time}>
        {formatDateRu(visit.day)}, {formatShortTime(visit.time_from)}
        {visit.time_to ? `–${formatShortTime(visit.time_to)}` : ''}
      </Text>
    </View>

    <View style={styles.row}>
      <Stethoscope size={15} color={COLORS.textSecondary} />
      <Text style={styles.text}>
        {visit.doctor_name ?? `Врач №${visit.master_id ?? '—'}`}
      </Text>
    </View>

    {branchName ? (
      <View style={styles.row}>
        <Building2 size={15} color={COLORS.textSecondary} />
        <Text style={styles.text}>{branchName}</Text>
      </View>
    ) : null}

    {visit.price !== undefined ? (
      <Text style={styles.price}>{formatKzt(visit.price)}</Text>
    ) : null}
    {visit.comment ? (
      <Text style={commonStyles.mutedText}>{visit.comment}</Text>
    ) : null}

    {children}
  </View>
);

const styles = StyleSheet.create({
  card: { gap: 8 },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  id: { fontSize: 12, color: COLORS.textMuted },
  service: { fontSize: 16, fontWeight: '700', color: COLORS.textPrimary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  text: { flex: 1, fontSize: 14, color: COLORS.textSecondary },
  time: { flex: 1, fontSize: 14, fontWeight: '700', color: COLORS.primaryDark },
  price: { fontSize: 14, fontWeight: '700', color: COLORS.textPrimary },
});
