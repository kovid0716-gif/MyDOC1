package com.example.data

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone

data class DayChipOption(
  val date: String,
  val label: String,
  val weekday: String,
)

object AlmatyDateUtils {
  private val almatyTz: TimeZone = TimeZone.getTimeZone("GMT+05:00")

  private val weekdaysRu = listOf("Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб")
  private val monthsRu =
    listOf("янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек")

  fun formatAlmatyDate(date: Date = Date()): String {
    val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US)
    sdf.timeZone = almatyTz
    return sdf.format(date)
  }

  fun formatAlmatyDateTime(date: Date = Date()): String {
    val sdf = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US)
    sdf.timeZone = almatyTz
    return sdf.format(date)
  }

  fun formatUnixDayToAlmaty(unixSeconds: Long): String {
    if (unixSeconds <= 0L) return ""
    return formatAlmatyDate(Date(unixSeconds * 1000L))
  }

  fun formatSecondsOfDay(seconds: Int): String {
    val safe = seconds.coerceAtLeast(0)
    val h = (safe / 3600) % 24
    val m = (safe % 3600) / 60
    return String.format(Locale.US, "%02d:%02d", h, m)
  }

  fun upcomingDays(count: Int = 7): List<DayChipOption> {
    val cal = Calendar.getInstance(almatyTz)
    val result = mutableListOf<DayChipOption>()
    for (i in 0 until count) {
      val dateStr = formatAlmatyDate(cal.time)
      val dayOfMonth = cal.get(Calendar.DAY_OF_MONTH)
      val monthIdx = cal.get(Calendar.MONTH)
      val dowIdx = cal.get(Calendar.DAY_OF_WEEK) - 1
      val weekday =
        when (i) {
          0 -> "Сегодня"
          1 -> "Завтра"
          else -> weekdaysRu.getOrElse(dowIdx) { "" }
        }
      result.add(
        DayChipOption(
          date = dateStr,
          label = "$dayOfMonth ${monthsRu.getOrElse(monthIdx) { "" }}",
          weekday = weekday,
        )
      )
      cal.add(Calendar.DAY_OF_MONTH, 1)
    }
    return result
  }

  fun normalizeDigits(input: String): String = input.filter { it.isDigit() }

  fun normalizeTimeToHHMMSS(time: String): String {
    val trimmed = time.trim()
    return when {
      Regex("^\\d{2}:\\d{2}:\\d{2}$").matches(trimmed) -> trimmed
      Regex("^\\d{2}:\\d{2}$").matches(trimmed) -> "$trimmed:00"
      else -> trimmed
    }
  }

  fun parseTimeToSecondsOfDay(time: String?): Int? {
    if (time.isNullOrBlank()) return null
    val match = Regex("(\\d{1,2}):(\\d{2})(?::(\\d{2}))?").find(time.trim()) ?: return null
    val h = match.groupValues[1].toIntOrNull() ?: return null
    val m = match.groupValues[2].toIntOrNull() ?: return null
    val s = match.groupValues.getOrNull(3)?.toIntOrNull() ?: 0
    if (h !in 0..23 || m !in 0..59 || s !in 0..59) return null
    return h * 3600 + m * 60 + s
  }

  fun shortTime(time: String?): String {
    if (time.isNullOrBlank()) return "—"
    val match = Regex("(\\d{1,2}):(\\d{2})").find(time.trim()) ?: return time.trim()
    val h = match.groupValues[1].toIntOrNull() ?: return match.value
    val m = match.groupValues[2].toIntOrNull() ?: return match.value
    return String.format(Locale.US, "%02d:%02d", h.coerceIn(0, 23), m.coerceIn(0, 59))
  }

  fun formatKzt(amount: Double?): String {
    if (amount == null) return "0 ₸"
    val rounded = kotlin.math.round(amount).toLong()
    val formatted = rounded.toString().reversed().chunked(3).joinToString(" ").reversed()
    return "$formatted ₸"
  }
}
