package com.example.data

import com.example.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import java.util.concurrent.TimeUnit

data class PendingWhatsAppOtp(
  val phoneE164: String,
  val displayPhone: String,
  val code: String,
  val expiresAtMs: Long,
  val attemptsLeft: Int = 5,
)

class WhatsAppOtpClient {
  private val httpClient =
    OkHttpClient.Builder()
      .connectTimeout(20, TimeUnit.SECONDS)
      .readTimeout(20, TimeUnit.SECONDS)
      .build()

  private val random = SecureRandom()

  fun normalizeWhatsAppPhone(input: String): String {
    val digits = input.filter { it.isDigit() }
    return when {
      digits.length == 11 && digits.startsWith("8") -> "7${digits.substring(1)}"
      digits.length == 10 && digits.startsWith("7") -> "7$digits"
      else -> digits
    }
  }

  fun generateSixDigitCode(): String {
    val num = random.nextInt(900_000) + 100_000
    return num.toString()
  }

  fun isConfigured(): Boolean {
    val phoneId = BuildConfig.WHATSAPP_PHONE_NUMBER_ID.trim()
    val token = BuildConfig.WHATSAPP_ACCESS_TOKEN.trim()
    return phoneId.isNotEmpty() &&
      token.isNotEmpty() &&
      phoneId != "YOUR_WHATSAPP_PHONE_NUMBER_ID" &&
      token != "YOUR_WHATSAPP_ACCESS_TOKEN"
  }

  suspend fun sendOtpCode(rawPhone: String, code: String): Result<String> {
    val phoneId = BuildConfig.WHATSAPP_PHONE_NUMBER_ID.trim()
    val token = BuildConfig.WHATSAPP_ACCESS_TOKEN.trim()
    val templateRaw = BuildConfig.WHATSAPP_OTP_TEMPLATE_NAME.trim()

    if (!isConfigured()) {
      return Result.failure(
        IllegalStateException(
          "WhatsApp API не настроен: укажите WHATSAPP_PHONE_NUMBER_ID и WHATSAPP_ACCESS_TOKEN в панели Secrets в AI Studio."
        )
      )
    }

    val toDigits = normalizeWhatsAppPhone(rawPhone)
    if (toDigits.length < 10) {
      return Result.failure(IllegalArgumentException("Введите корректный номер телефона для WhatsApp."))
    }

    val bodyJson =
      if (templateRaw.isBlank() || templateRaw.equals("text", ignoreCase = true)) {
        JSONObject().apply {
          put("messaging_product", "whatsapp")
          put("recipient_type", "individual")
          put("to", toDigits)
          put("type", "text")
          put(
            "text",
            JSONObject().apply {
              put("preview_url", false)
              put(
                "body",
                "Ваш код подтверждения MyDoc: $code\nКод действует 5 минут. Никому не передавайте его."
              )
            },
          )
        }
      } else {
        val parts = templateRaw.split(":", limit = 2)
        val templateName = parts[0].trim()
        val langCode = parts.getOrNull(1)?.trim().orEmpty().ifBlank { "ru" }
        JSONObject().apply {
          put("messaging_product", "whatsapp")
          put("to", toDigits)
          put("type", "template")
          put(
            "template",
            JSONObject().apply {
              put("name", templateName)
              put("language", JSONObject().put("code", langCode))
              put(
                "components",
                JSONArray().put(
                  JSONObject().apply {
                    put("type", "body")
                    put(
                      "parameters",
                      JSONArray().put(
                        JSONObject().apply {
                          put("type", "text")
                          put("text", code)
                        },
                      ),
                    )
                  },
                ),
              )
            },
          )
        }
      }

    return withContext(Dispatchers.IO) {
      try {
        val url = "https://graph.facebook.com/v21.0/$phoneId/messages"
        val mediaType = "application/json; charset=utf-8".toMediaType()
        val request =
          Request.Builder()
            .url(url)
            .addHeader("Authorization", "Bearer $token")
            .addHeader("Content-Type", "application/json")
            .post(bodyJson.toString().toRequestBody(mediaType))
            .build()

        httpClient.newCall(request).execute().use { response ->
          val rawText = response.body?.string().orEmpty()
          if (!response.isSuccessful) {
            val errMsg =
              try {
                val errObj = JSONObject(rawText).optJSONObject("error")
                errObj?.optString("error_user_msg")?.ifBlank { null }
                  ?: errObj?.optString("message")?.ifBlank { null }
                  ?: "Ошибка WhatsApp API (HTTP ${response.code})"
              } catch (_: Exception) {
                "Ошибка WhatsApp API (HTTP ${response.code})"
              }
            return@withContext Result.failure(IllegalStateException(errMsg))
          }
          Result.success(toDigits)
        }
      } catch (e: Exception) {
        Result.failure(IllegalStateException(e.message ?: "Ошибка соединения с WhatsApp API"))
      }
    }
  }
}
