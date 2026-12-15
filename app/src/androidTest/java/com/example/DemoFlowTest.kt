package com.example

import android.graphics.Bitmap
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.example.data.AlmatyDateUtils
import com.example.data.MyDocApiClient
import com.example.ui.i18n.Localization
import java.io.File
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Вымышленная клиника: сценарий проверяется без единого запроса к настоящему MyDoc. */
private class FakeMyDoc : Interceptor {
  val tomorrow = AlmatyDateUtils.upcomingDays(2)[1].date
  val writes = mutableListOf<Pair<String, JSONObject>>()
  private val visits = mutableListOf<JSONObject>()

  init {
    visits += visit(1, "2026-01-10", 9 * 3600)
    visits += visit(2, tomorrow, 10 * 3600).put("rec_status", 0)
  }

  private fun unixDay(day: String): Long =
    SimpleDateFormat("yyyy-MM-dd", Locale.US)
      .apply { timeZone = TimeZone.getTimeZone("GMT+05:00") }
      .parse(day)!!
      .time / 1000

  private fun visit(id: Int, day: String, from: Int) =
    JSONObject()
      .put("id", id)
      .put("branch_id", 2)
      .put("patient_id", 501)
      .put("master_id", 77)
      .put("day", unixDay(day))
      .put("timefrom", from)
      .put("timeto", from + 1200)
      .put("status", 1)
      .put("rec_status", 1)
      .put("details", JSONArray().put(JSONObject().put("service_id", 9).put("detail_status", 1).put("cost", "7000")))

  /** Другой телефон записался в клинику, пока врач смотрит расписание. */
  @Synchronized
  fun addVisitFromAnotherPhone() {
    visits += visit(4, tomorrow, 15 * 3600)
  }

  @Synchronized
  fun removeVisitFromAnotherPhone() {
    visits.removeAll { it.getInt("id") == 4 }
  }

  private fun rows(vararg items: JSONObject) = JSONArray(items.toList())

  private val patient =
    JSONObject()
      .put("id", 501)
      .put("fio", "Тестов Тест")
      .put("phone", "77000000001")
      .put("iin", "000101000000")
      .put("dob", "2000-01-01")
      .put("branch_id", 2)

  private fun answer(path: String, method: String, body: JSONObject?, day: String?): Any {
    if (method != "GET") {
      writes += "$method $path" to (body ?: JSONObject())
      val id = path.substringAfterLast('/').toIntOrNull()
      when (method) {
        "POST" -> visits += visit(3, body!!.getString("day"), seconds(body.getString("time_from")))
        "PATCH" -> {
          val from = seconds(body!!.getString("time_from"))
          visits.first { it.getInt("id") == id }
            .put("day", unixDay(body.getString("day")))
            .put("timefrom", from)
            .put("timeto", from + 1200)
        }
        "DELETE" -> visits.first { it.getInt("id") == id }.put("rec_status", 0)
      }
      return JSONObject()
    }
    return when (path) {
      "/branches" ->
        rows(JSONObject().put("id", 2).put("name", "Клиника А"), JSONObject().put("id", 4).put("name", "Клиника Б"))
      "/compilereviews", "/users" ->
        rows(JSONObject().put("id", 77).put("fullname", "Примеров Врач").put("position", "Врач УЗД"))
      "/patients" -> rows(patient)
      "/journal" -> JSONArray(visits)
      "/services" -> rows(JSONObject().put("id", 9).put("name", "УЗИ почек"))
      "/bookingservices" ->
        JSONObject()
          .put("categories", rows(JSONObject().put("id", 1).put("name", "УЗИ")))
          .put("services", rows(JSONObject().put("id", 9).put("name", "УЗИ почек").put("cat_id", 1).put("cost", 7000)))
      "/bookingstaff" ->
        rows(
          JSONObject()
            .put("id", 77)
            .put("fullname", "Примеров Врач")
            .put("position", "Врач УЗД")
            .put("cost", 7000)
            .put("duration", 20)
        )
      "/bookingavailability" ->
        JSONObject()
          .put("min_duration", 1200)
          .put("available_dates", JSONArray().put(tomorrow))
          .put(
            "slots",
            if (day?.startsWith(tomorrow) == true) rows(JSONObject().put("from", 61200).put("to", 68400)) else JSONArray(),
          )
      "/countries" -> rows(JSONObject().put("id", 5).put("name", "Россия"), JSONObject().put("id", 1).put("name", "Казахстан"))
      "/patientsources" -> rows(JSONObject().put("id", 8).put("name", "Звонок"), JSONObject().put("id", 53).put("name", "Интернет"))
      "/patientseeing" ->
        rows(
          JSONObject()
            .put("id", 1)
            .put("patient_id", 501)
            .put("user_id", 77)
            .put("create_date", unixDay("2026-01-10"))
            .put(
              "details",
              rows(
                JSONObject()
                  .put("group_name", "УЗИ почек")
                  .put(
                    "data",
                    "a:2:{i:0;a:3:{i:0;s:20:\"Заключение\";i:1;s:8:\"textarea\";i:5;s:10:\"Норма\";}" +
                      "i:1;a:3:{i:0;s:8:\"Пуст\";i:1;s:4:\"text\";i:5;s:0:\"\";}}",
                  )
              ),
            )
        )
      else -> JSONArray()
    }
  }

