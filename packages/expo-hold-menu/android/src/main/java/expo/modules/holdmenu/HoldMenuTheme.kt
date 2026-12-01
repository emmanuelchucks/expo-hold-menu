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

// MARK: - Serializable Payloads (parsed directly from Map to avoid kotlin-reflect main-thread stalls)

data class HoldMenuColorSetRecord(
  val surface: Int? = null,
  val surfaceBorder: Int? = null,
  val text: Int? = null,
  val secondaryText: Int? = null,
  val destructive: Int? = null,
  val highlight: Int? = null,
  val reactionSelected: Int? = null,
  val separator: Int? = null,
  val scrim: Int? = null,
) {
  companion object {
    fun fromMap(map: Map<*, *>): HoldMenuColorSetRecord = HoldMenuColorSetRecord(
      surface = map.optInt("surface"),
      surfaceBorder = map.optInt("surfaceBorder"),
      text = map.optInt("text"),
      secondaryText = map.optInt("secondaryText"),
      destructive = map.optInt("destructive"),
      highlight = map.optInt("highlight"),
      reactionSelected = map.optInt("reactionSelected"),
      separator = map.optInt("separator"),
      scrim = map.optInt("scrim"),
    )
  }
}

data class HoldMenuThemeRecord(
  val colorScheme: String = "system",
  val androidDynamicColor: Boolean = true,
  val lightColors: HoldMenuColorSetRecord? = null,
  val darkColors: HoldMenuColorSetRecord? = null,
  val backdropKind: String = "platform",
  val androidBlurRadius: Double = 24.0,
  val panelRadius: Double? = null,
  val barRadius: Double? = null,
  val fontFamily: String? = null,
  val titleSize: Double? = null,
  val subtitleSize: Double? = null,
  val emojiSize: Double? = null,
  val maxFontSizeMultiplier: Double = 2.0,
  val hapticsEnabled: Boolean = true,
  val androidIconFont: String = "",
) {
  companion object {
    fun fromMap(map: Map<*, *>): HoldMenuThemeRecord = HoldMenuThemeRecord(
      colorScheme = map.optString("colorScheme") ?: "system",
      androidDynamicColor = map.optBool("androidDynamicColor", true),
      lightColors = (map["lightColors"] as? Map<*, *>)?.let { HoldMenuColorSetRecord.fromMap(it) },
      darkColors = (map["darkColors"] as? Map<*, *>)?.let { HoldMenuColorSetRecord.fromMap(it) },
      backdropKind = map.optString("backdropKind") ?: "platform",
      androidBlurRadius = map.optDouble("androidBlurRadius") ?: 24.0,
      panelRadius = map.optDouble("panelRadius"),
      barRadius = map.optDouble("barRadius"),
      fontFamily = map.optString("fontFamily"),
      titleSize = map.optDouble("titleSize"),
      subtitleSize = map.optDouble("subtitleSize"),
      emojiSize = map.optDouble("emojiSize"),
      maxFontSizeMultiplier = map.optDouble("maxFontSizeMultiplier") ?: 2.0,
      hapticsEnabled = map.optBool("hapticsEnabled", true),
      androidIconFont = map.optString("androidIconFont") ?: "",
    )
  }
}

data class HoldMenuActionItemRecord(
  val id: String = "",
  val title: String = "",
  val subtitle: String? = null,
  val androidIconKind: String? = null, // "builtin" | "symbol" | "drawable"
  val androidIconName: String? = null,
  val androidIconFont: String? = null,
  val mirrorInRTL: Boolean = false,
  val destructive: Boolean = false,
  val disabled: Boolean = false,
  val checked: Boolean = false,
) {
  companion object {
    fun fromMap(map: Map<*, *>): HoldMenuActionItemRecord = HoldMenuActionItemRecord(
      id = map.optString("id") ?: "",
      title = map.optString("title") ?: "",
      subtitle = map.optString("subtitle"),
      androidIconKind = map.optString("androidIconKind"),
      androidIconName = map.optString("androidIconName"),
      androidIconFont = map.optString("androidIconFont"),
      mirrorInRTL = map.optBool("mirrorInRTL", false),
      destructive = map.optBool("destructive", false),
      disabled = map.optBool("disabled", false),
      checked = map.optBool("checked", false),
    )
  }
}

