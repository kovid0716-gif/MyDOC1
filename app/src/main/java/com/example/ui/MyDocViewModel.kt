package com.example.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.data.AlmatyDateUtils
import com.example.data.BookingAvailabilityResult
import com.example.data.LocalMyDocStore
import com.example.data.MyDocApiClient
import com.example.data.QueueState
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
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class PatientTab { HOME, BOOKING, MEDCARD, PROFILE }
enum class DoctorTab { SCHEDULE, PATIENTS, PROFILE }

data class MyDocUiState(
  val session: AppSession? = null,
  val branches: List<Branch> = emptyList(),
  val doctors: List<DoctorUser> = emptyList(),
  val loadingDoctors: Boolean = false,
  val authLoading: Boolean = false,
  val authError: String? = null,
  // На один телефон в MyDoc бывает оформлено несколько карт — пациент выбирает свою.
  val patientChoices: List<Patient> = emptyList(),

  // Patient tabs
  val patientTab: PatientTab = PatientTab.HOME,
  val patientAppointments: List<AppointmentJournalItem> = emptyList(),
  val loadingAppointments: Boolean = false,
  // Уже загруженное остаётся на экране, пока приходят свежие данные.
  val journalLoaded: Boolean = false,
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
  val medcardLoaded: Boolean = false,
  val medcardError: String? = null,

  // Doctor
  val doctorTab: DoctorTab = DoctorTab.SCHEDULE,
  val doctorScheduleDay: String = AlmatyDateUtils.formatAlmatyDate(),
  val schedules: Map<String, List<AppointmentJournalItem>> = emptyMap(),
  val newAppointmentIds: Set<Int> = emptySet(),
  val doctorPatients: List<Patient> = emptyList(),
  val doctorLoading: Boolean = false,
  val doctorError: String? = null,
  val selectedPatientId: Int? = null,
  val selectedPatientFallbackName: String? = null,
  val selectedPatientProfile: Patient? = null,
  val selectedPatientVisits: List<AppointmentJournalItem> = emptyList(),
  val selectedPatientHistory: List<PatientSeeingRecord> = emptyList(),
  val detailLoading: Boolean = false,
  val detailError: String? = null,
  val syncingAll: Boolean = false,
  val syncNotice: String? = null,
) {
  val scheduleLoaded: Boolean
    get() = doctorScheduleDay in schedules

  val doctorAppointments: List<AppointmentJournalItem>
    get() = schedules[doctorScheduleDay].orEmpty()
}

private const val SCHEDULE_REFRESH_MS = 6_000L

class MyDocViewModel(application: Application) : AndroidViewModel(application) {
  private val api = MyDocApiClient(application)
  private val store = LocalMyDocStore(application)

  val queueState: StateFlow<QueueState> = api.queueState
  private val _ui = MutableStateFlow(MyDocUiState())
  val ui: StateFlow<MyDocUiState> = _ui.asStateFlow()

  private val patientSession
    get() = _ui.value.session as? AppSession.PatientSession

  private val doctorSession
    get() = _ui.value.session as? AppSession.DoctorSession

  init {
    val saved = store.loadSession()
    _ui.update { it.copy(session = saved) }
    when (saved) {
      is AppSession.PatientSession -> refreshPatientHome()
      is AppSession.DoctorSession -> refreshDoctorSchedule()
      null -> Unit
    }
    viewModelScope.launch {
      attempt { api.getBranches() }.onSuccess { list -> _ui.update { it.copy(branches = list) } }
    }
  }

  /** runCatching, который не глотает отмену корутины. */
  private suspend fun <T> attempt(block: suspend () -> T): Result<T> =
    try {
      Result.success(block())
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      Result.failure(e)
    }

  private fun Throwable.text(): String = message ?: "Не удалось получить данные MyDoc"

  fun clearAuthError() {
    _ui.update { it.copy(authError = null, patientChoices = emptyList()) }
  }

