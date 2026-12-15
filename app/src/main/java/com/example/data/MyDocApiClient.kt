package com.example.data

import android.content.Context
import androidx.annotation.VisibleForTesting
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
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

data class QueueState(
  val isSyncing: Boolean = false,
  val pendingCount: Int = 0,
)

data class BookingAvailabilityResult(
  val slots: List<BookingSlot>,
  val availableDates: List<String>,
)

/** Значение поля или пустая строка: org.json превращает JSON null в строку "null". */
private fun JSONObject.str(key: String): String = if (isNull(key)) "" else optString(key).trim()

private fun JSONObject.firstStr(vararg keys: String): String =
  keys.firstNotNullOfOrNull { key -> str(key).ifBlank { null } }.orEmpty()

private fun JSONObject.int(key: String): Int? = str(key).toDoubleOrNull()?.toInt()

private fun JSONObject.long(key: String): Long? = str(key).toDoubleOrNull()?.toLong()

private fun JSONObject.double(key: String): Double? = str(key).toDoubleOrNull()

private fun JSONArray.objects(): List<JSONObject> = List(length()) { optJSONObject(it) }.filterNotNull()

class MyDocApiClient(context: Context) {
  companion object {
    private const val BASE_URL = "https://api.my-doc.kz/api"
    private const val API_TOKEN = "test-hkt-4c3a-8f1e-5d7c-9a2b4e6fqwee"
    private const val MIN_INTERVAL_MS = 2100L
    // Справочники меняются редко; записи, пациенты и осмотры не кэшируются.
    private const val CACHE_TTL_MS = 6 * 60 * 60 * 1000L
    private const val PAGE_LIMIT = 100
    private const val MAX_PAGES = 20
    private const val MAX_PATIENT_LOOKUPS = 15
    private val NON_MEDICAL_POSITION = Regex("^(администратор|оператор)", RegexOption.IGNORE_CASE)
    private val HHMM = Regex("^\\d{2}:\\d{2}$")

    /** Подмена сети в тестах: тесты не должны создавать записи в клинике. */
    @VisibleForTesting
    @Volatile
    var testInterceptor: Interceptor? = null
  }

  private val prefs = context.getSharedPreferences("mydoc_api_cache_v5", Context.MODE_PRIVATE)

  private val httpClient =
    OkHttpClient.Builder()
      .connectTimeout(20, TimeUnit.SECONDS)
      .readTimeout(20, TimeUnit.SECONDS)
      .apply { testInterceptor?.let { addInterceptor(it) } }
      .build()

  // Повтор POST после обрыва связи мог бы создать вторую запись.
  private val writeClient = httpClient.newBuilder().retryOnConnectionFailure(false).build()

  private val queueMutex = Mutex()
  private val cacheLocks = ConcurrentHashMap<String, Mutex>()
  private val knownPatients = ConcurrentHashMap<Int, Patient>()
  private val missingPatients: MutableSet<Int> = ConcurrentHashMap.newKeySet()
  private var lastRequestAtMs = 0L
  private val _queueState = MutableStateFlow(QueueState())
  val queueState: StateFlow<QueueState> = _queueState.asStateFlow()

  /** Данные пациентов не должны пережить выход из аккаунта. */
  fun clearMemory() {
    knownPatients.clear()
    missingPatients.clear()
  }

  fun clearCache() {
    prefs.edit().clear().apply()
    clearMemory()
  }

  private fun changePending(delta: Int) {
    _queueState.update {
      val count = (it.pendingCount + delta).coerceAtLeast(0)
      QueueState(isSyncing = count > 0, pendingCount = count)
    }
  }

