package com.example.ui.i18n

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.ui.theme.BorderSlate
import com.example.ui.theme.MedicalTeal
import com.example.ui.theme.MutedSlate
import com.example.ui.theme.PureWhite

/** Text с переводом: в русском режиме ведёт себя как обычный Text из Material. */
@Composable
fun Text(
  text: String,
  modifier: Modifier = Modifier,
  color: Color = Color.Unspecified,
  fontSize: TextUnit = TextUnit.Unspecified,
  fontWeight: FontWeight? = null,
  textAlign: TextAlign? = null,
  overflow: TextOverflow = TextOverflow.Clip,
  maxLines: Int = Int.MAX_VALUE,
) {
  val lang = Localization.lang
  androidx.compose.material3.Text(
    text = remember(text, lang) { Localization.tr(text) },
    modifier = modifier,
    color = color,
    fontSize = fontSize,
    fontWeight = fontWeight,
    textAlign = textAlign,
    overflow = overflow,
    maxLines = maxLines,
  )
}

@Composable
fun LanguageSwitch(modifier: Modifier = Modifier) {
  val context = LocalContext.current
  Surface(
    modifier = modifier,
    color = PureWhite,
    shape = RoundedCornerShape(12.dp),
    border = BorderStroke(1.dp, BorderSlate),
  ) {
    Row(modifier = Modifier.padding(3.dp)) {
      listOf(Lang.RU to "РУС", Lang.KK to "ҚАЗ").forEach { (lang, label) ->
        val active = Localization.lang == lang
        Surface(
          selected = active,
          onClick = { Localization.select(context, lang) },
          modifier = Modifier.testTag("lang_${lang.name.lowercase()}"),
          color = if (active) MedicalTeal else PureWhite,
          shape = RoundedCornerShape(9.dp),
        ) {
          Box(
            modifier = Modifier.sizeIn(minWidth = 64.dp, minHeight = 44.dp),
            contentAlignment = Alignment.Center,
          ) {
            androidx.compose.material3.Text(
              label,
              fontSize = 13.sp,
              fontWeight = FontWeight.Bold,
              color = if (active) PureWhite else MutedSlate,
            )
          }
        }
      }
    }
  }
}
