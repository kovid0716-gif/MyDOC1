package com.example.model

data class Branch(
  val id: Int,
  val name: String,
  val address: String? = null,
  val phone: String? = null,
)

data class Patient(
  val id: Int,
  val fio: String,
  val phone: String,
  val iin: String,
  val branchId: Int? = null,
)

data class DoctorUser(
  val id: Int,
  val fullname: String,
  val login: String? = null,
  val position: String? = null,
  val branchIds: List<Int> = listOf(2),
)

data class UserPosition(
  val id: Int,
  val userId: Int,
  val branchId: Int,
  val positionName: String? = null,
)

data class AppointmentJournalItem(
  val id: Int,
  val branchId: Int,
  val patientId: Int?,
  val patientName: String?,
  val masterId: Int?,
  val doctorName: String?,
  val serviceId: Int?,
  val serviceName: String?,
  val day: String,
  val timeFrom: String,
  val status: Int,
  val comment: String? = null,
)

data class BookingService(
  val id: Int,
  val name: String,
  val categoryName: String,
  val price: Double? = null,
  val duration: Int? = null,
)

data class BookingStaffMember(
  val id: Int,
  val fullname: String,
  val specialty: String,
)

data class BookingSlot(
  val timeFrom: String,
  val available: Boolean = true,
)

data class PatientSeeingDetailItem(
  val label: String?,
  val value: String,
)

data class PatientSeeingGroup(
  val groupName: String,
  val data: List<PatientSeeingDetailItem>,
)

data class PatientSeeingRecord(
  val id: String,
  val patientId: Int,
  val branchId: Int?,
  val doctorName: String?,
  val serviceName: String?,
  val createdAt: String,
  val details: List<PatientSeeingGroup>,
  val isLocalStub: Boolean = false,
)

data class JournalPayment(
  val id: Int,
  val amount: Double,
  val paymentType: String,
  val createdAt: String,
  val comment: String? = null,
)

data class PaymentCheck(
  val id: Int,
  val amount: Double,
  val url: String?,
  val fiscalNumber: String?,
  val createdAt: String,
)

sealed class AppSession {
  abstract val selectedBranchId: Int

  data class PatientSession(
    val patient: Patient,
    override val selectedBranchId: Int,
  ) : AppSession()

  data class DoctorSession(
    val doctor: DoctorUser,
    override val selectedBranchId: Int,
  ) : AppSession()
}

enum class StatusTone {
  CONFIRMED,
  PENDING,
  PREPAID,
  CANCELLED,
}

data class StatusMeta(val label: String, val tone: StatusTone)

fun statusMetaFor(code: Int): StatusMeta =
  when (code) {
    1 -> StatusMeta("Ожидание", StatusTone.PENDING)
    2 -> StatusMeta("Пришёл", StatusTone.CONFIRMED)
    3 -> StatusMeta("Не пришёл", StatusTone.CANCELLED)
    4 -> StatusMeta("Подтвердил", StatusTone.CONFIRMED)
    5 -> StatusMeta("Предоплата", StatusTone.PREPAID)
    else -> StatusMeta("Статус $code", StatusTone.PENDING)
  }