  private fun seconds(hhmm: String) = AlmatyDateUtils.parseTimeToSecondsOfDay(hhmm)!!

  @Synchronized
  override fun intercept(chain: Interceptor.Chain): Response {
    val request = chain.request()
    val body = request.body?.let { b -> JSONObject(Buffer().also { b.writeTo(it) }.readUtf8()) }
    val path = request.url.encodedPath.removePrefix("/api")
    val json = JSONObject().put("IsSuccess", true).put("Data", answer(path, request.method, body, request.url.queryParameter("datetime")))
    return Response.Builder()
      .request(request)
      .protocol(Protocol.HTTP_1_1)
      .code(200)
      .message("OK")
      .body(json.toString().toResponseBody("application/json".toMediaType()))
      .build()
  }
}

@RunWith(AndroidJUnit4::class)
class DemoFlowTest {
  private val clinic = FakeMyDoc()

  init {
    val context = InstrumentationRegistry.getInstrumentation().targetContext
    listOf("mydoc_local_store_v1", "mydoc_api_cache_v5", "mydoc_lang_v1").forEach {
      context.getSharedPreferences(it, 0).edit().clear().commit()
    }
    MyDocApiClient.testInterceptor = clinic
  }

  @get:Rule val rule = createAndroidComposeRule<MainActivity>()

  @After
  fun restoreNetwork() {
    MyDocApiClient.testInterceptor = null
    InstrumentationRegistry.getInstrumentation().targetContext
      .getSharedPreferences("mydoc_local_store_v1", 0).edit().clear().commit()
    InstrumentationRegistry.getInstrumentation().targetContext
      .getSharedPreferences("mydoc_api_cache_v5", 0).edit().clear().commit()
  }

  private fun waitText(text: String) =
    rule.waitUntil(40_000) {
      rule.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()
    }

  private fun waitTag(tag: String) =
    rule.waitUntil(40_000) { rule.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty() }

  private fun tap(text: String) {
    waitText(text)
    rule.onAllNodesWithText(text, substring = true).onFirst().performClick()
  }

  private fun shot(name: String) {
    rule.waitForIdle()
    Thread.sleep(700)
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val file = File(instrumentation.targetContext.getExternalFilesDir(null), "$name.png")
    file.outputStream().use {
      instrumentation.uiAutomation.takeScreenshot().compress(Bitmap.CompressFormat.PNG, 100, it)
    }
  }

  /** Снимок казахского экрана; заодно проверяет, что непереведённых строк на нём не осталось. */
  private fun kazakhShot(name: String) {
    shot(name)
    val left =
      rule.onAllNodes(hasText("", substring = true), useUnmergedTree = true)
        .fetchSemanticsNodes()
        .flatMap { it.config.getOrNull(SemanticsProperties.Text).orEmpty() }
        .map { it.text }
        .filter { Localization.toKazakh(it) != it }
    assertEquals("$name: осталось без перевода", emptyList<String>(), left)
  }

  private fun waitNoText(text: String) =
    rule.waitUntil(40_000) {
      rule.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isEmpty()
    }

