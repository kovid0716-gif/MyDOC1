package com.example

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.example.data.AlmatyDateUtils
import com.example.data.MyDocApiClient
import java.io.File
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Настоящий API MyDoc, только чтение. В отчёт попадают лишь количества:
 * имена, телефоны и ИИН пациентов сюда писать нельзя, отчёт открыт всем.
 */
@RunWith(AndroidJUnit4::class)
class LiveApiReadOnlyTest {
  @Test
  fun readsRealClinic() = runBlocking {
    val context = InstrumentationRegistry.getInstrumentation().targetContext
    val report = File(context.getExternalFilesDir(null), "live.txt").apply { writeText("") }
    var started = System.currentTimeMillis()
    fun log(line: String) {
      val now = System.currentTimeMillis()
      report.appendText("$line [${(now - started) / 1000.0} c]\n")
      started = now
    }

    val api = MyDocApiClient(context)
    api.clearCache()
    val branches = api.getBranches()
    log("филиалов: ${branches.size}")
    val doctors = api.getUsers()
    log("врачей: ${doctors.size}, в двух филиалах: ${doctors.count { it.branchIds.size > 1 }}")
    val patients = api.findPatientsByPhone("77777888888")
    log("карт тестового пациента: ${patients.size}")

    val branchId = 2
    val services = api.getBookingServices(branchId)
    log("услуг для записи: ${services.size}")
    val service = services.first { it.name.contains("почек", ignoreCase = true) }
    val staff = api.getBookingStaff(branchId, service.id)
    log("врачей по услуге: ${staff.size}")
    val day = AlmatyDateUtils.upcomingDays(2)[1].date
    val slots = staff.associate { member ->
      member.id to
        api.getBookingAvailability(branchId, listOf(service.id), member.id, day, member.duration ?: service.duration)
          .slots
          .size
    }
    log("окон на завтра по врачам: $slots")

    patients.take(1).forEach { patient ->
      val journal = api.getJournal(branchId = branchId, patientId = patient.id)
      log(
        "записей тестового пациента: ${journal.size}, отменённых: ${journal.count { it.isCancelled }}, " +
          "без названия услуги: ${journal.count { it.serviceName == null || it.serviceName!!.startsWith("Услуга #") }}, " +
          "без врача: ${journal.count { it.doctorName == null }}"
      )
      val exams = api.getPatientSeeing(patient.id, branchId)
      val broken = exams.count { exam ->
        exam.details.any { group -> group.data.any { it.value.startsWith("Не удалось прочитать") } }
      }
      log("осмотров: ${exams.size}, непрочитанных: $broken")
      log("платежей: ${api.getJournalPayments(patient.id, branchId).size}")
      log("чеков: ${api.getPaymentChecks(patient.id, branchId).size}")
    }
    val schedule = api.getJournal(branchId = branchId, masterId = staff.first().id, day = day)
    log("приёмов врача на завтра: ${schedule.size}, без имени: ${schedule.count { !it.isCancelled && it.patientName == null }}")

    assertTrue("филиалы", branches.size >= 2)
    assertTrue("врачи", doctors.isNotEmpty())
    assertTrue("пациент", patients.isNotEmpty())
    assertTrue("окна", slots.values.any { it > 0 })
  }
}