  fun loadDoctorsForLogin(forceRefresh: Boolean = false) {
    if (_ui.value.loadingDoctors || (!forceRefresh && _ui.value.doctors.isNotEmpty())) return
    _ui.update { it.copy(loadingDoctors = true, authError = null) }
    viewModelScope.launch {
      attempt {
          val doctors = api.getUsers(forceRefresh)
          api.getBranches() to doctors
        }
        .onSuccess { (branches, doctors) ->
          _ui.update { it.copy(branches = branches, doctors = doctors, loadingDoctors = false) }
        }
        .onFailure { e -> _ui.update { it.copy(loadingDoctors = false, authError = e.text()) } }
    }
  }

  fun loginPatient(modePhone: Boolean, phone: String, iin: String, password: String) {
    val problem =
      when {
        password.isBlank() -> "Введите пароль для входа."
        modePhone && AlmatyDateUtils.normalizeDigits(phone).length < 10 -> "Введите корректный номер телефона."
        modePhone &&
          AlmatyDateUtils.normalizeDigits(phone).endsWith("7777888888") &&
          password.trim() != "n65E7759" -> "Неверный пароль для тестового аккаунта модератора."
        !modePhone && AlmatyDateUtils.normalizeDigits(iin).length != 12 -> "ИИН должен содержать ровно 12 цифр."
        else -> null
      }
    _ui.update { it.copy(authError = problem, patientChoices = emptyList()) }
    if (problem != null || _ui.value.authLoading) return

    _ui.update { it.copy(authLoading = true) }
    viewModelScope.launch {
      attempt { if (modePhone) api.findPatientsByPhone(phone) else listOfNotNull(api.findPatientByIin(iin)) }
        .onSuccess { found ->
          when {
            found.isEmpty() ->
              _ui.update {
                it.copy(
                  authLoading = false,
                  authError =
                    if (modePhone) "Пациент с таким номером не найден в MyDoc."
                    else "Пациент с указанным ИИН не найден в MyDoc.",
                )
              }
            found.size == 1 -> openPatientSession(found.first())
            else -> _ui.update { it.copy(authLoading = false, patientChoices = found) }
          }
        }
        .onFailure { e -> _ui.update { it.copy(authLoading = false, authError = e.text()) } }
    }
  }

  fun choosePatient(patient: Patient) {
    _ui.update { it.copy(authLoading = true, authError = null) }
    viewModelScope.launch { openPatientSession(patient) }
  }

  private suspend fun openPatientSession(patient: Patient) {
    attempt { api.getBranches() }
      .onSuccess { branches ->
        val branch = branches.firstOrNull { it.id == patient.branchId } ?: branches.firstOrNull()
        if (branch == null) {
          _ui.update { it.copy(authLoading = false, authError = "MyDoc не вернул доступные филиалы.") }
          return
        }
        val session = AppSession.PatientSession(patient, branch.id)
        store.saveSession(session)
        _ui.value = MyDocUiState(session = session, branches = branches, doctors = _ui.value.doctors)
        refreshPatientHome()
      }
      .onFailure { e -> _ui.update { it.copy(authLoading = false, authError = e.text()) } }
  }

  fun loginDoctor(doctor: DoctorUser) {
    val branches = _ui.value.branches
    val branchId =
      doctor.branchIds.firstOrNull { id -> branches.any { it.id == id } } ?: doctor.branchIds.firstOrNull()
    if (branchId == null) {
      _ui.update { it.copy(authError = "MyDoc не вернул филиалы врача. Нажмите «Обновить».") }
      return
    }
    val session = AppSession.DoctorSession(doctor, branchId)
    store.saveSession(session)
    _ui.value = MyDocUiState(session = session, branches = branches, doctors = _ui.value.doctors)
    refreshDoctorSchedule()
  }

