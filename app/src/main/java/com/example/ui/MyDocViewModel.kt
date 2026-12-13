package com.example.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.data.AlmatyDateUtils
import com.example.data.LocalMyDocStore
import com.example.data.MyDocApiClient
import com.example.data.PendingWhatsAppOtp
import com.example.data.QueueState
import com.example.data.WhatsAppOtpClient
import com.example.model.AppSession
import com.example.model.AppointmentJournalItem
import com.example.model.BookingService
import com.example.model.BookingSlot
import com.example.model.BookingStaffMember
import com.example.model.Branch
import com.example.model.DoctorUser
import com.example.model.JournalPayment
import com.example.model.Patient
import com.example.model.PatientSeeingDetailItem
import com.example.model.PatientSeeingGroup
import com.example.model.PatientSeeingRecord
import com.example.model.PaymentCheck
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.supervisorScope

enum class PatientTab { HOME, BOOKING, MEDCARD, PROFILE }
enum class DoctorTab { SCHEDULE, PATIENTS, PROFILE }

data class MyDocUiState(
  val session: AppSession? = null,
  val branches: List<Branch> = emptyList(),
  val doctors: List<DoctorUser> = emptyList(),
  val loadingDoctors: Boolean = false,
  val authLoading: Boolean = false,
  val authError: String? = null,
  val whatsAppCodeSentTo: String? = null,
  val whatsAppSuccessNotice: String? = null,
  val whatsAppResendSeconds: Int = 0,

  // Patient tabs
  val patientTab: PatientTab = PatientTab.HOME,
  val patientAppointments: List<AppointmentJournalItem> = emptyList(),
  val loadingAppointments: Boolean = false,
  val cancellingId: Int? = null,
  val patientError: String? = null,

  // Booking wizard
  val bookingStep: Int = 1,
  val services: List<BookingService> = emptyList(),
  val selectedService: BookingService? = null,
  val staff: List<BookingStaffMember> = emptyList(),
  val selectedStaff: BookingStaffMember? = null,
  val bookingDay: String = AlmatyDateUtils.formatAlmatyDate(),
  val availableDates: List<String> = emptyList(),
  val slots: List<BookingSlot> = emptyList(),
  val selectedSlot: BookingSlot? = null,
  val bookingLoading: Boolean = false,
  val bookingError: String? = null,
  val bookingSuccessMessage: String? = null,

  // Medcard
  val exams: List<PatientSeeingRecord> = emptyList(),
  val payments: List<JournalPayment> = emptyList(),
  val checks: List<PaymentCheck> = emptyList(),
  val medcardLoading: Boolean = false,
  val medcardError: String? = null,

  // Doctor
  val doctorTab: DoctorTab = DoctorTab.SCHEDULE,
  val doctorScheduleDay: String = AlmatyDateUtils.formatAlmatyDate(),
  val doctorAppointments: List<AppointmentJournalItem> = emptyList(),
  val doctorPatients: List<Patient> = emptyList(),
  val doctorLoading: Boolean = false,
  val doctorError: String? = null,
  val selectedPatientId: Int? = null,
  val selectedPatientFallbackName: String? = null,
  val selectedPatientProfile: Patient? = null,
  val selectedPatientHistory: List<PatientSeeingRecord> = emptyList(),
  val detailLoading: Boolean = false,
  val detailError: String? = null,
  val syncingAll: Boolean = false,
  val syncNotice: String? = null,
)

class MyDocViewModel(application: Application) : AndroidViewModel(application) {
  val api = MyDocApiClient(application)
  private val store = LocalMyDocStore(application)
  private val whatsAppClient = WhatsAppOtpClient()

  val queueState: StateFlow<QueueState> = api.queueState
  private val _ui = MutableStateFlow(MyDocUiState())
  val ui: StateFlow<MyDocUiState> = _ui.asStateFlow()

  private var pendingOtp: PendingWhatsAppOtp? = null
  private var pendingWhatsAppPatient: Patient? = null
  private var resendTimerJob: Job? = null

