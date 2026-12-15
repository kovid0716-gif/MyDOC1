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

  fun formatUnixDateTime(unixSeconds: Long): String =
    formatAlmatyDateTime(Date(unixSeconds * 1000L)).take(16)

  /** «2026-12-15» → «15 дек 2026», «2026-12-11 09:51» → «11 дек 2026, 09:51». */
  fun formatDateRu(value: String?): String {
    val source = value.orEmpty()
    val iso = source.replace(Regex("^(\\d{2})\\.(\\d{2})\\.(\\d{4})"), "\$3-\$2-\$1")
    val match =
      Regex("^(\\d{4})-(\\d{2})-(\\d{2})(?:[ T](\\d{2}:\\d{2}))?").find(iso) ?: return source.ifBlank { "—" }
    val (year, month, day, time) = match.destructured
    val date = "${day.toInt()} ${monthsRu.getOrElse(month.toInt() - 1) { month }} $year"
    return if (time.isEmpty()) date else "$date, $time"
  }

  /** Сколько осталось до приёма: «через 45 мин», «через 2 ч 10 мин», «завтра в 11:00», «через 3 дн.». */
  fun formatTimeUntil(day: String, time: String, now: Date = Date()): String {
    val sdf = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).apply { timeZone = almatyTz }
    val start = runCatching { sdf.parse("$day $time") }.getOrNull() ?: return ""
    val midnight = sdf.parse("${formatAlmatyDate(now)} 00:00") ?: return ""
    val days = (start.time - midnight.time) / 86_400_000L
    if (days == 1L) return "завтра в $time"
    if (days > 1L) return "через $days дн."
    val minutes = ((start.time - now.time + 59_999L) / 60_000L).coerceAtLeast(1L)
    val hours = minutes / 60
    val rest = minutes % 60
    return when {
      hours == 0L -> "через $rest мин"
      rest == 0L -> "через $hours ч"
      else -> "через $hours ч $rest мин"
    }
  }

  /** Подпись дня для ленты дат: «Завтра, 15 дек», «Ср, 16 дек». */
  fun dayChipLabel(date: String): String {
    upcomingDays(2).firstOrNull { it.date == date }?.let { return "${it.weekday}, ${it.label}" }
    val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = almatyTz }
    val parsed = runCatching { sdf.parse(date) }.getOrNull() ?: return date
    val cal = Calendar.getInstance(almatyTz).apply { time = parsed }
    val weekday = weekdaysRu[cal.get(Calendar.DAY_OF_WEEK) - 1]
    return "$weekday, ${cal.get(Calendar.DAY_OF_MONTH)} ${monthsRu[cal.get(Calendar.MONTH)]}"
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
