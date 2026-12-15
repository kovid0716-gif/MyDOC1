package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Apartment
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.example.data.AlmatyDateUtils
import com.example.data.BookingAvailabilityResult
import com.example.data.QueueState
import com.example.model.AppointmentJournalItem
import com.example.model.BookingSlot
import com.example.model.Branch
import com.example.model.StatusTone
import com.example.model.statusMetaFor
import com.example.ui.i18n.Localization
import com.example.ui.i18n.Text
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
import com.example.ui.theme.StatusPrepaidBg
import com.example.ui.theme.StatusPrepaidText

@Composable
fun SyncBanner(queueState: QueueState) {
  if (!queueState.isSyncing) return
  Row(
    modifier = Modifier
      .fillMaxWidth()
      .background(SoftTeal)
      .padding(horizontal = 16.dp, vertical = 6.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.Center,
  ) {
    CircularProgressIndicator(
      modifier = Modifier.size(14.dp),
      strokeWidth = 2.dp,
      color = DarkTeal,
    )
    Spacer(modifier = Modifier.width(8.dp))
    Text(
      text =
        if (queueState.pendingCount > 1) {
          "Синхронизация с MyDoc... (в очереди: ${queueState.pendingCount})"
        } else {
          "Синхронизация с MyDoc..."
        },
      fontSize = 12.sp,
      fontWeight = FontWeight.SemiBold,
      color = DarkTeal,
    )
  }
}

@Composable
fun StatusPill(
  statusCode: Int? = null,
  labelOverride: String? = null,
  toneOverride: StatusTone? = null,
) {
  val meta = statusCode?.let { statusMetaFor(it) }
  val label = labelOverride ?: meta?.label ?: "Статус"
  val tone = toneOverride ?: meta?.tone ?: StatusTone.CONFIRMED
  val (bg, fg) =
    when (tone) {
      StatusTone.CONFIRMED -> StatusConfirmedBg to StatusConfirmedText
      StatusTone.PENDING -> StatusPendingBg to StatusPendingText
      StatusTone.PREPAID -> StatusPrepaidBg to StatusPrepaidText
      StatusTone.CANCELLED -> StatusCancelledBg to StatusCancelledText
    }
  Surface(
    color = bg,
    shape = RoundedCornerShape(999.dp),
  ) {
    Text(
      text = label,
      color = fg,
      fontSize = 12.sp,
      fontWeight = FontWeight.Bold,
      modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
    )
  }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ClinicHeader(
  title: String,
  subtitle: String? = null,
  badgeText: String? = null,
  branches: List<Branch>,
  selectedBranchId: Int,
  onSelectBranch: (Int) -> Unit,
) {
  var showSheet by remember { mutableStateOf(false) }
  val activeBranch =
    branches.firstOrNull { it.id == selectedBranchId }
      ?: branches.firstOrNull()
      ?: Branch(selectedBranchId, "Филиал #$selectedBranchId")

  Column(
    modifier = Modifier
      .fillMaxWidth()
      .background(PureWhite)
      .padding(horizontal = 16.dp, vertical = 12.dp),
  ) {
    Row(
      modifier = Modifier.fillMaxWidth(),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.SpaceBetween,
    ) {
      Column(modifier = Modifier.weight(1f)) {
        Text(
          text = title,
          fontSize = 19.sp,
          fontWeight = FontWeight.ExtraBold,
          color = DeepNavy,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis,
        )
        if (!subtitle.isNullOrBlank()) {
          Text(
            text = subtitle,
            fontSize = 13.sp,
            color = MutedSlate,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
          )
        }
      }
      if (!badgeText.isNullOrBlank()) {
        Spacer(modifier = Modifier.width(8.dp))
        Surface(color = SoftTeal, shape = RoundedCornerShape(999.dp)) {
          Text(
            text = badgeText,
            color = DarkTeal,
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
          )
        }
      }
    }

    Spacer(modifier = Modifier.height(10.dp))

    Surface(
      modifier = Modifier
        .fillMaxWidth()
        .clip(RoundedCornerShape(12.dp))
        .clickable { showSheet = true },
      color = CoolAlabaster,
      shape = RoundedCornerShape(12.dp),
      border = BorderStroke(1.dp, BorderSlate),
    ) {
      Row(
        modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Icon(
          imageVector = Icons.Filled.Apartment,
          contentDescription = Localization.tr("Выбрать филиал"),
          tint = DarkTeal,
          modifier = Modifier.size(18.dp),
        )
        Spacer(modifier = Modifier.width(10.dp))
        Column(modifier = Modifier.weight(1f)) {
          Text("Клиника / филиал", fontSize = 11.sp, color = MutedSlate)
          Text(
            text = activeBranch.name,
            fontSize = 14.sp,
            fontWeight = FontWeight.Bold,
            color = DeepNavy,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
          )
        }
        Icon(
          imageVector = Icons.Filled.KeyboardArrowDown,
          contentDescription = null,
          tint = MutedSlate,
        )
      }
    }
  }
  HorizontalDivider(color = BorderSlate)

  if (showSheet) {
    ModalBottomSheet(
      onDismissRequest = { showSheet = false },
      containerColor = PureWhite,
    ) {
      Column(modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
        Text("Выберите филиал", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = DeepNavy)
        Text(
          "Записи и осмотры показываются по выбранному филиалу.",
          fontSize = 13.sp,
          color = MutedSlate,
          modifier = Modifier.padding(top = 4.dp, bottom = 14.dp),
        )
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
          items(branches) { branch ->
            val selected = branch.id == selectedBranchId
            Surface(
              modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .clickable {
                  onSelectBranch(branch.id)
                  showSheet = false
                },
              color = if (selected) SoftTeal else PureWhite,
              shape = RoundedCornerShape(14.dp),
              border = BorderStroke(1.dp, if (selected) MedicalTeal else BorderSlate),
            ) {
              Row(
                modifier = Modifier.padding(14.dp),
                verticalAlignment = Alignment.CenterVertically,
              ) {
                Column(modifier = Modifier.weight(1f)) {
                  Text(
                    branch.name,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (selected) DarkTeal else DeepNavy,
                  )
                  if (!branch.address.isNullOrBlank()) {
                    Text(branch.address, fontSize = 12.sp, color = MutedSlate)
                  }
                }
                if (selected) {
                  Icon(Icons.Filled.Check, contentDescription = null, tint = DarkTeal)
                }
              }
            }
          }
        }
        Spacer(modifier = Modifier.height(24.dp))
      }
    }
  }
}

@Composable
fun EmptyStateCard(
  icon: ImageVector,
  title: String,
  description: String,
  actionLabel: String? = null,
  onAction: (() -> Unit)? = null,
) {
  Card(
    modifier = Modifier.fillMaxWidth(),
    shape = RoundedCornerShape(16.dp),
    colors = CardDefaults.cardColors(containerColor = PureWhite),
    border = BorderStroke(1.dp, BorderSlate),
  ) {
    Column(
      modifier = Modifier
        .fillMaxWidth()
        .padding(horizontal = 20.dp, vertical = 28.dp),
      horizontalAlignment = Alignment.CenterHorizontally,
    ) {
      Box(
        modifier = Modifier
          .size(56.dp)
          .clip(CircleShape)
          .background(SoftTeal),
        contentAlignment = Alignment.Center,
      ) {
        Icon(icon, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(28.dp))
      }
      Spacer(modifier = Modifier.height(12.dp))
      Text(title, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = DeepNavy, textAlign = TextAlign.Center)
      Spacer(modifier = Modifier.height(6.dp))
      Text(description, fontSize = 13.sp, color = MutedSlate, textAlign = TextAlign.Center)
      if (actionLabel != null && onAction != null) {
        Spacer(modifier = Modifier.height(16.dp))
        Button(
          onClick = onAction,
          shape = RoundedCornerShape(12.dp),
          colors = ButtonDefaults.buttonColors(containerColor = SoftTeal, contentColor = DarkTeal),
        ) {
          Text(actionLabel, fontWeight = FontWeight.Bold)
        }
      }
    }
  }
}

/** Одна запись журнала MyDoc: услуга, врач, время, статус и стоимость. */
@Composable
fun VisitCard(
  visit: AppointmentJournalItem,
  header: @Composable () -> Unit = {},
  actions: @Composable () -> Unit = {},
) {
  Card(
    modifier = Modifier.fillMaxWidth(),
    shape = RoundedCornerShape(16.dp),
    colors = CardDefaults.cardColors(containerColor = PureWhite),
    border = BorderStroke(1.dp, BorderSlate),
  ) {
    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
      header()
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
      ) {
        if (visit.isCancelled) {
          StatusPill(labelOverride = "Отменена", toneOverride = StatusTone.CANCELLED)
        } else {
          StatusPill(statusCode = visit.status)
        }
        Text("№${visit.id}", fontSize = 12.sp, color = MutedSlate)
      }
      Text(
        visit.serviceName ?: "Услуга не указана",
        fontSize = 16.sp,
        fontWeight = FontWeight.ExtraBold,
        color = DeepNavy,
      )
      Text(
        "${AlmatyDateUtils.formatDateRu(visit.day)}, ${visit.timeFrom}" + visit.timeTo?.let { "–$it" }.orEmpty(),
        fontSize = 14.sp,
        fontWeight = FontWeight.Bold,
        color = DarkTeal,
      )
      Text(visit.doctorName ?: "Врач №${visit.masterId ?: "—"}", fontSize = 14.sp, color = MutedSlate)
      if (visit.price != null) {
        Text(AlmatyDateUtils.formatKzt(visit.price), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
      }
      actions()
    }
  }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun RescheduleDialog(
  appointment: AppointmentJournalItem,
  onLoadSlots: suspend (day: String) -> Result<BookingAvailabilityResult>,
  onDismiss: () -> Unit,
  onConfirm: (day: String, timeFrom: String, onError: (String) -> Unit) -> Unit,
) {
  val days = remember { AlmatyDateUtils.upcomingDays(7) }
  var selectedDay by remember { mutableStateOf(days.first().date) }
  var availableDates by remember { mutableStateOf<List<String>>(emptyList()) }
  var slots by remember { mutableStateOf<List<BookingSlot>>(emptyList()) }
  var loadingSlots by remember { mutableStateOf(true) }
  var selectedTime by remember { mutableStateOf<String?>(null) }
  var submitting by remember { mutableStateOf(false) }
  var errorMsg by remember { mutableStateOf<String?>(null) }

  LaunchedEffect(appointment.id, selectedDay) {
    loadingSlots = true
    selectedTime = null
    errorMsg = null
    onLoadSlots(selectedDay)
      .onSuccess {
        availableDates = it.availableDates
        slots = it.slots
        // Сегодня времени нет — сразу открываем ближайший доступный день.
        val nearest = it.availableDates.firstOrNull()
        if (it.slots.isEmpty() && selectedDay == days.first().date && nearest != null && nearest > selectedDay) {
          selectedDay = nearest
          return@LaunchedEffect
        }
      }
      .onFailure {
        slots = emptyList()
        errorMsg = it.message ?: "Не удалось загрузить свободные слоты"
      }
    loadingSlots = false
  }

  Dialog(onDismissRequest = onDismiss) {
    Card(
      shape = RoundedCornerShape(20.dp),
      colors = CardDefaults.cardColors(containerColor = PureWhite),
    ) {
      Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Перенос записи", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = DeepNavy)
        Text(
          "${appointment.serviceName ?: "Приём специалиста"} • ${appointment.doctorName ?: "Врач"}",
          fontSize = 13.sp,
          color = MutedSlate,
        )
        Text("Выберите дату:", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          val dates = availableDates.take(14).ifEmpty { days.map { it.date } }
          items((dates + selectedDay).distinct().sorted()) { date ->
            val active = date == selectedDay
            FilterChip(
              selected = active,
              onClick = { selectedDay = date },
              label = { Text(AlmatyDateUtils.dayChipLabel(date)) },
              colors = FilterChipDefaults.filterChipColors(
                selectedContainerColor = MedicalTeal,
                selectedLabelColor = PureWhite,
              ),
            )
          }
        }
        Text("Свободное время:", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
        if (loadingSlots) {
          Box(modifier = Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(color = MedicalTeal, modifier = Modifier.size(24.dp))
          }
        } else if (slots.isEmpty()) {
          Text(
            "На выбранную дату свободного времени нет.",
            fontSize = 13.sp,
            color = MutedSlate,
          )
        } else {
          FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
          ) {
            slots.forEach { slot ->
              val active = selectedTime == slot.timeFrom
              FilterChip(
                selected = active,
                onClick = { selectedTime = slot.timeFrom },
                label = { Text(AlmatyDateUtils.shortTime(slot.timeFrom)) },
                colors = FilterChipDefaults.filterChipColors(
                  selectedContainerColor = SoftTeal,
                  selectedLabelColor = DarkTeal,
                ),
              )
            }
          }
        }
        if (!errorMsg.isNullOrBlank()) {
          Text(errorMsg!!, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = StatusCancelledText)
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          Button(
            onClick = onDismiss,
            enabled = !submitting,
            modifier = Modifier.weight(1f),
            shape = RoundedCornerShape(12.dp),
            colors = ButtonDefaults.buttonColors(containerColor = CoolAlabaster, contentColor = DeepNavy),
          ) {
            Text("Отмена")
          }
          Button(
            onClick = {
              selectedTime?.let { time ->
                submitting = true
                errorMsg = null
                onConfirm(selectedDay, time) { err ->
                  submitting = false
                  errorMsg = err
                }
              }
            },
            enabled = selectedTime != null && !submitting,
            modifier = Modifier.weight(1f),
            shape = RoundedCornerShape(12.dp),
            colors = ButtonDefaults.buttonColors(containerColor = MedicalTeal, contentColor = PureWhite),
          ) {
            if (submitting) {
              CircularProgressIndicator(modifier = Modifier.size(18.dp), color = PureWhite, strokeWidth = 2.dp)
            } else {
              Text("Перенести")
            }
          }
        }
      }
    }
  }
}
