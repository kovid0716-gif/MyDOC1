package com.example.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable

private val MyDocLightColorScheme =
  lightColorScheme(
    primary = MedicalTeal,
    onPrimary = PureWhite,
    primaryContainer = SoftTeal,
    onPrimaryContainer = DarkTeal,
    secondary = DarkTeal,
    onSecondary = PureWhite,
    background = CoolAlabaster,
    onBackground = DeepNavy,
    surface = PureWhite,
    onSurface = DeepNavy,
    surfaceVariant = CoolAlabaster,
    onSurfaceVariant = MutedSlate,
    outline = BorderSlate,
    error = StatusCancelledText,
    onError = PureWhite,
    errorContainer = StatusCancelledBg,
    onErrorContainer = StatusCancelledText,
  )

@Composable
fun MyApplicationTheme(content: @Composable () -> Unit) {
  MaterialTheme(
    colorScheme = MyDocLightColorScheme,
    typography = Typography,
    content = content,
  )
}
