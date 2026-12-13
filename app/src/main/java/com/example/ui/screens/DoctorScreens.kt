package com.example.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.Apartment
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.MedicalServices
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.AlmatyDateUtils
import com.example.model.AppSession
import com.example.model.StatusTone
import com.example.ui.MyDocUiState
import com.example.ui.MyDocViewModel
import com.example.ui.components.ClinicHeader
import com.example.ui.components.EmptyStateCard
import com.example.ui.components.StatusPill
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

@Composable
fun DoctorScheduleScreen(
  session: AppSession.DoctorSession,
  uiState: MyDocUiState,
  viewModel: MyDocViewModel,
) {
  val doctorBranches =
    uiState.branches.filter { session.doctor.branchIds.contains(it.id) }.ifEmpty { uiState.branches }
  val days = remember { AlmatyDateUtils.upcomingDays(7) }

  Column(modifier = Modifier.fillMaxSize().background(CoolAlabaster)) {
    ClinicHeader(
      title = session.doctor.fullname,
      subtitle = session.doctor.position ?: "Кабинет врача",
      badgeText = "Врач ID ${session.doctor.id}",
      branches = doctorBranches,
      selectedBranchId = session.selectedBranchId,
      onSelectBranch = viewModel::selectBranch,
    )

    LazyRow(
      modifier = Modifier.fillMaxWidth().background(PureWhite).padding(horizontal = 16.dp, vertical = 10.dp),
      horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      items(days) { d ->
        val active = d.date == uiState.doctorScheduleDay
        FilterChip(
          selected = active,
          onClick = { viewModel.setDoctorScheduleDay(d.date) },
          label = { Text("${d.weekday}, ${d.label}") },
          colors = FilterChipDefaults.filterChipColors(selectedContainerColor = MedicalTeal, selectedLabelColor = PureWhite),
        )
      }
    }
    HorizontalDivider(color = BorderSlate)

    Column(
      modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
      ) {
        Text(
          "Приёмы на ${uiState.doctorScheduleDay}",
          fontSize = 16.sp,
          fontWeight = FontWeight.Bold,
          color = DeepNavy,
        )
        TextButton(
          onClick = { viewModel.refreshDoctorSchedule(forceRefresh = true) },
          modifier = Modifier.testTag("doctor_schedule_refresh_button"),
        ) {
          Icon(Icons.Filled.Refresh, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(16.dp))
          Spacer(modifier = Modifier.width(4.dp))
          Text("Обновить", color = DarkTeal, fontWeight = FontWeight.Bold)
        }
      }

      if (!uiState.doctorError.isNullOrBlank()) {
        Surface(color = StatusCancelledBg, shape = RoundedCornerShape(12.dp)) {
          Text(uiState.doctorError, color = StatusCancelledText, fontSize = 13.sp, modifier = Modifier.fillMaxWidth().padding(12.dp))
        }
      }

      if (uiState.doctorLoading) {
        Box(modifier = Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
          CircularProgressIndicator(color = MedicalTeal)
        }
      } else if (uiState.doctorAppointments.isEmpty()) {
        EmptyStateCard(
          icon = Icons.Filled.CalendarMonth,
          title = "На выбранную дату записей нет",
          description = "Выберите другую дату или переключите филиал в шапке экрана.",
        )
      } else {
        uiState.doctorAppointments.forEach { item ->
          val pid = item.patientId
          Card(
            modifier = Modifier
              .fillMaxWidth()
              .clip(RoundedCornerShape(16.dp))
              .clickable(enabled = pid != null) {
                if (pid != null) viewModel.openDoctorPatient(pid, item.patientName)
              },
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = PureWhite),
            border = BorderStroke(1.dp, BorderSlate),
          ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
              Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Surface(color = SoftTeal, shape = RoundedCornerShape(999.dp)) {
                  Row(modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Filled.Schedule, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(14.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(AlmatyDateUtils.shortTime(item.timeFrom), fontSize = 13.sp, fontWeight = FontWeight.ExtraBold, color = DarkTeal)
                  }
                }
                StatusPill(statusCode = item.status)
              }
              Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.Person, contentDescription = null, tint = MutedSlate, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                  item.patientName ?: "Пациент #${pid ?: "—"}",
                  fontSize = 16.sp,
                  fontWeight = FontWeight.ExtraBold,
                  color = DeepNavy,
                  modifier = Modifier.weight(1f),
                )
                if (pid != null) {
                  Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = MutedSlate)
                }
              }
              Text(item.serviceName ?: "Приём специалиста", fontSize = 13.sp, color = MutedSlate)
            }
          }
        }
      }
    }
  }
}

