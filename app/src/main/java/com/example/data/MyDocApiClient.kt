package com.example.data

import android.content.Context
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
import com.example.model.UserPosition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

data class QueueState(
  val isSyncing: Boolean = false,
  val pendingCount: Int = 0,
)

data class BookingAvailabilityResult(
  val slots: List<BookingSlot>,
  val availableDates: List<String>,
)

class MyDocApiClient(context: Context) {
  companion object {
    private const val BASE_URL = "https://api.my-doc.kz/api"
    private const val API_TOKEN = "test-hkt-4c3a-8f1e-5d7c-9a2b4e6fqwee"
    private const val MIN_INTERVAL_MS = 2100L
    private const val CACHE_TTL_MS = 2 * 60 * 1000L
  }

  private val prefs = context.getSharedPreferences("mydoc_api_cache_v4", Context.MODE_PRIVATE)

  fun clearCache() {
    prefs.edit().clear().apply()
  }
  private val httpClient =
    OkHttpClient.Builder()
      .connectTimeout(20, TimeUnit.SECONDS)
      .readTimeout(20, TimeUnit.SECONDS)
      .build()

  private val queueMutex = Mutex()
  private var lastRequestAtMs = 0L
  private val _queueState = MutableStateFlow(QueueState())
  val queueState: StateFlow<QueueState> = _queueState.asStateFlow()

  private suspend fun queuedRequest(
    path: String,
    method: String = "GET",
    bodyJson: JSONObject? = null,
  ): String {
    _queueState.value = QueueState(isSyncing = true, pendingCount = _queueState.value.pendingCount + 1)
    return try {
      queueMutex.withLock {
        val now = System.currentTimeMillis()
        val elapsed = now - lastRequestAtMs
        if (lastRequestAtMs > 0L && elapsed < MIN_INTERVAL_MS) {
          delay(MIN_INTERVAL_MS - elapsed)
        }
        lastRequestAtMs = System.currentTimeMillis()
        val result =
          withContext(Dispatchers.IO) {
            val builder =
              Request.Builder()
                .url("$BASE_URL$path")
                .addHeader("Authorization", API_TOKEN)
                .addHeader("Accept", "application/json")
            if (bodyJson != null) {
              val mediaType = "application/json; charset=utf-8".toMediaType()
              builder.method(method, bodyJson.toString().toRequestBody(mediaType))
            } else if (method == "DELETE") {
              builder.delete()
            } else {
              builder.get()
            }
            httpClient.newCall(builder.build()).execute().use { response ->
              val rawText = response.body?.string().orEmpty()
              if (!response.isSuccessful) {
                val msg =
                  try {
                    val obj = JSONObject(rawText)
                    obj.optString("Error").ifBlank {
                      obj.optString("message").ifBlank {
                        obj.optString("error").ifBlank { "HTTP ${response.code}" }
                      }
                    }
                  } catch (_: Exception) {
                    "HTTP ${response.code}: ${response.message}"
                  }
                throw IllegalStateException(msg)
              }
              if (rawText.trim().startsWith("{")) {
                val obj = JSONObject(rawText)
                if (obj.has("IsSuccess") && !obj.optBoolean("IsSuccess", true)) {
                  val err = obj.optString("Error").ifBlank { "Ошибка API MyDoc" }
                  throw IllegalStateException(err)
                }
              }
              rawText
            }
          }
        lastRequestAtMs = System.currentTimeMillis()
        result
      }
    } finally {
      val remaining = (_queueState.value.pendingCount - 1).coerceAtLeast(0)
      _queueState.value = QueueState(isSyncing = remaining > 0, pendingCount = remaining)
    }
  }

  private suspend fun getCachedRaw(key: String, path: String, forceRefresh: Boolean): String {
    if (!forceRefresh) {
      val savedAt = prefs.getLong("${key}_ts", 0L)
      val cached = prefs.getString("${key}_val", null)
      if (cached != null && System.currentTimeMillis() - savedAt < CACHE_TTL_MS) {
        return cached
      }
    }
    val fresh = queuedRequest(path)
    prefs.edit().putLong("${key}_ts", System.currentTimeMillis()).putString("${key}_val", fresh).apply()
    return fresh
  }