  init {
    val saved = store.loadSession()
    _ui.update { it.copy(session = saved) }
    viewModelScope.launch {
      val branches =
        runCatching { api.getBranches(forceRefresh = true) }
          .getOrElse { _ui.value.branches }
      if (branches.isNotEmpty()) {
        _ui.update { it.copy(branches = branches) }
      }
      when (saved) {
        is AppSession.PatientSession -> {
          val freshPatient = runCatching { api.getPatientById(saved.patient.id) }.getOrNull()
          if (freshPatient != null) {
            val validBranchId =
              freshPatient.branchId?.takeIf { bid -> branches.isEmpty() || branches.any { it.id == bid } }
                ?: saved.selectedBranchId
            val updatedSession = saved.copy(patient = freshPatient, selectedBranchId = validBranchId)
            store.saveSession(updatedSession)
            _ui.update { it.copy(session = updatedSession) }
          }
          refreshPatientHome(forceRefresh = true)
        }
        is AppSession.DoctorSession -> {
          val freshDocs = runCatching { api.getUsers(forceRefresh = true) }.getOrDefault(emptyList())
          if (freshDocs.isNotEmpty()) {
            val freshDoc = freshDocs.firstOrNull { it.id == saved.doctor.id }
            val updatedSession = if (freshDoc != null) saved.copy(doctor = freshDoc) else saved
            store.saveSession(updatedSession)
            _ui.update { it.copy(doctors = freshDocs, session = updatedSession) }
          }
          refreshDoctorSchedule(forceRefresh = true)
        }
        null -> Unit
      }
    }
  }

  fun clearAuthError() {
    _ui.update { it.copy(authError = null) }
  }

  fun resetWhatsAppOtp() {
    resendTimerJob?.cancel()
    pendingOtp = null
    pendingWhatsAppPatient = null
    _ui.update {
      it.copy(
        whatsAppCodeSentTo = null,
        whatsAppSuccessNotice = null,
        whatsAppResendSeconds = 0,
        authError = null,
      )
    }
  }

  private fun startResendCountdown() {
    resendTimerJob?.cancel()
    resendTimerJob =
      viewModelScope.launch {
        for (sec in 60 downTo 1) {
          _ui.update { it.copy(whatsAppResendSeconds = sec) }
          delay(1000L)
        }
        _ui.update { it.copy(whatsAppResendSeconds = 0) }
      }
  }

  fun sendWhatsAppCode(phone: String) {
    val normalizedPhone = whatsAppClient.normalizeWhatsAppPhone(phone)
    if (normalizedPhone.length < 10) {
      _ui.update { it.copy(authError = "Введите корректный номер телефона для WhatsApp.") }
      return
    }
    if (!whatsAppClient.isConfigured()) {
      _ui.update {
        it.copy(
          authError =
            "WhatsApp API не настроен: добавьте WHATSAPP_PHONE_NUMBER_ID и WHATSAPP_ACCESS_TOKEN в панель Secrets в AI Studio."
        )
      }
      return
    }

    viewModelScope.launch {
      _ui.update { it.copy(authLoading = true, authError = null, whatsAppSuccessNotice = null) }
      try {
        val patient = api.findPatientByPhone(normalizedPhone)
        if (patient == null) {
          _ui.update {
            it.copy(
              authLoading = false,
              authError = "Пациент с таким номером телефона не найден в MyDoc.",
            )
          }
          return@launch
        }

        val code = whatsAppClient.generateSixDigitCode()
        val sendResult = whatsAppClient.sendOtpCode(normalizedPhone, code)
        sendResult
          .onSuccess { toDigits ->
            pendingOtp =
              PendingWhatsAppOtp(
                phoneE164 = toDigits,
                displayPhone = phone,
                code = code,
                expiresAtMs = System.currentTimeMillis() + 5 * 60 * 1000L,
                attemptsLeft = 5,
              )
            pendingWhatsAppPatient = patient
            _ui.update {
              it.copy(
                authLoading = false,
                whatsAppCodeSentTo = toDigits,
                whatsAppSuccessNotice = "6-значный код отправлен в WhatsApp на номер +$toDigits.",
              )
            }
            startResendCountdown()
          }
          .onFailure { err ->
            _ui.update {
              it.copy(
                authLoading = false,
                authError = err.message ?: "Не удалось отправить код в WhatsApp",
              )
            }
          }
      } catch (e: Exception) {
        _ui.update {
          it.copy(
            authLoading = false,
            authError = e.message ?: "Ошибка подключения к API",
          )
        }
      }
    }
  }

