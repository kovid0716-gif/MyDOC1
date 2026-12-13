export interface PendingWhatsAppOtp {
  phoneE164: string;
  displayPhone: string;
  code: string;
  expiresAtMs: number;
  attemptsLeft: number;
}

export function normalizeWhatsAppPhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('8')) {
    return `7${digits.slice(1)}`;
  }
  if (digits.length === 10 && digits.startsWith('7')) {
    return `7${digits}`;
  }
  return digits;
}

export function generateSixDigitCode(): string {
  const num = Math.floor(100_000 + Math.random() * 900_000);
  return String(num);
}

function getWhatsAppConfig() {
  const phoneId = (
    process.env.EXPO_PUBLIC_WHATSAPP_PHONE_NUMBER_ID ??
    process.env.WHATSAPP_PHONE_NUMBER_ID ??
    ''
  ).trim();
  const accessToken = (
    process.env.EXPO_PUBLIC_WHATSAPP_ACCESS_TOKEN ??
    process.env.WHATSAPP_ACCESS_TOKEN ??
    ''
  ).trim();
  const templateName = (
    process.env.EXPO_PUBLIC_WHATSAPP_OTP_TEMPLATE_NAME ??
    process.env.WHATSAPP_OTP_TEMPLATE_NAME ??
    'text'
  ).trim();

  const isConfigured =
    phoneId.length > 0 &&
    accessToken.length > 0 &&
    phoneId !== 'YOUR_WHATSAPP_PHONE_NUMBER_ID' &&
    accessToken !== 'YOUR_WHATSAPP_ACCESS_TOKEN';

  return { phoneId, accessToken, templateName, isConfigured };
}

export async function sendWhatsAppOtpCode(
  rawPhone: string,
  code: string
): Promise<string> {
  const { phoneId, accessToken, templateName, isConfigured } = getWhatsAppConfig();
  if (!isConfigured) {
    throw new Error(
      'WhatsApp API не настроен: укажите EXPO_PUBLIC_WHATSAPP_PHONE_NUMBER_ID и EXPO_PUBLIC_WHATSAPP_ACCESS_TOKEN в переменных окружения (.env).'
    );
  }

  const toDigits = normalizeWhatsAppPhone(rawPhone);
  if (toDigits.length < 10) {
    throw new Error('Введите корректный номер телефона для отправки кода в WhatsApp.');
  }

  const payload =
    !templateName || templateName.toLowerCase() === 'text'
      ? {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: toDigits,
          type: 'text',
          text: {
            preview_url: false,
            body: `Ваш код подтверждения MyDoc: ${code}\nКод действует 5 минут. Никому не передавайте его.`,
          },
        }
      : (() => {
          const [name, lang] = templateName.split(':');
          return {
            messaging_product: 'whatsapp',
            to: toDigits,
            type: 'template',
            template: {
              name: name.trim(),
              language: { code: (lang ?? 'ru').trim() || 'ru' },
              components: [
                {
                  type: 'body',
                  parameters: [{ type: 'text', text: code }],
                },
              ],
            },
          };
        })();

  const response = await fetch(
    `https://graph.facebook.com/v21.0/${phoneId}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }
  );

  const rawText = await response.text();
  if (!response.ok) {
    let msg = `Ошибка WhatsApp API (HTTP ${response.status})`;
    try {
      const parsed = JSON.parse(rawText) as {
        error?: { error_user_msg?: string; message?: string };
      };
      msg =
        parsed.error?.error_user_msg ||
        parsed.error?.message ||
        msg;
    } catch {
      // keep default msg
    }
    throw new Error(msg);
  }

  return toDigits;
}
