import React, { useCallback, useEffect, useState } from 'react';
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
  CheckCircle2,
  FileText,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react-native';
import { mydocApi } from '../../api/mydocApi';
import { EmptyState } from '../../components/EmptyState';
import { StatusPill } from '../../components/StatusPill';
import { VisitCard } from '../../components/VisitCard';
import { localStore } from '../../storage/localStore';
import { COLORS, commonStyles } from '../../theme/theme';
import {
  AppointmentJournalItem,
  Branch,
  DoctorUser,
  Patient,
  PatientSeeingRecord,
} from '../../types/mydoc';
import { formatAlmatyDateTime, formatDateRu, formatDateTimeRu } from '../../utils/almatyDate';

interface PatientDetailDoctorScreenProps {
  patientId: number;
  fallbackName?: string;
  doctor: DoctorUser;
  branches: Branch[];
  selectedBranchId: number;
  onBack: () => void;
}

export const PatientDetailDoctorScreen: React.FC<
  PatientDetailDoctorScreenProps
> = ({ patientId, fallbackName, doctor, branches, selectedBranchId, onBack }) => {
  const [patient, setPatient] = useState<Patient | null>(null);
  const [history, setHistory] = useState<PatientSeeingRecord[]>([]);
  const [visits, setVisits] = useState<AppointmentJournalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Protocol template form state
  const [complaints, setComplaints] = useState('');
  const [objective, setObjective] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [recommendations, setRecommendations] = useState('');
  const [showAllVisits, setShowAllVisits] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadPatientAndHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [patRes, journalRes, seeingRes, localRes] = await Promise.allSettled([
        mydocApi.getPatientById(patientId),
        mydocApi.getJournal({ patient_id: patientId }),
        mydocApi.getPatientSeeing(patientId),
        localStore.getLocalProtocols(patientId),
      ]);
      const pat = patRes.status === 'fulfilled' ? patRes.value : null;
      const remoteSeeing = seeingRes.status === 'fulfilled' ? seeingRes.value : [];
      const localSeeing = localRes.status === 'fulfilled' ? localRes.value : [];
      setPatient(pat);
      setVisits(
        journalRes.status === 'fulfilled'
          ? [...journalRes.value].sort((a, b) =>
              `${b.day} ${b.time_from}`.localeCompare(`${a.day} ${a.time_from}`)
            )
          : []
      );
      setHistory([...localSeeing, ...remoteSeeing]);

      const firstRejected = [patRes, journalRes, seeingRes].find(
        (r): r is PromiseRejectedResult => r.status === 'rejected'
      );
      if (firstRejected) {
        setError(
          firstRejected.reason instanceof Error
            ? firstRejected.reason.message
            : 'Не удалось полностью загрузить карту пациента'
        );
      }
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    void loadPatientAndHistory();
  }, [loadPatientAndHistory]);

  const handleSaveProtocol = async () => {
    if (!complaints.trim() && !objective.trim() && !diagnosis.trim()) {
      Alert.alert(
        'Заполните протокол',
        'Укажите жалобы, объективный осмотр или диагноз перед сохранением.'
      );
      return;
    }

    setSaving(true);
    try {
      const newRecord: PatientSeeingRecord = {
        id: `local_${Date.now()}`,
        patient_id: patientId,
        branch_id: selectedBranchId,
        doctor_name: doctor.fullname,
        service_name: 'Протокол осмотра врача',
        created_at: formatAlmatyDateTime(),
        isLocalStub: true,
        details: [
          {
            group_name: 'Клинический осмотр',
            data: [
              { label: 'Жалобы', value: complaints.trim() },
              { label: 'Объективный осмотр', value: objective.trim() },
            ].filter((d) => d.value),
          },
          {
            group_name: 'Заключение и план',
            data: [
              { label: 'Диагноз', value: diagnosis.trim() },
              { label: 'Назначения и рекомендации', value: recommendations.trim() },
            ].filter((d) => d.value),
          },
        ].filter((g) => g.data.length > 0),
      };

      const updatedLocal = await localStore.saveLocalProtocol(
        patientId,
        newRecord
      );
      setHistory((prev) => [
        updatedLocal[0],
        ...prev.filter((p) => String(p.id) !== String(updatedLocal[0].id)),
      ]);
      setComplaints('');
      setObjective('');
      setDiagnosis('');
      setRecommendations('');
      Alert.alert(
        'Черновик сохранён',
        'Черновик хранится на этом устройстве и в MyDoc не отправлен.'
      );
    } finally {
      setSaving(false);
    }
  };

  const now = formatAlmatyDateTime().slice(0, 16);
  const pastVisits = visits.filter(
    (v) => !v.is_cancelled && `${v.day} ${v.time_from}` <= now
  );

  return (
    <View style={commonStyles.screen}>
      {/* Top Bar */}
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.backBtn} onPress={onBack}>
          <ArrowLeft size={20} color={COLORS.textPrimary} />
          <Text style={styles.backText}>Назад</Text>
        </TouchableOpacity>
        <Text style={styles.topTitle} numberOfLines={1}>
          Карточка пациента
        </Text>
        <View style={{ width: 64 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {loading ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={commonStyles.mutedText}>
              Загружаем профиль и историю осмотров...
            </Text>
          </View>
        ) : (
          <>
            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {/* Patient Profile Card */}
            <View style={[commonStyles.card, { gap: 10 }]}>
              <View style={styles.patientHeader}>
                <View style={styles.avatar}>
                  <User size={22} color={COLORS.primaryDark} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.patientName}>
                    {patient?.fio ?? fallbackName ?? `Пациент #${patientId}`}
                  </Text>
                  <Text style={commonStyles.mutedText}>ID: {patientId}</Text>
                </View>
              </View>

              <View style={styles.metaRow}>
                <ShieldCheck size={16} color={COLORS.primaryDark} />
                <Text style={styles.metaText}>
                  ИИН: {patient?.iin || 'Не указан'}
                </Text>
              </View>
              <View style={styles.metaRow}>
                <Phone size={16} color={COLORS.primaryDark} />
                <Text style={styles.metaText}>
                  Телефон: {patient?.phone || 'Не указан'}
                </Text>
              </View>
              <View style={styles.metaRow}>
                <User size={16} color={COLORS.primaryDark} />
                <Text style={styles.metaText}>
                  {patient?.birth_date
                    ? `Дата рождения: ${formatDateRu(patient.birth_date)}`
                    : 'Дата рождения не указана'}
                  {patient?.sex === 1 ? ' • мужской' : patient?.sex === 0 ? ' • женский' : ''}
                </Text>
              </View>
              {patient?.address ? (
                <Text style={styles.metaText}>Адрес: {patient.address}</Text>
              ) : null}
              {patient?.registered_at ? (
                <Text style={commonStyles.mutedText}>
                  Карта создана {formatDateRu(patient.registered_at)}
                </Text>
              ) : null}
            </View>

            <Text style={commonStyles.sectionTitle}>
              История приёмов ({pastVisits.length})
            </Text>
            {visits.length === 0 ? (
              <Text style={commonStyles.mutedText}>Записей в журнале нет.</Text>
            ) : (
              <>
                {(showAllVisits ? visits : pastVisits.slice(0, 5)).map((visit) => (
                  <VisitCard
                    key={String(visit.id)}
                    visit={visit}
                    branchName={branches.find((b) => b.id === visit.branch_id)?.name}
                  />
                ))}
                {visits.length > Math.min(5, pastVisits.length) ? (
                  <TouchableOpacity
                    style={commonStyles.outlineButton}
                    onPress={() => setShowAllVisits((v) => !v)}
                  >
                    <Text style={commonStyles.outlineButtonText}>
                      {showAllVisits ? 'Свернуть' : `Все записи с будущими и отменёнными (${visits.length})`}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </>
            )}

            {/* History */}
            <Text style={commonStyles.sectionTitle}>
              История осмотров ({history.length})
            </Text>

            {history.length === 0 ? (
              <EmptyState
                icon={<FileText size={24} color={COLORS.primaryDark} />}
                title="Осмотров пока нет"
                description="В MyDoc нет протоколов осмотра этого пациента."
              />
            ) : (
              history.map((rec) => (
                <View
                  key={String(rec.id)}
                  style={[commonStyles.card, styles.historyCard]}
                >
                  <View style={styles.historyHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.historyTitle}>
                        {rec.service_name ?? 'Осмотр специалиста'}
                      </Text>
                      <Text style={commonStyles.mutedText}>
                        {rec.doctor_name ?? 'Врач'} • {formatDateTimeRu(rec.created_at)}
                      </Text>
                    </View>
                  </View>

                  {rec.isLocalStub ? (
                    <StatusPill
                      labelOverride="Хранится на устройстве, в MyDoc не отправляется"
                      toneOverride="pending"
                    />
                  ) : null}

                  {rec.details.map((grp, idx) => (
                    <View key={idx} style={styles.groupBox}>
                      <Text style={styles.groupName}>{grp.group_name}</Text>
                      {grp.data.map((d, dIdx) => (
                        <Text key={dIdx} style={styles.detailLine}>
                          {d.label ? (
                            <Text style={{ fontWeight: '700' }}>{d.label}: </Text>
                          ) : null}
                          {d.value}
                        </Text>
                      ))}
                    </View>
                  ))}
                </View>
              ))
            )}

            {/* New Protocol Form */}
            <View style={[commonStyles.card, styles.formCard]}>
              <Text style={commonStyles.sectionTitle}>
                Черновик протокола осмотра
              </Text>
              <StatusPill
                labelOverride="Хранится на устройстве, в MyDoc не отправляется"
                toneOverride="pending"
              />

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Жалобы</Text>
                <TextInput
                  style={styles.textArea}
                  value={complaints}
                  onChangeText={setComplaints}
                  placeholder="Опишите жалобы пациента..."
                  placeholderTextColor={COLORS.textMuted}
                  multiline
                  textAlignVertical="top"
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Объективный осмотр</Text>
                <TextInput
                  style={styles.textArea}
                  value={objective}
                  onChangeText={setObjective}
                  placeholder="АД, ЧСС, температура, данные осмотра..."
                  placeholderTextColor={COLORS.textMuted}
                  multiline
                  textAlignVertical="top"
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Диагноз</Text>
                <TextInput
                  style={commonStyles.input}
                  value={diagnosis}
                  onChangeText={setDiagnosis}
                  placeholder="Код МКБ-10 и формулировка диагноза"
                  placeholderTextColor={COLORS.textMuted}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Назначения и рекомендации</Text>
                <TextInput
                  style={styles.textArea}
                  value={recommendations}
                  onChangeText={setRecommendations}
                  placeholder="Медикаменты, режим, дообследования..."
                  placeholderTextColor={COLORS.textMuted}
                  multiline
                  textAlignVertical="top"
                />
              </View>

              <TouchableOpacity
                style={[commonStyles.primaryButton, saving && { opacity: 0.7 }]}
                onPress={() => void handleSaveProtocol()}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color={COLORS.white} />
                ) : (
                  <>
                    <CheckCircle2 size={18} color={COLORS.white} />
                    <Text style={commonStyles.primaryButtonText}>
                      Сохранить черновик
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  topBar: {
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 40,
    minWidth: 64,
  },
  backText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  topTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 28,
  },
  loadingWrap: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 10,
  },
  patientHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  patientName: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaText: {
    fontSize: 14,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  formCard: {
    gap: 12,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  textArea: {
    minHeight: 76,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: COLORS.background,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  switchLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  switchLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
    flex: 1,
  },
  historyCard: {
    gap: 10,
  },
  historyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  historyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  groupBox: {
    backgroundColor: COLORS.background,
    borderRadius: 12,
    padding: 12,
    gap: 5,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  groupName: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.primaryDark,
  },
  detailLine: {
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 19,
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
});