  fun verifyWhatsAppCode(enteredCode: String) {
    val cleanCode = enteredCode.filter { it.isDigit() }
    if (cleanCode.length != 6) {
      _ui.update { it.copy(authError = "Введите 6-значный код из WhatsApp.") }
      return
    }

    val currentOtp = pendingOtp
    val patient = pendingWhatsAppPatient
    if (currentOtp == null || patient == null) {
      _ui.update { it.copy(authError = "Сначала запросите код подтверждения в WhatsApp.") }
      return
    }

    if (System.currentTimeMillis() > currentOtp.expiresAtMs) {
      resetWhatsAppOtp()
      _ui.update { it.copy(authError = "Срок действия кода истёк (5 минут). Запросите новый код.") }
      return
    }

    if (cleanCode != currentOtp.code) {
      val remaining = currentOtp.attemptsLeft - 1
      if (remaining <= 0) {
        resetWhatsAppOtp()
        _ui.update { it.copy(authError = "Превышено число попыток. Запросите новый код в WhatsApp.") }
      } else {
        pendingOtp = currentOtp.copy(attemptsLeft = remaining)
        _ui.update { it.copy(authError = "Неверный код из WhatsApp. Осталось попыток: $remaining.") }
      }
      return
    }

    viewModelScope.launch {
      _ui.update { it.copy(authLoading = true, authError = null) }
      val branches =
        _ui.value.branches.ifEmpty {
          runCatching { api.getBranches() }.getOrDefault(emptyList())
        }
      val branchId =
        patient.branchId?.takeIf { bid -> branches.isEmpty() || branches.any { it.id == bid } }
          ?: branches.firstOrNull()?.id
          ?: 2
      val session = AppSession.PatientSession(patient, branchId)
      store.saveSession(session)
      resendTimerJob?.cancel()
      pendingOtp = null
      pendingWhatsAppPatient = null
      _ui.update {
        it.copy(
          session = session,
          branches = branches,
          authLoading = false,
          whatsAppCodeSentTo = null,
          whatsAppSuccessNotice = null,
          whatsAppResendSeconds = 0,
          patientTab = PatientTab.HOME,
        )
      }
      refreshPatientHome()
    }
  }

  fun loadDoctorsForLogin(forceRefresh: Boolean = false) {
    if (!forceRefresh && _ui.value.doctors.isNotEmpty()) return
    viewModelScope.launch {
      _ui.update { it.copy(loadingDoctors = true, authError = null) }
      try {
        val branches = api.getBranches(forceRefresh = forceRefresh)
        val docs = api.getUsers(forceRefresh = forceRefresh)
        _ui.update { it.copy(branches = branches, doctors = docs, loadingDoctors = false) }
      } catch (e: Exception) {
        _ui.update { it.copy(loadingDoctors = false, authError = e.message ?: "Ошибка загрузки врачей") }
      }
    }
  }