  fun selectBranch(branchId: Int) {
    val updated =
      when (val cur = _ui.value.session ?: return) {
        is AppSession.PatientSession -> cur.copy(selectedBranchId = branchId)
        is AppSession.DoctorSession -> cur.copy(selectedBranchId = branchId)
      }
    store.saveSession(updated)
    _ui.update {
      MyDocUiState(
        session = updated,
        branches = it.branches,
        doctors = it.doctors,
        patientTab = it.patientTab,
        doctorTab = it.doctorTab,
        doctorScheduleDay = it.doctorScheduleDay,
      )
    }
    when (updated) {
      is AppSession.PatientSession -> setPatientTab(_ui.value.patientTab)
      is AppSession.DoctorSession -> setDoctorTab(_ui.value.doctorTab)
    }
  }

  fun logout() {
    setScheduleVisible(false)
    api.clearMemory()
    store.clearSession()
    _ui.value = MyDocUiState(branches = _ui.value.branches, doctors = _ui.value.doctors)
  }

  fun setPatientTab(tab: PatientTab) {
    _ui.update { it.copy(patientTab = tab, bookingSuccessMessage = null) }
    when (tab) {
      PatientTab.HOME -> refreshPatientHome()
      PatientTab.BOOKING -> loadBookingServicesIfNeeded()
      PatientTab.MEDCARD -> loadMedcardData()
      PatientTab.PROFILE -> Unit
    }
  }

  fun refreshPatientHome() {
    val session = patientSession ?: return
    _ui.update { it.copy(loadingAppointments = true, patientError = null) }
    viewModelScope.launch {
      val result = attempt {
        api.getJournal(branchId = session.selectedBranchId, patientId = session.patient.id)
          .sortedBy { "${it.day} ${it.timeFrom}" }
      }
      // Пока шёл ответ, пациент мог выйти или сменить филиал.
      if (patientSession != session) return@launch
      result
        .onSuccess { list ->
          _ui.update { it.copy(patientAppointments = list, loadingAppointments = false, journalLoaded = true) }
          // Экран записи готовим заранее, пока пациент смотрит свои приёмы.
          loadBookingServicesIfNeeded()
        }
        .onFailure { e -> _ui.update { it.copy(loadingAppointments = false, patientError = e.text()) } }
    }
  }

  /** Свободное время для переноса: та же услуга, тот же врач и та же длительность. */
  suspend fun loadRescheduleSlots(
    appointment: AppointmentJournalItem,
    day: String,
  ): Result<BookingAvailabilityResult> {
    val masterId = appointment.masterId
    if (masterId == null || appointment.serviceIds.isEmpty()) {
      return Result.success(BookingAvailabilityResult(emptyList(), emptyList()))
    }
    val from = AlmatyDateUtils.parseTimeToSecondsOfDay(appointment.timeFrom)
    val to = AlmatyDateUtils.parseTimeToSecondsOfDay(appointment.timeTo)
    return attempt {
      api.getBookingAvailability(
        branchId = appointment.branchId,
        serviceIds = appointment.serviceIds,
        staffId = masterId,
        day = day,
        durationMinutes = if (from != null && to != null && to > from) (to - from) / 60 else null,
      )
    }
  }

  fun rescheduleAppointment(
    appointment: AppointmentJournalItem,
    day: String,
    timeFrom: String,
    onDone: () -> Unit,
    onError: (String) -> Unit,
  ) {
    val masterId = appointment.masterId ?: return onError("У записи не указан врач.")
    viewModelScope.launch {
      attempt { api.rescheduleAppointment(appointment.id, masterId, appointment.serviceIds, day, timeFrom) }
        .onSuccess {
          onDone()
          _ui.update { it.copy(journalLoaded = false) }
          refreshPatientHome()
        }
        .onFailure { e -> onError(e.text()) }
    }
  }