data class HoldMenuSectionRecord(
  val id: String = "",
  val title: String? = null,
  val items: List<HoldMenuActionItemRecord> = emptyList(),
) {
  companion object {
    fun fromMap(map: Map<*, *>): HoldMenuSectionRecord = HoldMenuSectionRecord(
      id = map.optString("id") ?: "",
      title = map.optString("title"),
      items = (map["items"] as? List<*>)?.mapNotNull { (it as? Map<*, *>)?.let(HoldMenuActionItemRecord::fromMap) }
        ?: emptyList(),
    )
  }
}

data class HoldMenuReactionsRecord(
  val emojis: List<String> = emptyList(),
  val selected: List<String> = emptyList(),
  val moreButton: String = "none", // "native" | "callback" | "none"
  val hasMoreCallback: Boolean = false,
) {
  companion object {
    fun fromMap(map: Map<*, *>): HoldMenuReactionsRecord = HoldMenuReactionsRecord(
      emojis = map.optStringList("emojis"),
      selected = map.optStringList("selected"),
      moreButton = map.optString("moreButton") ?: "none",
      hasMoreCallback = map.optBool("hasMoreCallback", false),
    )
  }
}

data class HoldMenuLabelsRecord(
  val closeMenu: String = "Close menu",
  val moreEmoji: String = "More emoji",
  val reactWithPrefix: String = "React with",
  val reactionLabels: List<String> = emptyList(),
) {
  companion object {
    fun fromMap(map: Map<*, *>): HoldMenuLabelsRecord = HoldMenuLabelsRecord(
      closeMenu = map.optString("closeMenu") ?: "Close menu",
      moreEmoji = map.optString("moreEmoji") ?: "More emoji",
      reactWithPrefix = map.optString("reactWithPrefix") ?: "React with",
      reactionLabels = map.optStringList("reactionLabels"),
    )
  }
}

data class HoldMenuPayloadRecord(
  val token: Double = 0.0,
  val sections: List<HoldMenuSectionRecord> = emptyList(),
  val reactions: HoldMenuReactionsRecord? = null,
  val theme: HoldMenuThemeRecord? = null,
  val labels: HoldMenuLabelsRecord? = null,
) {
  companion object {
    fun fromMap(map: Map<*, *>): HoldMenuPayloadRecord = HoldMenuPayloadRecord(
      token = map.optDouble("token") ?: 0.0,
      sections = (map["sections"] as? List<*>)?.mapNotNull { (it as? Map<*, *>)?.let(HoldMenuSectionRecord::fromMap) }
        ?: emptyList(),
      reactions = (map["reactions"] as? Map<*, *>)?.let(HoldMenuReactionsRecord::fromMap),
      theme = (map["theme"] as? Map<*, *>)?.let(HoldMenuThemeRecord::fromMap),
      labels = (map["labels"] as? Map<*, *>)?.let(HoldMenuLabelsRecord::fromMap),
    )
  }
}

private fun Map<*, *>.optString(key: String): String? = this[key] as? String
private fun Map<*, *>.optDouble(key: String): Double? = (this[key] as? Number)?.toDouble()
private fun Map<*, *>.optInt(key: String): Int? = (this[key] as? Number)?.toInt()
private fun Map<*, *>.optBool(key: String, default: Boolean): Boolean = (this[key] as? Boolean) ?: default
private fun Map<*, *>.optStringList(key: String): List<String> =
  (this[key] as? List<*>)?.mapNotNull { it as? String } ?: emptyList()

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
      emojiSizeDp = (record?.emojiSize ?: 26.0).toFloat(),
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
