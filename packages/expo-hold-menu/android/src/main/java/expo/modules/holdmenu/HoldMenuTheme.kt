package expo.modules.holdmenu

import android.content.Context
import android.content.res.Configuration
import android.os.Build
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.graphics.Color
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

// MARK: - Serializable Records

class HoldMenuColorSetRecord : Record {
  @Field var surface: Int? = null
  @Field var surfaceBorder: Int? = null
  @Field var text: Int? = null
  @Field var secondaryText: Int? = null
  @Field var destructive: Int? = null
  @Field var highlight: Int? = null
  @Field var reactionSelected: Int? = null
  @Field var separator: Int? = null
  @Field var scrim: Int? = null
}

class HoldMenuThemeRecord : Record {
  @Field var colorScheme: String = "system"
  @Field var androidDynamicColor: Boolean = true
  @Field var lightColors: HoldMenuColorSetRecord? = null
  @Field var darkColors: HoldMenuColorSetRecord? = null
  @Field var backdropKind: String = "platform"
  @Field var androidBlurRadius: Double = 24.0
  @Field var panelRadius: Double? = null
  @Field var barRadius: Double? = null
  @Field var fontFamily: String? = null
  @Field var titleSize: Double = 16.0
  @Field var subtitleSize: Double = 13.0
  @Field var emojiSize: Double = 26.0
  @Field var maxFontSizeMultiplier: Double = 2.0
  @Field var hapticsEnabled: Boolean = true
  @Field var androidIconFont: String = ""
}

class HoldMenuActionItemRecord : Record {
  @Field var id: String = ""
  @Field var title: String = ""
  @Field var subtitle: String? = null
  @Field var androidIconKind: String? = null // "builtin" | "symbol" | "drawable"
  @Field var androidIconName: String? = null
  @Field var androidIconFont: String? = null
  @Field var mirrorInRTL: Boolean = false
  @Field var destructive: Boolean = false
  @Field var disabled: Boolean = false
  @Field var checked: Boolean = false
}

class HoldMenuSectionRecord : Record {
  @Field var id: String = ""
  @Field var title: String? = null
  @Field var items: List<HoldMenuActionItemRecord> = emptyList()
}

class HoldMenuReactionsRecord : Record {
  @Field var emojis: List<String> = emptyList()
  @Field var selected: List<String> = emptyList()
  @Field var moreButton: String = "none" // "native" | "callback" | "none"
  @Field var hasMoreCallback: Boolean = false
}

class HoldMenuLabelsRecord : Record {
  @Field var closeMenu: String = "Close menu"
  @Field var moreEmoji: String = "More emoji"
  @Field var reactWithPrefix: String = "React with"
  @Field var reactionLabels: List<String> = emptyList()
}

class HoldMenuPayloadRecord : Record {
  @Field var token: Double = 0.0
  @Field var sections: List<HoldMenuSectionRecord> = emptyList()
  @Field var reactions: HoldMenuReactionsRecord? = null
  @Field var theme: HoldMenuThemeRecord? = null
  @Field var labels: HoldMenuLabelsRecord? = null
}

// MARK: - Resolved Runtime Models

