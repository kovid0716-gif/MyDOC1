import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  CreditCard,
  ExternalLink,
  FileText,
  HeartPulse,
  Receipt,
  RefreshCw,
} from 'lucide-react-native';
import { mydocApi } from '../../api/mydocApi';
import { ClinicHeader } from '../../components/ClinicHeader';
import { EmptyState } from '../../components/EmptyState';
import { StatusPill } from '../../components/StatusPill';
import { localStore } from '../../storage/localStore';
import { COLORS, commonStyles } from '../../theme/theme';
import {
  Branch,
  JournalPayment,
  Patient,
  PatientSeeingRecord,
  PaymentCheck,
} from '../../types/mydoc';
import { formatDateRu, formatDateTimeRu, formatKzt } from '../../utils/almatyDate';

interface MedicalRecordScreenProps {
  patient: Patient;
  branches: Branch[];
  selectedBranchId: number;
  onSelectBranch: (branchId: number) => void;
}

type SubTab = 'exams' | 'payments' | 'uzi';

export const MedicalRecordScreen: React.FC<MedicalRecordScreenProps> = ({
  patient,
  branches,
  selectedBranchId,
  onSelectBranch,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('exams');
  const [exams, setExams] = useState<PatientSeeingRecord[]>([]);
  const [payments, setPayments] = useState<JournalPayment[]>([]);
  const [checks, setChecks] = useState<PaymentCheck[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const [seeingRes, localRes, payRes, checkRes] = await Promise.allSettled([
          mydocApi.getPatientSeeing(patient.id, selectedBranchId),
          localStore.getLocalProtocols(patient.id),
          mydocApi.getJournalPayments(patient.id, selectedBranchId),
          mydocApi.getPaymentChecks(patient.id, selectedBranchId),
        ]);

        const remoteExams = seeingRes.status === 'fulfilled' ? seeingRes.value : [];
        const localExams = localRes.status === 'fulfilled' ? localRes.value : [];
        const payList = payRes.status === 'fulfilled' ? payRes.value : [];
        const checkList = checkRes.status === 'fulfilled' ? checkRes.value : [];

        const localForBranch = localExams.filter(
          (r) => !r.branch_id || r.branch_id === selectedBranchId
        );
        setExams([...localForBranch, ...remoteExams]);
        setPayments(payList);
        setChecks(checkList);

        const firstRejected = [seeingRes, payRes, checkRes].find(
          (r): r is PromiseRejectedResult => r.status === 'rejected'
        );
        if (firstRejected) {
          setError(
            firstRejected.reason instanceof Error
              ? firstRejected.reason.message
              : 'Часть данных медкарты не удалось загрузить'
          );
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [patient.id, selectedBranchId]
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openOfdCheck = async (url?: string) => {
    if (!url) {
      Alert.alert('Чек недоступен', 'Ссылка на фискальный чек ОФД отсутствует.');
      return;
    }
    const supported = await Linking.canOpenURL(url);
    if (supported) {
      await Linking.openURL(url);
    } else {
      Alert.alert('Ошибка', 'Не удалось открыть ссылку ОФД.');
    }
  };

  const totalPaid = payments.reduce(
    (sum, p) => sum + (p.is_income ? p.amount : -p.amount),
    0
  );
  const uziRecords = exams.filter((rec) => {
    const text = `${rec.service_name ?? ''} ${rec.details
      .map((g) => g.group_name)
      .join(' ')}`.toLowerCase();
    return /(^|[^а-яё])узи([^а-яё]|$)/.test(text) || text.includes('ультразвук');
  });

  return (
    <View style={commonStyles.screen}>
      <ClinicHeader
        title="Медкарта и чеки"
        subtitle={patient.fio}
        badgeText={patient.iin ? `ИИН ${patient.iin}` : undefined}
        branches={branches}
        selectedBranchId={selectedBranchId}
        onSelectBranch={onSelectBranch}
      />

      <View style={styles.segmentWrap}>
        {(
          [
            { key: 'exams', label: 'Осмотры' },
            { key: 'payments', label: 'Платежи и чеки' },
            { key: 'uzi', label: 'УЗИ и Сводка' },
          ] as const
        ).map((tab) => {
          const active = subTab === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[styles.segmentBtn, active && styles.segmentBtnActive]}
              onPress={() => setSubTab(tab.key)}
            >
              <Text
                style={[styles.segmentText, active && styles.segmentTextActive]}
                numberOfLines={1}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadData(true)}
            tintColor={COLORS.primary}
          />
        }
      >
        <View style={styles.refreshRow}>
          <Text style={commonStyles.mutedText}>Данные из MyDoc</Text>
          <TouchableOpacity
            style={styles.refreshBtn}
            onPress={() => void loadData(true)}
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
            <Text style={commonStyles.mutedText}>Загружаем медкарту...</Text>
          </View>
        ) : null}

        {!loading && subTab === 'exams' ? (
          exams.length === 0 ? (
            <EmptyState
              icon={<FileText size={24} color={COLORS.primaryDark} />}
              title="Осмотры пока не найдены"
              description="Протоколы приёмов врачей в выбранном филиале появятся здесь."
            />
          ) : (
            exams.map((exam) => (
              <View key={String(exam.id)} style={[commonStyles.card, styles.examCard]}>
                <View style={styles.examHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.examTitle}>
                      {exam.service_name ?? 'Приём врача'}
                    </Text>
                    <Text style={commonStyles.mutedText}>
                      {exam.doctor_name ?? 'Специалист'} • {formatDateTimeRu(exam.created_at)}
                    </Text>
                  </View>
                  {exam.isLocalStub ? (
                    <StatusPill
                      labelOverride="Черновик на устройстве"
                      toneOverride="pending"
                    />
                  ) : (
                    <StatusPill
                      labelOverride="Из MyDoc"
                      toneOverride="confirmed"
                    />
                  )}
                </View>

                {exam.details.map((grp, gIdx) => (
                  <View key={`${grp.group_name}_${gIdx}`} style={styles.groupBox}>
                    <Text style={styles.groupTitle}>{grp.group_name}</Text>
                    {grp.data.map((d, dIdx) => (
                      <View key={dIdx} style={styles.detailRow}>
                        {d.label || d.name ? (
                          <Text style={styles.detailLabel}>
                            {d.label ?? d.name}:{' '}
                          </Text>
                        ) : null}
                        <Text style={styles.detailValue}>{d.value}</Text>
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            ))
          )
        ) : null}

        {!loading && subTab === 'payments' ? (
          <View style={{ gap: 12 }}>
            <Text style={commonStyles.sectionTitle}>Фискальные чеки ОФД</Text>
            {checks.length === 0 ? (
              <EmptyState
                icon={<Receipt size={24} color={COLORS.primaryDark} />}
                title="Чеков ОФД пока нет"
                description="После оплаты услуг в клинике здесь появится ссылка на фискальный чек."
              />
            ) : (
              checks.map((chk) => (
                <View key={String(chk.id)} style={[commonStyles.card, styles.payCard]}>
                  <View style={styles.payTop}>
                    <Text style={styles.payAmount}>{formatKzt(chk.amount)}</Text>
                    <StatusPill labelOverride="Чек ОФД" toneOverride="prepaid" />
                  </View>
                  <Text style={commonStyles.mutedText}>
                    {formatDateRu(chk.created_at)}{' '}
                    {chk.fiscal_number ? `• ФП ${chk.fiscal_number}` : ''}
                  </Text>
                  {chk.url ? (
                    <TouchableOpacity
                      style={commonStyles.secondaryButton}
                      onPress={() => void openOfdCheck(chk.url)}
                    >
                      <ExternalLink size={16} color={COLORS.primaryDark} />
                      <Text style={commonStyles.secondaryButtonText}>
                        Открыть чек ОФД
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              ))
            )}

            <Text style={[commonStyles.sectionTitle, { marginTop: 8 }]}>
              История платежей филиала
            </Text>
            {payments.length === 0 ? (
              <EmptyState
                icon={<CreditCard size={24} color={COLORS.primaryDark} />}
                title="Платежи в филиале отсутствуют"
                description="Выберите другой филиал сверху для просмотра платежей."
              />
            ) : (
              payments.map((pay) => (
                <View key={String(pay.id)} style={[commonStyles.card, styles.payCard]}>
                  <View style={styles.payTop}>
                    <Text style={styles.payAmount}>{formatKzt(pay.amount)}</Text>
                    <StatusPill
                      labelOverride={pay.payment_type ?? 'Оплачено'}
                      toneOverride={pay.is_income ? 'confirmed' : 'cancelled'}
                    />
                  </View>
                  <Text style={commonStyles.mutedText}>{formatDateRu(pay.created_at)}</Text>
                  {pay.comment ? (
                    <Text style={styles.payComment}>{pay.comment}</Text>
                  ) : null}
                </View>
              ))
            )}
          </View>
        ) : null}

        {!loading && subTab === 'uzi' ? (
          <View style={{ gap: 14 }}>
            <View style={[commonStyles.card, styles.summaryCard]}>
              <Text style={commonStyles.mutedText}>
                Оплачено в филиале
              </Text>
              <Text style={styles.summaryAmount}>{formatKzt(totalPaid)}</Text>
              <Text style={commonStyles.mutedText}>
                Операций: {payments.length} • Чеков ОФД: {checks.length}
              </Text>
            </View>

            <Text style={commonStyles.sectionTitle}>
              Протоколы УЗИ ({uziRecords.length})
            </Text>
            {uziRecords.length === 0 ? (
              <EmptyState
                icon={<HeartPulse size={24} color={COLORS.primaryDark} />}
                title="УЗИ-протоколы не найдены"
                description="В выбранном филиале ультразвуковые исследования для этого пациента отсутствуют."
              />
            ) : (
              uziRecords.map((rec) => (
                <View key={String(rec.id)} style={[commonStyles.card, styles.examCard]}>
                  <View style={styles.examHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.examTitle}>
                        {rec.service_name ?? 'УЗИ'}
                      </Text>
                      <Text style={commonStyles.mutedText}>
                        {rec.doctor_name ?? 'Специалист'} • {formatDateTimeRu(rec.created_at)}
                      </Text>
                    </View>
                    <StatusPill labelOverride="УЗИ" toneOverride="prepaid" />
                  </View>

                  {rec.details.map((grp, gIdx) => (
                    <View key={`${grp.group_name}_${gIdx}`} style={styles.groupBox}>
                      <Text style={styles.groupTitle}>{grp.group_name}</Text>
                      {grp.data.map((d, dIdx) => (
                        <View key={dIdx} style={styles.detailRow}>
                          {d.label || d.name ? (
                            <Text style={styles.detailLabel}>
                              {d.label ?? d.name}:{' '}
                            </Text>
                          ) : null}
                          <Text style={styles.detailValue}>{d.value}</Text>
                        </View>
                      ))}
                    </View>
                  ))}
                </View>
              ))
            )}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  segmentWrap: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 8,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  segmentBtnActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  segmentTextActive: {
    color: COLORS.white,
  },
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 28,
  },
  loadingWrap: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 10,
  },
  examCard: {
    gap: 12,
  },
  examHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  examTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  groupBox: {
    backgroundColor: COLORS.background,
    borderRadius: 12,
    padding: 12,
    gap: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  groupTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.primaryDark,
  },
  detailRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  detailLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  detailValue: {
    fontSize: 13,
    color: COLORS.textSecondary,
    flexShrink: 1,
  },
  payCard: {
    gap: 8,
  },
  payTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  payAmount: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  payComment: {
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  summaryCard: {
    gap: 6,
  },
  summaryAmount: {
    fontSize: 24,
    fontWeight: '800',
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
