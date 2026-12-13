import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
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
  Stamp,
  User,
} from 'lucide-react-native';
import { mydocApi } from '../../api/mydocApi';
import { EmptyState } from '../../components/EmptyState';
import { StatusPill } from '../../components/StatusPill';
import { localStore } from '../../storage/localStore';
import { COLORS, commonStyles } from '../../theme/theme';
import {
  DoctorUser,
  Patient,
  PatientSeeingRecord,
} from '../../types/mydoc';
import { formatAlmatyDateTime } from '../../utils/almatyDate';

interface PatientDetailDoctorScreenProps {
  patientId: number;
  fallbackName?: string;
  doctor: DoctorUser;
  selectedBranchId: number;
  onBack: () => void;
}

export const PatientDetailDoctorScreen: React.FC<
  PatientDetailDoctorScreenProps
> = ({ patientId, fallbackName, doctor, selectedBranchId, onBack }) => {
  const [patient, setPatient] = useState<Patient | null>(null);
  const [history, setHistory] = useState<PatientSeeingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Protocol template form state
  const [complaints, setComplaints] = useState('');
  const [objective, setObjective] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [recommendations, setRecommendations] = useState('');
  const [attachSignatureStamp, setAttachSignatureStamp] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadPatientAndHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [patRes, seeingRes, localRes] = await Promise.allSettled([
        mydocApi.getPatientById(patientId),
        mydocApi.getPatientSeeing(patientId),
        localStore.getLocalProtocols(patientId),
      ]);
      const pat = patRes.status === 'fulfilled' ? patRes.value : null;
      const remoteSeeing = seeingRes.status === 'fulfilled' ? seeingRes.value : [];
      const localSeeing = localRes.status === 'fulfilled' ? localRes.value : [];
      setPatient(pat);
      setHistory([...localSeeing, ...remoteSeeing]);

      const firstRejected = [patRes, seeingRes].find(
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
        hasSignatureStamp: attachSignatureStamp,
        details: [
          {
            group_name: 'Клинический осмотр',
            data: [
              { label: 'Жалобы', value: complaints.trim() || 'Не предъявляет' },
              {
                label: 'Объективный осмотр',
                value: objective.trim() || 'Без особенностей',
              },
            ],
          },
          {
            group_name: 'Заключение и план',
            data: [
              { label: 'Диагноз', value: diagnosis.trim() || 'Уточняется' },
              {
                label: 'Назначения и рекомендации',
                value: recommendations.trim() || 'Наблюдение в динамике',
              },
              {
                label: 'ЭЦП и печать',
                value: attachSignatureStamp
                  ? 'PNG подпись и печать врача прикреплены'
                  : 'Не прикреплены',
              },
            ],
          },
        ],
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
        'Протокол сохранён',
        'Протокол добавлен в историю осмотров пациента (локальное хранилище).'
      );
    } finally {
      setSaving(false);
    }
  };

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
            </View>

            {/* New Protocol Form */}
            <View style={[commonStyles.card, styles.formCard]}>
              <Text style={commonStyles.sectionTitle}>
                Новый протокол осмотра
              </Text>
              <StatusPill
                labelOverride="Локальная заглушка (POST /patient-seeing в разработке API)"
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

              <View style={styles.switchRow}>
                <View style={styles.switchLeft}>
                  <Stamp size={18} color={COLORS.primaryDark} />
                  <Text style={styles.switchLabel}>
                    Прикрепить PNG подпись и печать врача
                  </Text>
                </View>
                <Switch
                  value={attachSignatureStamp}
                  onValueChange={setAttachSignatureStamp}
                  trackColor={{
                    false: COLORS.border,
                    true: COLORS.primarySoft,
                  }}
                  thumbColor={
                    attachSignatureStamp ? COLORS.primary : COLORS.textMuted
                  }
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
                      Сохранить протокол
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            {/* History */}
            <Text style={commonStyles.sectionTitle}>
              История осмотров ({history.length})
            </Text>

            {history.length === 0 ? (
              <EmptyState
                icon={<FileText size={24} color={COLORS.primaryDark} />}
                title="Осмотров пока нет"
                description="Заполните шаблон выше, чтобы сохранить первый протокол осмотра."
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
                        {rec.doctor_name ?? 'Врач'} • {rec.created_at}
                      </Text>
                    </View>
                  </View>

                  {rec.isLocalStub ? (
                    <StatusPill
                      labelOverride="Локальная заглушка (POST /patient-seeing в разработке API)"
                      toneOverride="pending"
                    />
                  ) : null}

                  {rec.details.map((grp, idx) => (
                    <View key={idx} style={styles.groupBox}>
                      <Text style={styles.groupName}>{grp.group_name}</Text>
                      {grp.data.map((d, dIdx) => (
                        <Text key={dIdx} style={styles.detailLine}>
                          <Text style={{ fontWeight: '700' }}>
                            {d.label ?? d.name}:{' '}
                          </Text>
                          {d.value}
                        </Text>
                      ))}
                    </View>
                  ))}
                </View>
              ))
            )}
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
