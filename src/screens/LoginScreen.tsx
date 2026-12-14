import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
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
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Phone,
  ShieldCheck,
  Stethoscope,
  User,
} from 'lucide-react-native';
import {
  authApi,
  clearSessionToken,
  DoctorAuth,
  PhoneVerified,
  saveSessionToken,
} from '../api/authApi';
import { mapPatient, mydocApi } from '../api/mydocApi';
import { COLORS, commonStyles } from '../theme/theme';
import { AppSession, UserRole } from '../types/mydoc';
import { formatDateRu, normalizeDigits } from '../utils/almatyDate';

interface LoginScreenProps {
  onAuthenticated: (session: AppSession, token: string) => Promise<void>;
}

type Step = 'phone' | 'code' | 'newPassword' | 'cards' | 'register';
type Method = 'password' | 'sms';

const RESEND_SECONDS = 60;

export const LoginScreen: React.FC<LoginScreenProps> = ({ onAuthenticated }) => {
  const [role, setRole] = useState<UserRole>('patient');
  const [step, setStep] = useState<Step>('phone');
  const [phone, setPhone] = useState('+7 ');
  const [method, setMethod] = useState<Method>('password');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState('');
  // Пользователь сам попросил создать или восстановить пароль.
  const [wantsPassword, setWantsPassword] = useState(false);
  const [doctorAuth, setDoctorAuth] = useState<DoctorAuth | null>(null);
  const [verified, setVerified] = useState<PhoneVerified | null>(null);
  const [fio, setFio] = useState('');
  const [iin, setIin] = useState('');
  const [branchId, setBranchId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendSeconds, setResendSeconds] = useState(0);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const id = setTimeout(() => setResendSeconds((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [resendSeconds]);

  const goTo = (next: Step) => {
    setStep(next);
    setError(null);
  };

  const restart = () => {
    setCode('');
    setPassword('');
    setShowPassword(false);
    setWantsPassword(false);
    setVerified(null);
    setDoctorAuth(null);
    setResendSeconds(0);
    goTo('phone');
  };

  const run = async (action: () => Promise<void>) => {
    setLoading(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось выполнить действие');
    } finally {
      setLoading(false);
    }
  };

  const requestCode = () =>
    run(async () => {
      await authApi.requestCode(role, phone);
      setCode('');
      setResendSeconds(RESEND_SECONDS);
      setStep('code');
    });

  const enterAsPatient = async (auth: { token: string; patient: Record<string, unknown> }) => {
    const patient = mapPatient(auth.patient);
    const branchIds = (verified?.branches ?? []).map((b) => Number(b.id));
    const selectedBranchId =
      branchIds.find((id) => id === patient.branch_id) ?? branchIds[0] ?? patient.branch_id;
    if (!selectedBranchId) throw new Error('MyDoc не вернул доступные филиалы.');
    await onAuthenticated({ role: 'patient', patient, selectedBranchId }, auth.token);
  };

  const enterAsDoctor = async ({ token, doctor_id }: DoctorAuth) => {
    // Список врачей доступен только вошедшим, поэтому токен нужен до запроса.
    await saveSessionToken(token);
    try {
      const doctor = (await mydocApi.getUsers(true)).find((d) => d.id === doctor_id);
      if (!doctor) throw new Error('Врач не найден среди сотрудников, ведущих приём.');
      await onAuthenticated(
        { role: 'doctor', doctor, selectedBranchId: doctor.branch_ids[0] },
        token
      );
    } catch (e) {
      await clearSessionToken();
      // Код из SMS уже использован, его нельзя отправить второй раз.
      restart();
      throw e;
    }
  };

  const acceptPatient = (result: PhoneVerified) => {
    setVerified(result);
    setBranchId(result.branches.length > 0 ? Number(result.branches[0].id) : null);
  };

  const cardsStep = (result: PhoneVerified | null): Step =>
    result && result.cards.length > 0 ? 'cards' : 'register';

  const openNewPassword = () => {
    setPassword('');
    setShowPassword(false);
    setStep('newPassword');
  };

  const verifyCode = () =>
    run(async () => {
      if (role === 'doctor') {
        const auth = await authApi.verifyDoctor(phone, code);
        if (auth.password_token && (wantsPassword || !auth.has_password)) {
          setDoctorAuth(auth);
          openNewPassword();
        } else {
          await enterAsDoctor(auth);
        }
        return;
      }
      const result = await authApi.verifyPatient(phone, code);
      acceptPatient(result);
      if (result.password_token && (wantsPassword || !result.has_password)) openNewPassword();
      else setStep(cardsStep(result));
    });

  const loginWithPassword = () =>
    run(async () => {
      if (role === 'doctor') {
        await enterAsDoctor(await authApi.loginDoctor(phone, password));
        return;
      }
      const result = await authApi.loginPatient(phone, password);
      acceptPatient(result);
      setPassword('');
      setStep(cardsStep(result));
    });

  const finishNewPassword = (save: boolean) =>
    run(async () => {
      const passwordToken = (doctorAuth ?? verified)?.password_token;
      if (save && passwordToken) await authApi.setPassword(passwordToken, password);
      setPassword('');
      if (doctorAuth) await enterAsDoctor(doctorAuth);
      else setStep(cardsStep(verified));
    });

  const selectCard = (cardId: number) =>
    run(async () => {
      if (verified) await enterAsPatient(await authApi.selectCard(verified.phone_token, cardId));
    });

  const register = () =>
    run(async () => {
      if (!verified || !branchId) return;
      await enterAsPatient(
        await authApi.register(verified.phone_token, { fio: fio.trim(), iin, branch_id: branchId })
      );
    });

  const renderError = () =>
    error ? (
      <View style={styles.errorBox}>
        <Text style={styles.errorText}>{error}</Text>
      </View>
    ) : null;

  const renderSubmit = (title: string, onPress: () => void, enabled: boolean) => (
    <TouchableOpacity
      style={[commonStyles.primaryButton, (loading || !enabled) && { opacity: 0.6 }]}
      onPress={onPress}
      disabled={loading || !enabled}
      activeOpacity={0.85}
    >
      {loading ? (
        <ActivityIndicator color={COLORS.white} />
      ) : (
        <Text style={commonStyles.primaryButtonText}>{title}</Text>
      )}
    </TouchableOpacity>
  );

  const renderPasswordInput = (isNew: boolean) => (
    <View style={styles.inputRow}>
      <Lock size={18} color={COLORS.textSecondary} />
      <TextInput
        style={styles.inputInner}
        value={password}
        onChangeText={setPassword}
        placeholder={isNew ? 'От 8 символов, буквы и цифры' : 'Введите пароль'}
        placeholderTextColor={COLORS.textMuted}
        secureTextEntry={!showPassword}
        autoCapitalize="none"
        autoCorrect={false}
        textContentType={isNew ? 'newPassword' : 'password'}
        autoComplete={isNew ? 'new-password' : 'current-password'}
        maxLength={128}
        accessibilityLabel={isNew ? 'Новый пароль' : 'Пароль'}
      />
      <TouchableOpacity
        onPress={() => setShowPassword((shown) => !shown)}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
      >
        {showPassword ? (
          <EyeOff size={18} color={COLORS.textSecondary} />
        ) : (
          <Eye size={18} color={COLORS.textSecondary} />
        )}
      </TouchableOpacity>
    </View>
  );

  const renderNewPasswordStep = () => (
    <>
      <Text style={styles.cardHeading}>Придумайте пароль</Text>
      <Text style={commonStyles.mutedText}>
        Номер подтверждён. В следующий раз можно войти с номером {phone.trim()} и паролем, без SMS.
      </Text>
      {renderPasswordInput(true)}
      {renderError()}
      {renderSubmit(
        'Сохранить и продолжить',
        () => void finishNewPassword(true),
        password.length >= 8
      )}
      <TouchableOpacity onPress={() => void finishNewPassword(false)} disabled={loading}>
        <Text style={styles.otpLinkMuted}>Продолжить без пароля</Text>
      </TouchableOpacity>
    </>
  );

  const renderPhoneStep = () => (
    <>
      <Text style={styles.cardHeading}>
        {role === 'patient' ? 'Вход для пациента' : 'Вход для врача'}
      </Text>
      <Text style={commonStyles.mutedText}>
        {method === 'password'
          ? 'Логин — ваш номер телефона.'
          : role === 'patient'
          ? 'Пришлём код в SMS. Если карты ещё нет, её можно оформить после входа.'
          : 'Код придёт на рабочий номер, который указала клиника.'}
      </Text>
      <View style={styles.subSwitcher}>
        {(['password', 'sms'] as const).map((item) => {
          const active = method === item;
          return (
            <TouchableOpacity
              key={item}
              style={[styles.subTab, active && styles.subTabActive]}
              onPress={() => {
                setMethod(item);
                setWantsPassword(false);
                setError(null);
              }}
              disabled={loading}
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.subTabText, active && styles.subTabTextActive]}>
                {item === 'password' ? 'По паролю' : 'По SMS'}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>Номер телефона</Text>
        <View style={styles.inputRow}>
          <Phone size={18} color={COLORS.textSecondary} />
          <TextInput
            style={styles.inputInner}
            value={phone}
            onChangeText={setPhone}
            placeholder="+7 701 000 00 00"
            placeholderTextColor={COLORS.textMuted}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
          />
        </View>
      </View>
      {method === 'password' ? (
        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>Пароль</Text>
          {renderPasswordInput(false)}
        </View>
      ) : null}
      {wantsPassword ? (
        <Text style={commonStyles.mutedText}>
          Подтвердите номер по SMS, затем придумайте новый пароль.
        </Text>
      ) : null}
      {renderError()}
      {method === 'password' ? (
        <>
          {renderSubmit(
            'Войти',
            () => void loginWithPassword(),
            normalizeDigits(phone).length >= 10 && password.length > 0
          )}
          <TouchableOpacity
            onPress={() => {
              setMethod('sms');
              setWantsPassword(true);
              setError(null);
            }}
            disabled={loading}
          >
            <Text style={styles.otpLinkActive}>Создать или восстановить пароль</Text>
          </TouchableOpacity>
        </>
      ) : (
        renderSubmit(
          'Получить код',
          () => void requestCode(),
          normalizeDigits(phone).length >= 10
        )
      )}
    </>
  );

  const renderCodeStep = () => (
    <>
      <Text style={styles.cardHeading}>Введите код из SMS</Text>
      <Text style={commonStyles.mutedText}>
        {role === 'patient'
          ? `Отправили 6 цифр на номер ${phone.trim()}. Код действует 5 минут.`
          : `Если номер ${phone.trim()} есть в списке врачей, на него придёт код. Он действует 5 минут.`}
      </Text>
      <View style={styles.inputRow}>
        <KeyRound size={18} color={COLORS.textSecondary} />
        <TextInput
          style={styles.codeInput}
          value={code}
          onChangeText={(value) => setCode(normalizeDigits(value).slice(0, 6))}
          placeholder="000000"
          placeholderTextColor={COLORS.textMuted}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          accessibilityLabel="Код из SMS"
          autoFocus
        />
      </View>
      {renderError()}
      {renderSubmit('Войти', () => void verifyCode(), code.length === 6)}
      <View style={styles.otpFooterRow}>
        <TouchableOpacity onPress={restart} disabled={loading}>
          <Text style={styles.otpLinkMuted}>Изменить номер</Text>
        </TouchableOpacity>
        <TouchableOpacity
          disabled={loading || resendSeconds > 0}
          onPress={() => void requestCode()}
        >
          <Text style={[styles.otpLinkActive, resendSeconds > 0 && { color: COLORS.textMuted }]}>
            {resendSeconds > 0 ? `Повторить через ${resendSeconds} с` : 'Отправить повторно'}
          </Text>
        </TouchableOpacity>
      </View>
    </>
  );

  const renderCardsStep = () => (
    <>
      <Text style={styles.cardHeading}>Выберите карту пациента</Text>
      <Text style={commonStyles.mutedText}>
        На этот номер в MyDoc оформлено карт: {verified?.cards.length ?? 0}
      </Text>
      {renderError()}
      {(verified?.cards ?? []).map(mapPatient).map((item) => (
        <TouchableOpacity
          key={item.id}
          style={[styles.patientItem, loading && { opacity: 0.6 }]}
          onPress={() => void selectCard(item.id)}
          disabled={loading}
          activeOpacity={0.8}
        >
          <View style={styles.avatar}>
            <User size={20} color={COLORS.primaryDark} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.patientName}>{item.fio}</Text>
            <Text style={commonStyles.mutedText}>
              Карта №{item.id}
              {item.birth_date ? ` • ${formatDateRu(item.birth_date)}` : ''}
            </Text>
          </View>
        </TouchableOpacity>
      ))}
      <TouchableOpacity
        style={commonStyles.outlineButton}
        onPress={() => goTo('register')}
        disabled={loading}
      >
        <Text style={commonStyles.outlineButtonText}>Оформить новую карту</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={restart} disabled={loading}>
        <Text style={styles.otpLinkMuted}>Войти с другим номером</Text>
      </TouchableOpacity>
    </>
  );

  const renderRegisterStep = () => (
    <>
      <Text style={styles.cardHeading}>Новая карта пациента</Text>
      <Text style={commonStyles.mutedText}>
        Карта появится в MyDoc с номером {phone.trim()}. Дату рождения и пол определим по ИИН.
      </Text>
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>Фамилия, имя и отчество</Text>
        <View style={styles.inputRow}>
          <User size={18} color={COLORS.textSecondary} />
          <TextInput
            style={styles.inputInner}
            value={fio}
            onChangeText={setFio}
            placeholder="Как в удостоверении"
            placeholderTextColor={COLORS.textMuted}
            autoCapitalize="words"
            textContentType="name"
            autoComplete="name"
          />
        </View>
      </View>
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>ИИН</Text>
        <View style={styles.inputRow}>
          <ShieldCheck size={18} color={COLORS.textSecondary} />
          <TextInput
            style={styles.inputInner}
            value={iin}
            onChangeText={(value) => setIin(normalizeDigits(value).slice(0, 12))}
            placeholder="12 цифр"
            placeholderTextColor={COLORS.textMuted}
            keyboardType="number-pad"
          />
        </View>
      </View>
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>Филиал</Text>
        <View style={styles.subSwitcher}>
          {(verified?.branches ?? []).map((branch) => {
            const active = Number(branch.id) === branchId;
            return (
              <TouchableOpacity
                key={String(branch.id)}
                style={[styles.subTab, active && styles.subTabActive]}
                onPress={() => setBranchId(Number(branch.id))}
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.subTabText, active && styles.subTabTextActive]}>
                  {String(branch.name ?? `Филиал №${branch.id}`)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
      {renderError()}
      {renderSubmit(
        'Создать карту и войти',
        () => void register(),
        fio.trim().includes(' ') && iin.length === 12 && branchId !== null
      )}
      <TouchableOpacity
        onPress={() => (verified?.cards.length ? goTo('cards') : restart())}
        disabled={loading}
      >
        <Text style={styles.otpLinkMuted}>Назад</Text>
      </TouchableOpacity>
    </>
  );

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

          {step === 'phone' ? (
            <View style={styles.roleSwitcher}>
              {(['patient', 'doctor'] as const).map((item) => {
                const active = role === item;
                const Icon = item === 'patient' ? User : Stethoscope;
                return (
                  <TouchableOpacity
                    key={item}
                    style={[styles.roleTab, active && styles.roleTabActive]}
                    onPress={() => {
                      setRole(item);
                      setError(null);
                    }}
                    disabled={loading}
                    accessibilityState={{ selected: active }}
                  >
                    <Icon size={18} color={active ? COLORS.white : COLORS.textSecondary} />
                    <Text style={[styles.roleTabText, active && styles.roleTabTextActive]}>
                      {item === 'patient' ? 'Я пациент' : 'Я врач'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          <View style={[commonStyles.card, styles.authCard]}>
            {step === 'phone' ? renderPhoneStep() : null}
            {step === 'code' ? renderCodeStep() : null}
            {step === 'newPassword' ? renderNewPasswordStep() : null}
            {step === 'cards' ? renderCardsStep() : null}
            {step === 'register' ? renderRegisterStep() : null}
          </View>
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
  codeInput: {
    flex: 1,
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: 6,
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
  patientItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  patientName: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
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