  private fun signInPatient() {
    rule.onNodeWithTag("patient_phone_input").performScrollTo().performTextInput("+7 700 000 00 01")
    rule.onNodeWithTag("patient_password_input").performScrollTo().performTextInput("test")
    rule.onNodeWithTag("patient_login_button").performScrollTo().performClick()
    waitText("Предстоящие записи")
  }

  private fun signOut(tag: String) {
    tap("Профиль")
    waitTag(tag)
    rule.onNodeWithTag(tag).performScrollTo().performClick()
    waitTag("role_patient_tab")
  }

  @Test
  fun patientBooksReschedulesAndDoctorSeesIt() {
    shot("01-login")
    signInPatient()
    waitText("История приёмов (2)")
    // Прошедшая и отменённая записи не должны считаться предстоящими.
    waitText("Предстоящих записей нет")
    shot("02-home")

    rule.onNodeWithTag("quick_book_card").performScrollTo().performClick()
    waitText("УЗИ почек")
    shot("03-services")
    tap("УЗИ почек")
    waitText("Примеров Врач")
    shot("04-staff")
    tap("Примеров Врач")
    waitText("17:20")
    shot("05-slots")
    rule.onNode(hasText("17:20")).performScrollTo().performClick()
    waitText("Подтверждение записи")
    shot("06-confirm")
    rule.onNodeWithTag("confirm_booking_button").performScrollTo().performClick()
    waitText("Вы записаны на")
    waitTag("reschedule_btn_3")
    waitText("Ближайший приём")
    waitText("завтра в 17:20")
    shot("07-booked")

    val (call, body) = clinic.writes.single()
    assertEquals("POST /appointments", call)
    val expected =
      mapOf(
        "branch_id" to 2,
        "master_id" to 77,
        "service_ids" to "9",
        "day" to clinic.tomorrow,
        "time_from" to "17:20",
        "country_id" to 1,
        "source" to 53,
        "cl_id" to 501,
      )
    assertEquals(expected, body.keys().asSequence().associateWith { body.get(it) })

    rule.onNodeWithTag("reschedule_btn_3").performScrollTo().performClick()
    waitText("Перенос записи")
    waitText("18:00")
    shot("08-reschedule")
    rule.onNode(hasText("18:00")).performClick()
    rule.onAllNodesWithText("Перенести").onLast().performClick()
    waitText("18:00–18:20")
    val (patchCall, patch) = clinic.writes.last()
    assertEquals("PATCH /appointments/3", patchCall)
    assertEquals("9", patch.getString("service_ids"))
    assertEquals("18:00", patch.getString("time_from"))

    tap("Медкарта")
    waitText("Заключение: Норма")
    shot("09-medcard")
    assertTrue(rule.onAllNodesWithText("Пуст", substring = true).fetchSemanticsNodes().isEmpty())

    signOut("logout_button")
    rule.onNodeWithTag("role_doctor_tab").performClick()
    waitTag("doctor_card_77")
    shot("10-doctors")
    rule.onNodeWithTag("doctor_card_77").performScrollTo().performClick()
    tap("Завтра")
    waitText("18:00–18:20")
    waitText("Тестов Тест")
    shot("11-schedule")
    // Врач ничего не нажимает: запись с другого телефона появляется сама.
    assertTrue(rule.onAllNodesWithText("Новая запись").fetchSemanticsNodes().isEmpty())
    clinic.addVisitFromAnotherPhone()
    waitText("Новая запись")
    waitText("15:00–15:20")
    shot("11b-schedule-live")
    clinic.removeVisitFromAnotherPhone()
    waitNoText("15:00–15:20")
    rule.onAllNodesWithText("Тестов Тест").onFirst().performScrollTo().performClick()
    waitText("Записи пациента (2)")
    rule.onNodeWithText("Карточка пациента").assertIsDisplayed()
    shot("12-patient-card")
    rule.onNodeWithTag("doctor_patient_back").performClick()

    signOut("doctor_logout_button")
    signInPatient()
    waitTag("cancel_btn_3")
    rule.onNodeWithTag("cancel_btn_3").performScrollTo().performClick()
    tap("Да, отменить")
    waitText("История приёмов (3)")
    assertEquals("DELETE /appointments/3", clinic.writes.last().first)
    assertTrue(rule.onAllNodes(hasTestTag("cancel_btn_3")).fetchSemanticsNodes().isEmpty())
    shot("13-cancelled")

    // Повтор прошлого приёма сразу открывает выбор времени у того же врача.
    rule.onNodeWithTag("repeat_btn_1").performScrollTo().performClick()
    waitText("3. Выберите дату и время")
    waitText("17:20")
    waitText("Примеров Врач")
    shot("14-repeat")
    rule.onNode(hasText("17:20")).performScrollTo().performClick()
    waitText("Подтверждение записи")
    waitText("7 000 ₸")
  }