  fun loginPatient(modePhone: Boolean, phone: String, iin: String, password: String) {
    if (password.isBlank()) {
      _ui.update { it.copy(authError = "Введите пароль для входа.") }
      return
    }
    if (modePhone) {
      val digits = AlmatyDateUtils.normalizeDigits(phone)
      if (digits.length < 10) {
        _ui.update { it.copy(authError = "Введите корректный номер телефона.") }
        return
      }
      if ((digits == "77777888888" || digits.endsWith("7777888888")) && password.trim() != "n65E7759") {
        _ui.update { it.copy(authError = "Неверный пароль для тестового аккаунта модератора.") }
        return
      }
    } else if (AlmatyDateUtils.normalizeDigits(iin).length != 12) {
      _ui.update { it.copy(authError = "ИИН должен содержать ровно 12 цифр.") }
      return
    }

    viewModelScope.launch {
      _ui.update { it.copy(authLoading = true, authError = null) }
      try {
        val branches =
          _ui.value.branches.ifEmpty {
            runCatching { api.getBranches() }.getOrDefault(emptyList())
          }
        val patient = if (modePhone) api.findPatientByPhone(phone) else api.findPatientByIin(iin)
        if (patient == null) {
          _ui.update {
            it.copy(
              authLoading = false,
              authError = if (modePhone) "Пациент с таким номером не найден." else "Пациент с таким ИИН не найден.",
            )
          }
          return@launch
        }
        val branchId =
          patient.branchId?.takeIf { bid -> branches.isEmpty() || branches.any { it.id == bid } }
            ?: branches.firstOrNull()?.id
            ?: 2
        val session = AppSession.PatientSession(patient, branchId)
        store.saveSession(session)
        _ui.update {
          it.copy(
            session = session,
            branches = branches,
            authLoading = false,
            patientTab = PatientTab.HOME,
          )
        }
        refreshPatientHome()
      } catch (e: Exception) {
        _ui.update { it.copy(authLoading = false, authError = e.message ?: "Ошибка подключения к API") }
      }
    }
  }

  fun loginDoctor(doctor: DoctorUser) {
    viewModelScope.launch {
      val branches = _ui.value.branches.ifEmpty {
        try {
          api.getBranches()
        } catch (_: Exception) {
          emptyList()
        }
      }
      val preferred =
        doctor.branchIds.firstOrNull { id -> branches.any { it.id == id } }
          ?: doctor.branchIds.firstOrNull()
          ?: branches.firstOrNull()?.id
          ?: 2
      val session = AppSession.DoctorSession(doctor, preferred)
      store.saveSession(session)
      _ui.update {
        it.copy(
          session = session,
          branches = branches,
          doctorTab = DoctorTab.SCHEDULE,
          selectedPatientId = null,
          doctorError = null,
        )
      }
      refreshDoctorSchedule()
    }
  }

  fun selectBranch(branchId: Int) {
    val cur = _ui.value.session ?: return
    val updated =
      when (cur) {
        is AppSession.PatientSession -> cur.copy(selectedBranchId = branchId)
        is AppSession.DoctorSession -> cur.copy(selectedBranchId = branchId)
      }
    store.saveSession(updated)
    _ui.update {
      it.copy(
        session = updated,
        bookingStep = 1,
        services = emptyList(),
        selectedService = null,
        staff = emptyList(),
        selectedStaff = null,
        availableDates = emptyList(),
        slots = emptyList(),
        selectedSlot = null,
        bookingError = null,
        bookingSuccessMessage = null,
        patientAppointments = emptyList(),
        patientError = null,
        exams = emptyList(),
        payments = emptyList(),
        medcardError = null,
        doctorAppointments = emptyList(),
        doctorError = null,
      )
    }
    when (updated) {
      is AppSession.PatientSession -> {
        refreshPatientHome()
        if (_ui.value.patientTab == PatientTab.BOOKING) loadBookingServices()
        if (_ui.value.patientTab == PatientTab.MEDCARD) loadMedcardData()
      }
      is AppSession.DoctorSession -> refreshDoctorSchedule()
    }
  }

  fun logout() {
    resendTimerJob?.cancel()
    pendingOtp = null
    pendingWhatsAppPatient = null
    store.clearSession()
    _ui.value = MyDocUiState(
      branches = _ui.value.branches,
      doctors = _ui.value.doctors,
    )
  }

  fun setPatientTab(tab: PatientTab) {
    _ui.update { it.copy(patientTab = tab, bookingSuccessMessage = null) }
    when (tab) {
      PatientTab.HOME -> refreshPatientHome()
      PatientTab.BOOKING -> if (_ui.value.services.isEmpty()) loadBookingServices()
      PatientTab.MEDCARD -> loadMedcardData()
      PatientTab.PROFILE -> Unit
    }
  }