data class HoldMenuResolvedColors(
  val isDark: Boolean,
  val colorScheme: ColorScheme,
  val surface: Color,
  val surfaceBorder: Color?,
  val text: Color,
  val secondaryText: Color,
  val destructive: Color,
  val highlight: Color,
  val reactionSelected: Color,
  val separator: Color,
  val scrim: Color,
) {
  companion object {
    // Neutral Material 3 light & dark fallbacks for pre-Android 12 (avoids legacy baseline purple).
    private val neutralLight = lightColorScheme(
      primary = Color(0xFF1F2937),
      onPrimary = Color(0xFFFFFFFF),
      surface = Color(0xFFFFFFFF),
      onSurface = Color(0xFF111827),
      onSurfaceVariant = Color(0xFF4B5563),
      surfaceContainer = Color(0xFFF9FAFB),
      surfaceContainerHigh = Color(0xFFF3F4F6),
      outlineVariant = Color(0xFFE5E7EB),
      error = Color(0xFFDC2626),
    )

    private val neutralDark = darkColorScheme(
      primary = Color(0xFFF3F4F6),
      onPrimary = Color(0xFF111827),
      surface = Color(0xFF1C1E21),
      onSurface = Color(0xFFF9FAFB),
      onSurfaceVariant = Color(0xFF9CA3AF),
      surfaceContainer = Color(0xFF24262B),
      surfaceContainerHigh = Color(0xFF2C2F36),
      outlineVariant = Color(0xFF374151),
      error = Color(0xFFF87171),
    )

    fun resolve(context: Context, record: HoldMenuThemeRecord?): HoldMenuResolvedColors {
      val systemDark =
        (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
          Configuration.UI_MODE_NIGHT_YES
      val isDark = when (record?.colorScheme) {
        "dark" -> true
        "light" -> false
        else -> systemDark
      }
      val useDynamic = (record?.androidDynamicColor ?: true) && Build.VERSION.SDK_INT >= 31
      val baseScheme = when {
        useDynamic && isDark -> dynamicDarkColorScheme(context)
        useDynamic -> dynamicLightColorScheme(context)
        isDark -> neutralDark
        else -> neutralLight
      }
      val set = if (isDark) record?.darkColors else record?.lightColors
      return HoldMenuResolvedColors(
        isDark = isDark,
        colorScheme = baseScheme,
        surface = set?.surface?.let { Color(it) } ?: baseScheme.surfaceContainer,
        surfaceBorder = set?.surfaceBorder?.let { Color(it) },
        text = set?.text?.let { Color(it) } ?: baseScheme.onSurface,
        secondaryText = set?.secondaryText?.let { Color(it) } ?: baseScheme.onSurfaceVariant,
        destructive = set?.destructive?.let { Color(it) } ?: baseScheme.error,
        highlight = set?.highlight?.let { Color(it) } ?: baseScheme.onSurface.copy(alpha = 0.12f),
        reactionSelected = set?.reactionSelected?.let { Color(it) } ?: baseScheme.onSurface.copy(alpha = 0.14f),
        separator = set?.separator?.let { Color(it) } ?: baseScheme.outlineVariant,
        scrim = set?.scrim?.let { Color(it) } ?: Color.Black.copy(alpha = if (isDark) 0.45f else 0.32f),
      )
    }
  }
}

data class HoldMenuResolvedTheme(
  val backdropKind: String,
  val blurRadiusDp: Float,
  val panelRadiusDp: Float?,
  val barRadiusDp: Float?,
  val fontFamily: String?,
  val titleSizeSp: Float,
  val subtitleSizeSp: Float,
  val emojiSizeDp: Float,
  val maxFontSizeMultiplier: Float,
  val hapticsEnabled: Boolean,
  val defaultIconFont: String,
  val rawRecord: HoldMenuThemeRecord?,
) {
  companion object {
    fun from(record: HoldMenuThemeRecord?): HoldMenuResolvedTheme = HoldMenuResolvedTheme(
      backdropKind = record?.backdropKind ?: "platform",
      blurRadiusDp = (record?.androidBlurRadius ?: 24.0).toFloat(),
      panelRadiusDp = record?.panelRadius?.toFloat(),
      barRadiusDp = record?.barRadius?.toFloat(),
      fontFamily = record?.fontFamily,
      titleSizeSp = (record?.titleSize ?: 16.0).toFloat(),
      subtitleSizeSp = (record?.subtitleSize ?: 13.0).toFloat(),
      emojiSizeDp = (record?.emojiSize ?: 24.0).toFloat(),
      maxFontSizeMultiplier = (record?.maxFontSizeMultiplier ?: 2.0).toFloat().coerceAtLeast(1.0f),
      hapticsEnabled = record?.hapticsEnabled ?: true,
      defaultIconFont = record?.androidIconFont ?: "",
      rawRecord = record,
    )
  }
}

data class HoldMenuOffer(
  val alignRight: Boolean,
  val rtl: Boolean,
  val sections: List<Section>,
  val reactions: Reactions?,
  val theme: HoldMenuResolvedTheme,
  val labels: Labels,
) {
  data class Action(
    val id: String,
    val title: String,
    val subtitle: String?,
    val iconKind: String?,
    val iconName: String?,
    val iconFont: String?,
    val mirrorInRTL: Boolean,
    val destructive: Boolean,
    val disabled: Boolean,
    val checked: Boolean,
  )

  data class Section(
    val id: String,
    val title: String?,
    val items: List<Action>,
  )

  data class Reactions(
    val emojis: List<String>,
    val selected: Set<String>,
    val moreButton: String, // "native" | "callback" | "none"
    val hasMoreCallback: Boolean,
  )

  data class Labels(
    val closeMenu: String = "Close menu",
    val moreEmoji: String = "More emoji",
    val reactWithPrefix: String = "React with",
    val reactionLabels: List<String> = emptyList(),
  ) {
    fun reactLabel(emoji: String, index: Int): String {
      val custom = reactionLabels.getOrNull(index)
      return if (!custom.isNullOrEmpty()) custom else "$reactWithPrefix $emoji"
    }
  }

  val hasActions: Boolean get() = sections.any { it.items.isNotEmpty() }
  val hasReactions: Boolean
    get() = reactions != null && (reactions.emojis.isNotEmpty() || reactions.moreButton != "none")
  val isEmpty: Boolean get() = !hasActions && !hasReactions

  companion object {
    fun from(payload: HoldMenuPayloadRecord, alignRight: Boolean, rtl: Boolean): HoldMenuOffer {
      val sections = payload.sections.mapNotNull { sec ->
        val items = sec.items.map { item ->
          Action(
            id = item.id,
            title = item.title,
            subtitle = item.subtitle,
            iconKind = item.androidIconKind,
            iconName = item.androidIconName,
            iconFont = item.androidIconFont,
            mirrorInRTL = item.mirrorInRTL,
            destructive = item.destructive,
            disabled = item.disabled,
            checked = item.checked,
          )
        }
        if (items.isEmpty()) null else Section(sec.id, sec.title, items)
      }
      val reactions = payload.reactions?.let { r ->
        Reactions(
          emojis = r.emojis,
          selected = r.selected.toSet(),
          moreButton = r.moreButton,
          hasMoreCallback = r.hasMoreCallback,
        )
      }
      val labels = payload.labels?.let {
        Labels(it.closeMenu, it.moreEmoji, it.reactWithPrefix, it.reactionLabels)
      } ?: Labels()
      return HoldMenuOffer(
        alignRight = alignRight,
        rtl = rtl,
        sections = sections,
        reactions = reactions,
        theme = HoldMenuResolvedTheme.from(payload.theme),
        labels = labels,
      )
    }
  }
}

sealed interface HoldMenuPick {
  data class Emoji(val emoji: String) : HoldMenuPick
  data class Action(val id: String) : HoldMenuPick
  data object More : HoldMenuPick
}

object HoldMenuDebugHooks {
  @Volatile var closeNextAfterMs: Long? = null
}
