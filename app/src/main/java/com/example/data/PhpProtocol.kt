package com.example.data

import com.example.model.PatientSeeingDetailItem

internal fun cleanHtmlText(input: String): String =
  input
    .replace(Regex("<[^>]+>"), " ")
    .replace("&nbsp;", " ")
    .replace("&quot;", "\"")
    .replace("&amp;", "&")
    .replace(Regex("\\s+"), " ")
    .trim()

/** Разбирает PHP serialize(); длины строк в нём заданы в байтах UTF-8. */
private class PhpReader(text: String) {
  private val bytes = text.toByteArray(Charsets.UTF_8)
  private var pos = 0

  private fun readUntil(stop: Char): String {
    val start = pos
    while (bytes[pos].toInt() != stop.code) pos++
    val part = String(bytes, start, pos - start, Charsets.UTF_8)
    pos++
    return part
  }

  fun readValue(): Any? {
    val type = bytes[pos].toInt().toChar()
    pos += 2 // тип и следующий за ним знак
    return when (type) {
      'N' -> null
      'i', 'd', 'b' -> readUntil(';')
      's' -> {
        val length = readUntil(':').toInt()
        val value = String(bytes, pos + 1, length, Charsets.UTF_8)
        pos += length + 3 // две кавычки и ;
        value
      }
      'a' -> {
        val count = readUntil(':').toInt()
        pos += 1 // {
        val result = LinkedHashMap<String, Any?>()
        repeat(count) {
          val key = readValue().toString()
          result[key] = readValue()
        }
        pos += 1 // }
        result
      }
      else -> error("Неизвестный формат протокола")
    }
  }
}

/**
 * Поля протокола: [0] — подпись, [1] — тип, [2] — шаблон, [5] — значение врача.
 * Незаполненное поле пропускаем: текст шаблона нельзя выдавать за заключение.
 */
internal fun parsePhpProtocol(serialized: String): List<PatientSeeingDetailItem> {
  if (serialized.isBlank()) return emptyList()
  val rows =
    try {
      PhpReader(serialized).readValue() as? Map<*, *> ?: return emptyList()
    } catch (_: Exception) {
      return listOf(PatientSeeingDetailItem(null, "Не удалось прочитать раздел протокола"))
    }
  return rows.values.mapNotNull { entry ->
    val row = entry as? Map<*, *> ?: return@mapNotNull null
    val parts =
      cleanHtmlText(row["5"]?.toString().orEmpty()).split("|").map { it.trim() }.filter { it.isNotEmpty() }
    val value = if (row["1"] == "mkb") parts.firstOrNull().orEmpty() else parts.joinToString(", ")
    if (value.isEmpty() || value == "0") return@mapNotNull null
    PatientSeeingDetailItem(cleanHtmlText(row["0"]?.toString().orEmpty()).ifBlank { null }, value)
  }
}