  /** Общая очередь: MyDoc принимает не больше одного запроса примерно в две секунды. */
  private suspend fun queuedRequest(
    path: String,
    method: String = "GET",
    bodyJson: JSONObject? = null,
    // Фоновое обновление не показывается в полосе синхронизации.
    silent: Boolean = false,
  ): String {
    if (!silent) changePending(1)
    return try {
      queueMutex.withLock {
        val elapsed = System.currentTimeMillis() - lastRequestAtMs
        if (elapsed in 0 until MIN_INTERVAL_MS) delay(MIN_INTERVAL_MS - elapsed)
        try {
          withContext(Dispatchers.IO) { execute(path, method, bodyJson) }
        } finally {
          lastRequestAtMs = System.currentTimeMillis()
        }
      }
    } finally {
      if (!silent) changePending(-1)
    }
  }

  private fun execute(path: String, method: String, bodyJson: JSONObject?): String {
    val request =
      Request.Builder()
        .url("$BASE_URL$path")
        .addHeader("Authorization", API_TOKEN)
        .addHeader("Accept", "application/json")
        .method(method, bodyJson?.toString()?.toRequestBody("application/json; charset=utf-8".toMediaType()))
        .build()
    val client = if (method == "GET") httpClient else writeClient
    val (code, text) =
      try {
        client.newCall(request).execute().use { it.code to it.body?.string().orEmpty() }
      } catch (_: IOException) {
        throw IllegalStateException(
          if (method == "GET") {
            "Нет связи с сервером MyDoc. Проверьте интернет и нажмите «Обновить»."
          } else {
            "Нет ответа от сервера MyDoc. Обновите список записей, прежде чем повторять действие."
          }
        )
      }
    val obj = if (text.trim().startsWith("{")) runCatching { JSONObject(text) }.getOrNull() else null
    if (code !in 200..299) {
      throw IllegalStateException(
        obj?.firstStr("Error", "message", "error", "detail")?.ifBlank { null } ?: "Ошибка MyDoc: HTTP $code"
      )
    }
    if (obj != null && obj.has("IsSuccess") && !obj.optBoolean("IsSuccess", true)) {
      throw IllegalStateException(obj.str("Error").ifBlank { "Ошибка API MyDoc" })
    }
    return text
  }

