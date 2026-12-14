import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ChevronRight, RefreshCw, Search, User, Users } from 'lucide-react-native';
import { mydocApi } from '../../api/mydocApi';
import { ClinicHeader } from '../../components/ClinicHeader';
import { EmptyState } from '../../components/EmptyState';
import { COLORS, commonStyles } from '../../theme/theme';
import { formatDateRu } from '../../utils/almatyDate';
import { Branch, BranchPatient, DoctorUser } from '../../types/mydoc';

interface DoctorPatientsScreenProps {
  doctor: DoctorUser;
  branches: Branch[];
  selectedBranchId: number;
  onSelectBranch: (branchId: number) => void;
  onOpenPatient: (patientId: number, fallbackName?: string) => void;
}

export const DoctorPatientsScreen: React.FC<DoctorPatientsScreenProps> = ({
  doctor,
  branches,
  selectedBranchId,
  onSelectBranch,
  onOpenPatient,
}) => {
  const [patients, setPatients] = useState<BranchPatient[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const doctorBranches = branches.filter((b) =>
    doctor.branch_ids.includes(b.id)
  );
  const visibleBranches =
    doctorBranches.length > 0 ? doctorBranches : branches;

  const loadPatients = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const list = await mydocApi.getBranchPatients(selectedBranchId);
      setPatients(list);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Не удалось загрузить базу пациентов'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedBranchId]);

  useEffect(() => {
    void loadPatients();
  }, [loadPatients]);

  const filtered = patients.filter((p) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      p.fio.toLowerCase().includes(q) ||
      p.phone.toLowerCase().includes(q) ||
      p.iin.toLowerCase().includes(q) ||
      String(p.id).includes(q)
    );
  });

  return (
    <View style={commonStyles.screen}>
      <ClinicHeader
        title="Пациенты клиники"
        subtitle="Картотека и заполнение протоколов"
        badgeText={`Врач ID ${doctor.id}`}
        branches={visibleBranches}
        selectedBranchId={selectedBranchId}
        onSelectBranch={onSelectBranch}
      />

      <View style={styles.searchWrap}>
        <View style={styles.searchBar}>
          <Search size={18} color={COLORS.textSecondary} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Поиск по ФИО, ИИН или телефону..."
            placeholderTextColor={COLORS.textMuted}
          />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadPatients(true)}
            tintColor={COLORS.primary}
          />
        }
      >
        <View style={styles.refreshRow}>
          <Text style={commonStyles.mutedText}>Пациентов в филиале: {loading ? '…' : patients.length}</Text>
          <TouchableOpacity
            style={styles.refreshBtn}
            onPress={() => void loadPatients(true)}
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
            <Text style={commonStyles.mutedText}>Загружаем базу пациентов...</Text>
          </View>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Users size={24} color={COLORS.primaryDark} />}
            title="Пациенты не найдены"
            description="Измените поисковый запрос или потяните список вниз для обновления."
          />
        ) : (
          filtered.map((item) => (
            <TouchableOpacity
              key={String(item.id)}
              style={[commonStyles.card, styles.patientCard]}
              onPress={() => onOpenPatient(item.id, item.fio)}
              activeOpacity={0.8}
            >
              <View style={styles.avatar}>
                <User size={20} color={COLORS.primaryDark} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fio}>{item.fio}</Text>
                <Text style={commonStyles.mutedText}>
                  {item.iin ? `ИИН ${item.iin}` : `ID ${item.id}`} •{' '}
                  {item.phone || 'Телефон не указан'}
                </Text>
                <Text style={commonStyles.mutedText}>
                  {item.visits_count > 0
                    ? `Записей: ${item.visits_count}${
                        item.last_visit
                          ? ` • последняя ${formatDateRu(item.last_visit)}`
                          : ''
                      }`
                    : 'Записей в филиале нет'}
                </Text>
              </View>
              <ChevronRight size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          ))
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  searchWrap: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  searchBar: {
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
  content: {
    padding: 16,
    gap: 10,
    paddingBottom: 28,
  },
  loadingWrap: {
    paddingVertical: 36,
    alignItems: 'center',
    gap: 10,
  },
  patientCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fio: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textPrimary,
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
  refreshRow: {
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
