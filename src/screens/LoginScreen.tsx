import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Building2,
  KeyRound,
  MessageCircle,
  Phone,
  RotateCcw,
  Search,
  ShieldCheck,
  Stethoscope,
  User,
  UserCheck,
} from 'lucide-react-native';
import { mydocApi } from '../api/mydocApi';
import {
  generateSixDigitCode,
  normalizeWhatsAppPhone,
  PendingWhatsAppOtp,
  sendWhatsAppOtpCode,
} from '../api/whatsappApi';
import { COLORS, commonStyles } from '../theme/theme';
import { AppSession, Branch, DoctorUser, Patient, UserRole } from '../types/mydoc';
import { formatDateRu, normalizeDigits } from '../utils/almatyDate';

interface LoginScreenProps {
  onAuthenticated: (session: AppSession) => void;
}

const MODERATOR_PHONE = '+7 777 788 8888';
const MODERATOR_PASSWORD = 'n65E7759';

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onAuthenticated,
}) => {
  const [role, setRole] = useState<UserRole>('patient');
  const [patientMode, setPatientMode] = useState<'phone' | 'iin' | 'whatsapp'>('phone');
  const [phone, setPhone] = useState(MODERATOR_PHONE);
  const [iin, setIin] = useState('');
  const [password, setPassword] = useState(MODERATOR_PASSWORD);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // WhatsApp OTP state
  const [whatsAppCode, setWhatsAppCode] = useState('');
  const [pendingOtp, setPendingOtp] = useState<PendingWhatsAppOtp | null>(null);
  const [pendingWhatsAppPatients, setPendingWhatsAppPatients] = useState<Patient[]>([]);
  // На один телефон в MyDoc бывает оформлено несколько карт — пациент выбирает свою.
  const [patientChoices, setPatientChoices] = useState<Patient[]>([]);
  const [whatsAppSuccessNotice, setWhatsAppSuccessNotice] = useState<string | null>(null);
  const [resendSeconds, setResendSeconds] = useState(0);

  // Doctor mode state
  const [doctors, setDoctors] = useState<DoctorUser[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loadingDoctors, setLoadingDoctors] = useState(false);
  const [doctorQuery, setDoctorQuery] = useState('');

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const id = setTimeout(() => setResendSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(id);
  }, [resendSeconds]);

  useEffect(() => {
    if (role === 'doctor' && doctors.length === 0) {
      void loadDoctorsAndBranches(false);
    }
  }, [role]);

  const loadDoctorsAndBranches = async (forceRefresh = false) => {
    setLoadingDoctors(true);
    setError(null);
    try {
      const [loadedBranches, loadedDoctors] = await Promise.all([
        mydocApi.getBranches(forceRefresh),
        mydocApi.getUsers(forceRefresh),
      ]);
      setBranches(loadedBranches);
      setDoctors(loadedDoctors);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Не удалось загрузить список врачей'
      );
    } finally {
      setLoadingDoctors(false);
    }
  };

  const resetModeratorCredentials = () => {
    setPatientMode('phone');
    setPhone(MODERATOR_PHONE);
    setPassword(MODERATOR_PASSWORD);
    setError(null);
  };

  const resetWhatsAppOtp = () => {
    setPendingOtp(null);
    setPendingWhatsAppPatients([]);
    setWhatsAppSuccessNotice(null);
    setWhatsAppCode('');
    setResendSeconds(0);
    setError(null);
  };

  const handleSendWhatsAppCode = async () => {
    setError(null);
    setWhatsAppSuccessNotice(null);
    const normalizedPhone = normalizeWhatsAppPhone(phone);
    if (normalizedPhone.length < 10) {
      setError('Введите корректный номер телефона для WhatsApp.');
      return;
    }

    setLoading(true);
    try {
      const found = await mydocApi.findPatientsByPhone(normalizedPhone);
      if (found.length === 0) {
        setError('Пациент с таким номером телефона не найден в MyDoc.');
        return;
      }

      const code = generateSixDigitCode();
      const toDigits = await sendWhatsAppOtpCode(normalizedPhone, code);
      setPendingOtp({
        phoneE164: toDigits,
        displayPhone: phone,
        code,
        expiresAtMs: Date.now() + 5 * 60 * 1000,
        attemptsLeft: 5,
      });
      setPendingWhatsAppPatients(found);
      setWhatsAppCode('');
      setWhatsAppSuccessNotice(`6-значный код отправлен в WhatsApp на номер +${toDigits}.`);
      setResendSeconds(60);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось отправить код в WhatsApp');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyWhatsAppCode = async () => {
    setError(null);
    const cleanCode = normalizeDigits(whatsAppCode);
    if (cleanCode.length !== 6) {
      setError('Введите 6-значный код из WhatsApp.');
      return;
    }

    if (!pendingOtp || pendingWhatsAppPatients.length === 0) {
      setError('Сначала запросите код подтверждения в WhatsApp.');
      return;
    }

    if (Date.now() > pendingOtp.expiresAtMs) {
      resetWhatsAppOtp();
      setError('Срок действия кода истёк (5 минут). Запросите новый код.');
      return;
    }

    if (cleanCode !== pendingOtp.code) {
      const remaining = pendingOtp.attemptsLeft - 1;
      if (remaining <= 0) {
        resetWhatsAppOtp();
        setError('Превышено число попыток. Запросите новый код в WhatsApp.');
      } else {
        setPendingOtp({ ...pendingOtp, attemptsLeft: remaining });
        setError(`Неверный код из WhatsApp. Осталось попыток: ${remaining}.`);
      }
      return;
    }

    const verified = pendingWhatsAppPatients;
    resetWhatsAppOtp();
    await continueWithPatients(verified);
  };

  const signInPatient = async (patient: Patient) => {
    setLoading(true);
    setError(null);
    try {
      const available = await mydocApi.getBranches();
      const branch = available.find((b) => b.id === patient.branch_id) ?? available[0];
      if (!branch) {
        setError('MyDoc не вернул доступные филиалы.');
        return;
      }
      onAuthenticated({ role: 'patient', patient, selectedBranchId: branch.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка подключения к MyDoc');
    } finally {
      setLoading(false);
    }
  };

  const continueWithPatients = async (found: Patient[]) => {
    if (found.length === 1) await signInPatient(found[0]);
    else setPatientChoices(found);
  };

  const handlePatientLogin = async () => {
    setError(null);
    if (!password.trim()) {
      setError('Введите пароль для входа.');
      return;
    }

    if (patientMode === 'phone') {
      const digits = normalizeDigits(phone);
      if (digits.length < 10) {
        setError('Введите корректный номер телефона.');
        return;
      }
      if (
        (digits === '77777888888' || digits.endsWith('7777888888')) &&
        password.trim() !== MODERATOR_PASSWORD
      ) {
        setError('Неверный пароль для тестового аккаунта модератора.');
        return;
      }
    } else {
      const iinDigits = normalizeDigits(iin);
      if (iinDigits.length !== 12) {
        setError('ИИН должен содержать ровно 12 цифр.');
        return;
      }
    }

    setLoading(true);
    try {
      const byIin = patientMode === 'iin' ? await mydocApi.findPatientByIin(iin) : null;
      const found =
        patientMode === 'iin'
          ? byIin
            ? [byIin]
            : []
          : await mydocApi.findPatientsByPhone(phone);

      if (found.length === 0) {
        setError(
          patientMode === 'phone'
            ? 'Пациент с таким номером не найден в MyDoc.'
            : 'Пациент с указанным ИИН не найден в MyDoc.'
        );
        return;
      }
      await continueWithPatients(found);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Ошибка подключения к MyDoc API'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleDoctorSelect = async (doctor: DoctorUser) => {
    let branchList = branches;
    if (branchList.length === 0) {
      try {
        branchList = await mydocApi.getBranches();
      } catch {
        branchList = [];
      }
    }
    const preferredBranch =
      doctor.branch_ids.find((id) => branchList.some((b) => b.id === id)) ??
      doctor.branch_ids[0] ??
      branchList[0]?.id;
    if (preferredBranch === undefined) {
      setError('MyDoc не вернул филиалы врача. Нажмите «Обновить».');
      return;
    }

    onAuthenticated({
      role: 'doctor',
      doctor,
      selectedBranchId: preferredBranch,
    });
  };

  const filteredDoctors = doctors.filter((d) => {
    const q = doctorQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      d.fullname.toLowerCase().includes(q) ||
      String(d.id).includes(q) ||
      (d.position ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <SafeAreaView style={commonStyles.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.brandHeader}>
            <View style={styles.logoMark}>
              <Stethoscope size={28} color={COLORS.white} />
            </View>
            <Text style={styles.brandTitle}>MyDoc</Text>
            <Text style={styles.brandSubtitle}>
              Единая медицинская платформа • Казахстан
            </Text>
          </View>

          {/* Role switcher */}
          <View style={styles.roleSwitcher}>
            <TouchableOpacity
              style={[
                styles.roleTab,
                role === 'patient' && styles.roleTabActive,
              ]}
              onPress={() => {
                setRole('patient');
                setError(null);
              }}
            >
              <User
                size={18}
                color={role === 'patient' ? COLORS.white : COLORS.textSecondary}
              />
              <Text
                style={[
                  styles.roleTabText,
                  role === 'patient' && styles.roleTabTextActive,
                ]}
              >
                Я пациент
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.roleTab,
                role === 'doctor' && styles.roleTabActive,
              ]}
              onPress={() => {
                setRole('doctor');
                setError(null);
              }}
            >
              <Stethoscope
                size={18}
                color={role === 'doctor' ? COLORS.white : COLORS.textSecondary}
              />
              <Text
                style={[
                  styles.roleTabText,
                  role === 'doctor' && styles.roleTabTextActive,
                ]}
              >
                Я врач
              </Text>
            </TouchableOpacity>
          </View>

          {role === 'patient' && patientChoices.length > 0 ? (
            <View style={[commonStyles.card, styles.authCard]}>
              <Text style={styles.cardHeading}>Выберите карту пациента</Text>
              <Text style={commonStyles.mutedText}>
                На этот номер в MyDoc оформлено карт: {patientChoices.length}
              </Text>
              {error ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : null}
              {patientChoices.map((item) => (
                <TouchableOpacity
                  key={String(item.id)}
                  style={styles.doctorItem}
                  onPress={() => void signInPatient(item)}
                  disabled={loading}
                  activeOpacity={0.8}
                >
                  <View style={styles.doctorAvatar}>
                    <User size={20} color={COLORS.primaryDark} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.doctorName}>{item.fio}</Text>
                    <Text style={commonStyles.mutedText}>
                      Карта №{item.id}
                      {item.birth_date ? ` • ${formatDateRu(item.birth_date)}` : ''}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={commonStyles.outlineButton}
                onPress={() => setPatientChoices([])}
              >
                <Text style={commonStyles.outlineButtonText}>Назад ко входу</Text>
              </TouchableOpacity>
            </View>
          ) : role === 'patient' ? (
            <View style={[commonStyles.card, styles.authCard]}>
              <Text style={styles.cardHeading}>Вход в кабинет пациента</Text>

              <View style={styles.subSwitcher}>
                <TouchableOpacity
                  style={[
                    styles.subTab,
                    patientMode === 'phone' && styles.subTabActive,
                  ]}
                  onPress={() => {
                    setPatientMode('phone');
                    setError(null);
                  }}
                >
                  <Text
                    style={[
                      styles.subTabText,
                      patientMode === 'phone' && styles.subTabTextActive,
                    ]}
                  >
                    Телефон
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.subTab,
                    patientMode === 'iin' && styles.subTabActive,
                  ]}
                  onPress={() => {
                    setPatientMode('iin');
                    setError(null);
                  }}
                >
                  <Text
                    style={[
                      styles.subTabText,
                      patientMode === 'iin' && styles.subTabTextActive,
                    ]}
                  >
                    ИИН
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.subTab,
                    patientMode === 'whatsapp' && styles.subTabActive,
                  ]}
                  onPress={() => {
                    setPatientMode('whatsapp');
                    setError(null);
                  }}
                >
                  <Text
                    style={[
                      styles.subTabText,
                      patientMode === 'whatsapp' && styles.subTabTextActive,
                    ]}
                  >
                    WhatsApp
                  </Text>
                </TouchableOpacity>
              </View>

              {patientMode === 'whatsapp' ? (
                !pendingOtp ? (
                  <>
                    <View style={styles.fieldGroup}>
                      <Text style={styles.fieldLabel}>Номер WhatsApp</Text>
                      <View style={styles.inputRow}>
                        <Phone size={18} color={COLORS.textSecondary} />
                        <TextInput
                          style={styles.inputInner}
                          value={phone}
                          onChangeText={setPhone}
                          placeholder="+7 777 788 8888"
                          placeholderTextColor={COLORS.textMuted}
                          keyboardType="phone-pad"
                        />
                      </View>
                    </View>

                    {error ? (
                      <View style={styles.errorBox}>
                        <Text style={styles.errorText}>{error}</Text>
                      </View>
                    ) : null}

                    <TouchableOpacity
                      style={[commonStyles.primaryButton, loading && { opacity: 0.7 }]}
                      onPress={() => void handleSendWhatsAppCode()}
                      disabled={loading}
                      activeOpacity={0.85}
                    >
                      {loading ? (
                        <ActivityIndicator color={COLORS.white} />
                      ) : (
                        <>
                          <MessageCircle size={18} color={COLORS.white} />
                          <Text style={commonStyles.primaryButtonText}>
                            Отправить код в WhatsApp
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </>
                ) : (
                  <>
                    {whatsAppSuccessNotice ? (
                      <View style={styles.successBox}>
                        <Text style={styles.successText}>{whatsAppSuccessNotice}</Text>
                      </View>
                    ) : null}

                    <View style={styles.fieldGroup}>
                      <Text style={styles.fieldLabel}>6-значный код из WhatsApp</Text>
                      <View style={styles.inputRow}>
                        <KeyRound size={18} color={COLORS.textSecondary} />
                        <TextInput
                          style={styles.inputInner}
                          value={whatsAppCode}
                          onChangeText={(val) =>
                            setWhatsAppCode(normalizeDigits(val).slice(0, 6))
                          }
                          placeholder="000000"
                          placeholderTextColor={COLORS.textMuted}
                          keyboardType="number-pad"
                          maxLength={6}
                        />
                      </View>
                    </View>

                    {error ? (
                      <View style={styles.errorBox}>
                        <Text style={styles.errorText}>{error}</Text>
                      </View>
                    ) : null}

                    <TouchableOpacity
                      style={[
                        commonStyles.primaryButton,
                        (loading || whatsAppCode.length !== 6) && { opacity: 0.7 },
                      ]}
                      onPress={() => void handleVerifyWhatsAppCode()}
                      disabled={loading || whatsAppCode.length !== 6}
                      activeOpacity={0.85}
                    >
                      {loading ? (
                        <ActivityIndicator color={COLORS.white} />
                      ) : (
                        <Text style={commonStyles.primaryButtonText}>
                          Подтвердить и войти
                        </Text>
                      )}
                    </TouchableOpacity>

                    <View style={styles.otpFooterRow}>
                      <TouchableOpacity onPress={resetWhatsAppOtp}>
                        <Text style={styles.otpLinkMuted}>Изменить номер</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        disabled={loading || resendSeconds > 0}
                        onPress={() => void handleSendWhatsAppCode()}
                      >
                        <Text
                          style={[
                            styles.otpLinkActive,
                            resendSeconds > 0 && { color: COLORS.textMuted },
                          ]}
                        >
                          {resendSeconds > 0
                            ? `Повторить через ${resendSeconds} с`
                            : 'Отправить повторно'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </>
                )
              ) : (
                <>
                  {patientMode === 'phone' ? (
                    <View style={styles.fieldGroup}>
                      <Text style={styles.fieldLabel}>Номер телефона</Text>
                      <View style={styles.inputRow}>
                        <Phone size={18} color={COLORS.textSecondary} />
                        <TextInput
                          style={styles.inputInner}
                          value={phone}
                          onChangeText={setPhone}
                          placeholder="+7 777 788 8888"
                          placeholderTextColor={COLORS.textMuted}
                          keyboardType="phone-pad"
                        />
                      </View>
                    </View>
                  ) : (
                    <View style={styles.fieldGroup}>
                      <Text style={styles.fieldLabel}>ИИН пациента</Text>
                      <View style={styles.inputRow}>
                        <ShieldCheck size={18} color={COLORS.textSecondary} />
                        <TextInput
                          style={styles.inputInner}
                          value={iin}
                          onChangeText={(val) =>
                            setIin(normalizeDigits(val).slice(0, 12))
                          }
                          placeholder="12 цифр ИИН"
                          placeholderTextColor={COLORS.textMuted}
                          keyboardType="number-pad"
                          maxLength={12}
                        />
                      </View>
                    </View>
                  )}

                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Пароль</Text>
                    <View style={styles.inputRow}>
                      <KeyRound size={18} color={COLORS.textSecondary} />
                      <TextInput
                        style={styles.inputInner}
                        value={password}
                        onChangeText={setPassword}
                        placeholder="Введите пароль"
                        placeholderTextColor={COLORS.textMuted}
                        secureTextEntry
                      />
                    </View>
                  </View>

                  {error ? (
                    <View style={styles.errorBox}>
                      <Text style={styles.errorText}>{error}</Text>
                    </View>
                  ) : null}

                  <TouchableOpacity
                    style={[commonStyles.primaryButton, loading && { opacity: 0.7 }]}
                    onPress={handlePatientLogin}
                    disabled={loading}
                    activeOpacity={0.85}
                  >
                    {loading ? (
                      <ActivityIndicator color={COLORS.white} />
                    ) : (
                      <Text style={commonStyles.primaryButtonText}>
                        Войти как пациент
                      </Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={commonStyles.outlineButton}
                    onPress={resetModeratorCredentials}
                    activeOpacity={0.8}
                  >
                    <RotateCcw size={16} color={COLORS.primaryDark} />
                    <Text style={styles.resetText}>
                      Сбросить / Заполнить тестовый вход MD
                    </Text>
                  </TouchableOpacity>

                  <View style={styles.hintBanner}>
                    <Text style={styles.hintTitle}>
                      Тестовый аккаунт модератора
                    </Text>
                    <Text style={styles.hintBody}>
                      Телефон: +7 777 788 8888 • Пароль: n65E7759
                    </Text>
                  </View>
                </>
              )}
            </View>
          ) : (
            <View style={[commonStyles.card, styles.authCard]}>
              <View style={styles.doctorHeaderRow}>
                <Text style={styles.cardHeading}>Выбор врача клиники</Text>
                <TouchableOpacity onPress={() => void loadDoctorsAndBranches(true)}>
                  <Text style={styles.refreshLink}>Обновить</Text>
                </TouchableOpacity>
              </View>
              <Text style={commonStyles.mutedText}>
                Действующие врачи двух филиалов из MyDoc
              </Text>

              <View style={styles.inputRow}>
                <Search size={18} color={COLORS.textSecondary} />
                <TextInput
                  style={styles.inputInner}
                  value={doctorQuery}
                  onChangeText={setDoctorQuery}
                  placeholder="Поиск по ФИО, специальности или ID..."
                  placeholderTextColor={COLORS.textMuted}
                />
              </View>

              {error ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : null}

              {loadingDoctors ? (
                <View style={styles.loadingBlock}>
                  <ActivityIndicator size="large" color={COLORS.primary} />
                  <Text style={commonStyles.mutedText}>
                    Загружаем врачей и филиалы...
                  </Text>
                </View>
              ) : (
                <FlatList
                  data={filteredDoctors}
                  scrollEnabled={false}
                  keyExtractor={(item) => String(item.id)}
                  ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
                  ListEmptyComponent={
                    <Text style={[commonStyles.mutedText, { textAlign: 'center', paddingVertical: 16 }]}>
                      Врачи не найдены
                    </Text>
                  }
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      style={styles.doctorItem}
                      onPress={() => void handleDoctorSelect(item)}
                      activeOpacity={0.8}
                    >
                      <View style={styles.doctorAvatar}>
                        <UserCheck size={20} color={COLORS.primaryDark} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.doctorName}>{item.fullname}</Text>
                        <Text style={styles.doctorPosition}>
                          {item.position ?? 'Должность не указана'} • ID {item.id}
                        </Text>
                        <View style={styles.branchTagRow}>
                          <Building2 size={12} color={COLORS.textSecondary} />
                          <Text style={styles.branchTagText}>
                            {item.branch_ids
                              .map((id) => branches.find((b) => b.id === id)?.name ?? `№${id}`)
                              .join(', ')}
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>
                  )}
                />
              )}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  scrollContent: {
    padding: 20,
    gap: 16,
  },
  brandHeader: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  logoMark: {
    width: 60,
    height: 60,
    borderRadius: 18,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 4,
  },
  brandTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.textPrimary,
    letterSpacing: -0.5,
  },
  brandSubtitle: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  roleSwitcher: {
    flexDirection: 'row',
    backgroundColor: COLORS.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 4,
    gap: 4,
  },
  roleTab: {
    flex: 1,
    minHeight: 46,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  roleTabActive: {
    backgroundColor: COLORS.primary,
  },
  roleTabText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  roleTabTextActive: {
    color: COLORS.white,
  },
  authCard: {
    gap: 14,
  },
  cardHeading: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  subSwitcher: {
    flexDirection: 'row',
    backgroundColor: COLORS.background,
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  subTab: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
  },
  subTabActive: {
    backgroundColor: COLORS.white,
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 1,
  },
  subTabText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  subTabTextActive: {
    color: COLORS.primaryDark,
    fontWeight: '700',
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  inputRow: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  inputInner: {
    flex: 1,
    fontSize: 15,
    color: COLORS.textPrimary,
    paddingVertical: 10,
  },
  errorBox: {
    backgroundColor: COLORS.statusCancelledBg,
    borderRadius: 10,
    padding: 12,
  },
  errorText: {
    color: COLORS.statusCancelledText,
    fontSize: 13,
    fontWeight: '600',
  },
  resetText: {
    color: COLORS.primaryDark,
    fontSize: 13,
    fontWeight: '700',
  },
  hintBanner: {
    backgroundColor: COLORS.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 2,
  },
  hintTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  hintBody: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  doctorHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  refreshLink: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primary,
  },
  loadingBlock: {
    paddingVertical: 28,
    alignItems: 'center',
    gap: 10,
  },
  doctorItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
  },
  doctorAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doctorName: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  doctorPosition: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  branchTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  branchTagText: {
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  successBox: {
    backgroundColor: COLORS.statusConfirmedBg,
    borderRadius: 10,
    padding: 12,
  },
  successText: {
    color: COLORS.statusConfirmedText,
    fontSize: 13,
    fontWeight: '600',
  },
  otpFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
  },
  otpLinkMuted: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  otpLinkActive: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
});
