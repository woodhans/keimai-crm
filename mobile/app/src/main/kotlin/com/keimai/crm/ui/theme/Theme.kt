package com.keimai.crm.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

/** 品牌色与语义色。状态色在 Dict.statusColor 里复用。 */
val BrandBlue = Color(0xFF1F6FEB)
val BrandBlueDark = Color(0xFF9CC2FF)
val OkGreen = Color(0xFF1E8E3E)
val WarnAmber = Color(0xFFE37400)
val DangerRed = Color(0xFFD93025)
val NeutralGrey = Color(0xFF5F6368)

private val LightScheme = lightColorScheme(
    primary = BrandBlue,
    onPrimary = Color.White,
    secondary = NeutralGrey,
    error = DangerRed,
    background = Color(0xFFF5F6F8),
    surface = Color.White,
)

private val DarkScheme = darkColorScheme(
    primary = BrandBlueDark,
    onPrimary = Color(0xFF0B2A5C),
    secondary = Color(0xFFBDC1C6),
    error = Color(0xFFFF8A80),
    background = Color(0xFF121417),
    surface = Color(0xFF1C1F23),
)

@Composable
fun KeiMaiTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkScheme else LightScheme,
        content = content,
    )
}