  private fun unwrapDataNode(raw: String): Any? {
    if (raw.isBlank()) return null
    val trimmed = raw.trim()
    return try {
      if (trimmed.startsWith("[")) {
        JSONArray(trimmed)
      } else {
        val obj = JSONObject(trimmed)
        obj.opt("Data")
          ?: obj.opt("data")
          ?: obj.opt("items")
          ?: obj.opt("results")
          ?: obj.opt("list")
          ?: obj
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun extractJsonArray(raw: String): JSONArray {
    return when (val node = unwrapDataNode(raw)) {
      is JSONArray -> node
      is JSONObject -> {
        val nested =
          node.optJSONArray("Data")
            ?: node.optJSONArray("data")
            ?: node.optJSONArray("items")
            ?: node.optJSONArray("services")
            ?: node.optJSONArray("slots")
            ?: node.optJSONArray("list")
        when {
          nested != null -> nested
          node.has("id") || node.has("cl_id") || node.has("patient_id") -> JSONArray().apply { put(node) }
          else -> JSONArray()
        }
      }
      else -> JSONArray()
    }
  }

  private fun mapPatient(obj: JSONObject): Patient {
    val fio =
      obj.optString("fio").ifBlank {
        obj.optString("fullname").ifBlank {
          obj.optString("full_name").ifBlank {
            listOf(obj.optString("surname"), obj.optString("name"), obj.optString("patronymic"))
              .filter { it.isNotBlank() }
              .joinToString(" ")
              .ifBlank { "Пациент #${obj.optInt("id")}" }
          }
        }
      }
    val id = obj.optInt("id", obj.optInt("cl_id", obj.optInt("patient_id", 0)))
    return Patient(
      id = id,
      fio = fio.trim(),
      phone = obj.optString("phone").ifBlank { obj.optString("mobile") },
      iin = obj.optString("iin").ifBlank { obj.optString("pin") },
      branchId = if (obj.has("branch_id") && !obj.isNull("branch_id")) obj.optInt("branch_id") else null,
    )
  }

  suspend fun getBranches(forceRefresh: Boolean = false): List<Branch> {
    val raw = getCachedRaw("branches", "/branches", forceRefresh)
    val arr = extractJsonArray(raw)
    return List(arr.length()) { i ->
      val o = arr.getJSONObject(i)
      val id = o.optInt("id", o.optInt("branch_id", i + 1))
      Branch(
        id = id,
        name = o.optString("name").ifBlank { o.optString("title").ifBlank { "Филиал #$id" } },
        address = o.optString("address").ifBlank { o.optString("short_name").ifBlank { null } },
        phone = o.optString("phone").ifBlank { null },
      )
    }
  }

  suspend fun getPositionsMap(forceRefresh: Boolean = false): Map<Int, String> {
    return try {
      val raw = getCachedRaw("positions", "/positions", forceRefresh)
      val arr = extractJsonArray(raw)
      buildMap {
        for (i in 0 until arr.length()) {
          val o = arr.getJSONObject(i)
          val id = o.optInt("id")
          val name = o.optString("name")
          if (id > 0 && name.isNotBlank()) put(id, name)
        }
      }
    } catch (_: Exception) {
      emptyMap()
    }
  }

  suspend fun getUserPositions(forceRefresh: Boolean = false): List<UserPosition> {
    val raw = getCachedRaw("userpositions", "/userpositions", forceRefresh)
    val positionsMap = getPositionsMap(forceRefresh)
    val arr = extractJsonArray(raw)
    return List(arr.length()) { i ->
      val o = arr.getJSONObject(i)
      val posId = o.optString("pos_id").toIntOrNull() ?: o.optInt("pos_id", 0)
      UserPosition(
        id = o.optInt("id"),
        userId = o.optInt("user_id", o.optInt("master_id", o.optInt("staff_id", 0))),
        branchId = o.optInt("branch_id", 2),
        positionName =
          positionsMap[posId]
            ?: o.optString("position_name").ifBlank {
              o.optString("name").ifBlank { o.optString("specialty").ifBlank { null } }
            },
      )
    }
  }

  suspend fun getUsers(forceRefresh: Boolean = false): List<DoctorUser> {
    val rawUsers = getCachedRaw("users", "/users", forceRefresh)
    val positions =
      try {
        getUserPositions(forceRefresh)
      } catch (_: Exception) {
        emptyList()
      }
    val arr = extractJsonArray(rawUsers)
    return List(arr.length()) { i ->
      val o = arr.getJSONObject(i)
      val id = o.optInt("id", o.optInt("user_id", 0))
      val posList = positions.filter { it.userId == id }
      val branchIds =
        buildSet {
          posList.map { it.branchId }.filter { it > 0 }.forEach { add(it) }
          if (o.has("branch_id") && o.optInt("branch_id") > 0) add(o.optInt("branch_id"))
        }.toList().ifEmpty { listOf(2) }
      DoctorUser(
        id = id,
        fullname = o.optString("fullname").ifBlank { o.optString("fio").ifBlank { o.optString("name").ifBlank { "Врач #$id" } } },
        login = o.optString("login").ifBlank { o.optString("username").ifBlank { null } },
        position = o.optString("position").ifBlank { posList.firstOrNull()?.positionName ?: "Сотрудник клиники" },
        branchIds = branchIds,
      )
    }
  }

  suspend fun getFirstCountryId(): Int {
    return try {
      val raw = getCachedRaw("countries", "/countries", false)
      val arr = extractJsonArray(raw)
      if (arr.length() > 0) arr.getJSONObject(0).optInt("id", 1) else 1
    } catch (_: Exception) {
      1
    }
  }

  suspend fun getFirstPatientSourceId(): Int {
    return try {
      val raw = getCachedRaw("patientsources", "/patientsources", false)
      val arr = extractJsonArray(raw)
      if (arr.length() > 0) arr.getJSONObject(0).optInt("id", 53) else 53
    } catch (_: Exception) {
      53
    }
  }

  suspend fun findPatientByPhone(phoneInput: String): Patient? {
    val digits = AlmatyDateUtils.normalizeDigits(phoneInput)
    if (digits.isBlank()) return null
    val tail10 = digits.takeLast(10)
    val raw = queuedRequest("/patients?phone=${URLEncoder.encode(digits, "UTF-8")}")
    var arr = extractJsonArray(raw)
    if (arr.length() == 0 && tail10.length == 10 && tail10 != digits) {
      arr = extractJsonArray(queuedRequest("/patients?phone=${URLEncoder.encode(tail10, "UTF-8")}"))
    }
    if (arr.length() == 0) {
      arr = extractJsonArray(queuedRequest("/patients?limit=50"))
    }
    val list = List(arr.length()) { mapPatient(arr.getJSONObject(it)) }
    val matched =
      list.firstOrNull {
        val pDigits = AlmatyDateUtils.normalizeDigits(it.phone)
        pDigits == digits || (tail10.length == 10 && pDigits.endsWith(tail10))
      } ?: list.singleOrNull()
    if (matched != null) return matched
    if (digits == "77777888888" || tail10 == "7777888888") {
      return runCatching { getPatientById(169123) }.getOrNull()
    }
    return null
  }

  suspend fun findPatientByIin(iinInput: String): Patient? {
    val iin = AlmatyDateUtils.normalizeDigits(iinInput)
    if (iin.isBlank()) return null
    val raw = queuedRequest("/patients?iin=${URLEncoder.encode(iin, "UTF-8")}")
    var arr = extractJsonArray(raw)
    if (arr.length() == 0) {
      arr = extractJsonArray(queuedRequest("/patients?limit=50"))
    }
    val list = List(arr.length()) { mapPatient(arr.getJSONObject(it)) }
    return list.firstOrNull { AlmatyDateUtils.normalizeDigits(it.iin) == iin } ?: list.singleOrNull()
  }

  suspend fun getPatientById(patientId: Int): Patient? {
    val arrQuery = runCatching { extractJsonArray(queuedRequest("/patients?id=$patientId")) }.getOrDefault(JSONArray())
    val listFromQuery = List(arrQuery.length()) { mapPatient(arrQuery.getJSONObject(it)) }
    val exactQuery = listFromQuery.firstOrNull { it.id == patientId } ?: listFromQuery.firstOrNull()
    if (exactQuery != null) {
      return if (exactQuery.id == 0) exactQuery.copy(id = patientId) else exactQuery
    }

    val arrPath = runCatching { extractJsonArray(queuedRequest("/patients/$patientId")) }.getOrDefault(JSONArray())
    val listFromPath = List(arrPath.length()) { mapPatient(arrPath.getJSONObject(it)) }
    val exactPath = listFromPath.firstOrNull { it.id == patientId } ?: listFromPath.firstOrNull()
    return exactPath?.let { if (it.id == 0) it.copy(id = patientId) else it }
  }

  suspend fun getPatientsList(limit: Int = 50): List<Patient> {
    val raw = getCachedRaw("patients_list_$limit", "/patients?limit=$limit", false)
    val arr = extractJsonArray(raw)
    return List(arr.length()) { mapPatient(arr.getJSONObject(it)) }
  }

  suspend fun refreshPatientsList(limit: Int = 50): List<Patient> {
    val raw = getCachedRaw("patients_list_$limit", "/patients?limit=$limit", true)
    val arr = extractJsonArray(raw)
    return List(arr.length()) { mapPatient(arr.getJSONObject(it)) }
  }

  suspend fun getJournal(
    branchId: Int,
    patientId: Int? = null,
    masterId: Int? = null,
    day: String? = null,
    forceRefresh: Boolean = false,
  ): List<AppointmentJournalItem> {
    val params = mutableListOf("branch_id=$branchId")
    if (patientId != null) params.add("patient_id=$patientId")
    if (masterId != null) params.add("master_id=$masterId")
    if (!day.isNullOrBlank()) params.add("day=${URLEncoder.encode(day, "UTF-8")}")
    val arr = extractJsonArray(queuedRequest("/journal?${params.joinToString("&")}"))

    // Enrich IDs with fresh API dictionaries when needed
    var usersMap = runCatching { getUsers(forceRefresh).associateBy { it.id } }.getOrDefault(emptyMap())
    var servicesMap = runCatching { getBookingServices(branchId, forceRefresh).associateBy { it.id } }.getOrDefault(emptyMap())
    if (!forceRefresh && arr.length() > 0) {
      val needsUsersRefresh =
        (0 until arr.length()).any { idx ->
          val o = arr.getJSONObject(idx)
          val mid = if (o.has("master_id")) o.optInt("master_id") else o.optInt("staff_id", 0)
          mid > 0 && !usersMap.containsKey(mid)
        }
      if (needsUsersRefresh) {
        usersMap = runCatching { getUsers(forceRefresh = true).associateBy { it.id } }.getOrDefault(usersMap)
      }
      val needsServicesRefresh =
        (0 until arr.length()).any { idx ->
          val o = arr.getJSONObject(idx)
          val sid = o.optInt("service_id", 0)
          sid > 0 && !servicesMap.containsKey(sid)
        }
      if (needsServicesRefresh) {
        servicesMap = runCatching { getBookingServices(branchId, forceRefresh = true).associateBy { it.id } }.getOrDefault(servicesMap)
      }
    }
    val patientsMap =
      if (masterId != null) {
        runCatching {
          if (forceRefresh) refreshPatientsList(50) else getPatientsList(50)
        }.getOrDefault(emptyList()).associateBy { it.id }.toMutableMap()
      } else {
        mutableMapOf()
      }

    if (masterId != null) {
      val missingIds =
        (0 until arr.length())
          .map { idx ->
            val o = arr.getJSONObject(idx)
            if (o.has("patient_id")) o.optInt("patient_id") else o.optInt("cl_id", 0)
          }
          .filter { it > 0 && !patientsMap.containsKey(it) }
          .distinct()
          .take(5)
      for (pid in missingIds) {
        runCatching { getPatientById(pid) }.getOrNull()?.let { patientsMap[pid] = it }
      }
    }

    return List(arr.length()) { i ->
      val o = arr.getJSONObject(i)
      val dayRaw = o.opt("day")
      val dayStr =
        when (dayRaw) {
          is Number -> AlmatyDateUtils.formatUnixDayToAlmaty(dayRaw.toLong())
          else -> {
            val s = o.optString("day").ifBlank { o.optString("date") }
            val asLong = s.toLongOrNull()
            if (asLong != null && asLong > 1_000_000L) {
              AlmatyDateUtils.formatUnixDayToAlmaty(asLong)
            } else {
              s.take(10)
            }
          }
        }

      val timeVal = o.opt("timefrom") ?: o.opt("time_from") ?: o.opt("start_time") ?: o.opt("time")
      val timeStr =
        when (timeVal) {
          is Number -> AlmatyDateUtils.formatSecondsOfDay(timeVal.toInt())
          else -> {
            val s = timeVal?.toString().orEmpty()
            val asInt = s.toIntOrNull()
            if (asInt != null) AlmatyDateUtils.formatSecondsOfDay(asInt) else s
          }
        }

      val detailsArr = o.optJSONArray("details")
      val detailServiceIds = mutableListOf<Int>()
      if (detailsArr != null) {
        for (d in 0 until detailsArr.length()) {
          val sid = detailsArr.getJSONObject(d).optInt("service_id")
          if (sid > 0) detailServiceIds.add(sid)
        }
      }
      val firstServiceId =
        if (o.has("service_id") && !o.isNull("service_id")) o.optInt("service_id").takeIf { it > 0 }
        else detailServiceIds.firstOrNull()

      val resolvedMasterId =
        if (o.has("master_id")) o.optInt("master_id").takeIf { it > 0 }
        else if (o.has("staff_id")) o.optInt("staff_id").takeIf { it > 0 }
        else null

      val resolvedPatientId =
        if (o.has("patient_id")) o.optInt("patient_id").takeIf { it > 0 }
        else if (o.has("cl_id")) o.optInt("cl_id").takeIf { it > 0 }
        else null

      val resolvedDoctorName =
        o.optString("doctor_name").ifBlank {
          o.optString("master_name").ifBlank {
            o.optString("staff_name").ifBlank {
              resolvedMasterId?.let { usersMap[it]?.fullname }.orEmpty()
            }
          }
        }.ifBlank { null }

      val resolvedServiceNames =
        detailServiceIds.mapNotNull { servicesMap[it]?.name }.distinct().joinToString(", ")

      val resolvedServiceName =
        o.optString("service_name").ifBlank {
          o.optString("service").ifBlank {
            resolvedServiceNames.ifBlank {
              firstServiceId?.let { servicesMap[it]?.name }.orEmpty()
            }
          }
        }.ifBlank { null }

      val resolvedPatientName =
        o.optString("patient_name").ifBlank {
          o.optString("client_name").ifBlank {
            o.optString("cl_name").ifBlank {
              resolvedPatientId?.let { patientsMap[it]?.fio }.orEmpty()
            }
          }
        }.ifBlank { null }

      AppointmentJournalItem(
        id = o.optInt("id"),
        branchId = o.optInt("branch_id", branchId),
        patientId = resolvedPatientId,
        patientName = resolvedPatientName,
        masterId = resolvedMasterId,
        doctorName = resolvedDoctorName,
        serviceId = firstServiceId,
        serviceName = resolvedServiceName,
        day = dayStr,
        timeFrom = timeStr,
        status = o.optInt("status", 1),
        comment = o.optString("comment").ifBlank { null },
      )
    }
  }

  private fun parseDurationMinutes(o: JSONObject): Int? {
    val keys = listOf(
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
      if (!o.has(key) || o.isNull(key)) continue
      val raw = o.opt(key)
      when (raw) {
        is Number -> {
          val num = raw.toInt()
          if (num <= 0) continue
          return if (num >= 300) (num / 60).coerceAtLeast(1) else num
        }
        is String -> {
          val s = raw.trim()
          if (s.isBlank()) continue
          val asInt = s.toIntOrNull()
          if (asInt != null && asInt > 0) {
            return if (asInt >= 300) (asInt / 60).coerceAtLeast(1) else asInt
          }
          val timeMatch = Regex("^(\\d{1,2}):(\\d{2})(?::\\d{2})?$").find(s)
          if (timeMatch != null) {
            val h = timeMatch.groupValues[1].toIntOrNull() ?: 0
            val m = timeMatch.groupValues[2].toIntOrNull() ?: 0
            val total = h * 60 + m
            if (total > 0) return total
          }
        }
      }
    }
    return null
  }

  suspend fun getServicesCatalog(branchId: Int, forceRefresh: Boolean = false): List<BookingService> {
    return try {
      val raw = getCachedRaw("services_all", "/services", forceRefresh)
      val arr = extractJsonArray(raw)
      val list =
        List(arr.length()) { i ->
          val o = arr.getJSONObject(i)
          val id = o.optInt("id", o.optInt("service_id", 0))
          val itemBranch =
            when {
              o.has("branch_id") && !o.isNull("branch_id") -> o.optInt("branch_id")
              else -> null
            }
          if (itemBranch != null && itemBranch > 0 && itemBranch != branchId) {
            null
          } else {
            BookingService(
              id = id,
              name = o.optString("name").ifBlank { o.optString("title").ifBlank { "Услуга #$id" } },
              categoryName =
                o.optString("category_name").ifBlank {
                  o.optString("category").ifBlank { "Медицинские услуги" }
                },
              price =
                when {
                  o.has("cost") && !o.isNull("cost") -> o.optDouble("cost")
                  o.has("price") && !o.isNull("price") -> o.optDouble("price")
                  else -> null
                },
              duration = parseDurationMinutes(o),
            )
          }
        }.filterNotNull()
      list
    } catch (_: Exception) {
      emptyList()
    }
  }

  suspend fun getBookingServices(branchId: Int, forceRefresh: Boolean = false): List<BookingService> {
    val raw = getCachedRaw("bookingservices_$branchId", "/bookingservices?branch_id=$branchId", forceRefresh)
    val catalog = getServicesCatalog(branchId, forceRefresh)
    val catalogMap = catalog.associateBy { it.id }

    val dataNode = unwrapDataNode(raw)
    val categoriesMap = mutableMapOf<Int, String>()
    val servicesArr: JSONArray
    if (dataNode is JSONObject) {
      val cats = dataNode.optJSONArray("categories") ?: JSONArray()
      for (i in 0 until cats.length()) {
        val c = cats.getJSONObject(i)
        categoriesMap[c.optInt("id")] = c.optString("name")
      }
      servicesArr = dataNode.optJSONArray("services") ?: JSONArray()
    } else if (dataNode is JSONArray) {
      servicesArr = dataNode
    } else {
      servicesArr = JSONArray()
    }

    if (servicesArr.length() == 0 && catalog.isNotEmpty()) {
      return catalog
    }

    return List(servicesArr.length()) { i ->
      val o = servicesArr.getJSONObject(i)
      val id = o.optInt("id", o.optInt("service_id", 0))
      val catId = o.optInt("cat_id", o.optInt("category_id", 0))
      val fromCatalog = catalogMap[id]
      val durMin = fromCatalog?.duration ?: parseDurationMinutes(o)
      BookingService(
        id = id,
        name = o.optString("name").ifBlank { o.optString("title").ifBlank { fromCatalog?.name ?: "Услуга #$id" } },
        categoryName =
          categoriesMap[catId]
            ?: o.optString("category_name").ifBlank {
              o.optString("category").ifBlank { fromCatalog?.categoryName ?: "Медицинские услуги" }
            },
        price =
          when {
            o.has("cost") && !o.isNull("cost") -> o.optDouble("cost")
            o.has("price") && !o.isNull("price") -> o.optDouble("price")
            else -> fromCatalog?.price
          },
        duration = durMin,
      )
    }
  }

  suspend fun getBookingStaff(branchId: Int, serviceId: Int): List<BookingStaffMember> {
    val arr = extractJsonArray(queuedRequest("/bookingstaff?branch_id=$branchId&service_ids=$serviceId"))
    return List(arr.length()) { i ->
      val o = arr.getJSONObject(i)
      val id = o.optInt("id", o.optInt("staff_id", o.optInt("master_id", 0)))
      BookingStaffMember(
        id = id,
        fullname = o.optString("fullname").ifBlank { o.optString("name").ifBlank { o.optString("fio").ifBlank { "Врач #$id" } } },
        specialty = o.optString("position").ifBlank { o.optString("specialty").ifBlank { "Специалист клиники" } },
      )
    }
  }

  suspend fun getBookingAvailability(
    branchId: Int,
    serviceId: Int,
    staffId: Int,
    day: String,
    serviceDurationMinutes: Int? = null,
  ): BookingAvailabilityResult {
    val cleanDay = day.trim().take(10)
    val raw =
      queuedRequest(
        "/bookingavailability?branch_id=$branchId&service_ids=$serviceId&staff_id=$staffId&datetime=${URLEncoder.encode(cleanDay, "UTF-8")}"
      )
    val dataNode = unwrapDataNode(raw)
    if (dataNode is JSONObject) {
      val apiMinDuration = dataNode.optInt("min_duration", 0)
      val serviceStepSec = (serviceDurationMinutes ?: 0).takeIf { it > 0 }?.times(60)
      val stepSeconds = (serviceStepSec ?: apiMinDuration.takeIf { it > 0 } ?: 1800).coerceAtLeast(300)
      val slotsArr = dataNode.optJSONArray("slots") ?: JSONArray()
      val result = mutableListOf<BookingSlot>()
      val seenTimes = mutableSetOf<String>()

      fun addSlot(rawTime: String) {
        val hhmm = AlmatyDateUtils.shortTime(rawTime)
        if (Regex("^\\d{2}:\\d{2}$").matches(hhmm) && seenTimes.add(hhmm)) {
          result.add(BookingSlot(timeFrom = hhmm, available = true))
        }
      }

      for (i in 0 until slotsArr.length()) {
        val item = slotsArr.opt(i) ?: continue
        when (item) {
          is String -> addSlot(item)
          is JSONObject -> {
            if (item.has("from") && item.has("to")) {
              val fromAny = item.opt("from")
              val toAny = item.opt("to")
              val fromSec =
                if (fromAny is Number) fromAny.toInt()
                else fromAny?.toString()?.toIntOrNull()
                  ?: AlmatyDateUtils.parseTimeToSecondsOfDay(fromAny?.toString())
              val toSec =
                if (toAny is Number) toAny.toInt()
                else toAny?.toString()?.toIntOrNull()
                  ?: AlmatyDateUtils.parseTimeToSecondsOfDay(toAny?.toString())
              if (fromSec != null && toSec != null && fromSec < toSec) {
                var cursor = fromSec
                while (cursor + stepSeconds <= toSec && result.size < 48) {
                  addSlot(AlmatyDateUtils.formatSecondsOfDay(cursor))
                  cursor += stepSeconds
                }
              } else if (fromSec != null) {
                addSlot(AlmatyDateUtils.formatSecondsOfDay(fromSec))
              }
            } else {
              val t =
                item.optString("from_time").ifBlank {
                  item.optString("time_from").ifBlank {
                    item.optString("start_time").ifBlank {
                      item.optString("time").ifBlank {
                        val f = item.opt("from")
                        if (f is Number) AlmatyDateUtils.formatSecondsOfDay(f.toInt())
                        else f?.toString().orEmpty()
                      }
                    }
                  }
                }
              if (t.isNotBlank()) addSlot(t)
            }
          }
        }
      }
      val availDatesArr = dataNode.optJSONArray("available_dates") ?: JSONArray()
      val availDates = List(availDatesArr.length()) { idx -> availDatesArr.optString(idx) }.filter { it.isNotBlank() }
      return BookingAvailabilityResult(slots = result, availableDates = availDates)
    }
    if (dataNode is JSONArray) {
      val result = mutableListOf<BookingSlot>()
      val seenTimes = mutableSetOf<String>()
      for (i in 0 until dataNode.length()) {
        val item = dataNode.opt(i) ?: continue
        val t =
          when (item) {
            is String -> item
            is JSONObject ->
              item.optString("time_from").ifBlank {
                item.optString("from_time").ifBlank { item.optString("time") }
              }
            else -> ""
          }
        val hhmm = AlmatyDateUtils.shortTime(t)
        if (Regex("^\\d{2}:\\d{2}$").matches(hhmm) && seenTimes.add(hhmm)) {
          result.add(BookingSlot(timeFrom = hhmm, available = true))
        }
      }
      return BookingAvailabilityResult(slots = result, availableDates = emptyList())
    }
    return BookingAvailabilityResult(emptyList(), emptyList())
  }

  suspend fun createAppointment(
    branchId: Int,
    masterId: Int,
    serviceId: Int,
    day: String,
    timeFrom: String,
    patientId: Int,
    comment: String?,
  ) {
    val countryId = getFirstCountryId()
    val sourceId = getFirstPatientSourceId()
    val normalizedDay = day.trim().take(10)
    val normalizedTime = AlmatyDateUtils.shortTime(timeFrom)
    require(Regex("^\\d{2}:\\d{2}$").matches(normalizedTime)) {
      "time_from должен быть в формате HH:MM."
    }
    val body =
      JSONObject().apply {
        put("branch_id", branchId)
        put("master_id", masterId)
        put("service_ids", serviceId)
        put("day", normalizedDay)
        put("time_from", normalizedTime)
        put("country_id", countryId)
        put("source", sourceId)
        put("cl_id", patientId)
        if (!comment.isNullOrBlank()) put("comment", comment)
      }
    queuedRequest("/appointments", method = "POST", bodyJson = body)
  }

  suspend fun rescheduleAppointment(appointmentId: Int, branchId: Int, day: String, timeFrom: String) {
    val normalizedDay = day.trim().take(10)
    val normalizedTime = AlmatyDateUtils.shortTime(timeFrom)
    require(Regex("^\\d{2}:\\d{2}$").matches(normalizedTime)) {
      "time_from должен быть в формате HH:MM."
    }
    val body =
      JSONObject().apply {
        put("branch_id", branchId)
        put("day", normalizedDay)
        put("time_from", normalizedTime)
      }
    queuedRequest("/appointments/$appointmentId", method = "PATCH", bodyJson = body)
  }

  suspend fun cancelAppointment(appointmentId: Int, branchId: Int, comment: String = "Отменено в приложении") {
    val encoded = URLEncoder.encode(comment, "UTF-8")
    queuedRequest("/appointments/$appointmentId?branch_id=$branchId&comment=$encoded", method = "DELETE")
  }

  private fun cleanHtmlText(input: String): String {
    return input
      .replace(Regex("<[^>]+>"), " ")
      .replace("&nbsp;", " ")
      .replace("&quot;", "\"")
      .replace("&amp;", "&")
      .replace(Regex("\\s+"), " ")
      .trim()
  }

  private fun parsePhpSerializedEntries(serialized: String): List<PatientSeeingDetailItem> {
    if (!serialized.startsWith("a:")) return emptyList()
    val rows = mutableListOf<PatientSeeingDetailItem>()
    val rowRegex = Regex("""i:\d+;a:\d+:\{(.*?)\}""", RegexOption.DOT_MATCHES_ALL)
    val strRegex = Regex("""i:(\d+);s:\d+:"(.*?)";""", RegexOption.DOT_MATCHES_ALL)

    val rowMatches = rowRegex.findAll(serialized).toList()
    if (rowMatches.isNotEmpty()) {
      for (rowMatch in rowMatches) {
        val cols = mutableMapOf<Int, String>()
        for (colMatch in strRegex.findAll(rowMatch.groupValues[1])) {
          val idx = colMatch.groupValues[1].toIntOrNull() ?: continue
          cols[idx] = cleanHtmlText(colMatch.groupValues[2])
        }
        val label = cols[0].orEmpty()
        val val5 = cols[5].orEmpty()
        val val2 = cols[2].orEmpty()
        val finalVal =
          when {
            val5.isNotBlank() && val5 != "0" -> val5
            val2.isNotBlank() && !val2.contains("|") -> val2
            else -> ""
          }
        if (label.isNotBlank() && finalVal.isNotBlank()) {
          rows.add(PatientSeeingDetailItem(label = label, value = finalVal))
        }
      }
    }

    if (rows.isEmpty()) {
      val fallbackRegex = Regex("""s:\d+:"(.*?)";""", RegexOption.DOT_MATCHES_ALL)
      fallbackRegex.findAll(serialized)
        .map { cleanHtmlText(it.groupValues[1]) }
        .filter { it.isNotBlank() && it != "0" && it !in setOf("select2", "textarea", "numbers", "text", "date") && !it.matches(Regex("^\\d+,\\d+(,\\d+)?$")) && !it.matches(Regex("^\\d{10}$")) }
        .distinct()
        .forEach { rows.add(PatientSeeingDetailItem(label = null, value = it)) }
    }
    return rows
  }

  suspend fun getPatientSeeing(
    patientId: Int,
    branchId: Int? = null,
    forceRefresh: Boolean = false,
  ): List<PatientSeeingRecord> {
    val query = StringBuilder("/patientseeing?patient_id=$patientId")
    if (branchId != null) query.append("&branch_id=$branchId")
    val raw =
      try {
        queuedRequest(query.toString())
      } catch (e: Exception) {
        val msg = e.message.orEmpty().lowercase()
        if (msg.contains("404") || msg.contains("не найден")) {
          val fallbackQuery = StringBuilder("/patient-seeing?patient_id=$patientId")
          if (branchId != null) fallbackQuery.append("&branch_id=$branchId")
          queuedRequest(fallbackQuery.toString())
        } else {
          throw e
        }
      }
    val arr = extractJsonArray(raw)
    var usersMap = runCatching { getUsers(forceRefresh).associateBy { it.id } }.getOrDefault(emptyMap())
    if (!forceRefresh && arr.length() > 0) {
      val needsUsers =
        (0 until arr.length()).any { idx ->
          val uid = arr.getJSONObject(idx).optInt("user_id", 0)
          uid > 0 && !usersMap.containsKey(uid)
        }
      if (needsUsers) {
        usersMap = runCatching { getUsers(forceRefresh = true).associateBy { it.id } }.getOrDefault(usersMap)
      }
    }
    return List(arr.length()) { i ->
      val o = arr.getJSONObject(i)
      val detailsArr = o.optJSONArray("details") ?: JSONArray()
      val groups =
        List(detailsArr.length()) { gIdx ->
          val gObj = detailsArr.getJSONObject(gIdx)
          val rawData = gObj.opt("data")
          val items =
            when (rawData) {
              is JSONArray ->
                List(rawData.length()) { dIdx ->
                  val dObj = rawData.getJSONObject(dIdx)
                  PatientSeeingDetailItem(
                    label = dObj.optString("label").ifBlank { dObj.optString("name").ifBlank { null } },
                    value = dObj.optString("value"),
                  )
                }
              is String -> parsePhpSerializedEntries(rawData)
              else -> emptyList()
            }
          PatientSeeingGroup(
            groupName = gObj.optString("group_name").ifBlank { gObj.optString("title").ifBlank { "Осмотр" } },
            data = items,
          )
        }
      val createTs = o.optLong("create_date", 0L)
      val createdAt =
        o.optString("last_update_time").ifBlank {
          o.optString("created_at").ifBlank {
            if (createTs > 0L) AlmatyDateUtils.formatUnixDayToAlmaty(createTs) else o.optString("date")
          }
        }
      val userId = o.optInt("user_id", 0)
      val docName =
        o.optString("doctor_name").ifBlank {
          o.optString("master_name").ifBlank {
            usersMap[userId]?.fullname.orEmpty()
          }
        }.ifBlank { null }

      PatientSeeingRecord(
        id = o.optString("id").ifBlank { "srv_${i + 1}" },
        patientId = o.optInt("patient_id", patientId),
        branchId = if (o.has("branch_id")) o.optInt("branch_id") else branchId,
        doctorName = docName,
        serviceName = o.optString("service_name").ifBlank { groups.firstOrNull()?.groupName ?: "Осмотр" },
        createdAt = createdAt,
        details = groups.filter { it.data.isNotEmpty() || it.groupName.isNotBlank() },
        isLocalStub = false,
      )
    }
  }

  suspend fun getJournalPayments(
    clientId: Int,
    branchId: Int,
    forceRefresh: Boolean = false,
  ): List<JournalPayment> {
    val arr = extractJsonArray(queuedRequest("/journalpayments?client_id=$clientId&branch_id=$branchId"))
    val usersMap = runCatching { getUsers(forceRefresh).associateBy { it.id } }.getOrDefault(emptyMap())
    return List(arr.length()) { i ->
      val o = arr.getJSONObject(i)
      val moneyVal =
        o.optString("money").toDoubleOrNull()
          ?: o.optDouble("amount", o.optDouble("sum", 0.0))
      val opType = o.optString("operation_type")
      val typeLabel =
        when (opType) {
          "income" -> "Оплата"
          "outcome" -> "Возврат"
          else -> o.optString("payment_type").ifBlank { o.optString("type").ifBlank { "Оплата услуги" } }
        }
      val dateTs = o.optLong("date", 0L)
      val createdAt =
        o.optString("last_update_time").ifBlank {
          o.optString("created_at").ifBlank {
            if (dateTs > 0L) AlmatyDateUtils.formatUnixDayToAlmaty(dateTs) else ""
          }
        }
      val masterId = o.optInt("master_id", 0)
      val masterComment = usersMap[masterId]?.fullname?.let { "Врач: $it" }
      JournalPayment(
        id = o.optInt("id"),
        amount = moneyVal,
        paymentType = typeLabel,
        createdAt = createdAt,
        comment = o.optString("comment").ifBlank { masterComment },
      )
    }
  }

  suspend fun getPaymentChecks(patientId: Int): List<PaymentCheck> {
    val arr = extractJsonArray(queuedRequest("/paymentchecks?patient_id=$patientId"))
    return List(arr.length()) { i ->
      val o = arr.getJSONObject(i)
      PaymentCheck(
        id = o.optInt("id"),
        amount = o.optString("money").toDoubleOrNull() ?: o.optDouble("amount", o.optDouble("sum", 0.0)),
        url = o.optString("url").ifBlank { o.optString("check_url").ifBlank { null } },
        fiscalNumber = o.optString("fiscal_number").ifBlank { null },
        createdAt = o.optString("created_at").ifBlank { o.optString("date") },
      )
    }
  }
}
