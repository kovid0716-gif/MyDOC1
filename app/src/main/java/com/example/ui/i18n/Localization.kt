package com.example.ui.i18n

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import org.json.JSONObject

enum class Lang { RU, KK }

/**
 * Переводит готовые строки интерфейса. Данные клиники (ФИО, услуги, должности, текст
 * осмотров) в словаре не значатся и остаются такими, как их отдал MyDoc.
 */
object Localization {
  private const val PREFS = "mydoc_lang_v1"
  private val months =
    mapOf(
      "янв" to "қаң", "фев" to "ақп", "мар" to "нау", "апр" to "сәу", "май" to "мам", "июн" to "мау",
      "июл" to "шіл", "авг" to "там", "сен" to "қыр", "окт" to "қаз", "ноя" to "қар", "дек" to "жел",
    )
  private val date = Regex("(\\d{1,2}) (${months.keys.joinToString("|")})(?![а-яё])")
  private val placeholder = Regex("\\{(\\d)\\}")
  private val cyrillic = Regex("[А-Яа-яЁё]")

  private class Template(val pattern: Regex, val target: String, val weight: Int)

  private var dictionary: Map<String, String> = emptyMap()
  private var templates: List<Template> = emptyList()

  var lang by mutableStateOf(Lang.RU)
    private set

  fun init(context: Context) {
    if (dictionary.isEmpty()) {
      val json = JSONObject(context.assets.open("kk.json").bufferedReader().use { it.readText() })
      dictionary = json.keys().asSequence().associateWith { json.getString(it) }
      templates =
        dictionary
          .filterKeys { "{0}" in it }
          .map { (source, target) ->
            val literal = source.split(placeholder)
            Template(
              Regex(literal.joinToString("(.+?)", "^", "$") { Regex.escape(it) }),
              target,
              literal.sumOf { it.length },
            )
          }
          .sortedByDescending { it.weight }
    }
    val saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("lang", null)
    lang = if (saved == Lang.KK.name) Lang.KK else Lang.RU
  }

  fun select(context: Context, value: Lang) {
    lang = value
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("lang", value.name).apply()
  }

  fun tr(text: String): String = if (lang == Lang.KK) toKazakh(text) else text

  fun toKazakh(text: String): String {
    dictionary[text]?.let { return it }
    if (!cyrillic.containsMatchIn(text)) return text

    val trimmed = text.trim()
    if (trimmed != text) return text.replace(trimmed, toKazakh(trimmed))
    if ('\n' in text) return text.split('\n').joinToString("\n") { toKazakh(it) }

    for (template in templates) {
      val match = template.pattern.find(text) ?: continue
      return placeholder.replace(template.target) { toKazakh(match.groupValues[it.groupValues[1].toInt() + 1]) }
    }

    if ('•' in text) return text.split('•').joinToString("•") { toKazakh(it) }
    return date.replace(text) { "${it.groupValues[1]} ${months[it.groupValues[2]]}" }
  }
}
