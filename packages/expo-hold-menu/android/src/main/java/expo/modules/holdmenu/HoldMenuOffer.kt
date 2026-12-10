package expo.modules.holdmenu

import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.os.Build
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.graphics.Color

// MARK: - Resolved Material 3 Palette & Runtime Models

data class HoldMenuResolvedColors(
  val isDark: Boolean,
  val colorScheme: ColorScheme,
  val surface: Color,
  val barSurface: Color,
  val text: Color,
  val secondaryText: Color,
  val destructive: Color,
  val highlight: Color,
  val reactionSelected: Color,
  val separator: Color,
  val scrim: Color,
) {
  companion object {
    fun resolve(hostContext: Context): HoldMenuResolvedColors {
      val isDark =
        (hostContext.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
          Configuration.UI_MODE_NIGHT_YES
      val scheme = when {
        Build.VERSION.SDK_INT >= 31 && isDark -> dynamicDarkColorScheme(hostContext)
        Build.VERSION.SDK_INT >= 31 -> dynamicLightColorScheme(hostContext)
        isDark -> darkColorScheme()
        else -> lightColorScheme()
      }
      return HoldMenuResolvedColors(
        isDark = isDark,
        colorScheme = scheme,
        surface = if (isDark) scheme.surfaceContainerHigh else scheme.surfaceContainer,
        // Google Messages draws its reaction row one container role above its menu (measured in dark).
        barSurface = if (isDark) scheme.surfaceContainerHighest else scheme.surfaceContainerHigh,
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
    val icon: Bitmap?,
    val mirrorIconInRtl: Boolean,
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

  /** The emoji button at the end of the reaction bar: Material's `add_reaction`, as Google Messages ends its row. */
  data class EmojiButton(
    val accessibilityLabel: String,
    val testID: String?,
  )

  data class Reactions(
    val items: List<Reaction>,
    val accessibilityLabel: String?,
    /** `<HoldMenu.EmojiPicker>`: the system emoji picker sheet. */
    val emojiPicker: EmojiButton?,
    /** `<HoldMenu.MoreReactions>`: the app's own picker. */
    val moreReactions: EmojiButton?,
  ) {
    /** Android always has the system picker, so it's the button whenever the app offers it. */
    val moreEmoji: EmojiButton? get() = emojiPicker ?: moreReactions
  }

  val hasActions: Boolean get() = groups.any { it.items.isNotEmpty() }
  val hasReactions: Boolean
    get() = reactions != null && (reactions.items.isNotEmpty() || reactions.moreEmoji != null)
  val isEmpty: Boolean get() = !hasActions && !hasReactions
}

sealed interface HoldMenuPick {
  data class Reaction(val index: Int) : HoldMenuPick
  data class Emoji(val emoji: String) : HoldMenuPick
  data class Action(val index: Int) : HoldMenuPick
  data object More : HoldMenuPick
}