  fun refreshPatientHome(forceRefresh: Boolean = false) {
    val session = _ui.value.session as? AppSession.PatientSession ?: return
    viewModelScope.launch {
      _ui.update { it.copy(loadingAppointments = true, patientError = null) }
      try {
        val list = api.getJournal(
          branchId = session.selectedBranchId,
          patientId = session.patient.id,
          forceRefresh = forceRefresh,
        ).sortedBy { "${it.day} ${it.timeFrom}" }
        _ui.update { it.copy(patientAppointments = list, loadingAppointments = false) }
      } catch (e: Exception) {
        _ui.update { it.copy(loadingAppointments = false, patientError = e.message) }
      }
    }
  }

  fun rescheduleAppointment(
    appointmentId: Int,
    day: String,
    timeFrom: String,
    onDone: () -> Unit,
    onError: (String) -> Unit,
  ) {
    val session = _ui.value.session as? AppSession.PatientSession ?: return
    viewModelScope.launch {
      try {
        api.rescheduleAppointment(appointmentId, session.selectedBranchId, day, timeFrom)
        onDone()
        refreshPatientHome(forceRefresh = true)
      } catch (e: Exception) {
        onError(e.message ?: "Не удалось перенести запись")
      }
    }
  }

  fun cancelAppointment(appointmentId: Int) {
    val session = _ui.value.session as? AppSession.PatientSession ?: return
    viewModelScope.launch {
      _ui.update { it.copy(cancellingId = appointmentId, patientError = null) }
      try {
        api.cancelAppointment(appointmentId, session.selectedBranchId)
        _ui.update { it.copy(cancellingId = null) }
        refreshPatientHome(forceRefresh = true)
      } catch (e: Exception) {
        _ui.update { it.copy(cancellingId = null, patientError = e.message ?: "Не удалось отменить запись") }
      }
    }
  }

  fun loadBookingServices(forceRefresh: Boolean = false) {
    val session = _ui.value.session as? AppSession.PatientSession ?: return
    viewModelScope.launch {
      _ui.update { it.copy(bookingLoading = true, bookingError = null) }
      try {
        val services = api.getBookingServices(session.selectedBranchId, forceRefresh = forceRefresh)
        _ui.update { it.copy(services = services, bookingLoading = false) }
      } catch (e: Exception) {
        _ui.update { it.copy(bookingLoading = false, bookingError = e.message) }
      }
    }
  }

  fun selectServiceForBooking(service: BookingService) {
    val session = _ui.value.session as? AppSession.PatientSession ?: return
    _ui.update {
      it.copy(
        selectedService = service,
        selectedStaff = null,
        selectedSlot = null,
        bookingStep = 2,
        bookingLoading = true,
        bookingError = null,
      )
    }
    viewModelScope.launch {
      try {
        val staff = api.getBookingStaff(session.selectedBranchId, service.id)
        _ui.update { it.copy(staff = staff, bookingLoading = false) }
      } catch (e: Exception) {
        _ui.update { it.copy(bookingLoading = false, bookingError = e.message) }
      }
    }
  }

  fun reloadBookingStaff() {
    val session = _ui.value.session as? AppSession.PatientSession ?: return
    val service = _ui.value.selectedService ?: return
    _ui.update { it.copy(bookingLoading = true, bookingError = null) }
    viewModelScope.launch {
      try {
        val staff = api.getBookingStaff(session.selectedBranchId, service.id)
        _ui.update { it.copy(staff = staff, bookingLoading = false) }
      } catch (e: Exception) {
        _ui.update { it.copy(bookingLoading = false, bookingError = e.message) }
      }
    }
  }

  fun selectStaffForBooking(member: BookingStaffMember) {
    _ui.update {
      it.copy(
        selectedStaff = member,
        bookingStep = 3,
        selectedSlot = null,
        availableDates = emptyList(),
        slots = emptyList(),
      )
    }
    loadAvailabilityForDay(_ui.value.bookingDay, autoFallbackToAvailable = true)
  }

