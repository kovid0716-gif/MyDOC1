import React, { useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Building2,
  LogOut,
  Phone,
  RefreshCw,
  ShieldCheck,
  User,
} from 'lucide-react-native';
import { ClinicHeader } from '../../components/ClinicHeader';
import { COLORS, commonStyles } from '../../theme/theme';
import { Branch, Patient } from '../../types/mydoc';

interface PatientProfileScreenProps {
  patient: Patient;
  branches: Branch[];
  selectedBranchId: number;
  onSelectBranch: (branchId: number) => void;
  onSyncAll?: () => Promise<void>;
  onLogout: () => void;
}

export const PatientProfileScreen: React.FC<PatientProfileScreenProps> = ({
  patient,
  branches,
  selectedBranchId,
  onSelectBranch,
  onSyncAll,
  onLogout,
}) => {
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);
  const activeBranch = branches.find((b) => b.id === selectedBranchId);

  const handleSync = async () => {
    if (!onSyncAll) return;
    setSyncing(true);
    setSyncNotice(null);
    try {
      await onSyncAll();
      setSyncNotice({
        text: 'Все данные успешно обновлены с api.my-doc.kz',
        isError: false,
      });
    } catch (e) {
      setSyncNotice({
        text: e instanceof Error ? e.message : 'Ошибка синхронизации с API',
        isError: true,
      });
    } finally {
      setSyncing(false);
    }
  };

  return (
    <View style={commonStyles.screen}>
      <ClinicHeader
        title="Профиль пациента"
        subtitle="Личные данные MyDoc"
        badgeText={patient.iin ? `ИИН ${patient.iin}` : undefined}
        branches={branches}
        selectedBranchId={selectedBranchId}
        onSelectBranch={onSelectBranch}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={[commonStyles.card, styles.profileCard]}>
          <View style={styles.avatar}>
            <User size={28} color={COLORS.primaryDark} />
          </View>
          <Text style={styles.fio}>{patient.fio}</Text>
          <Text style={commonStyles.mutedText}>Пациент клиники MyDoc</Text>
        </View>

        <View style={[commonStyles.card, { gap: 14 }]}>
          <View style={styles.infoRow}>
            <ShieldCheck size={18} color={COLORS.primaryDark} />
            <View style={{ flex: 1 }}>
              <Text style={styles.infoLabel}>ИИН</Text>
              <Text style={styles.infoValue}>
                {patient.iin || 'Не указан в профиле'}
              </Text>
            </View>
          </View>

          <View style={styles.infoRow}>
            <Phone size={18} color={COLORS.primaryDark} />
            <View style={{ flex: 1 }}>
              <Text style={styles.infoLabel}>Телефон</Text>
              <Text style={styles.infoValue}>{patient.phone || '—'}</Text>
            </View>
          </View>

          <View style={styles.infoRow}>
            <Building2 size={18} color={COLORS.primaryDark} />
            <View style={{ flex: 1 }}>
              <Text style={styles.infoLabel}>Активный филиал</Text>
              <Text style={styles.infoValue}>
                {activeBranch?.name ?? `Филиал #${selectedBranchId}`}
              </Text>
            </View>
          </View>
        </View>

        {syncNotice ? (
          <View
            style={[
              styles.noticeBox,
              {
                backgroundColor: syncNotice.isError
                  ? COLORS.statusCancelledBg
                  : COLORS.statusConfirmedBg,
              },
            ]}
          >
            <Text
              style={[
                styles.noticeText,
                {
                  color: syncNotice.isError
                    ? COLORS.statusCancelledText
                    : COLORS.statusConfirmedText,
                },
              ]}
            >
              {syncNotice.text}
            </Text>
          </View>
        ) : null}

        {onSyncAll ? (
          <TouchableOpacity
            style={commonStyles.secondaryButton}
            onPress={() => void handleSync()}
            disabled={syncing}
            activeOpacity={0.85}
          >
            {syncing ? (
              <>
                <ActivityIndicator size="small" color={COLORS.primaryDark} />
                <Text style={commonStyles.secondaryButtonText}>
                  Синхронизация с api.my-doc.kz...
                </Text>
              </>
            ) : (
              <>
                <RefreshCw size={18} color={COLORS.primaryDark} />
                <Text style={commonStyles.secondaryButtonText}>
                  Подтянуть обновления с API MyDoc
                </Text>
              </>
            )}
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          style={styles.logoutBtn}
          onPress={onLogout}
          activeOpacity={0.85}
        >
          <LogOut size={18} color={COLORS.statusCancelledText} />
          <Text style={styles.logoutText}>Сменить роль или выйти</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 14,
  },
  profileCard: {
    alignItems: 'center',
    paddingVertical: 24,
    gap: 6,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  fio: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.textPrimary,
    textAlign: 'center',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  infoLabel: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  infoValue: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  logoutBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: COLORS.statusCancelledBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
  },
  logoutText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.statusCancelledText,
  },
  noticeBox: {
    borderRadius: 12,
    padding: 12,
  },
  noticeText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
