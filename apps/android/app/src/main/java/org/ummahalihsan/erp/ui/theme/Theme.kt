package org.ummahalihsan.erp.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection

private val DarkColorScheme = darkColorScheme(
    primary = PrimaryTurquoise,
    secondary = PrimaryBeige,
    tertiary = DeepTurquoise,
    background = TextDark,
    surface = DeepTurquoise,
    onPrimary = SurfaceColor,
    onSecondary = TextDark,
    onBackground = LightTurquoise,
    onSurface = LightTurquoise,
    error = ErrorColor
)

private val LightColorScheme = lightColorScheme(
    primary = PrimaryTurquoise,
    secondary = PrimaryBeige,
    tertiary = DeepTurquoise,
    background = BackgroundColor,
    surface = SurfaceColor,
    onPrimary = SurfaceColor,
    onSecondary = TextDark,
    onBackground = TextDark,
    onSurface = TextDark,
    error = ErrorColor
)

@Composable
fun UmmahAlIhsanFoundationTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    val colorScheme = if (darkTheme) DarkColorScheme else LightColorScheme

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = Typography,
            content = content
        )
    }
}