  @Test
  fun kazakhInterface() {
    rule.onNodeWithTag("lang_kk").performClick()
    waitText("Мен пациентпін")
    kazakhShot("kk-01-login")
    rule.onNodeWithTag("patient_login_button").performScrollTo().performClick()
    waitText("Кіру үшін құпиясөзді енгізіңіз.")

    rule.onNodeWithTag("patient_phone_input").performScrollTo().performTextInput("+7 700 000 00 01")
    rule.onNodeWithTag("patient_password_input").performScrollTo().performTextInput("test")
    rule.onNodeWithTag("patient_login_button").performScrollTo().performClick()
    waitText("Алдағы жазылулар")
    waitText("Қабылдаулар тарихы (2)")
    kazakhShot("kk-02-home")

    rule.onNodeWithTag("quick_book_card").performScrollTo().performClick()
    waitText("УЗИ почек")
    kazakhShot("kk-03-services")
    tap("УЗИ почек")
    waitText("Примеров Врач")
    kazakhShot("kk-04-staff")
    tap("Примеров Врач")
    waitText("17:20")
    waitText("Ертең")
    kazakhShot("kk-05-slots")
    rule.onNode(hasText("17:20")).performScrollTo().performClick()
    waitText("Жазылуды растау")
    kazakhShot("kk-06-confirm")
    rule.onNodeWithTag("confirm_booking_button").performScrollTo().performClick()
    waitText("Сіз қабылдауға жазылдыңыз")
    waitTag("reschedule_btn_3")
    kazakhShot("kk-07-booked")
    // Язык интерфейса не должен менять то, что уходит в MyDoc.
    val (call, body) = clinic.writes.single()
    assertEquals("POST /appointments", call)
    assertEquals(clinic.tomorrow, body.getString("day"))
    assertEquals("9", body.getString("service_ids"))
    assertEquals(1, body.getInt("country_id"))

    rule.onNodeWithTag("reschedule_btn_3").performScrollTo().performClick()
    waitText("Жазылуды ауыстыру")
    waitText("18:00")
    kazakhShot("kk-08-reschedule")
    tap("Жабу")

    tap("Медкарта")
    waitText("Норма")
    kazakhShot("kk-09-medcard")
    tap("Профиль")
    waitTag("logout_button")
    kazakhShot("kk-10-profile")
    rule.onNodeWithTag("logout_button").performScrollTo().performClick()
    waitTag("role_doctor_tab")

    rule.onNodeWithTag("role_doctor_tab").performClick()
    waitTag("doctor_card_77")
    kazakhShot("kk-11-doctors")
    rule.onNodeWithTag("doctor_card_77").performScrollTo().performClick()
    tap("Ертең")
    waitText("Тестов Тест")
    kazakhShot("kk-12-schedule")
    clinic.addVisitFromAnotherPhone()
    waitText("Жаңа жазылу")
    kazakhShot("kk-12b-schedule-live")
    clinic.removeVisitFromAnotherPhone()
    waitNoText("15:00–15:20")
    rule.onAllNodesWithText("Тестов Тест").onFirst().performScrollTo().performClick()
    waitText("Пациент жазылулары (2)")
    kazakhShot("kk-13-patient-card")
    rule.onNodeWithTag("doctor_patient_back").performClick()

    // Выбор языка переживает перезапуск экрана, обратно переключается из профиля.
    rule.activityRule.scenario.recreate()
    waitText("Кесте")
    tap("Профиль")
    waitTag("doctor_logout_button")
    rule.onNodeWithTag("lang_ru").performScrollTo().performClick()
    waitText("Профиль врача")
  }
}
