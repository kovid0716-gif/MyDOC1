package com.example

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.EventAvailable
import androidx.compose.material.icons.filled.FolderShared
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.Person
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.example.model.AppSession
import com.example.ui.DoctorTab
import com.example.ui.MyDocViewModel
import com.example.ui.PatientTab
import com.example.ui.components.SyncBanner
import com.example.ui.screens.BookingScreen
import com.example.ui.screens.DoctorPatientsScreen
import com.example.ui.screens.DoctorProfileScreen
import com.example.ui.screens.DoctorScheduleScreen
import com.example.ui.screens.LoginScreen
import com.example.ui.screens.MedicalRecordScreen
import com.example.ui.screens.PatientDetailDoctorScreen
import com.example.ui.screens.PatientHomeScreen
import com.example.ui.screens.PatientProfileScreen
import com.example.ui.theme.CoolAlabaster
import com.example.ui.theme.DarkTeal
import com.example.ui.theme.MutedSlate
import com.example.ui.theme.MyApplicationTheme
import com.example.ui.theme.PureWhite
import com.example.ui.theme.SoftTeal

class MainActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge()
    setContent {
      MyApplicationTheme {
        val viewModel: MyDocViewModel = viewModel()
        val uiState by viewModel.ui.collectAsStateWithLifecycle()
        val queueState by viewModel.queueState.collectAsStateWithLifecycle()

        val session = uiState.session
        if (session == null) {
          Scaffold(
            modifier = Modifier.fillMaxSize(),
            containerColor = CoolAlabaster,
            contentWindowInsets = WindowInsets.statusBars,
          ) { innerPadding ->
            Column(
              modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .windowInsetsPadding(WindowInsets.navigationBars),
            ) {
              SyncBanner(queueState)
              LoginScreen(
                uiState = uiState,
                onClearError = viewModel::clearAuthError,
                onLoadDoctors = { force -> viewModel.loadDoctorsForLogin(force) },
                onPatientLogin = viewModel::loginPatient,
                onSendWhatsAppCode = viewModel::sendWhatsAppCode,
                onVerifyWhatsAppCode = viewModel::verifyWhatsAppCode,
                onResetWhatsAppOtp = viewModel::resetWhatsAppOtp,
                onDoctorLogin = viewModel::loginDoctor,
              )
            }
          }
        } else if (session is AppSession.DoctorSession && uiState.selectedPatientId != null) {
          Scaffold(
            modifier = Modifier.fillMaxSize(),
            containerColor = CoolAlabaster,
            contentWindowInsets = WindowInsets.statusBars,
          ) { innerPadding ->
            Column(
              modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .windowInsetsPadding(WindowInsets.navigationBars),
            ) {
              SyncBanner(queueState)
              PatientDetailDoctorScreen(
                patientId = uiState.selectedPatientId!!,
                uiState = uiState,
                viewModel = viewModel,
              )
            }
          }
        } else {
          Scaffold(
            modifier = Modifier.fillMaxSize(),
            containerColor = CoolAlabaster,
            contentWindowInsets = WindowInsets.statusBars,
            bottomBar = {
              NavigationBar(
                containerColor = PureWhite,
                windowInsets = WindowInsets.navigationBars,
              ) {
                when (session) {
                  is AppSession.PatientSession -> {
                    val items = listOf(
                      Triple(PatientTab.HOME, "Главная", Icons.Filled.Home),
                      Triple(PatientTab.BOOKING, "Запись", Icons.Filled.EventAvailable),
                      Triple(PatientTab.MEDCARD, "Медкарта", Icons.Filled.FolderShared),
                      Triple(PatientTab.PROFILE, "Профиль", Icons.Filled.Person),
                    )
                    items.forEach { (tab, label, icon) ->
                      val selected = uiState.patientTab == tab
                      NavigationBarItem(
                        selected = selected,
                        onClick = { viewModel.setPatientTab(tab) },
                        icon = { Icon(icon, contentDescription = label) },
                        label = {
                          Text(
                            label,
                            fontSize = 11.sp,
                            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                            maxLines = 1,
                          )
                        },
                        colors = NavigationBarItemDefaults.colors(
                          selectedIconColor = DarkTeal,
                          selectedTextColor = DarkTeal,
                          indicatorColor = SoftTeal,
                          unselectedIconColor = MutedSlate,
                          unselectedTextColor = MutedSlate,
                        ),
                      )
                    }
                  }
                  is AppSession.DoctorSession -> {
                    val items = listOf(
                      Triple(DoctorTab.SCHEDULE, "Расписание", Icons.Filled.CalendarMonth),
                      Triple(DoctorTab.PATIENTS, "Пациенты", Icons.Filled.People),
                      Triple(DoctorTab.PROFILE, "Профиль", Icons.Filled.Person),
                    )
                    items.forEach { (tab, label, icon) ->
                      val selected = uiState.doctorTab == tab
                      NavigationBarItem(
                        selected = selected,
                        onClick = { viewModel.setDoctorTab(tab) },
                        icon = { Icon(icon, contentDescription = label) },
                        label = {
                          Text(
                            label,
                            fontSize = 11.sp,
                            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                            maxLines = 1,
                          )
                        },
                        colors = NavigationBarItemDefaults.colors(
                          selectedIconColor = DarkTeal,
                          selectedTextColor = DarkTeal,
                          indicatorColor = SoftTeal,
                          unselectedIconColor = MutedSlate,
                          unselectedTextColor = MutedSlate,
                        ),
                      )
                    }
                  }
                }
              }
            },
          ) { innerPadding ->
            Column(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
              SyncBanner(queueState)
              Box(modifier = Modifier.weight(1f)) {
                when (session) {
                  is AppSession.PatientSession -> {
                    when (uiState.patientTab) {
                      PatientTab.HOME -> PatientHomeScreen(session, uiState, viewModel)
                      PatientTab.BOOKING -> BookingScreen(session, uiState, viewModel)
                      PatientTab.MEDCARD -> MedicalRecordScreen(session, uiState, viewModel)
                      PatientTab.PROFILE -> PatientProfileScreen(session, uiState, viewModel)
                    }
                  }
                  is AppSession.DoctorSession -> {
                    when (uiState.doctorTab) {
                      DoctorTab.SCHEDULE -> DoctorScheduleScreen(session, uiState, viewModel)
                      DoctorTab.PATIENTS -> DoctorPatientsScreen(session, uiState, viewModel)
                      DoctorTab.PROFILE -> DoctorProfileScreen(session, uiState, viewModel)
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