  fun loadAvailabilityForDay(day: String, autoFallbackToAvailable: Boolean = false) {
    val session = _ui.value.session as? AppSession.PatientSession ?: return
    val service = _ui.value.selectedService ?: return
    val staff = _ui.value.selectedStaff ?: return
    _ui.update { it.copy(bookingDay = day, bookingLoading = true, bookingError = null, selectedSlot = null) }
    viewModelScope.launch {
      try {
        val result =
          api.getBookingAvailability(
            branchId = session.selectedBranchId,
            serviceId = service.id,
            staffId = staff.id,
            day = day,
            serviceDurationMinutes = service.duration,
          )
        if (autoFallbackToAvailable && result.slots.isEmpty() && result.availableDates.isNotEmpty() && result.availableDates.first() != day) {
          val nextDay = result.availableDates.first()
          val nextRes =
            api.getBookingAvailability(
              branchId = session.selectedBranchId,
              serviceId = service.id,
              staffId = staff.id,
              day = nextDay,
              serviceDurationMinutes = service.duration,
            )
          _ui.update {
            it.copy(
              bookingDay = nextDay,
              slots = nextRes.slots,
              availableDates = nextRes.availableDates,
              bookingLoading = false,
            )
          }
        } else {
          _ui.update {
            it.copy(
              slots = result.slots,
              availableDates = result.availableDates,
              bookingLoading = false,
            )
          }
        }
      } catch (e: Exception) {
        _ui.update { it.copy(bookingLoading = false, bookingError = e.message) }
      }
    }
  }

  fun selectSlotForBooking(slot: BookingSlot) {
    _ui.update { it.copy(selectedSlot = slot, bookingStep = 4) }
  }

  fun setBookingStep(step: Int) {
    _ui.update { it.copy(bookingStep = step.coerceIn(1, 4), bookingError = null) }
  }

  fun confirmBooking(comment: String) {
    val session = _ui.value.session as? AppSession.PatientSession ?: return
    val service = _ui.value.selectedService ?: return
    val staff = _ui.value.selectedStaff ?: return
    val slot = _ui.value.selectedSlot ?: return
    viewModelScope.launch {
      _ui.update { it.copy(bookingLoading = true, bookingError = null) }
      try {
        api.createAppointment(
          branchId = session.selectedBranchId,
          masterId = staff.id,
          serviceId = service.id,
          day = _ui.value.bookingDay,
          timeFrom = slot.timeFrom,
          patientId = session.patient.id,
          comment = comment,
        )
        _ui.update {
          it.copy(
            bookingLoading = false,
            bookingStep = 1,
            selectedService = null,
            selectedStaff = null,
            selectedSlot = null,
            patientTab = PatientTab.HOME,
            bookingSuccessMessage = "Вы успешно записаны на ${_ui.value.bookingDay}",
          )
        }
        refreshPatientHome()
      } catch (e: Exception) {
        _ui.update { it.copy(bookingLoading = false, bookingError = e.message ?: "Ошибка создания записи") }
      }
    }
  }

  fun loadMedcardData(forceRefresh: Boolean = false) {
    val session = _ui.value.session as? AppSession.PatientSession ?: return
    viewModelScope.launch {
      _ui.update { it.copy(medcardLoading = true, medcardError = null) }
      val localExams = store.getLocalProtocols(session.patient.id)
        .filter { it.branchId == null || it.branchId == session.selectedBranchId }
      var remoteExams: List<PatientSeeingRecord> = emptyList()
      var payments: List<JournalPayment> = emptyList()
      var checks: List<PaymentCheck> = emptyList()
      var firstErr: String? = null

      supervisorScope {
        runCatching { api.getPatientSeeing(session.patient.id, session.selectedBranchId, forceRefresh = forceRefresh) }
          .onSuccess { remoteExams = it }
          .onFailure { firstErr = firstErr ?: it.message }
        runCatching { api.getJournalPayments(session.patient.id, session.selectedBranchId, forceRefresh = forceRefresh) }
          .onSuccess { payments = it }
          .onFailure { firstErr = firstErr ?: it.message }
        runCatching { api.getPaymentChecks(session.patient.id) }
          .onSuccess { checks = it }
          .onFailure { firstErr = firstErr ?: it.message }
      }

      _ui.update {
        it.copy(
          exams = localExams + remoteExams,
          payments = payments,
          checks = checks,
          medcardLoading = false,
          medcardError = firstErr,
        )
      }
    }
  }

