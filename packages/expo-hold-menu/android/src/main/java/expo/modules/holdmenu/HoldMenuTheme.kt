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

data class HoldMenuActionItemRecord(
  val title: String = "",
  val androidFontFamily: String? = null,
  val androidGlyph: String? = null,
  val androidAutoMirrored: Boolean = false,
  val destructive: Boolean = false,
  val disabled: Boolean = false,
  val testID: String? = null,
) {
  companion object {
    fun fromMap(map: Map<*, *>): HoldMenuActionItemRecord = HoldMenuActionItemRecord(
      title = map.optString("title") ?: "",
      androidFontFamily = map.optString("androidFontFamily"),
      androidGlyph = map.optString("androidGlyph"),
      androidAutoMirrored = map.optBool("androidAutoMirrored", false),
      destructive = map.optBool("destructive", false),
      disabled = map.optBool("disabled", false),
      testID = map.optString("testID"),
    )
  }
}

data class HoldMenuGroupRecord(
  val items: List<HoldMenuActionItemRecord> = emptyList(),
) {
  companion object {
    fun fromMap(map: Map<*, *>): HoldMenuGroupRecord = HoldMenuGroupRecord(
      items = (map["items"] as? List<*>)?.mapNotNull {
        (it as? Map<*, *>)?.let(HoldMenuActionItemRecord::fromMap)
      } ?: emptyList(),
    )
  }
}

data class HoldMenuReactionItemRecord(
  val emoji: String = "",
  val selected: Boolean = false,
  val accessibilityLabel: String? = null,
  val testID: String? = null,
) {
  companion object {
    fun fromMap(map: Map<*, *>): HoldMenuReactionItemRecord = HoldMenuReactionItemRecord(
      emoji = map.optString("emoji") ?: "",
      selected = map.optBool("selected", false),
      accessibilityLabel = map.optString("accessibilityLabel"),
      testID = map.optString("testID"),
    )
  }
}

data class HoldMenuReactionsRecord(
  val items: List<HoldMenuReactionItemRecord> = emptyList(),
  val accessibilityLabel: String? = null,
  val moreMode: String = "none", // "native" | "callback" | "none"
  val hasMoreFallback: Boolean = false,
  val moreAccessibilityLabel: String? = null,
  val moreTestID: String? = null,
) {
  companion object {
    fun fromMap(map: Map<*, *>): HoldMenuReactionsRecord = HoldMenuReactionsRecord(
      items = (map["items"] as? List<*>)?.mapNotNull {
        (it as? Map<*, *>)?.let(HoldMenuReactionItemRecord::fromMap)
      } ?: emptyList(),
      accessibilityLabel = map.optString("accessibilityLabel"),
      moreMode = map.optString("moreMode") ?: "none",
      hasMoreFallback = map.optBool("hasMoreFallback", false),
      moreAccessibilityLabel = map.optString("moreAccessibilityLabel"),
      moreTestID = map.optString("moreTestID"),
    )
  }
}

data class HoldMenuPayloadRecord(
  val token: Double = 0.0,
  val align: String = "start",
  val testID: String? = null,
  val actionsAccessibilityLabel: String? = null,
  val groups: List<HoldMenuGroupRecord> = emptyList(),
  val reactions: HoldMenuReactionsRecord? = null,
) {
  companion object {
    fun fromMap(map: Map<*, *>): HoldMenuPayloadRecord = HoldMenuPayloadRecord(
      token = map.optDouble("token") ?: 0.0,
      align = map.optString("align") ?: "start",
      testID = map.optString("testID"),
      actionsAccessibilityLabel = map.optString("actionsAccessibilityLabel"),
      groups = (map["groups"] as? List<*>)?.mapNotNull {
        (it as? Map<*, *>)?.let(HoldMenuGroupRecord::fromMap)
      } ?: emptyList(),
      reactions = (map["reactions"] as? Map<*, *>)?.let(HoldMenuReactionsRecord::fromMap),
    )
  }
}

private fun Map<*, *>.optString(key: String): String? = this[key] as? String
private fun Map<*, *>.optDouble(key: String): Double? = (this[key] as? Number)?.toDouble()
private fun Map<*, *>.optBool(key: String, default: Boolean): Boolean = (this[key] as? Boolean) ?: default

// MARK: - Resolved Material 3 Palette & Runtime Models

