import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { COLORS } from '../theme/theme';
import { APPOINTMENT_STATUS_META } from '../types/mydoc';

interface StatusPillProps {
  statusCode?: number;
  labelOverride?: string;
  toneOverride?: 'confirmed' | 'pending' | 'prepaid' | 'cancelled';
}

export const StatusPill: React.FC<StatusPillProps> = ({
  statusCode,
  labelOverride,
  toneOverride,
}) => {
  const meta =
    statusCode !== undefined
      ? APPOINTMENT_STATUS_META[statusCode] ?? {
          label: `Статус ${statusCode}`,
          tone: 'pending' as const,
        }
      : { label: labelOverride ?? 'Статус', tone: toneOverride ?? 'confirmed' };

  const label = labelOverride ?? meta.label;
  const tone = toneOverride ?? meta.tone;

  const palette = {
    confirmed: {
      bg: COLORS.statusConfirmedBg,
      text: COLORS.statusConfirmedText,
    },
    pending: {
      bg: COLORS.statusPendingBg,
      text: COLORS.statusPendingText,
    },
    prepaid: {
      bg: COLORS.statusPrepaidBg,
      text: COLORS.statusPrepaidText,
    },
    cancelled: {
      bg: COLORS.statusCancelledBg,
      text: COLORS.statusCancelledText,
    },
  }[tone];

  return (
    <View style={[styles.pill, { backgroundColor: palette.bg }]}>
      <Text style={[styles.text, { color: palette.text }]}>{label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    alignSelf: 'flex-start',
  },
  text: {
    fontSize: 12,
    fontWeight: '700',
  },
});
