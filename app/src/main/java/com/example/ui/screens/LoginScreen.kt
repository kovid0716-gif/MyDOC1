package com.example.ui.screens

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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Apartment
import androidx.compose.material.icons.filled.Chat
import androidx.compose.material.icons.filled.Key
import androidx.compose.material.icons.filled.LocalHospital
import androidx.compose.material.icons.filled.MedicalServices
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.AlmatyDateUtils
import com.example.model.DoctorUser
import com.example.ui.MyDocUiState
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

private enum class PatientAuthMode { PHONE_PASSWORD, IIN_PASSWORD, WHATSAPP_OTP }

@Composable
fun LoginScreen(
  uiState: MyDocUiState,
  onClearError: () -> Unit,
  onLoadDoctors: (forceRefresh: Boolean) -> Unit,
  onPatientLogin: (modePhone: Boolean, phone: String, iin: String, password: String) -> Unit,
  onSendWhatsAppCode: (phone: String) -> Unit,
  onVerifyWhatsAppCode: (code: String) -> Unit,
  onResetWhatsAppOtp: () -> Unit,
  onDoctorLogin: (DoctorUser) -> Unit,
) {
  var isPatientRole by remember { mutableStateOf(true) }
  var authMode by remember { mutableStateOf(PatientAuthMode.PHONE_PASSWORD) }
  var phone by remember { mutableStateOf("+7 777 788 8888") }
  var iin by remember { mutableStateOf("") }
  var password by remember { mutableStateOf("n65E7759") }
  var whatsAppCode by remember { mutableStateOf("") }
  var doctorQuery by remember { mutableStateOf("") }

  LaunchedEffect(isPatientRole) {
    if (!isPatientRole) onLoadDoctors(false)
  }

  Column(
    modifier = Modifier
      .fillMaxSize()
      .background(CoolAlabaster)
      .verticalScroll(rememberScrollState())
      .padding(20.dp),
    verticalArrangement = Arrangement.spacedBy(16.dp),
  ) {
    Column(
      modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
      horizontalAlignment = Alignment.CenterHorizontally,
    ) {
      Box(
        modifier = Modifier
          .size(60.dp)
          .clip(RoundedCornerShape(18.dp))
          .background(MedicalTeal),
        contentAlignment = Alignment.Center,
      ) {
        Icon(
          imageVector = Icons.Filled.LocalHospital,
          contentDescription = "MyDoc",
          tint = PureWhite,
          modifier = Modifier.size(30.dp),
        )
      }
      Spacer(modifier = Modifier.height(10.dp))
      Text("MyDoc", fontSize = 28.sp, fontWeight = FontWeight.ExtraBold, color = DeepNavy)
      Text("Единая медицинская платформа • Казахстан", fontSize = 13.sp, color = MutedSlate)
    }

    // Role switch
    Surface(
      shape = RoundedCornerShape(14.dp),
      color = PureWhite,
      border = BorderStroke(1.dp, BorderSlate),
    ) {
      Row(modifier = Modifier.fillMaxWidth().padding(4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Surface(
          modifier = Modifier
            .weight(1f)
            .heightIn(min = 48.dp)
            .clip(RoundedCornerShape(10.dp))
            .clickable {
              isPatientRole = true
              onClearError()
            }
            .testTag("role_patient_tab"),
          color = if (isPatientRole) MedicalTeal else PureWhite,
          shape = RoundedCornerShape(10.dp),
        ) {
          Row(
            modifier = Modifier.fillMaxWidth().padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
          ) {
            Icon(Icons.Filled.Person, contentDescription = null, tint = if (isPatientRole) PureWhite else MutedSlate, modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(6.dp))
            Text("Я пациент", fontWeight = FontWeight.Bold, color = if (isPatientRole) PureWhite else MutedSlate)
          }
        }

        Surface(
          modifier = Modifier
            .weight(1f)
            .heightIn(min = 48.dp)
            .clip(RoundedCornerShape(10.dp))
            .clickable {
              isPatientRole = false
              onClearError()
            }
            .testTag("role_doctor_tab"),
          color = if (!isPatientRole) MedicalTeal else PureWhite,
          shape = RoundedCornerShape(10.dp),
        ) {
          Row(
            modifier = Modifier.fillMaxWidth().padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
          ) {
            Icon(Icons.Filled.MedicalServices, contentDescription = null, tint = if (!isPatientRole) PureWhite else MutedSlate, modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(6.dp))
            Text("Я врач", fontWeight = FontWeight.Bold, color = if (!isPatientRole) PureWhite else MutedSlate)
          }
        }
      }
    }

    if (isPatientRole) {
      Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = PureWhite),
        border = BorderStroke(1.dp, BorderSlate),
      ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
          Text("Вход в кабинет пациента", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = DeepNavy)

          Surface(color = CoolAlabaster, shape = RoundedCornerShape(10.dp)) {
            Row(modifier = Modifier.fillMaxWidth().padding(4.dp)) {
              Surface(
                modifier = Modifier
                  .weight(1f)
                  .clip(RoundedCornerShape(8.dp))
                  .clickable {
                    authMode = PatientAuthMode.PHONE_PASSWORD
                    onClearError()
                  }
                  .testTag("login_by_phone_tab"),
                color = if (authMode == PatientAuthMode.PHONE_PASSWORD) PureWhite else CoolAlabaster,
                shape = RoundedCornerShape(8.dp),
              ) {
                Box(modifier = Modifier.padding(vertical = 10.dp), contentAlignment = Alignment.Center) {
                  Text(
                    "Телефон",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (authMode == PatientAuthMode.PHONE_PASSWORD) DarkTeal else MutedSlate,
                  )
                }
              }
              Surface(
                modifier = Modifier
                  .weight(1f)
                  .clip(RoundedCornerShape(8.dp))
                  .clickable {
                    authMode = PatientAuthMode.IIN_PASSWORD
                    onClearError()
                  }
                  .testTag("login_by_iin_tab"),
                color = if (authMode == PatientAuthMode.IIN_PASSWORD) PureWhite else CoolAlabaster,
                shape = RoundedCornerShape(8.dp),
              ) {
                Box(modifier = Modifier.padding(vertical = 10.dp), contentAlignment = Alignment.Center) {
                  Text(
                    "ИИН",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (authMode == PatientAuthMode.IIN_PASSWORD) DarkTeal else MutedSlate,
                  )
                }
              }
              Surface(
                modifier = Modifier
                  .weight(1f)
                  .clip(RoundedCornerShape(8.dp))
                  .clickable {
                    authMode = PatientAuthMode.WHATSAPP_OTP
                    onClearError()
                  }
                  .testTag("login_by_whatsapp_tab"),
                color = if (authMode == PatientAuthMode.WHATSAPP_OTP) PureWhite else CoolAlabaster,
                shape = RoundedCornerShape(8.dp),
              ) {
                Box(modifier = Modifier.padding(vertical = 10.dp), contentAlignment = Alignment.Center) {
                  Text(
                    "WhatsApp",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (authMode == PatientAuthMode.WHATSAPP_OTP) DarkTeal else MutedSlate,
                  )
                }
              }
            }
          }

          if (authMode == PatientAuthMode.WHATSAPP_OTP) {
            if (uiState.whatsAppCodeSentTo == null) {
              OutlinedTextField(
                value = phone,
                onValueChange = { phone = it },
                label = { Text("Номер WhatsApp") },
                leadingIcon = { Icon(Icons.Filled.Phone, contentDescription = null) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth().testTag("whatsapp_phone_input"),
              )

              if (!uiState.authError.isNullOrBlank()) {
                Surface(color = StatusCancelledBg, shape = RoundedCornerShape(10.dp)) {
                  Text(
                    uiState.authError,
                    color = StatusCancelledText,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                  )
                }
              }

              Button(
                onClick = {
                  whatsAppCode = ""
                  onSendWhatsAppCode(phone)
                },
                enabled = !uiState.authLoading,
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = MedicalTeal, contentColor = PureWhite),
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("send_whatsapp_code_button"),
              ) {
                if (uiState.authLoading) {
                  CircularProgressIndicator(modifier = Modifier.size(20.dp), color = PureWhite, strokeWidth = 2.dp)
                } else {
                  Icon(Icons.Filled.Chat, contentDescription = null, modifier = Modifier.size(18.dp))
                  Spacer(modifier = Modifier.width(8.dp))
                  Text("Отправить код в WhatsApp", fontWeight = FontWeight.Bold, fontSize = 15.sp)
                }
              }
            } else {
              if (!uiState.whatsAppSuccessNotice.isNullOrBlank()) {
                Surface(color = StatusConfirmedBg, shape = RoundedCornerShape(10.dp)) {
                  Text(
                    uiState.whatsAppSuccessNotice,
                    color = StatusConfirmedText,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                  )
                }
              }

              OutlinedTextField(
                value = whatsAppCode,
                onValueChange = { whatsAppCode = AlmatyDateUtils.normalizeDigits(it).take(6) },
                label = { Text("6-значный код из WhatsApp") },
                leadingIcon = { Icon(Icons.Filled.Key, contentDescription = null) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth().testTag("whatsapp_otp_input"),
              )

              if (!uiState.authError.isNullOrBlank()) {
                Surface(color = StatusCancelledBg, shape = RoundedCornerShape(10.dp)) {
                  Text(
                    uiState.authError,
                    color = StatusCancelledText,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                  )
                }
              }

              Button(
                onClick = { onVerifyWhatsAppCode(whatsAppCode) },
                enabled = !uiState.authLoading && whatsAppCode.length == 6,
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = MedicalTeal, contentColor = PureWhite),
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("verify_whatsapp_code_button"),
              ) {
                if (uiState.authLoading) {
                  CircularProgressIndicator(modifier = Modifier.size(20.dp), color = PureWhite, strokeWidth = 2.dp)
                } else {
                  Text("Подтвердить и войти", fontWeight = FontWeight.Bold, fontSize = 15.sp)
                }
              }

              Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
              ) {
                TextButton(
                  onClick = {
                    whatsAppCode = ""
                    onResetWhatsAppOtp()
                  },
                ) {
                  Text("Изменить номер", color = MutedSlate, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                }
                TextButton(
                  onClick = {
                    whatsAppCode = ""
                    onSendWhatsAppCode(phone)
                  },
                  enabled = !uiState.authLoading && uiState.whatsAppResendSeconds == 0,
                ) {
                  Text(
                    if (uiState.whatsAppResendSeconds > 0) {
                      "Повторить через ${uiState.whatsAppResendSeconds} с"
                    } else {
                      "Отправить повторно"
                    },
                    color = if (uiState.whatsAppResendSeconds == 0) DarkTeal else MutedSlate,
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.sp,
                  )
                }
              }
            }
          } else {
            if (authMode == PatientAuthMode.PHONE_PASSWORD) {
              OutlinedTextField(
                value = phone,
                onValueChange = { phone = it },
                label = { Text("Номер телефона") },
                leadingIcon = { Icon(Icons.Filled.Phone, contentDescription = null) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth().testTag("patient_phone_input"),
              )
            } else {
              OutlinedTextField(
                value = iin,
                onValueChange = { iin = AlmatyDateUtils.normalizeDigits(it).take(12) },
                label = { Text("ИИН пациента (12 цифр)") },
                leadingIcon = { Icon(Icons.Filled.VerifiedUser, contentDescription = null) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth().testTag("patient_iin_input"),
              )
            }

            OutlinedTextField(
              value = password,
              onValueChange = { password = it },
              label = { Text("Пароль") },
              leadingIcon = { Icon(Icons.Filled.Key, contentDescription = null) },
              visualTransformation = PasswordVisualTransformation(),
              singleLine = true,
              shape = RoundedCornerShape(12.dp),
              modifier = Modifier.fillMaxWidth().testTag("patient_password_input"),
            )

            if (!uiState.authError.isNullOrBlank()) {
              Surface(color = StatusCancelledBg, shape = RoundedCornerShape(10.dp)) {
                Text(
                  uiState.authError,
                  color = StatusCancelledText,
                  fontSize = 13.sp,
                  fontWeight = FontWeight.SemiBold,
                  modifier = Modifier.fillMaxWidth().padding(12.dp),
                )
              }
            }

            Button(
              onClick = { onPatientLogin(authMode == PatientAuthMode.PHONE_PASSWORD, phone, iin, password) },
              enabled = !uiState.authLoading,
              shape = RoundedCornerShape(12.dp),
              colors = ButtonDefaults.buttonColors(containerColor = MedicalTeal, contentColor = PureWhite),
              modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("patient_login_button"),
            ) {
              if (uiState.authLoading) {
                CircularProgressIndicator(modifier = Modifier.size(20.dp), color = PureWhite, strokeWidth = 2.dp)
              } else {
                Text("Войти как пациент", fontWeight = FontWeight.Bold, fontSize = 15.sp)
              }
            }

            OutlinedButton(
              onClick = {
                authMode = PatientAuthMode.PHONE_PASSWORD
                phone = "+7 777 788 8888"
                password = "n65E7759"
                onClearError()
              },
              shape = RoundedCornerShape(12.dp),
              border = BorderStroke(1.dp, BorderSlate),
              modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("reset_moderator_button"),
            ) {
              Icon(Icons.Filled.Refresh, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(16.dp))
              Spacer(modifier = Modifier.width(6.dp))
              Text("Сбросить / Заполнить тестовый вход MD", color = DarkTeal, fontWeight = FontWeight.Bold, fontSize = 13.sp)
            }

            Surface(
              color = CoolAlabaster,
              shape = RoundedCornerShape(12.dp),
              border = BorderStroke(1.dp, BorderSlate),
            ) {
              Column(modifier = Modifier.fillMaxWidth().padding(12.dp)) {
                Text("Тестовый аккаунт модератора", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
                Text("Телефон: +7 777 788 8888 • Пароль: n65E7759", fontSize = 12.sp, color = MutedSlate)
              }
            }
          }
        }
      }
    } else {
      Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = PureWhite),
        border = BorderStroke(1.dp, BorderSlate),
      ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
          Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
          ) {
            Text("Выбор врача клиники", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = DeepNavy)
            TextButton(
              onClick = { onLoadDoctors(true) },
              modifier = Modifier.testTag("refresh_doctors_login_button"),
            ) {
              Text("Обновить", color = MedicalTeal, fontWeight = FontWeight.Bold)
            }
          }

          OutlinedTextField(
            value = doctorQuery,
            onValueChange = { doctorQuery = it },
            placeholder = { Text("Поиск по ФИО, логину или ID...") },
            leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier.fillMaxWidth().testTag("doctor_search_input"),
          )

          if (!uiState.authError.isNullOrBlank()) {
            Surface(color = StatusCancelledBg, shape = RoundedCornerShape(10.dp)) {
              Text(
                uiState.authError,
                color = StatusCancelledText,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.fillMaxWidth().padding(12.dp),
              )
            }
          }

          if (uiState.loadingDoctors) {
            Box(modifier = Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
              CircularProgressIndicator(color = MedicalTeal)
            }
          } else {
            val filtered = uiState.doctors.filter { doc ->
              val q = doctorQuery.trim().lowercase()
              q.isBlank() ||
                doc.fullname.lowercase().contains(q) ||
                doc.id.toString().contains(q) ||
                (doc.position ?: "").lowercase().contains(q)
            }
            filtered.forEach { doc ->
              Surface(
                modifier = Modifier
                  .fillMaxWidth()
                  .clip(RoundedCornerShape(14.dp))
                  .clickable { onDoctorLogin(doc) }
                  .testTag("doctor_card_${doc.id}"),
                color = CoolAlabaster,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.dp, BorderSlate),
              ) {
                Row(
                  modifier = Modifier.padding(12.dp),
                  verticalAlignment = Alignment.CenterVertically,
                ) {
                  Box(
                    modifier = Modifier.size(44.dp).clip(CircleShape).background(SoftTeal),
                    contentAlignment = Alignment.Center,
                  ) {
                    Icon(Icons.Filled.MedicalServices, contentDescription = null, tint = DarkTeal, modifier = Modifier.size(20.dp))
                  }
                  Spacer(modifier = Modifier.width(12.dp))
                  Column(modifier = Modifier.weight(1f)) {
                    Text(doc.fullname, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = DeepNavy)
                    Text("${doc.position ?: "Врач"} • ID ${doc.id}", fontSize = 12.sp, color = MutedSlate)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                      Icon(Icons.Filled.Apartment, contentDescription = null, tint = MutedSlate, modifier = Modifier.size(12.dp))
                      Spacer(modifier = Modifier.width(4.dp))
                      Text("Филиалы: ${doc.branchIds.joinToString(", ")}", fontSize = 11.sp, color = MutedSlate)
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