  fun cancelAppointment(appointment: AppointmentJournalItem) {
    if (_ui.value.cancellingId != null) return
    _ui.update { it.copy(cancellingId = appointment.id, patientError = null) }
    viewModelScope.launch {
      attempt { api.cancelAppointment(appointment.id, appointment.branchId) }
        .onSuccess {
          _ui.update { it.copy(cancellingId = null, journalLoaded = false) }
          refreshPatientHome()
        }
        .onFailure { e -> _ui.update { it.copy(cancellingId = null, patientError = e.text()) } }
    }
  }

  private fun loadBookingServicesIfNeeded() {
    val state = _ui.value
    if (state.bookingStep == 1 && state.services.isEmpty() && !state.bookingLoading) loadBookingServices()
  }

  /** Повтор приёма: та же услуга и тот же врач, остаётся выбрать время. */
  fun repeatVisit(visit: AppointmentJournalItem) {
    val session = patientSession ?: return
    val doctorId = visit.masterId ?: return
    val serviceId = visit.serviceIds.singleOrNull() ?: return
    val service = BookingService(id = serviceId, name = visit.serviceName ?: "Услуга не указана", categoryName = "")
    val today = AlmatyDateUtils.formatAlmatyDate()
    _ui.update {
      it.copy(
        patientTab = PatientTab.BOOKING,
        bookingSuccessMessage = null,
        bookingStep = 3,
        selectedService = service,
        staff = emptyList(),
        selectedStaff =
          BookingStaffMember(id = doctorId, fullname = visit.doctorName ?: "Врач №$doctorId", specialty = ""),
        bookingDay = today,
        availableDates = emptyList(),
        slots = emptyList(),
        selectedSlot = null,
        bookingLoading = true,
        bookingError = null,
      )
    }
    viewModelScope.launch {
      // Цена и длительность берутся текущие, а не из прошлой записи.
      val result = attempt { api.getBookingStaff(session.selectedBranchId, service.id) }
      val now = _ui.value
      if (now.session != session || now.selectedService !== service || now.bookingStep != 3) return@launch
      result
        .onSuccess { list ->
          val member = list.firstOrNull { it.id == doctorId }
          if (member == null) {
            _ui.update {
              it.copy(
                staff = list,
                selectedStaff = null,
                bookingStep = 2,
                bookingLoading = false,
                bookingError = "Этот врач сейчас не принимает по данной услуге. Выберите другого.",
              )
            }
          } else {
            _ui.update { it.copy(staff = list, selectedStaff = member) }
            loadAvailabilityForDay(today, autoFallbackToAvailable = true)
          }
        }
        .onFailure { e -> _ui.update { it.copy(bookingLoading = false, bookingError = e.text()) } }
    }
  }

  fun loadBookingServices() {
    val session = patientSession ?: return
    _ui.update { it.copy(bookingLoading = true, bookingError = null) }
    viewModelScope.launch {
      val result = attempt { api.getBookingServices(session.selectedBranchId) }
      if (patientSession != session || _ui.value.bookingStep != 1) return@launch
      result
        .onSuccess { list ->
          _ui.update { it.copy(services = list, bookingLoading = false) }
          attempt { api.warmUpBooking() }
        }
        .onFailure { e -> _ui.update { it.copy(bookingLoading = false, bookingError = e.text()) } }
    }
  }

  fun selectServiceForBooking(service: BookingService) {
    _ui.update {
      it.copy(
        selectedService = service,
        staff = emptyList(),
        selectedStaff = null,
        selectedSlot = null,
        bookingStep = 2,
        bookingSuccessMessage = null,
      )
    }
    reloadBookingStaff()
  }