@Composable
fun DoctorPatientsScreen(
  session: AppSession.DoctorSession,
  uiState: MyDocUiState,
  viewModel: MyDocViewModel,
) {
  var query by remember { mutableStateOf("") }
  val doctorBranches =
    uiState.branches.filter { session.doctor.branchIds.contains(it.id) }.ifEmpty { uiState.branches }

  Column(modifier = Modifier.fillMaxSize().background(CoolAlabaster)) {
    ClinicHeader(
      title = "Пациенты клиники",
      subtitle = "Картотека и протоколы осмотра",
      badgeText = "Врач ID ${session.doctor.id}",
      branches = doctorBranches,
      selectedBranchId = session.selectedBranchId,
      onSelectBranch = viewModel::selectBranch,
    )

    OutlinedTextField(
      value = query,
      onValueChange = { query = it },
      placeholder = { Text("Поиск по ФИО, ИИН или телефону...") },
      leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
      singleLine = true,
      shape = RoundedCornerShape(12.dp),
      modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
    )

    Column(
      modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
      ) {
        Text("База пациентов MyDoc", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = MutedSlate)
        TextButton(
          onClick = { viewModel.loadDoctorPatients(forceRefresh = true) },
          modifier = Modifier.testTag("doctor_patients_refresh_button"),
        ) {
          Icon(Icons.Filled.Refresh, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(16.dp))
          Spacer(modifier = Modifier.width(4.dp))
          Text("Обновить", color = DarkTeal, fontWeight = FontWeight.Bold)
        }
      }
      if (!uiState.doctorError.isNullOrBlank()) {
        Surface(color = StatusCancelledBg, shape = RoundedCornerShape(12.dp)) {
          Text(uiState.doctorError, color = StatusCancelledText, fontSize = 13.sp, modifier = Modifier.fillMaxWidth().padding(12.dp))
        }
      }

      if (uiState.doctorLoading) {
        Box(modifier = Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
          CircularProgressIndicator(color = MedicalTeal)
        }
      } else {
        val filtered = uiState.doctorPatients.filter { p ->
          val q = query.trim().lowercase()
          q.isBlank() ||
            p.fio.lowercase().contains(q) ||
            p.iin.lowercase().contains(q) ||
            p.phone.lowercase().contains(q) ||
            p.id.toString().contains(q)
        }
        if (filtered.isEmpty()) {
          EmptyStateCard(
            icon = Icons.Filled.People,
            title = "Пациенты не найдены",
            description = "Попробуйте изменить запрос.",
          )
        } else {
          filtered.forEach { pat ->
            Card(
              modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .clickable { viewModel.openDoctorPatient(pat.id, pat.fio) },
              shape = RoundedCornerShape(16.dp),
              colors = CardDefaults.cardColors(containerColor = PureWhite),
              border = BorderStroke(1.dp, BorderSlate),
            ) {
              Row(modifier = Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(
                  modifier = Modifier.size(44.dp).clip(CircleShape).background(SoftTeal),
                  contentAlignment = Alignment.Center,
                ) {
                  Icon(Icons.Filled.Person, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(20.dp))
                }
                Spacer(modifier = Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                  Text(pat.fio, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
                  Text(
                    "${pat.iin.ifBlank { null }?.let { "ИИН $it" } ?: "ID ${pat.id}"} • ${pat.phone.ifBlank { "—" }}",
                    fontSize = 12.sp,
                    color = MutedSlate,
                  )
                }
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = MutedSlate)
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
fun PatientDetailDoctorScreen(
  patientId: Int,
  uiState: MyDocUiState,
  viewModel: MyDocViewModel,
) {
  BackHandler { viewModel.closeDoctorPatient() }

  var complaints by remember(patientId) { mutableStateOf("") }
  var objective by remember(patientId) { mutableStateOf("") }
  var diagnosis by remember(patientId) { mutableStateOf("") }
  var recommendations by remember(patientId) { mutableStateOf("") }
  var attachStamp by remember(patientId) { mutableStateOf(true) }
  var savedNotice by remember(patientId) { mutableStateOf(false) }
  var validationError by remember(patientId) { mutableStateOf<String?>(null) }

  Column(modifier = Modifier.fillMaxSize().background(CoolAlabaster)) {
    Row(
      modifier = Modifier.fillMaxWidth().background(PureWhite).padding(horizontal = 8.dp, vertical = 10.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      IconButton(onClick = viewModel::closeDoctorPatient, modifier = Modifier.testTag("doctor_patient_back")) {
        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Назад", tint = DeepNavy)
      }
      Text("Карточка пациента", fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = DeepNavy)
    }
    HorizontalDivider(color = BorderSlate)

    Column(
      modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
      if (uiState.detailLoading) {
        Box(modifier = Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
          CircularProgressIndicator(color = MedicalTeal)
        }
      } else {
        if (!uiState.detailError.isNullOrBlank()) {
          Surface(color = StatusCancelledBg, shape = RoundedCornerShape(12.dp)) {
            Text(uiState.detailError, color = StatusCancelledText, fontSize = 13.sp, modifier = Modifier.fillMaxWidth().padding(12.dp))
          }
        }
        val pat = uiState.selectedPatientProfile
        Card(
          modifier = Modifier.fillMaxWidth(),
          shape = RoundedCornerShape(16.dp),
          colors = CardDefaults.cardColors(containerColor = PureWhite),
          border = BorderStroke(1.dp, BorderSlate),
        ) {
          Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
              pat?.fio ?: uiState.selectedPatientFallbackName ?: "Пациент #$patientId",
              fontSize = 18.sp,
              fontWeight = FontWeight.ExtraBold,
              color = DeepNavy,
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
              Icon(Icons.Filled.VerifiedUser, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(16.dp))
              Spacer(modifier = Modifier.width(6.dp))
              Text("ИИН: ${pat?.iin?.ifBlank { "Не указан" } ?: "Не указан"}", fontSize = 14.sp, color = DeepNavy)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
              Icon(Icons.Filled.Phone, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(16.dp))
              Spacer(modifier = Modifier.width(6.dp))
              Text("Телефон: ${pat?.phone?.ifBlank { "Не указан" } ?: "Не указан"}", fontSize = 14.sp, color = DeepNavy)
            }
          }
        }

        // Protocol Form
        Card(
          modifier = Modifier.fillMaxWidth(),
          shape = RoundedCornerShape(16.dp),
          colors = CardDefaults.cardColors(containerColor = PureWhite),
          border = BorderStroke(1.dp, BorderSlate),
        ) {
          Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Новый протокол осмотра", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
            StatusPill(
              labelOverride = "Локальная заглушка (POST /patient-seeing в разработке API)",
              toneOverride = StatusTone.PENDING,
            )

            OutlinedTextField(
              value = complaints,
              onValueChange = { complaints = it; validationError = null; savedNotice = false },
              label = { Text("Жалобы") },
              minLines = 2,
              shape = RoundedCornerShape(12.dp),
              modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
              value = objective,
              onValueChange = { objective = it; validationError = null; savedNotice = false },
              label = { Text("Объективный осмотр") },
              minLines = 2,
              shape = RoundedCornerShape(12.dp),
              modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
              value = diagnosis,
              onValueChange = { diagnosis = it; validationError = null; savedNotice = false },
              label = { Text("Диагноз") },
              singleLine = true,
              shape = RoundedCornerShape(12.dp),
              modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
              value = recommendations,
              onValueChange = { recommendations = it; validationError = null; savedNotice = false },
              label = { Text("Назначения и рекомендации") },
              minLines = 2,
              shape = RoundedCornerShape(12.dp),
              modifier = Modifier.fillMaxWidth(),
            )

            Surface(
              color = CoolAlabaster,
              shape = RoundedCornerShape(12.dp),
              border = BorderStroke(1.dp, BorderSlate),
            ) {
              Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
              ) {
                Text(
                  "Прикрепить PNG подпись и печать врача",
                  fontSize = 13.sp,
                  fontWeight = FontWeight.Bold,
                  color = DeepNavy,
                  modifier = Modifier.weight(1f),
                )
                Switch(checked = attachStamp, onCheckedChange = { attachStamp = it })
              }
            }

            if (!validationError.isNullOrBlank()) {
              Surface(color = StatusCancelledBg, shape = RoundedCornerShape(10.dp)) {
                Text(
                  validationError!!,
                  color = StatusCancelledText,
                  fontSize = 13.sp,
                  fontWeight = FontWeight.SemiBold,
                  modifier = Modifier.fillMaxWidth().padding(10.dp),
                )
              }
            }

            if (savedNotice) {
              Surface(color = StatusConfirmedBg, shape = RoundedCornerShape(10.dp)) {
                Text(
                  "Протокол сохранён локально и добавлен в историю осмотров.",
                  color = StatusConfirmedText,
                  fontSize = 13.sp,
                  fontWeight = FontWeight.Bold,
                  modifier = Modifier.fillMaxWidth().padding(10.dp),
                )
              }
            }

            Button(
              onClick = {
                if (complaints.isBlank() && objective.isBlank() && diagnosis.isBlank()) {
                  validationError = "Укажите жалобы, объективный осмотр или диагноз перед сохранением."
                  return@Button
                }
                viewModel.saveDoctorLocalProtocol(
                  patientId = patientId,
                  complaints = complaints,
                  objective = objective,
                  diagnosis = diagnosis,
                  recommendations = recommendations,
                  attachSignatureStamp = attachStamp,
                )
                complaints = ""
                objective = ""
                diagnosis = ""
                recommendations = ""
                validationError = null
                savedNotice = true
              },
              shape = RoundedCornerShape(12.dp),
              colors = ButtonDefaults.buttonColors(containerColor = MedicalTeal, contentColor = PureWhite),
              modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("save_protocol_button"),
            ) {
              Icon(Icons.Filled.CheckCircle, contentDescription = null, modifier = Modifier.size(18.dp))
              Spacer(modifier = Modifier.width(6.dp))
              Text("Сохранить протокол", fontWeight = FontWeight.Bold)
            }
          }
        }

        Text("История осмотров (${uiState.selectedPatientHistory.size})", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
        if (uiState.selectedPatientHistory.isEmpty()) {
          EmptyStateCard(
            icon = Icons.Filled.Description,
            title = "Осмотров пока нет",
            description = "Заполните шаблон выше, чтобы добавить первый протокол.",
          )
        } else {
          uiState.selectedPatientHistory.forEach { rec ->
            Card(
              modifier = Modifier.fillMaxWidth(),
              shape = RoundedCornerShape(16.dp),
              colors = CardDefaults.cardColors(containerColor = PureWhite),
              border = BorderStroke(1.dp, BorderSlate),
            ) {
              Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(rec.serviceName ?: "Осмотр специалиста", fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, color = DeepNavy)
                Text("${rec.doctorName ?: "Врач"} • ${rec.createdAt}", fontSize = 12.sp, color = MutedSlate)
                if (rec.isLocalStub) {
                  StatusPill(
                    labelOverride = "Локальная заглушка (POST /patient-seeing в разработке API)",
                    toneOverride = StatusTone.PENDING,
                  )
                }
                rec.details.forEach { grp ->
                  Surface(color = CoolAlabaster, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, BorderSlate)) {
                    Column(modifier = Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                      Text(grp.groupName, fontSize = 13.sp, fontWeight = FontWeight.ExtraBold, color = DarkTeal)
                      grp.data.forEach { d ->
                        Text("${d.label?.let { "$it: " } ?: ""}${d.value}", fontSize = 13.sp, color = DeepNavy)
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
fun DoctorProfileScreen(
  session: AppSession.DoctorSession,
  uiState: MyDocUiState,
  viewModel: MyDocViewModel,
) {
  val doctorBranches =
    uiState.branches.filter { session.doctor.branchIds.contains(it.id) }.ifEmpty { uiState.branches }
  val branchName =
    doctorBranches.firstOrNull { it.id == session.selectedBranchId }?.name
      ?: "Филиал #${session.selectedBranchId}"

  Column(modifier = Modifier.fillMaxSize().background(CoolAlabaster)) {
    ClinicHeader(
      title = "Профиль врача",
      subtitle = "Рабочее пространство клиники",
      badgeText = "ID ${session.doctor.id}",
      branches = doctorBranches,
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
            Icon(Icons.Filled.MedicalServices, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(32.dp))
          }
          Spacer(modifier = Modifier.height(10.dp))
          Text(session.doctor.fullname, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold, color = DeepNavy, textAlign = TextAlign.Center)
          Text(session.doctor.position ?: "Врач-специалист", fontSize = 13.sp, color = MutedSlate)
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
            Icon(Icons.Filled.Apartment, contentDescription = null, tint = DarkTeal)
            Spacer(modifier = Modifier.width(12.dp))
            Column {
              Text("Активный филиал приёма", fontSize = 12.sp, color = MutedSlate)
              Text(branchName, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
            }
          }
          HorizontalDivider(color = BorderSlate)
          Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Filled.MedicalServices, contentDescription = null, tint = DarkTeal)
            Spacer(modifier = Modifier.width(12.dp))
            Column {
              Text("Доступные филиалы (ID)", fontSize = 12.sp, color = MutedSlate)
              Text(session.doctor.branchIds.joinToString(", "), fontSize = 15.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
            }
          }
        }
      }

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
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("doctor_sync_all_button"),
      ) {
        if (uiState.syncingAll) {
          CircularProgressIndicator(modifier = Modifier.size(18.dp), color = DarkTeal, strokeWidth = 2.dp)
          Spacer(modifier = Modifier.width(8.dp))
          Text("Синхронизация с api.my-doc.kz...", fontWeight = FontWeight.Bold)
        } else {
          Icon(Icons.Filled.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
          Spacer(modifier = Modifier.width(8.dp))
          Text("Подтянуть обновления с API MyDoc", fontWeight = FontWeight.Bold)
        }
      }

      Button(
        onClick = viewModel::logout,
        shape = RoundedCornerShape(12.dp),
        colors = ButtonDefaults.buttonColors(containerColor = StatusCancelledBg, contentColor = StatusCancelledText),
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("doctor_logout_button"),
      ) {
        Icon(Icons.AutoMirrored.Filled.Logout, contentDescription = null, modifier = Modifier.size(18.dp))
        Spacer(modifier = Modifier.width(8.dp))
        Text("Сменить роль или выйти", fontWeight = FontWeight.Bold)
      }
    }
  }
}
