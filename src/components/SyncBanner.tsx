import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { apiQueue, QueueStatus } from '../api/mydocApi';
import { COLORS } from '../theme/theme';

export const SyncBanner: React.FC = () => {
  const [status, setStatus] = useState<QueueStatus>(apiQueue.getStatus());

  useEffect(() => {
    return apiQueue.subscribe(setStatus);
  }, []);

  if (!status.isSyncing) return null;

  return (
    <View style={styles.container}>
      <ActivityIndicator size="small" color={COLORS.primaryDark} />
      <Text style={styles.text}>
        Синхронизация с MyDoc...
        {status.pendingCount > 1 ? ` (в очереди: ${status.pendingCount})` : ''}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primarySoft,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  text: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.primaryDark,
  },
});