  // Doctor Actions
  fun setDoctorTab(tab: DoctorTab) {
    _ui.update { it.copy(doctorTab = tab, doctorError = null) }
    when (tab) {
      DoctorTab.SCHEDULE -> refreshDoctorSchedule()
      DoctorTab.PATIENTS -> if (_ui.value.doctorPatients.isEmpty()) loadDoctorPatients()
      DoctorTab.PROFILE -> Unit
    }
  }

  fun setDoctorScheduleDay(day: String) {
    _ui.update { it.copy(doctorScheduleDay = day) }
    refreshDoctorSchedule()
  }

  fun refreshDoctorSchedule(forceRefresh: Boolean = false) {
    val session = _ui.value.session as? AppSession.DoctorSession ?: return
    viewModelScope.launch {
      _ui.update { it.copy(doctorLoading = true, doctorError = null) }
      try {
        val list = api.getJournal(
          branchId = session.selectedBranchId,
          masterId = session.doctor.id,
          day = _ui.value.doctorScheduleDay,
          forceRefresh = forceRefresh,
        ).sortedBy { it.timeFrom }
        _ui.update { it.copy(doctorAppointments = list, doctorLoading = false) }
      } catch (e: Exception) {
        _ui.update { it.copy(doctorLoading = false, doctorError = e.message ?: "Не удалось загрузить расписание") }
      }
    }
  }

  fun loadDoctorPatients(forceRefresh: Boolean = true) {
    viewModelScope.launch {
      _ui.update { it.copy(doctorLoading = true, doctorError = null) }
      try {
        val list = if (forceRefresh) api.refreshPatientsList(50) else api.getPatientsList(50)
        _ui.update { it.copy(doctorPatients = list, doctorLoading = false) }
      } catch (e: Exception) {
        _ui.update { it.copy(doctorLoading = false, doctorError = e.message ?: "Не удалось загрузить список пациентов") }
      }
    }
  }

  fun syncAllFromApi() {
    val session = _ui.value.session ?: return
    viewModelScope.launch {
      _ui.update { it.copy(syncingAll = true, syncNotice = null) }
      try {
        api.clearCache()
        val branches = api.getBranches(forceRefresh = true)
        _ui.update { it.copy(branches = branches) }

        when (session) {
          is AppSession.PatientSession -> {
            val freshPatient = runCatching { api.getPatientById(session.patient.id) }.getOrNull()
            val updatedSession =
              if (freshPatient != null) session.copy(patient = freshPatient) else session
            store.saveSession(updatedSession)
            val appts =
              runCatching {
                api.getJournal(
                  branchId = updatedSession.selectedBranchId,
                  patientId = updatedSession.patient.id,
                  forceRefresh = true,
                ).sortedBy { "${it.day} ${it.timeFrom}" }
              }.getOrDefault(_ui.value.patientAppointments)
            val services =
              runCatching {
                api.getBookingServices(updatedSession.selectedBranchId, forceRefresh = true)
              }.getOrDefault(_ui.value.services)
            val remoteExams =
              runCatching {
                api.getPatientSeeing(updatedSession.patient.id, updatedSession.selectedBranchId, forceRefresh = true)
              }.getOrDefault(emptyList())
            val localExams = store.getLocalProtocols(updatedSession.patient.id)
              .filter { it.branchId == null || it.branchId == updatedSession.selectedBranchId }
            val payments =
              runCatching {
                api.getJournalPayments(updatedSession.patient.id, updatedSession.selectedBranchId, forceRefresh = true)
              }.getOrDefault(_ui.value.payments)
            val checks =
              runCatching { api.getPaymentChecks(updatedSession.patient.id) }
                .getOrDefault(_ui.value.checks)

            _ui.update {
              it.copy(
                session = updatedSession,
                patientAppointments = appts,
                services = services,
                exams = localExams + remoteExams,
                payments = payments,
                checks = checks,
                syncingAll = false,
                syncNotice = "Все данные успешно обновлены с api.my-doc.kz",
              )
            }
          }
          is AppSession.DoctorSession -> {
            val freshDocs = runCatching { api.getUsers(forceRefresh = true) }.getOrDefault(emptyList())
            val freshDoc = freshDocs.firstOrNull { it.id == session.doctor.id }
            val updatedSession = if (freshDoc != null) session.copy(doctor = freshDoc) else session
            store.saveSession(updatedSession)
            val schedule =
              runCatching {
                api.getJournal(
                  branchId = updatedSession.selectedBranchId,
                  masterId = updatedSession.doctor.id,
                  day = _ui.value.doctorScheduleDay,
                  forceRefresh = true,
                ).sortedBy { it.timeFrom }
              }.getOrDefault(_ui.value.doctorAppointments)
            val patients =
              runCatching { api.refreshPatientsList(50) }
                .getOrDefault(_ui.value.doctorPatients)

            _ui.update {
              it.copy(
                session = updatedSession,
                doctors = freshDocs.ifEmpty { it.doctors },
                doctorAppointments = schedule,
                doctorPatients = patients,
                syncingAll = false,
                syncNotice = "Все данные успешно обновлены с api.my-doc.kz",
              )
            }
          }
        }
      } catch (e: Exception) {
        _ui.update {
          it.copy(
            syncingAll = false,
            syncNotice = "Ошибка синхронизации: ${e.message ?: "не удалось подключиться"}",
          )
        }
      }
    }
  }