data class HoldMenuResolvedColors(
  val isDark: Boolean,
  val colorScheme: ColorScheme,
  val surface: Color,
  val text: Color,
  val secondaryText: Color,
  val destructive: Color,
  val highlight: Color,
  val reactionSelected: Color,
  val separator: Color,
  val scrim: Color,
) {
  companion object {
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

    fun resolve(hostContext: Context): HoldMenuResolvedColors {
      val isDark =
        (hostContext.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
          Configuration.UI_MODE_NIGHT_YES
      val scheme = when {
        Build.VERSION.SDK_INT >= 31 && isDark -> dynamicDarkColorScheme(hostContext)
        Build.VERSION.SDK_INT >= 31 -> dynamicLightColorScheme(hostContext)
        isDark -> neutralDark
        else -> neutralLight
      }
      return HoldMenuResolvedColors(
        isDark = isDark,
        colorScheme = scheme,
        surface = scheme.surfaceContainer,
        text = scheme.onSurface,
        secondaryText = scheme.onSurfaceVariant,
        destructive = scheme.error,
        highlight = scheme.onSurface.copy(alpha = 0.12f),
        reactionSelected = scheme.onSurface.copy(alpha = 0.14f),
        separator = scheme.outlineVariant,
        // Material 3 standard modal scrim opacity.
        scrim = Color.Black.copy(alpha = 0.32f),
      )
    }
  }
}

data class HoldMenuOffer(
  val alignRight: Boolean,
  val rtl: Boolean,
  val testID: String?,
  val actionsAccessibilityLabel: String?,
  val groups: List<Group>,
  val reactions: Reactions?,
) {
  data class Action(
    val index: Int,
    val title: String,
    val fontFamily: String?,
    val glyph: String?,
    val autoMirrored: Boolean,
    val destructive: Boolean,
    val disabled: Boolean,
    val testID: String?,
  )

  data class Group(
    val items: List<Action>,
  )

  data class Reaction(
    val index: Int,
    val emoji: String,
    val selected: Boolean,
    val accessibilityLabel: String,
    val testID: String?,
  )

  data class Reactions(
    val items: List<Reaction>,
    val accessibilityLabel: String?,
    val moreMode: String, // "native" | "callback" | "none"
    val moreAccessibilityLabel: String?,
    val moreTestID: String?,
  )

  val hasActions: Boolean get() = groups.any { it.items.isNotEmpty() }
  val hasReactions: Boolean
    get() = reactions != null && (reactions.items.isNotEmpty() || reactions.moreMode != "none")
  val isEmpty: Boolean get() = !hasActions && !hasReactions

  companion object {
    fun from(payload: HoldMenuPayloadRecord, rtl: Boolean): HoldMenuOffer {
      var actionIndex = 0
      val groups = payload.groups.mapNotNull { group ->
        val items = group.items.map { item ->
          val idx = actionIndex++
          Action(
            index = idx,
            title = item.title,
            fontFamily = item.androidFontFamily,
            glyph = item.androidGlyph,
            autoMirrored = item.androidAutoMirrored,
            destructive = item.destructive,
            disabled = item.disabled,
            testID = item.testID,
          )
        }
        if (items.isEmpty()) null else Group(items)
      }

      val reactions = payload.reactions?.let { r ->
        val items = r.items.mapIndexed { idx, item ->
          Reaction(
            index = idx,
            emoji = item.emoji,
            selected = item.selected,
            accessibilityLabel = item.accessibilityLabel?.takeIf { it.isNotEmpty() } ?: item.emoji,
            testID = item.testID,
          )
        }
        Reactions(
          items = items,
          accessibilityLabel = r.accessibilityLabel,
          moreMode = r.moreMode,
          moreAccessibilityLabel = r.moreAccessibilityLabel,
          moreTestID = r.moreTestID,
        )
      }

      val alignRight = (payload.align == "end") != rtl
      return HoldMenuOffer(
        alignRight = alignRight,
        rtl = rtl,
        testID = payload.testID,
        actionsAccessibilityLabel = payload.actionsAccessibilityLabel,
        groups = groups,
        reactions = reactions,
      )
    }
  }
}

sealed interface HoldMenuPick {
  data class Reaction(val index: Int) : HoldMenuPick
  data class Emoji(val emoji: String) : HoldMenuPick
  data class Action(val index: Int) : HoldMenuPick
  data object More : HoldMenuPick
}