  fun reloadBookingStaff() {
    val session = patientSession ?: return
    val service = _ui.value.selectedService ?: return
    _ui.update { it.copy(bookingLoading = true, bookingError = null) }
    viewModelScope.launch {
      val result = attempt { api.getBookingStaff(session.selectedBranchId, service.id) }
      if (patientSession != session || _ui.value.selectedService != service || _ui.value.bookingStep != 2) {
        return@launch
      }
      result
        .onSuccess { list -> _ui.update { it.copy(staff = list, bookingLoading = false) } }
        .onFailure { e -> _ui.update { it.copy(bookingLoading = false, bookingError = e.text()) } }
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
    val session = patientSession ?: return
    val service = _ui.value.selectedService ?: return
    val staff = _ui.value.selectedStaff ?: return
    _ui.update {
      it.copy(bookingDay = day, slots = emptyList(), bookingLoading = true, bookingError = null, selectedSlot = null)
    }
    viewModelScope.launch {
      val result = attempt {
        api.getBookingAvailability(
          branchId = session.selectedBranchId,
          serviceIds = listOf(service.id),
          staffId = staff.id,
          day = day,
          durationMinutes = staff.duration ?: service.duration,
        )
      }
      val now = _ui.value
      if (now.session != session || now.selectedStaff != staff || now.selectedService != service) return@launch
      if (now.bookingDay != day || now.bookingStep != 3) return@launch
      result
        .onSuccess { res ->
          val nearest = res.availableDates.firstOrNull()
          _ui.update {
            it.copy(slots = res.slots, availableDates = res.availableDates, bookingLoading = false)
          }
          // На выбранный день приёма нет — сразу открываем ближайший доступный.
          if (autoFallbackToAvailable && res.slots.isEmpty() && nearest != null && nearest != day) {
            loadAvailabilityForDay(nearest)
          }
        }
        .onFailure { e -> _ui.update { it.copy(bookingLoading = false, bookingError = e.text()) } }
    }
  }

  fun selectSlotForBooking(slot: BookingSlot) {
    _ui.update { it.copy(selectedSlot = slot, bookingStep = 4) }
  }

  fun setBookingStep(step: Int) {
    _ui.update { it.copy(bookingStep = step.coerceIn(1, 4), bookingLoading = false, bookingError = null) }
    // После повтора приёма список услуг или врачей мог ещё не загрузиться.
    loadBookingServicesIfNeeded()
    if (_ui.value.bookingStep == 2 && _ui.value.staff.isEmpty()) reloadBookingStaff()
  }

  fun confirmBooking() {
    val state = _ui.value
    val session = patientSession ?: return
    val service = state.selectedService ?: return
    val staff = state.selectedStaff ?: return
    val slot = state.selectedSlot ?: return
    if (state.bookingLoading) return
    _ui.update { it.copy(bookingLoading = true, bookingError = null) }
    viewModelScope.launch {
      attempt {
          api.createAppointment(
            branchId = session.selectedBranchId,
            masterId = staff.id,
            serviceId = service.id,
            day = state.bookingDay,
            timeFrom = slot.timeFrom,
            patientId = session.patient.id,
          )
        }
        .onSuccess {
          if (patientSession != session) return@launch
          _ui.update {
            it.copy(
              bookingLoading = false,
              journalLoaded = false,
              bookingStep = 1,
              bookingDay = AlmatyDateUtils.formatAlmatyDate(),
              services = emptyList(),
              selectedService = null,
              selectedStaff = null,
              selectedSlot = null,
              patientTab = PatientTab.HOME,
              bookingSuccessMessage =
                "Вы записаны на ${AlmatyDateUtils.formatDateRu(state.bookingDay)} в ${slot.timeFrom}.",
            )
          }
          refreshPatientHome()
        }
        .onFailure { e -> _ui.update { it.copy(bookingLoading = false, bookingError = e.text()) } }
    }
  }

  fun loadMedcardData() {
    val session = patientSession ?: return
    _ui.update { it.copy(medcardLoading = true, medcardError = null) }
    viewModelScope.launch {
      val patientId = session.patient.id
      val branchId = session.selectedBranchId
      val exams = attempt { api.getPatientSeeing(patientId, branchId) }
      val payments = attempt { api.getJournalPayments(patientId, branchId) }
      val checks = attempt { api.getPaymentChecks(patientId, branchId) }
      if (patientSession != session) return@launch
      val error = listOf(exams, payments, checks).firstNotNullOfOrNull { it.exceptionOrNull() }
      _ui.update {
        it.copy(
          exams = exams.getOrDefault(it.exams),
          payments = payments.getOrDefault(it.payments),
          checks = checks.getOrDefault(it.checks),
          medcardLoading = false,
          medcardLoaded = error == null,
          medcardError = error?.text(),
        )
      }
    }
  }

  // Doctor Actions
  fun setDoctorTab(tab: DoctorTab) {
    _ui.update {
      it.copy(doctorTab = tab, doctorError = null, doctorLoading = false, newAppointmentIds = emptySet())
    }
    when (tab) {
      DoctorTab.SCHEDULE -> refreshDoctorSchedule()
      DoctorTab.PATIENTS -> if (_ui.value.doctorPatients.isEmpty()) loadDoctorPatients()
      DoctorTab.PROFILE -> Unit
    }
  }

  fun setDoctorScheduleDay(day: String) {
    _ui.update { it.copy(doctorScheduleDay = day, newAppointmentIds = emptySet()) }
    refreshDoctorSchedule()
  }

  private var scheduleUpdates: Job? = null

  /** Пока врач смотрит расписание, запись пациента появляется в нём сама. */
  fun setScheduleVisible(visible: Boolean) {
    scheduleUpdates?.cancel()
    scheduleUpdates =
      if (!visible) {
        null
      } else {
        viewModelScope.launch {
          while (true) {
            delay(SCHEDULE_REFRESH_MS)
            if (!_ui.value.doctorLoading) loadSchedule(silent = true)
          }
        }
      }
  }

  fun refreshDoctorSchedule() {
    _ui.update { it.copy(doctorLoading = true, doctorError = null) }
    viewModelScope.launch { loadSchedule(silent = false) }
  }

  private suspend fun loadSchedule(silent: Boolean) {
    val session = doctorSession ?: return
    val day = _ui.value.doctorScheduleDay
    val result = attempt {
      api.getJournal(
          branchId = session.selectedBranchId,
          masterId = session.doctor.id,
          day = day,
          silent = silent,
        )
        .filter { !it.isCancelled }
        .sortedBy { it.timeFrom }
    }
    val now = _ui.value
    if (now.session != session || now.doctorScheduleDay != day || now.doctorTab != DoctorTab.SCHEDULE) {
      return
    }
    result
      .onSuccess { list ->
        _ui.update {
          // Новая запись — та, которой не было при прошлой загрузке этого же дня.
          val known = it.schedules[day]?.map { visit -> visit.id }?.toSet()
          val added = if (known == null) emptyList() else list.map { visit -> visit.id }.filter { id -> id !in known }
          it.copy(
            schedules = it.schedules + (day to list),
            newAppointmentIds = it.newAppointmentIds + added,
            doctorLoading = if (silent) it.doctorLoading else false,
            doctorError = null,
          )
        }
      }
      .onFailure { e ->
        // Сбой фонового обновления не мешает: на экране остаются прошлые данные.
        if (!silent) _ui.update { it.copy(doctorLoading = false, doctorError = e.text()) }
      }
  }

  fun loadDoctorPatients() {
    val session = doctorSession ?: return
    _ui.update { it.copy(doctorLoading = true, doctorError = null) }
    viewModelScope.launch {
      val result = attempt { api.getBranchPatients(session.selectedBranchId) }
      if (_ui.value.session != session || _ui.value.doctorTab != DoctorTab.PATIENTS) return@launch
      result
        .onSuccess { list -> _ui.update { it.copy(doctorPatients = list, doctorLoading = false) } }
        .onFailure { e -> _ui.update { it.copy(doctorLoading = false, doctorError = e.text()) } }
    }
  }

  /** Сбрасывает сохранённые справочники и заново запрашивает карту пациента и филиалы. */
  fun syncAllFromApi() {
    val session = _ui.value.session ?: return
    if (_ui.value.syncingAll) return
    _ui.update { it.copy(syncingAll = true, syncNotice = null) }
    viewModelScope.launch {
      val result = attempt {
        api.clearCache()
        val branches = api.getBranches()
        val updated =
          when (session) {
            is AppSession.PatientSession ->
              api.getPatientById(session.patient.id)?.let { session.copy(patient = it) } ?: session
            is AppSession.DoctorSession ->
              api.getUsers().firstOrNull { it.id == session.doctor.id }?.let { session.copy(doctor = it) }
                ?: session
          }
        branches to updated
      }
      if (_ui.value.session != session) return@launch
      result
        .onSuccess { (branches, updated) ->
          store.saveSession(updated)
          _ui.update {
            it.copy(
              session = updated,
              branches = branches,
              services = emptyList(),
              syncingAll = false,
              syncNotice = "Данные обновлены с сервера MyDoc.",
            )
          }
        }
        .onFailure { e ->
          _ui.update { it.copy(syncingAll = false, syncNotice = "Ошибка синхронизации: ${e.text()}") }
        }
    }
  }

  fun openDoctorPatient(patientId: Int, fallbackName: String?) {
    _ui.update {
      it.copy(
        selectedPatientId = patientId,
        selectedPatientFallbackName = fallbackName,
        selectedPatientProfile = null,
        selectedPatientVisits = emptyList(),
        selectedPatientHistory = store.getLocalProtocols(patientId),
        detailLoading = true,
        detailError = null,
      )
    }
    viewModelScope.launch {
      val profile = attempt { api.getPatientById(patientId) }
      val visits = attempt {
        api.getJournal(patientId = patientId).sortedByDescending { "${it.day} ${it.timeFrom}" }
      }
      val remote = attempt { api.getPatientSeeing(patientId) }
      if (_ui.value.selectedPatientId != patientId) return@launch
      val error = listOf(profile, visits, remote).firstNotNullOfOrNull { it.exceptionOrNull() }
      _ui.update {
        it.copy(
          selectedPatientProfile = profile.getOrNull(),
          selectedPatientVisits = visits.getOrDefault(emptyList()),
          selectedPatientHistory = store.getLocalProtocols(patientId) + remote.getOrDefault(emptyList()),
          detailLoading = false,
          detailError = error?.text(),
        )
      }
    }
  }

  fun closeDoctorPatient() {
    _ui.update { it.copy(selectedPatientId = null) }
  }

  /** Черновик хранится только на устройстве: API MyDoc не принимает протоколы осмотра. */
  fun saveDoctorLocalProtocol(
    patientId: Int,
    complaints: String,
    objective: String,
    diagnosis: String,
    recommendations: String,
  ) {
    val session = doctorSession ?: return
    fun group(name: String, vararg fields: Pair<String, String>) =
      PatientSeeingGroup(
        name,
        fields.filter { it.second.isNotBlank() }.map { PatientSeeingDetailItem(it.first, it.second.trim()) },
      )
    val record =
      PatientSeeingRecord(
        id = "local_${System.currentTimeMillis()}",
        patientId = patientId,
        branchId = session.selectedBranchId,
        doctorName = session.doctor.fullname,
        serviceName = "Черновик протокола осмотра",
        createdAt = AlmatyDateUtils.formatAlmatyDateTime(),
        isLocalStub = true,
        details =
          listOf(
              group("Клинический осмотр", "Жалобы" to complaints, "Объективный осмотр" to objective),
              group("Заключение и план", "Диагноз" to diagnosis, "Назначения и рекомендации" to recommendations),
            )
            .filter { it.data.isNotEmpty() },
      )
    store.saveLocalProtocol(patientId, record)
    _ui.update { it.copy(selectedPatientHistory = listOf(record) + it.selectedPatientHistory) }
  }
}
