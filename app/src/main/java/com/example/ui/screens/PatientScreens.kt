package com.example.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.Apartment
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Cancel
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.EventAvailable
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.MedicalServices
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Repeat
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.AlmatyDateUtils
import com.example.model.AppSession
import com.example.model.AppointmentJournalItem
import com.example.model.StatusTone
import com.example.model.isUpcoming
import com.example.ui.i18n.LanguageSwitch
import com.example.ui.i18n.Localization
import com.example.ui.i18n.Text
import com.example.ui.MyDocUiState
import com.example.ui.MyDocViewModel
import com.example.ui.PatientTab
import com.example.ui.components.ClinicHeader
import com.example.ui.components.EmptyStateCard
import com.example.ui.components.RescheduleDialog
import com.example.ui.components.StatusPill
import com.example.ui.components.VisitCard
import com.example.ui.theme.BorderSlate
import com.example.ui.theme.CoolAlabaster
import com.example.ui.theme.DarkTeal
import com.example.ui.theme.DeepNavy
import com.example.ui.theme.MedicalTeal
import com.example.ui.theme.MutedSlate
import com.example.ui.theme.PureWhite
import com.example.ui.theme.SoftTeal
import com.example.ui.theme.StatusCancelledBg
import com.example.ui.theme.StatusCancelledText
import com.example.ui.theme.StatusConfirmedBg
import com.example.ui.theme.StatusConfirmedText
import com.example.ui.theme.StatusPendingBg
import com.example.ui.theme.StatusPendingText
import kotlinx.coroutines.delay

/** Строка над первой записью: сколько осталось до приёма и отправка сведений близким. */
@Composable
private fun NextVisitBar(visit: AppointmentJournalItem, branchName: String?) {
  val context = LocalContext.current
  // «Через 2 ч 10 мин» должно убывать, пока экран открыт.
  var left by remember(visit) { mutableStateOf(AlmatyDateUtils.formatTimeUntil(visit.day, visit.timeFrom)) }
  LaunchedEffect(visit) {
    while (true) {
      delay(30_000)
      left = AlmatyDateUtils.formatTimeUntil(visit.day, visit.timeFrom)
    }
  }
  Surface(color = DarkTeal, shape = RoundedCornerShape(12.dp), modifier = Modifier.testTag("next_visit_bar")) {
    Row(
      modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      Icon(Icons.Filled.Schedule, contentDescription = null, tint = PureWhite, modifier = Modifier.size(20.dp))
      Spacer(modifier = Modifier.width(10.dp))
      Column(modifier = Modifier.weight(1f)) {
        Text("Ближайший приём", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = SoftTeal)
        Text(left, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = PureWhite)
      }
      Button(
        onClick = {
          val message =
            listOfNotNull(
                "Приём в клинике",
                visit.serviceName,
                "${AlmatyDateUtils.formatDateRu(visit.day)}, ${visit.timeFrom}",
                visit.doctorName?.let { "Врач: $it" },
                branchName,
              )
              .joinToString("\n")
          val send =
            Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, Localization.tr(message))
          context.startActivity(Intent.createChooser(send, null))
        },
        modifier = Modifier.heightIn(min = 44.dp),
        shape = RoundedCornerShape(10.dp),
        contentPadding = PaddingValues(horizontal = 12.dp),
        colors = ButtonDefaults.buttonColors(containerColor = PureWhite, contentColor = DarkTeal),
      ) {
        Icon(Icons.Filled.Share, contentDescription = null, modifier = Modifier.size(16.dp))
        Spacer(modifier = Modifier.width(6.dp))
        Text("Поделиться", fontSize = 13.sp, fontWeight = FontWeight.Bold)
      }
    }
  }
}