  private fun unwrapDataNode(raw: String): Any? {
    val trimmed = raw.trim()
    return try {
      if (trimmed.startsWith("[")) {
        JSONArray(trimmed)
      } else {
        val obj = JSONObject(trimmed)
        listOf("Data", "data", "items", "results", "list").firstNotNullOfOrNull { key ->
          if (obj.isNull(key)) null else obj.opt(key)
        } ?: obj
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun extractRows(raw: String): List<JSONObject> =
    when (val node = unwrapDataNode(raw)) {
      is JSONArray -> node.objects()
      is JSONObject ->
        listOf("Data", "data", "items", "services", "slots", "list")
          .firstNotNullOfOrNull { node.optJSONArray(it) }
          ?.objects()
          ?: if (node.has("id") || node.has("cl_id") || node.has("patient_id")) listOf(node) else emptyList()
      else -> emptyList()
    }

  private fun encode(value: Any): String = URLEncoder.encode(value.toString(), "UTF-8")

  /** Загружает все страницы списка: и курсорную, и постраничную разбивку MyDoc. */
  private suspend fun fetchAll(
    path: String,
    vararg params: Pair<String, Any?>,
    silent: Boolean = false,
  ): List<JSONObject> {
    val rows = mutableListOf<JSONObject>()
    var cursor: String? = null
    var page = 1
    for (i in 0 until MAX_PAGES) {
      val parts = mutableListOf<String>()
      params.forEach { (key, value) -> if (value != null) parts.add("$key=${encode(value)}") }
      parts.add("limit=$PAGE_LIMIT")
      if (cursor != null) parts.add("cursor=${encode(cursor)}") else if (page > 1) parts.add("page=$page")
      val raw = queuedRequest("$path?${parts.joinToString("&")}", silent = silent)
      rows += extractRows(raw)
      val pagination =
        if (raw.trim().startsWith("{")) JSONObject(raw).optJSONObject("Pagination") else null
      val nextCursor = pagination?.str("NextCursor").orEmpty()
      if (pagination?.optBoolean("HasMore") == true && nextCursor.isNotEmpty()) {
        cursor = nextCursor
      } else if ((pagination?.int("TotalPages") ?: 0) > page) {
        page += 1
      } else {
        break
      }
    }
    return rows
  }

  /** Параллельные экраны ждут один запрос справочника, а не дублируют его в очереди. */
  private suspend fun cachedRows(
    key: String,
    forceRefresh: Boolean,
    fetch: suspend () -> List<JSONObject>,
  ): List<JSONObject> =
    cacheLocks.getOrPut(key) { Mutex() }.withLock {
      readCache(key)?.takeIf { !forceRefresh }
        ?: fetch().also { fresh ->
          // Пустой справочник не запоминаем: иначе сбой держался бы до конца срока кэша.
          if (fresh.isNotEmpty()) {
            prefs.edit()
              .putLong("${key}_ts", System.currentTimeMillis())
              .putString("${key}_val", JSONArray(fresh).toString())
              .apply()
          }
        }
    }

  private fun readCache(key: String): List<JSONObject>? {
    if (System.currentTimeMillis() - prefs.getLong("${key}_ts", 0L) >= CACHE_TTL_MS) return null
    val cached = prefs.getString("${key}_val", null) ?: return null
    return runCatching { JSONArray(cached).objects() }.getOrNull()
  }

  private fun mapPatient(o: JSONObject): Patient {
    val id = o.int("id") ?: o.int("cl_id") ?: o.int("patient_id") ?: 0
    val fio =
      o.firstStr("fio", "fullname", "full_name").ifBlank {
        listOf(o.str("surname"), o.str("name"), o.str("patronymic"))
          .filter { it.isNotBlank() }
          .joinToString(" ")
          .ifBlank { "Пациент #$id" }
      }
    return Patient(
      id = id,
      fio = fio,
      phone = o.firstStr("phone", "mobile", "tel"),
      iin = o.firstStr("iin", "pin"),
      branchId = o.int("branch_id")?.takeIf { it > 0 },
      birthDate = o.firstStr("dob", "birth_date").ifBlank { null },
    )
  }

  suspend fun getBranches(forceRefresh: Boolean = false): List<Branch> =
    cachedRows("branches", forceRefresh) { extractRows(queuedRequest("/branches")) }.map { o ->
      val id = o.int("id") ?: 0
      Branch(
        id = id,
        name = o.firstStr("name", "title").ifBlank { "Филиал #$id" },
        address = o.firstStr("address", "short_name").ifBlank { null },
        phone = o.str("phone").ifBlank { null },
      )
    }

  /**
   * Врачи клиник. /compilereviews отдаёт действующих сотрудников, которые ведут приём
   * в конкретном филиале, вместе с должностью. /userpositions не подходит: второй
   * филиал в нём отсутствует, хотя врачи там принимают.
   */
  suspend fun getUsers(forceRefresh: Boolean = false): List<DoctorUser> {
    val rows =
      cachedRows("doctors", forceRefresh) {
        getBranches(forceRefresh).flatMap { branch ->
          extractRows(queuedRequest("/compilereviews?branch_id=${branch.id}")).map { o ->
            JSONObject()
              .put("id", o.int("id") ?: 0)
              .put("fullname", o.str("fullname"))
              .put("position", o.str("position"))
              .put("branch_id", branch.id)
          }
        }
      }
    return rows
      .filter {
        (it.int("id") ?: 0) > 0 &&
          it.str("fullname").isNotBlank() &&
          !NON_MEDICAL_POSITION.containsMatchIn(it.str("position"))
      }
      .groupBy { it.int("id") ?: 0 }
      .map { (id, same) ->
        DoctorUser(
          id = id,
          fullname = same.first().str("fullname"),
          position = same.firstNotNullOfOrNull { it.str("position").ifBlank { null } },
          branchIds = same.mapNotNull { it.int("branch_id") }.distinct(),
        )
      }
      .sortedBy { it.fullname.lowercase() }
  }

  /** Имена всех сотрудников, включая администраторов: они тоже ведут осмотры. */
  private suspend fun getStaffNames(): Map<Int, String> =
    cachedRows("staff_names", false) {
        fetchAll("/users").map {
          JSONObject().put("id", it.int("id") ?: 0).put("fullname", it.str("fullname"))
        }
      }
      .filter { it.str("fullname").isNotBlank() }
      .associate { (it.int("id") ?: 0) to it.str("fullname") }

  private suspend fun getServiceNames(): Map<Int, String> =
    cachedRows("service_names", false) {
        fetchAll("/services").map {
          JSONObject().put("id", it.int("id") ?: 0).put("name", cleanHtmlText(it.str("name")))
        }
      }
      .filter { it.str("name").isNotBlank() }
      .associate { (it.int("id") ?: 0) to it.str("name") }

  /** Справочник не должен ронять основной экран: без него показываем номера вместо имён. */
  private suspend fun <T> optional(fallback: T, block: suspend () -> T): T =
    try {
      block()
    } catch (e: CancellationException) {
      throw e
    } catch (_: Exception) {
      fallback
    }

  /** Все карты с этим номером: в MyDoc один телефон бывает у нескольких пациентов. */
  suspend fun findPatientsByPhone(phoneInput: String): List<Patient> {
    val tail10 = AlmatyDateUtils.normalizeDigits(phoneInput).takeLast(10)
    if (tail10.length != 10) return emptyList()
    return fetchAll("/patients", "phone" to tail10).map(::mapPatient).filter {
      AlmatyDateUtils.normalizeDigits(it.phone).takeLast(10) == tail10
    }
  }

  suspend fun findPatientByIin(iinInput: String): Patient? {
    val iin = AlmatyDateUtils.normalizeDigits(iinInput)
    if (iin.length != 12) return null
    return fetchAll("/patients", "iin" to iin).map(::mapPatient).firstOrNull {
      AlmatyDateUtils.normalizeDigits(it.iin) == iin
    }
  }

  suspend fun getPatientById(patientId: Int): Patient? {
    val patient =
      extractRows(queuedRequest("/patients?id=$patientId")).map(::mapPatient).firstOrNull { it.id == patientId }
    if (patient == null) {
      missingPatients.add(patientId)
    } else {
      knownPatients[patientId] = patient
    }
    return patient
  }

  /** Картотека филиала: его пациенты и те, кто был в нём на приёме. */
  suspend fun getBranchPatients(branchId: Int): List<Patient> {
    val patients = fetchAll("/patients").map(::mapPatient)
    patients.forEach { knownPatients[it.id] = it }
    val visited =
      fetchAll("/journal", "branch_id" to branchId, "rec_status" to 1).mapNotNull { it.int("patient_id") }.toSet()
    return patients.filter { it.branchId == branchId || it.id in visited }.sortedBy { it.fio.lowercase() }
  }

  suspend fun getJournal(
    branchId: Int? = null,
    patientId: Int? = null,
    masterId: Int? = null,
    day: String? = null,
    silent: Boolean = false,
  ): List<AppointmentJournalItem> {
    val rows =
      fetchAll(
        "/journal",
        "branch_id" to branchId,
        "patient_id" to patientId,
        "master_id" to masterId,
        "day" to day,
        silent = silent,
      )
    if (rows.isEmpty()) return emptyList()
    val serviceNames = optional(emptyMap()) { getServiceNames() }
    val staffNames = if (masterId == null) optional(emptyMap()) { getStaffNames() } else emptyMap()
    if (masterId != null) {
      rows
        .filter { it.int("rec_status") != 0 }
        .mapNotNull { it.int("patient_id")?.takeIf { id -> id > 0 && !knownPatients.containsKey(id) && id !in missingPatients } }
        .distinct()
        .take(MAX_PATIENT_LOOKUPS)
        .forEach { id -> optional(null) { getPatientById(id) } }
    }

    return rows.map { o ->
      val details =
        (o.optJSONArray("details") ?: JSONArray()).objects().filter { (it.int("detail_status") ?: 1) == 1 }
      val serviceIds = details.mapNotNull { it.int("service_id") }.filter { it > 0 }
      val master = o.int("master_id")?.takeIf { it > 0 }
      val patient = o.int("patient_id")?.takeIf { it > 0 }
      AppointmentJournalItem(
        id = o.int("id") ?: 0,
        branchId = o.int("branch_id") ?: branchId ?: 0,
        patientId = patient,
        patientName = patient?.let { knownPatients[it]?.fio },
        masterId = master,
        doctorName = master?.let { staffNames[it] },
        serviceIds = serviceIds,
        serviceName =
          serviceIds.map { serviceNames[it] ?: "Услуга #$it" }.distinct().joinToString(", ").ifBlank { null },
        day = AlmatyDateUtils.formatUnixDayToAlmaty(o.long("day") ?: 0L),
        timeFrom = AlmatyDateUtils.formatSecondsOfDay(o.int("timefrom") ?: 0),
        timeTo = o.int("timeto")?.takeIf { it > 0 }?.let { AlmatyDateUtils.formatSecondsOfDay(it) },
        status = o.int("status") ?: 1,
        isCancelled = (o.int("rec_status") ?: 1) == 0,
        price = if (details.isEmpty()) null else details.sumOf { it.double("cost") ?: 0.0 },
      )
    }
  }

  private fun parseDurationMinutes(o: JSONObject): Int? {
    val keys =
      listOf(
        "duration",
        "seance_length",
        "time_duration",
        "service_time",
        "duration_minutes",
        "minutes",
        "time",
        "length",
      )
    for (key in keys) {
      val raw = o.str(key)
      val minutes =
        raw.toDoubleOrNull()?.toInt()?.let { if (it >= 300) it / 60 else it }
          ?: AlmatyDateUtils.parseTimeToSecondsOfDay(raw)?.let { it / 60 }
          ?: continue
      if (minutes > 0) return minutes
    }
    return null
  }

  /** Услуги, на которые сейчас есть свободные окна. Не кэшируется. */
  suspend fun getBookingServices(branchId: Int): List<BookingService> {
    val node = unwrapDataNode(queuedRequest("/bookingservices?branch_id=$branchId")) as? JSONObject
    val categories =
      node?.optJSONArray("categories")?.objects().orEmpty().associate { (it.int("id") ?: 0) to it.str("name") }
    return node?.optJSONArray("services")?.objects().orEmpty().map { o ->
      val id = o.int("id") ?: 0
      BookingService(
        id = id,
        name = cleanHtmlText(o.str("name")).ifBlank { "Услуга #$id" },
        categoryName = categories[o.int("cat_id") ?: 0].orEmpty().ifBlank { "Медицинские услуги" },
        price = o.double("cost"),
        duration = parseDurationMinutes(o),
      )
    }
  }

  private suspend fun getCountries(): List<JSONObject> =
    cachedRows("countries", false) { extractRows(queuedRequest("/countries")) }

  private suspend fun getPatientSources(): List<JSONObject> =
    cachedRows("patientsources", false) { extractRows(queuedRequest("/patientsources")) }

  /** Справочники для оформления записи загружаются заранее, чтобы подтверждение прошло сразу. */
  suspend fun warmUpBooking() {
    getCountries()
    getPatientSources()
  }

  suspend fun getBookingStaff(branchId: Int, serviceId: Int): List<BookingStaffMember> =
    extractRows(queuedRequest("/bookingstaff?branch_id=$branchId&service_ids=$serviceId")).map { o ->
      val id = o.int("id") ?: o.int("staff_id") ?: o.int("master_id") ?: 0
      BookingStaffMember(
        id = id,
        fullname = o.firstStr("fullname", "name", "fio").ifBlank { "Врач #$id" },
        specialty = o.firstStr("position", "specialty").ifBlank { "Специалист клиники" },
        price = o.double("cost"),
        duration = parseDurationMinutes(o),
      )
    }

  private fun secondsOf(value: String): Int? =
    value.toDoubleOrNull()?.toInt() ?: AlmatyDateUtils.parseTimeToSecondsOfDay(value)

  suspend fun getBookingAvailability(
    branchId: Int,
    serviceIds: List<Int>,
    staffId: Int,
    day: String,
    durationMinutes: Int? = null,
  ): BookingAvailabilityResult {
    val cleanDay = day.trim().take(10)
    val node =
      unwrapDataNode(
        queuedRequest(
          "/bookingavailability?branch_id=$branchId&service_ids=${serviceIds.joinToString(",")}" +
            "&staff_id=$staffId&datetime=${encode(cleanDay)}"
        )
      )
    val now = AlmatyDateUtils.formatAlmatyDateTime()
    val times = linkedSetOf<String>()
    fun addTime(raw: String) {
      val hhmm = AlmatyDateUtils.shortTime(raw)
      // Прошедшее сегодня время записи не предлагаем.
      if (cleanDay == now.take(10) && hhmm <= now.substring(11, 16)) return
      if (HHMM.matches(hhmm)) times.add(hhmm)
    }

    val obj = node as? JSONObject
    val slots = node as? JSONArray ?: obj?.optJSONArray("slots") ?: JSONArray()
    val stepSeconds = maxOf(300, (durationMinutes ?: 0) * 60, obj?.int("min_duration") ?: 0)
    for (i in 0 until slots.length()) {
      val slot = slots.optJSONObject(i)
      if (slot == null) {
        addTime(slots.optString(i))
        continue
      }
      val from = secondsOf(slot.str("from"))
      val to = secondsOf(slot.str("to"))
      if (from != null && to != null && from < to) {
        var cursor: Int = from
        while (cursor + stepSeconds <= to && times.size < 48) {
          addTime(AlmatyDateUtils.formatSecondsOfDay(cursor))
          cursor += stepSeconds
        }
      } else if (from != null) {
        addTime(AlmatyDateUtils.formatSecondsOfDay(from))
      } else {
        addTime(slot.firstStr("from_time", "time_from", "start_time", "time"))
      }
    }
    val dates = obj?.optJSONArray("available_dates") ?: JSONArray()
    return BookingAvailabilityResult(
      slots = times.map { BookingSlot(timeFrom = it) },
      availableDates = List(dates.length()) { dates.optString(it) }.filter { it.isNotBlank() },
    )
  }

  private fun requireTime(timeFrom: String): String {
    val time = AlmatyDateUtils.shortTime(timeFrom)
    require(HHMM.matches(time)) { "Неверное время записи." }
    return time
  }

  suspend fun createAppointment(
    branchId: Int,
    masterId: Int,
    serviceId: Int,
    day: String,
    timeFrom: String,
    patientId: Int,
  ) {
    val time = requireTime(timeFrom)
    val countries = getCountries()
    val sources = getPatientSources()
    val country =
      countries.firstOrNull { it.firstStr("name", "title") == "Казахстан" } ?: countries.firstOrNull()
    val source =
      sources.firstOrNull { it.firstStr("name", "title").contains("интернет", ignoreCase = true) }
        ?: sources.firstOrNull()
    val countryId = country?.int("id")
    val sourceId = source?.int("id")
    check(countryId != null && sourceId != null) {
      "Не удалось загрузить справочники MyDoc. Повторите попытку."
    }
    queuedRequest(
      "/appointments",
      method = "POST",
      bodyJson =
        JSONObject()
          .put("branch_id", branchId)
          .put("master_id", masterId)
          .put("service_ids", serviceId.toString())
          .put("day", day.trim().take(10))
          .put("time_from", time)
          .put("country_id", countryId)
          .put("source", sourceId)
          .put("cl_id", patientId),
    )
  }

  suspend fun rescheduleAppointment(
    appointmentId: Int,
    masterId: Int,
    serviceIds: List<Int>,
    day: String,
    timeFrom: String,
  ) {
    queuedRequest(
      "/appointments/$appointmentId",
      method = "PATCH",
      bodyJson =
        JSONObject()
          .put("master_id", masterId)
          .put("service_ids", serviceIds.joinToString(","))
          .put("day", day.trim().take(10))
          .put("time_from", requireTime(timeFrom)),
    )
  }

  suspend fun cancelAppointment(appointmentId: Int, branchId: Int, comment: String = "Отменено в приложении") {
    queuedRequest(
      "/appointments/$appointmentId?branch_id=$branchId&comment=${encode(comment)}",
      method = "DELETE",
    )
  }

  suspend fun getPatientSeeing(patientId: Int, branchId: Int? = null): List<PatientSeeingRecord> {
    // В документации путь /patient-seeing, но сервер отвечает только на /patientseeing.
    val rows =
      fetchAll("/patientseeing", "patient_id" to patientId, "branch_id" to branchId)
        .filter { (it.int("status") ?: 1) != 0 }
        .sortedByDescending { it.long("create_date") ?: 0L }
    if (rows.isEmpty()) return emptyList()
    val staffNames = optional(emptyMap()) { getStaffNames() }
    return rows.mapIndexed { index, o ->
      val groups =
        (o.optJSONArray("details") ?: JSONArray()).objects().map { group ->
          val items =
            when (val data = group.opt("data")) {
              is JSONArray ->
                data.objects().map {
                  PatientSeeingDetailItem(it.firstStr("label", "name").ifBlank { null }, it.str("value"))
                }
              is String -> parsePhpProtocol(data)
              else -> emptyList()
            }
          PatientSeeingGroup(group.firstStr("group_name", "title").ifBlank { "Осмотр" }, items)
        }
      val created = o.long("create_date") ?: 0L
      PatientSeeingRecord(
        id = o.str("id").ifBlank { "srv_${index + 1}" },
        patientId = o.int("patient_id") ?: patientId,
        branchId = o.int("branch_id") ?: branchId,
        doctorName =
          o.firstStr("doctor_name", "master_name").ifBlank { null } ?: o.int("user_id")?.let { staffNames[it] },
        serviceName = o.str("service_name").ifBlank { groups.firstOrNull()?.groupName ?: "Осмотр врача" },
        createdAt =
          if (created > 0L) AlmatyDateUtils.formatUnixDateTime(created) else o.str("last_update_time"),
        details = groups.filter { it.data.isNotEmpty() },
      )
    }
  }

  suspend fun getJournalPayments(clientId: Int, branchId: Int): List<JournalPayment> =
    fetchAll("/journalpayments", "client_id" to clientId, "branch_id" to branchId, "status" to 1)
      .sortedByDescending { it.long("date_added") ?: 0L }
      .map { o ->
        val type = o.str("operation_type")
        JournalPayment(
          id = o.int("id") ?: 0,
          amount = o.double("money") ?: 0.0,
          isIncome = type == "income",
          paymentType =
            when (type) {
              "income" -> "Оплата"
              "refund" -> "Возврат"
              else -> "Расход"
            },
          createdAt = AlmatyDateUtils.formatUnixDayToAlmaty(o.long("date") ?: o.long("date_added") ?: 0L),
          comment = o.str("comment").ifBlank { null },
        )
      }

  suspend fun getPaymentChecks(patientId: Int, branchId: Int): List<PaymentCheck> =
    fetchAll("/paymentchecks", "patient_id" to patientId, "branch_id" to branchId, "status" to 1).map { o ->
      PaymentCheck(
        id = o.int("id") ?: 0,
        amount = o.double("money") ?: 0.0,
        url = o.str("url").ifBlank { null },
        fiscalNumber = o.str("number").ifBlank { null },
        createdAt = AlmatyDateUtils.formatUnixDayToAlmaty(o.long("time") ?: 0L),
      )
    }
}