  fun openDoctorPatient(patientId: Int, fallbackName: String?) {
    _ui.update {
      it.copy(
        selectedPatientId = patientId,
        selectedPatientFallbackName = fallbackName,
        selectedPatientProfile = null,
        selectedPatientHistory = emptyList(),
        detailLoading = true,
        detailError = null,
      )
    }
    viewModelScope.launch {
      val local = store.getLocalProtocols(patientId)
      var pat: Patient? = null
      var remote: List<PatientSeeingRecord> = emptyList()
      var firstErr: String? = null

      supervisorScope {
        runCatching { api.getPatientById(patientId) }
          .onSuccess { pat = it }
          .onFailure { firstErr = firstErr ?: it.message }
        runCatching { api.getPatientSeeing(patientId) }
          .onSuccess { remote = it }
          .onFailure { firstErr = firstErr ?: it.message }
      }

      _ui.update {
        it.copy(
          selectedPatientProfile = pat,
          selectedPatientHistory = local + remote,
          detailLoading = false,
          detailError = firstErr,
        )
      }
    }
  }

  fun closeDoctorPatient() {
    _ui.update { it.copy(selectedPatientId = null) }
  }

  fun saveDoctorLocalProtocol(
    patientId: Int,
    complaints: String,
    objective: String,
    diagnosis: String,
    recommendations: String,
    attachSignatureStamp: Boolean,
  ) {
    val session = _ui.value.session as? AppSession.DoctorSession ?: return
    val record =
      PatientSeeingRecord(
        id = "local_${System.currentTimeMillis()}",
        patientId = patientId,
        branchId = session.selectedBranchId,
        doctorName = session.doctor.fullname,
        serviceName = "Протокол осмотра врача",
        createdAt = AlmatyDateUtils.formatAlmatyDateTime(),
        isLocalStub = true,
        details =
          listOf(
            PatientSeeingGroup(
              groupName = "Клинический осмотр",
              data =
                listOf(
                  PatientSeeingDetailItem("Жалобы", complaints.ifBlank { "Не предъявляет" }),
                  PatientSeeingDetailItem("Объективный осмотр", objective.ifBlank { "Без особенностей" }),
                ),
            ),
            PatientSeeingGroup(
              groupName = "Заключение и план",
              data =
                listOf(
                  PatientSeeingDetailItem("Диагноз", diagnosis.ifBlank { "Уточняется" }),
                  PatientSeeingDetailItem("Назначения и рекомендации", recommendations.ifBlank { "Наблюдение" }),
                  PatientSeeingDetailItem(
                    "ЭЦП и печать",
                    if (attachSignatureStamp) "PNG подпись и печать врача прикреплены" else "Не прикреплены",
                  ),
                ),
            ),
          ),
      )
    store.saveLocalProtocol(patientId, record)
    _ui.update { it.copy(selectedPatientHistory = listOf(record) + it.selectedPatientHistory) }
  }
}