@Composable
fun PatientHomeScreen(
  session: AppSession.PatientSession,
  uiState: MyDocUiState,
  viewModel: MyDocViewModel,
) {
  var rescheduleTarget by remember { mutableStateOf<AppointmentJournalItem?>(null) }
  var cancelTarget by remember { mutableStateOf<AppointmentJournalItem?>(null) }

  Column(modifier = Modifier.fillMaxSize().background(CoolAlabaster)) {
    ClinicHeader(
      title = "Здравствуйте, ${session.patient.fio}",
      subtitle = session.patient.phone.ifBlank { "Кабинет пациента" },
      badgeText = session.patient.iin.ifBlank { null }?.let { "ИИН $it" } ?: "ID ${session.patient.id}",
      branches = uiState.branches,
      selectedBranchId = session.selectedBranchId,
      onSelectBranch = viewModel::selectBranch,
    )

    Column(
      modifier = Modifier
        .fillMaxSize()
        .verticalScroll(rememberScrollState())
        .padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
      if (!uiState.bookingSuccessMessage.isNullOrBlank()) {
        Surface(color = StatusConfirmedBg, shape = RoundedCornerShape(12.dp)) {
          Text(
            uiState.bookingSuccessMessage,
            color = StatusConfirmedText,
            fontWeight = FontWeight.Bold,
            fontSize = 13.sp,
            modifier = Modifier.fillMaxWidth().padding(12.dp),
          )
        }
      }

      // Hero card
      Card(
        modifier = Modifier
          .fillMaxWidth()
          .clip(RoundedCornerShape(18.dp))
          .clickable { viewModel.setPatientTab(PatientTab.BOOKING) }
          .testTag("quick_book_card"),
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = MedicalTeal),
      ) {
        Row(
          modifier = Modifier.padding(18.dp),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Box(
            modifier = Modifier.size(52.dp).clip(RoundedCornerShape(14.dp)).background(PureWhite),
            contentAlignment = Alignment.Center,
          ) {
            Icon(Icons.Filled.EventAvailable, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(28.dp))
          }
          Spacer(modifier = Modifier.width(14.dp))
          Column(modifier = Modifier.weight(1f)) {
            Text("Записаться на приём", fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = PureWhite)
            Text(
              "Выбор услуги, врача и свободного слота в выбранном филиале",
              fontSize = 13.sp,
              color = SoftTeal,
            )
          }
        }
      }

      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
      ) {
        Text("Предстоящие записи", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
        TextButton(
          onClick = { viewModel.refreshPatientHome() },
          modifier = Modifier.testTag("patient_home_refresh_button"),
        ) {
          Icon(Icons.Filled.Refresh, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(16.dp))
          Spacer(modifier = Modifier.width(4.dp))
          Text("Обновить", color = DarkTeal, fontWeight = FontWeight.Bold)
        }
      }

      if (!uiState.patientError.isNullOrBlank()) {
        Surface(color = StatusCancelledBg, shape = RoundedCornerShape(12.dp)) {
          Text(uiState.patientError, color = StatusCancelledText, fontSize = 13.sp, modifier = Modifier.fillMaxWidth().padding(12.dp))
        }
      }

      if (uiState.loadingAppointments && !uiState.journalLoaded) {
        Box(modifier = Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
          CircularProgressIndicator(color = MedicalTeal)
        }
      } else if (uiState.patientError == null || uiState.patientAppointments.isNotEmpty()) {
        val now = AlmatyDateUtils.formatAlmatyDateTime().take(16)
        val (upcoming, past) = uiState.patientAppointments.partition { it.isUpcoming(now) }
        if (upcoming.isEmpty()) {
          EmptyStateCard(
            icon = Icons.Filled.CalendarMonth,
            title = "Предстоящих записей нет",
            description = "Выберите другой филиал сверху или запишитесь к врачу.",
            actionLabel = "Записаться онлайн",
            onAction = { viewModel.setPatientTab(PatientTab.BOOKING) },
          )
        }
        upcoming.forEach { appt ->
          VisitCard(
            visit = appt,
            header = {
              if (appt == upcoming.first()) {
                NextVisitBar(appt, uiState.branches.firstOrNull { it.id == appt.branchId }?.name)
              }
            },
          ) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
              Button(
                onClick = { rescheduleTarget = appt },
                modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("reschedule_btn_${appt.id}"),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SoftTeal, contentColor = DarkTeal),
              ) {
                Text("Перенести", fontWeight = FontWeight.Bold)
              }
              val isCancelling = uiState.cancellingId == appt.id
              Button(
                onClick = { cancelTarget = appt },
                enabled = !isCancelling,
                modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("cancel_btn_${appt.id}"),
                shape = RoundedCornerShape(12.dp),
                colors =
                  ButtonDefaults.buttonColors(
                    containerColor = StatusCancelledBg,
                    contentColor = StatusCancelledText,
                  ),
              ) {
                if (isCancelling) {
                  CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    color = StatusCancelledText,
                    strokeWidth = 2.dp,
                  )
                } else {
                  Icon(Icons.Filled.Cancel, contentDescription = null, modifier = Modifier.size(16.dp))
                  Spacer(modifier = Modifier.width(4.dp))
                  Text("Отменить", fontWeight = FontWeight.Bold)
                }
              }
            }
          }
        }
        Text("История приёмов (${past.size})", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
        if (past.isEmpty()) {
          Text("В этом филиале у вас ещё не было приёмов.", fontSize = 13.sp, color = MutedSlate)
        }
        past.asReversed().forEach { visit ->
          VisitCard(visit) {
            if (visit.masterId != null && visit.serviceIds.size == 1) {
              Button(
                onClick = { viewModel.repeatVisit(visit) },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("repeat_btn_${visit.id}"),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = SoftTeal, contentColor = DarkTeal),
              ) {
                Icon(Icons.Filled.Repeat, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text("Записаться повторно", fontWeight = FontWeight.Bold)
              }
            }
          }
        }
      }
    }
  }

  rescheduleTarget?.let { target ->
    RescheduleDialog(
      appointment = target,
      onLoadSlots = { day -> viewModel.loadRescheduleSlots(target, day) },
      onDismiss = { rescheduleTarget = null },
      onConfirm = { day, timeFrom, onErr ->
        viewModel.rescheduleAppointment(
          appointment = target,
          day = day,
          timeFrom = timeFrom,
          onDone = { rescheduleTarget = null },
          onError = onErr,
        )
      },
    )
  }

  cancelTarget?.let { target ->
    AlertDialog(
      onDismissRequest = { cancelTarget = null },
      title = { Text("Отмена записи") },
      text = { Text("Отменить приём ${AlmatyDateUtils.formatDateRu(target.day)} в ${target.timeFrom}?") },
      confirmButton = {
        TextButton(onClick = {
          viewModel.cancelAppointment(target)
          cancelTarget = null
        }) {
          Text("Да, отменить", color = StatusCancelledText, fontWeight = FontWeight.Bold)
        }
      },
      dismissButton = {
        TextButton(onClick = { cancelTarget = null }) {
          Text("Нет")
        }
      },
    )
  }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BookingScreen(
  session: AppSession.PatientSession,
  uiState: MyDocUiState,
  viewModel: MyDocViewModel,
) {
  var serviceQuery by remember { mutableStateOf("") }
  val days = remember { AlmatyDateUtils.upcomingDays(7) }

  BackHandler(enabled = uiState.bookingStep > 1) { viewModel.setBookingStep(uiState.bookingStep - 1) }

  Column(modifier = Modifier.fillMaxSize().background(CoolAlabaster)) {
    ClinicHeader(
      title = "Онлайн-запись",
      subtitle = "Шаг ${uiState.bookingStep} из 4 • Пошаговый выбор",
      badgeText = "ID ${session.patient.id}",
      branches = uiState.branches,
      selectedBranchId = session.selectedBranchId,
      onSelectBranch = viewModel::selectBranch,
    )

    LinearProgressIndicator(
      progress = { uiState.bookingStep / 4f },
      modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp).height(5.dp).clip(RoundedCornerShape(4.dp)),
      color = MedicalTeal,
      trackColor = BorderSlate,
    )

    Column(
      modifier = Modifier
        .fillMaxSize()
        .verticalScroll(rememberScrollState())
        .padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
      if (uiState.bookingStep > 1) {
        TextButton(onClick = { viewModel.setBookingStep(uiState.bookingStep - 1) }) {
          Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(16.dp))
          Spacer(modifier = Modifier.width(4.dp))
          Text("Назад к шагу ${uiState.bookingStep - 1}", color = DarkTeal, fontWeight = FontWeight.Bold)
        }
      }

      if (!uiState.bookingError.isNullOrBlank()) {
        Surface(color = StatusCancelledBg, shape = RoundedCornerShape(12.dp)) {
          Text(uiState.bookingError, color = StatusCancelledText, fontSize = 13.sp, modifier = Modifier.fillMaxWidth().padding(12.dp))
        }
      }

      when (uiState.bookingStep) {
        1 -> {
          Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
          ) {
            Text("1. Выберите услугу", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
            TextButton(
              onClick = { viewModel.loadBookingServices() },
              modifier = Modifier.testTag("booking_services_refresh_button"),
            ) {
              Icon(Icons.Filled.Refresh, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(16.dp))
              Spacer(modifier = Modifier.width(4.dp))
              Text("Обновить", color = DarkTeal, fontWeight = FontWeight.Bold)
            }
          }
          OutlinedTextField(
            value = serviceQuery,
            onValueChange = { serviceQuery = it },
            placeholder = { Text("Поиск услуги или категории...") },
            leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier.fillMaxWidth(),
          )
          if (uiState.bookingLoading) {
            Box(modifier = Modifier.fillMaxWidth().padding(28.dp), contentAlignment = Alignment.Center) {
              CircularProgressIndicator(color = MedicalTeal)
            }
          } else {
            val filtered = uiState.services.filter {
              val q = serviceQuery.trim().lowercase()
              q.isBlank() || it.name.lowercase().contains(q) || it.categoryName.lowercase().contains(q)
            }
            if (filtered.isEmpty()) {
              EmptyStateCard(
                icon = Icons.Filled.MedicalServices,
                title = "Услуги не найдены",
                description = "Попробуйте изменить поиск или выберите другой филиал.",
              )
            } else {
              filtered.forEach { srv ->
                Card(
                  modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).clickable {
                    viewModel.selectServiceForBooking(srv)
                  },
                  shape = RoundedCornerShape(16.dp),
                  colors = CardDefaults.cardColors(containerColor = PureWhite),
                  border = BorderStroke(1.dp, BorderSlate),
                ) {
                  Row(
                    modifier = Modifier.padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                  ) {
                    Column(modifier = Modifier.weight(1f)) {
                      Text(srv.categoryName, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = DarkTeal)
                      Text(srv.name, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
                      if (srv.duration != null) {
                        Text("Длительность: ${srv.duration} мин", fontSize = 12.sp, color = MutedSlate)
                      }
                    }
                    if (srv.price != null) {
                      Text(AlmatyDateUtils.formatKzt(srv.price), fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, color = DarkTeal)
                    }
                  }
                }
              }
            }
          }
        }
        2 -> {
          Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
          ) {
            Text("2. Выберите врача", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
            TextButton(
              onClick = { viewModel.reloadBookingStaff() },
              modifier = Modifier.testTag("booking_staff_refresh_button"),
            ) {
              Icon(Icons.Filled.Refresh, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(16.dp))
              Spacer(modifier = Modifier.width(4.dp))
              Text("Обновить", color = DarkTeal, fontWeight = FontWeight.Bold)
            }
          }
          Text("Услуга: ${uiState.selectedService?.name}", fontSize = 13.sp, color = MutedSlate)
          if (uiState.bookingLoading) {
            Box(modifier = Modifier.fillMaxWidth().padding(28.dp), contentAlignment = Alignment.Center) {
              CircularProgressIndicator(color = MedicalTeal)
            }
          } else if (uiState.staff.isEmpty()) {
            EmptyStateCard(
              icon = Icons.Filled.MedicalServices,
              title = "Нет доступных врачей",
              description = "Для выбранной услуги специалисты не найдены.",
            )
          } else {
            uiState.staff.forEach { doc ->
              Card(
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).clickable {
                  viewModel.selectStaffForBooking(doc)
                },
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = PureWhite),
                border = BorderStroke(1.dp, BorderSlate),
              ) {
                Row(modifier = Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                  Box(
                    modifier = Modifier.size(44.dp).clip(CircleShape).background(SoftTeal),
                    contentAlignment = Alignment.Center,
                  ) {
                    Icon(Icons.Filled.MedicalServices, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(20.dp))
                  }
                  Spacer(modifier = Modifier.width(12.dp))
                  Column(modifier = Modifier.weight(1f)) {
                    Text(doc.fullname, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
                    Text(doc.specialty, fontSize = 13.sp, color = MutedSlate)
                  }
                  if (doc.price != null) {
                    Text(AlmatyDateUtils.formatKzt(doc.price), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = DarkTeal)
                  }
                }
              }
            }
          }
        }
        3 -> {
          Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
          ) {
            Text("3. Выберите дату и время", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
            TextButton(
              onClick = { viewModel.loadAvailabilityForDay(uiState.bookingDay) },
              modifier = Modifier.testTag("booking_slots_refresh_button"),
            ) {
              Icon(Icons.Filled.Refresh, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(16.dp))
              Spacer(modifier = Modifier.width(4.dp))
              Text("Обновить", color = DarkTeal, fontWeight = FontWeight.Bold)
            }
          }
          val dateOptions =
            if (uiState.availableDates.isNotEmpty()) {
              (listOf(uiState.bookingDay) + uiState.availableDates.take(14))
                .distinct()
                .map { d -> d to AlmatyDateUtils.dayChipLabel(d) }
            } else {
              days.map { it.date to "${it.weekday}, ${it.label}" }
            }
          Text(
            "${uiState.selectedStaff?.fullname.orEmpty()} • ${uiState.selectedService?.name.orEmpty()}",
            fontSize = 13.sp,
            color = MutedSlate,
          )
          LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(dateOptions) { (dateStr, labelText) ->
              val active = dateStr == uiState.bookingDay
              FilterChip(
                selected = active,
                onClick = { viewModel.loadAvailabilityForDay(dateStr) },
                label = { Text(labelText) },
                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = MedicalTeal, selectedLabelColor = PureWhite),
              )
            }
          }
          if (uiState.bookingLoading) {
            Box(modifier = Modifier.fillMaxWidth().padding(28.dp), contentAlignment = Alignment.Center) {
              CircularProgressIndicator(color = MedicalTeal)
            }
          } else if (uiState.slots.isEmpty()) {
            EmptyStateCard(
              icon = Icons.Filled.CalendarMonth,
              title = "Свободных слотов нет",
              description = "Выберите другую дату в ленте выше.",
            )
          } else {
            FlowRow(
              horizontalArrangement = Arrangement.spacedBy(10.dp),
              verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
              uiState.slots.forEach { slot ->
                FilterChip(
                  selected = uiState.selectedSlot?.timeFrom == slot.timeFrom,
                  onClick = { viewModel.selectSlotForBooking(slot) },
                  label = { Text(AlmatyDateUtils.shortTime(slot.timeFrom), fontWeight = FontWeight.Bold) },
                  colors = FilterChipDefaults.filterChipColors(selectedContainerColor = SoftTeal, selectedLabelColor = DarkTeal),
                )
              }
            }
          }
        }
        4 -> {
          Text("4. Подтверждение записи", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
          Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = PureWhite),
            border = BorderStroke(1.dp, BorderSlate),
          ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
              Text("Пациент: ${session.patient.fio}", fontWeight = FontWeight.Bold, color = DeepNavy)
              Text("Услуга: ${uiState.selectedService?.name}", color = DeepNavy)
              Text("Врач: ${uiState.selectedStaff?.fullname}", color = DeepNavy)
              Text(
                "Дата и время: ${AlmatyDateUtils.formatDateRu(uiState.bookingDay)}, ${AlmatyDateUtils.shortTime(uiState.selectedSlot?.timeFrom)}",
                fontWeight = FontWeight.Bold,
                color = DarkTeal,
              )
              val price = uiState.selectedStaff?.price ?: uiState.selectedService?.price
              if (price != null) {
                Text("Стоимость: ${AlmatyDateUtils.formatKzt(price)}", fontWeight = FontWeight.Bold, color = DeepNavy)
              }
            }
          }
          Button(
            onClick = { viewModel.confirmBooking() },
            enabled = !uiState.bookingLoading,
            shape = RoundedCornerShape(12.dp),
            colors = ButtonDefaults.buttonColors(containerColor = MedicalTeal, contentColor = PureWhite),
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("confirm_booking_button"),
          ) {
            if (uiState.bookingLoading) {
              CircularProgressIndicator(modifier = Modifier.size(20.dp), color = PureWhite, strokeWidth = 2.dp)
            } else {
              Icon(Icons.Filled.CheckCircle, contentDescription = null, modifier = Modifier.size(18.dp))
              Spacer(modifier = Modifier.width(6.dp))
              Text("Подтвердить запись", fontWeight = FontWeight.Bold)
            }
          }
        }
      }
    }
  }
}

@Composable
fun MedicalRecordScreen(
  session: AppSession.PatientSession,
  uiState: MyDocUiState,
  viewModel: MyDocViewModel,
) {
  var subTab by remember { mutableIntStateOf(0) } // 0 exams, 1 payments, 2 uzi & summary
  val context = LocalContext.current

  Column(modifier = Modifier.fillMaxSize().background(CoolAlabaster)) {
    ClinicHeader(
      title = "Медкарта и чеки",
      subtitle = session.patient.fio,
      badgeText = session.patient.iin.ifBlank { null }?.let { "ИИН $it" },
      branches = uiState.branches,
      selectedBranchId = session.selectedBranchId,
      onSelectBranch = viewModel::selectBranch,
    )

    Row(
      modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
      horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      listOf("Осмотры", "Платежи и чеки", "УЗИ и Сводка").forEachIndexed { idx, label ->
        val active = subTab == idx
        Surface(
          modifier = Modifier
            .weight(1f)
            .clip(RoundedCornerShape(12.dp))
            .clickable { subTab = idx },
          color = if (active) MedicalTeal else PureWhite,
          shape = RoundedCornerShape(12.dp),
          border = BorderStroke(1.dp, if (active) MedicalTeal else BorderSlate),
        ) {
          Box(modifier = Modifier.padding(vertical = 10.dp, horizontal = 6.dp), contentAlignment = Alignment.Center) {
            Text(
              label,
              fontSize = 12.sp,
              fontWeight = FontWeight.Bold,
              color = if (active) PureWhite else MutedSlate,
              textAlign = TextAlign.Center,
              maxLines = 1,
            )
          }
        }
      }
    }

    Column(
      modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 4.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
      ) {
        Text("Данные MyDoc", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = MutedSlate)
        TextButton(
          onClick = { viewModel.loadMedcardData() },
          modifier = Modifier.testTag("medcard_refresh_button"),
        ) {
          Icon(Icons.Filled.Refresh, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(16.dp))
          Spacer(modifier = Modifier.width(4.dp))
          Text("Обновить", color = DarkTeal, fontWeight = FontWeight.Bold)
        }
      }
      if (!uiState.medcardError.isNullOrBlank()) {
        Surface(color = StatusCancelledBg, shape = RoundedCornerShape(12.dp)) {
          Text(uiState.medcardError, color = StatusCancelledText, fontSize = 13.sp, modifier = Modifier.fillMaxWidth().padding(12.dp))
        }
      }

      if (uiState.medcardLoading && !uiState.medcardLoaded) {
        Box(modifier = Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
          CircularProgressIndicator(color = MedicalTeal)
        }
      } else {
        when (subTab) {
          0 -> {
            if (uiState.exams.isEmpty()) {
              EmptyStateCard(
                icon = Icons.Filled.Description,
                title = "Осмотры пока не найдены",
                description = "Протоколы приёмов врачей в выбранном филиале появятся здесь.",
              )
            } else {
              uiState.exams.forEach { exam ->
                Card(
                  modifier = Modifier.fillMaxWidth(),
                  shape = RoundedCornerShape(16.dp),
                  colors = CardDefaults.cardColors(containerColor = PureWhite),
                  border = BorderStroke(1.dp, BorderSlate),
                ) {
                  Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                      Column(modifier = Modifier.weight(1f)) {
                        Text(exam.serviceName ?: "Приём врача", fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = DeepNavy)
                        Text("${exam.doctorName ?: "Специалист"} • ${AlmatyDateUtils.formatDateRu(exam.createdAt)}", fontSize = 12.sp, color = MutedSlate)
                      }
                      StatusPill(
                        labelOverride = "Осмотр",
                        toneOverride = StatusTone.CONFIRMED,
                      )
                    }
                    exam.details.forEach { grp ->
                      Surface(
                        color = CoolAlabaster,
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, BorderSlate),
                      ) {
                        Column(modifier = Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                          Text(grp.groupName, fontSize = 13.sp, fontWeight = FontWeight.ExtraBold, color = DarkTeal)
                          grp.data.forEach { item ->
                            val prefix = if (!item.label.isNullOrBlank()) "${item.label}: " else ""
                            Text("$prefix${item.value}", fontSize = 13.sp, color = DeepNavy)
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
          1 -> {
            Text("Фискальные чеки ОФД", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
            if (uiState.checks.isEmpty()) {
              EmptyStateCard(
                icon = Icons.Filled.ReceiptLong,
                title = "Чеков ОФД пока нет",
                description = "После оплаты услуг здесь появится кнопка для открытия чека ОФД.",
              )
            } else {
              uiState.checks.forEach { chk ->
                Card(
                  modifier = Modifier.fillMaxWidth(),
                  shape = RoundedCornerShape(16.dp),
                  colors = CardDefaults.cardColors(containerColor = PureWhite),
                  border = BorderStroke(1.dp, BorderSlate),
                ) {
                  Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                      Text(AlmatyDateUtils.formatKzt(chk.amount), fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = DeepNavy)
                      StatusPill(labelOverride = "Чек ОФД", toneOverride = StatusTone.PREPAID)
                    }
                    Text("${AlmatyDateUtils.formatDateRu(chk.createdAt)} ${chk.fiscalNumber?.let { "• ФП $it" } ?: ""}", fontSize = 12.sp, color = MutedSlate)
                    if (!chk.url.isNullOrBlank()) {
                      Button(
                        onClick = {
                          runCatching {
                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(chk.url)))
                          }
                        },
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = SoftTeal, contentColor = DarkTeal),
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                      ) {
                        Text("Открыть чек ОФД", fontWeight = FontWeight.Bold)
                      }
                    }
                  }
                }
              }
            }

            Text("История платежей филиала", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
            if (uiState.payments.isEmpty()) {
              EmptyStateCard(
                icon = Icons.Filled.CreditCard,
                title = "Платежи отсутствуют",
                description = "В выбранном филиале платежи пока не зафиксированы.",
              )
            } else {
              uiState.payments.forEach { pay ->
                Card(
                  modifier = Modifier.fillMaxWidth(),
                  shape = RoundedCornerShape(16.dp),
                  colors = CardDefaults.cardColors(containerColor = PureWhite),
                  border = BorderStroke(1.dp, BorderSlate),
                ) {
                  Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                      Text(AlmatyDateUtils.formatKzt(pay.amount), fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = DeepNavy)
                      StatusPill(
                        labelOverride = pay.paymentType,
                        toneOverride = if (pay.isIncome) StatusTone.CONFIRMED else StatusTone.PENDING,
                      )
                    }
                    Text(AlmatyDateUtils.formatDateRu(pay.createdAt), fontSize = 12.sp, color = MutedSlate)
                  }
                }
              }
            }
          }
          2 -> {
            val totalPaid = uiState.payments.filter { it.isIncome }.sumOf { it.amount }
            val uziRecords =
              uiState.exams.filter { rec ->
                val title = (rec.serviceName ?: "") + rec.details.joinToString(" ") { it.groupName }
                title.contains("УЗ", ignoreCase = true) || title.contains("ультразвук", ignoreCase = true)
              }

            Card(
              modifier = Modifier.fillMaxWidth(),
              shape = RoundedCornerShape(16.dp),
              colors = CardDefaults.cardColors(containerColor = PureWhite),
              border = BorderStroke(1.dp, BorderSlate),
            ) {
              Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Оплачено в этом филиале", fontSize = 13.sp, color = MutedSlate)
                Text(AlmatyDateUtils.formatKzt(totalPaid), fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, color = DarkTeal)
                Text(
                  "Платежей: ${uiState.payments.size} • Чеков ОФД: ${uiState.checks.size}",
                  fontSize = 13.sp,
                  color = MutedSlate,
                )
              }
            }

            Text("Протоколы УЗИ (${uziRecords.size})", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
            if (uziRecords.isEmpty()) {
              EmptyStateCard(
                icon = Icons.Filled.Favorite,
                title = "УЗИ-протоколы не найдены",
                description = "В выбранном филиале ультразвуковые исследования для этого пациента отсутствуют.",
              )
            } else {
              uziRecords.forEach { rec ->
                Card(
                  modifier = Modifier.fillMaxWidth(),
                  shape = RoundedCornerShape(16.dp),
                  colors = CardDefaults.cardColors(containerColor = PureWhite),
                  border = BorderStroke(1.dp, BorderSlate),
                ) {
                  Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                      Column(modifier = Modifier.weight(1f)) {
                        Text(rec.serviceName ?: "УЗИ", fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = DeepNavy)
                        Text("${rec.doctorName ?: "Специалист"} • ${AlmatyDateUtils.formatDateRu(rec.createdAt)}", fontSize = 12.sp, color = MutedSlate)
                      }
                      StatusPill(labelOverride = "УЗИ", toneOverride = StatusTone.PREPAID)
                    }
                    rec.details.forEach { grp ->
                      Surface(color = CoolAlabaster, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, BorderSlate)) {
                        Column(modifier = Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                          Text(grp.groupName, fontSize = 13.sp, fontWeight = FontWeight.ExtraBold, color = DarkTeal)
                          grp.data.forEach { item ->
                            val prefix = if (!item.label.isNullOrBlank()) "${item.label}: " else ""
                            Text("$prefix${item.value}", fontSize = 13.sp, color = DeepNavy)
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
      Spacer(modifier = Modifier.height(20.dp))
    }
  }
}

@Composable
fun PatientProfileScreen(
  session: AppSession.PatientSession,
  uiState: MyDocUiState,
  viewModel: MyDocViewModel,
) {
  val branchName =
    uiState.branches.firstOrNull { it.id == session.selectedBranchId }?.name
      ?: "Филиал #${session.selectedBranchId}"

  Column(modifier = Modifier.fillMaxSize().background(CoolAlabaster)) {
    ClinicHeader(
      title = "Профиль пациента",
      subtitle = "Личные данные MyDoc",
      badgeText = session.patient.iin.ifBlank { null }?.let { "ИИН $it" },
      branches = uiState.branches,
      selectedBranchId = session.selectedBranchId,
      onSelectBranch = viewModel::selectBranch,
    )

    Column(
      modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
      Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = PureWhite),
        border = BorderStroke(1.dp, BorderSlate),
      ) {
        Column(
          modifier = Modifier.fillMaxWidth().padding(24.dp),
          horizontalAlignment = Alignment.CenterHorizontally,
        ) {
          Box(
            modifier = Modifier.size(64.dp).clip(CircleShape).background(SoftTeal),
            contentAlignment = Alignment.Center,
          ) {
            Icon(Icons.Filled.Person, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(32.dp))
          }
          Spacer(modifier = Modifier.height(10.dp))
          Text(session.patient.fio, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold, color = DeepNavy, textAlign = TextAlign.Center)
          Text("Пациент клиники MyDoc", fontSize = 13.sp, color = MutedSlate)
        }
      }

      Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = PureWhite),
        border = BorderStroke(1.dp, BorderSlate),
      ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
          Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Filled.VerifiedUser, contentDescription = null, tint = DarkTeal)
            Spacer(modifier = Modifier.width(12.dp))
            Column {
              Text("ИИН", fontSize = 12.sp, color = MutedSlate)
              Text(session.patient.iin.ifBlank { "Не указан" }, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
            }
          }
          HorizontalDivider(color = BorderSlate)
          Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Filled.Phone, contentDescription = null, tint = DarkTeal)
            Spacer(modifier = Modifier.width(12.dp))
            Column {
              Text("Телефон", fontSize = 12.sp, color = MutedSlate)
              Text(session.patient.phone.ifBlank { "—" }, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
            }
          }
          HorizontalDivider(color = BorderSlate)
          Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Filled.Apartment, contentDescription = null, tint = DarkTeal)
            Spacer(modifier = Modifier.width(12.dp))
            Column {
              Text("Активный филиал", fontSize = 12.sp, color = MutedSlate)
              Text(branchName, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
            }
          }
        }
      }

      LanguageSwitch(modifier = Modifier.align(Alignment.CenterHorizontally))

      if (!uiState.syncNotice.isNullOrBlank()) {
        val isError = uiState.syncNotice.startsWith("Ошибка")
        Surface(
          color = if (isError) StatusCancelledBg else StatusConfirmedBg,
          shape = RoundedCornerShape(12.dp),
        ) {
          Text(
            uiState.syncNotice,
            color = if (isError) StatusCancelledText else StatusConfirmedText,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.fillMaxWidth().padding(12.dp),
          )
        }
      }

      Button(
        onClick = viewModel::syncAllFromApi,
        enabled = !uiState.syncingAll,
        shape = RoundedCornerShape(12.dp),
        colors = ButtonDefaults.buttonColors(containerColor = SoftTeal, contentColor = DarkTeal),
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("patient_sync_all_button"),
      ) {
        if (uiState.syncingAll) {
          CircularProgressIndicator(modifier = Modifier.size(18.dp), color = DarkTeal, strokeWidth = 2.dp)
          Spacer(modifier = Modifier.width(8.dp))
          Text("Обновляем данные MyDoc...", fontWeight = FontWeight.Bold)
        } else {
          Icon(Icons.Filled.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
          Spacer(modifier = Modifier.width(8.dp))
          Text("Обновить данные MyDoc", fontWeight = FontWeight.Bold)
        }
      }

      Button(
        onClick = viewModel::logout,
        shape = RoundedCornerShape(12.dp),
        colors = ButtonDefaults.buttonColors(containerColor = StatusCancelledBg, contentColor = StatusCancelledText),
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("logout_button"),
      ) {
        Icon(Icons.AutoMirrored.Filled.Logout, contentDescription = null, modifier = Modifier.size(18.dp))
        Spacer(modifier = Modifier.width(8.dp))
        Text("Сменить роль или выйти", fontWeight = FontWeight.Bold)
      }
    }
  }
}
