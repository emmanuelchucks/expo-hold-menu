package expo.modules.holdmenu

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Rect
import android.graphics.Typeface
import android.os.Build
import android.provider.Settings
import android.view.ContextThemeWrapper
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.rememberNestedScrollInteropConnection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowInsetsCompat
import androidx.emoji2.emojipicker.EmojiPickerView
import androidx.lifecycle.findViewTreeLifecycleOwner
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.findViewTreeSavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import com.facebook.react.common.assets.ReactFontManager
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

private enum class EmojiSheetState { NONE, UP, GOING }

private sealed interface OverlayItem {
  val id: String

  data class Emoji(val emoji: String) : OverlayItem {
    override val id: String get() = "emoji:$emoji"
  }

  data object AnyEmoji : OverlayItem {
    override val id: String get() = "any-emoji"
  }

  data class Action(val actionId: String, val disabled: Boolean) : OverlayItem {
    override val id: String get() = "action:$actionId"
  }
}

/**
 * Native Jetpack Compose + Material 3 overlay for expo-hold-menu on Android.
 * Hosted on the triggering view's own rootView (works inside RN <Modal> Dialog windows as well as
 * the main Activity window), with single-spring animation, RenderEffect blur, tactile emoji bounce,
 * deterministic resource-ids, and deferred detach to avoid ScreenStack.drawAndRelease crashes.
 */
class HoldMenuOverlay(
  private val context: Context,
  private val hostContainer: ViewGroup,
  private val blurTarget: View,
  private val fallbackLifecycleOwner: androidx.lifecycle.LifecycleOwner?,
  private val fallbackSavedStateOwner: SavedStateRegistryOwner?,
  private val from: Rect,
  private val sourceClip: Rect,
  private val picture: List<Bitmap>,
  private val blurredBackdrop: Bitmap?,
  private val shownScale: Float,
  private val shownPivotYFraction: Float = 0.5f,
  private val offer: HoldMenuOffer,
  finger: Pair<Float, Float>?,
  private val restingFrame: () -> Rect?,
  private val restingClip: () -> Rect?,
  private val ready: () -> Unit,
  private val fading: () -> Unit,
  private val closed: (HoldMenuPick?) -> Unit,
) {
  private val theme = offer.theme
  private val resolvedColors = HoldMenuResolvedColors.resolve(context, theme.rawRecord)
  private val view = ComposeView(context)
  private val density = context.resources.displayMetrics.density
  private val progress = Animatable(0f)
  private val sheetHiddenTop = hostContainer.height.toFloat().coerceAtLeast(1f)
  private val sheetTop = Animatable(sheetHiddenTop)

  private var closing by mutableStateOf(false)
  private var handedOff by mutableStateOf(false)
  private var emojiSheet by mutableStateOf(EmojiSheetState.NONE)
  private var frozenClosingLift = 0f
  private var highlighted by mutableStateOf<String?>(null)
  private var back by mutableStateOf<Rect?>(null)
  private var backClip by mutableStateOf<Rect?>(null)
  private var picked: HoldMenuPick? = null
  private var slide = finger?.let { (x, y) ->
    HoldMenuSlide(HoldMenuPoint(x / density.toDouble(), y / density.toDouble()))
  }
  private val items = mutableMapOf<String, Pair<OverlayItem, LayoutCoordinates>>()
  private var placement by mutableStateOf<HoldMenuPlacement?>(null)
  private var openedSize: IntSize? = null
  private var previousRootAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
  private var preDrawListener: ViewTreeObserver.OnPreDrawListener? = null
  private var detachListener: View.OnAttachStateChangeListener? = null

  private val reduceMotion: Boolean = run {
    val scale = Settings.Global.getFloat(
      context.contentResolver,
      Settings.Global.ANIMATOR_DURATION_SCALE,
      1f,
    )
    scale == 0f
  }

  private val origin = IntArray(2).also { hostContainer.getLocationInWindow(it) }
  private val windowSize = HoldMenuSize(
    hostContainer.width / density.toDouble(),
    hostContainer.height / density.toDouble(),
  )
  private val safe = run {
    val insets = blurTarget.rootWindowInsets?.let { WindowInsetsCompat.toWindowInsetsCompat(it, blurTarget) }
      ?.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
    HoldMenuInsets(
      (insets?.top ?: 0) / density.toDouble(),
      (insets?.left ?: 0) / density.toDouble(),
      (insets?.bottom ?: 0) / density.toDouble(),
      (insets?.right ?: 0) / density.toDouble(),
    )
  }
  private val copyRect = HoldMenuRect(
    (from.left - origin[0]) / density.toDouble(),
    (from.top - origin[1]) / density.toDouble(),
    from.width() / density.toDouble(),
    from.height() / density.toDouble(),
  )
  private val area = HoldMenuLayout.area(windowSize, safe)

  fun attach() {
    // Ensure ComposeView inside RN <Modal> Dialog decor views has lifecycle & saved-state owners.
    if (hostContainer.findViewTreeLifecycleOwner() == null && fallbackLifecycleOwner != null) {
      hostContainer.setViewTreeLifecycleOwner(fallbackLifecycleOwner)
    }
    if (hostContainer.findViewTreeSavedStateRegistryOwner() == null && fallbackSavedStateOwner != null) {
      hostContainer.setViewTreeSavedStateRegistryOwner(fallbackSavedStateOwner)
    }

    // Keep the overlay transparent until placement is measured, then reveal it and hide the source
    // inside the same onPreDraw pass so the bubble never flickers out between frames.
    view.alpha = 0f
    view.setContent { OverlayContent() }
    hostContainer.addView(
      view,
      ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
    )
    val listener = object : ViewTreeObserver.OnPreDrawListener {
      override fun onPreDraw(): Boolean {
        if (placement == null) return true
        clearPreDrawListener()
        if (!closing) {
          view.alpha = 1f
          ready()
          handedOff = true
        }
        return true
      }
    }
    preDrawListener = listener
    view.viewTreeObserver.addOnPreDrawListener(listener)
    val onDetach = object : View.OnAttachStateChangeListener {
      override fun onViewAttachedToWindow(v: View) = Unit
      override fun onViewDetachedFromWindow(v: View) {
        clearPreDrawListener()
      }
    }
    detachListener = onDetach
    view.addOnAttachStateChangeListener(onDetach)
    previousRootAccessibility = blurTarget.importantForAccessibility
    blurTarget.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
  }

  private fun clearPreDrawListener() {
    detachListener?.let {
      view.removeOnAttachStateChangeListener(it)
      detachListener = null
    }
    val listener = preDrawListener ?: return
    preDrawListener = null
    if (view.viewTreeObserver.isAlive) {
      view.viewTreeObserver.removeOnPreDrawListener(listener)
    }
  }

  fun back() {
    when (emojiSheet) {
      EmojiSheetState.NONE, EmojiSheetState.UP -> close(null)
      EmojiSheetState.GOING -> Unit
    }
  }

  fun close(pick: HoldMenuPick?, fade: Boolean = false) {
    if (closing) return
    picked = pick
    frozenClosingLift = if (emojiSheet != EmojiSheetState.NONE) {
      placement?.let { computeSheetLift(it, sheetTop.value) } ?: 0f
    } else {
      0f
    }
    val candidate = if (fade || reduceMotion) null else restingFrame()
    val clip = if (candidate != null) (restingClip() ?: sourceClip) else null
    val visibleBack = if (candidate != null && clip != null && candidate.bottom > clip.top && candidate.top < clip.bottom) {
      candidate
    } else {
      null
    }
    back = visibleBack
    backClip = if (visibleBack != null) clip else null
    if (visibleBack == null) fading()
    if (emojiSheet == EmojiSheetState.UP) emojiSheet = EmojiSheetState.GOING
    closing = true
  }

  /**
   * Hides immediately and defers removal to the next main-loop turn so detaching during
   * react-native-screens' drawAndRelease never mutates children mid-draw.
   */
  fun removeNow() {
    clearPreDrawListener()
    blurTarget.importantForAccessibility = previousRootAccessibility
    view.visibility = View.GONE
    hostContainer.post { hostContainer.removeView(view) }
  }

  private fun finish() {
    removeNow()
    closed(picked)
  }

  private fun choose(item: OverlayItem) {
    if (closing) return
    val directTap = slide == null
    when (item) {
      is OverlayItem.AnyEmoji -> {
        val reactions = offer.reactions ?: return
        if (reactions.moreButton == "native") {
          emojiSheet = EmojiSheetState.UP
        } else {
          if (directTap && theme.hapticsEnabled) tickHaptic()
          close(HoldMenuPick.More)
        }
      }
      is OverlayItem.Emoji -> {
        if (directTap && theme.hapticsEnabled) tickHaptic()
        close(HoldMenuPick.Emoji(item.emoji))
      }
      is OverlayItem.Action -> if (!item.disabled) {
        if (directTap && theme.hapticsEnabled) tickHaptic()
        close(HoldMenuPick.Action(item.actionId))
      }
    }
  }

  private fun tickHaptic() {
    view.performHapticFeedback(
      if (Build.VERSION.SDK_INT >= 34) {
        HapticFeedbackConstants.SEGMENT_TICK
      } else {
        HapticFeedbackConstants.CLOCK_TICK
      },
    )
  }

  private fun itemAt(point: HoldMenuPoint): String? {
    val screen = IntArray(2).also { hostContainer.rootView.getLocationOnScreen(it) }
    val x = (point.x * density).toFloat() - screen[0]
    val y = (point.y * density).toFloat() - screen[1]
    return items.values.firstOrNull { (item, coords) ->
      coords.isAttached &&
        !(emojiSheet != EmojiSheetState.NONE && item is OverlayItem.Action) &&
        !(item is OverlayItem.Action && item.disabled) &&
        coords.boundsInWindow().contains(Offset(x, y))
    }?.first?.id
  }

  private fun dp(raw: Float): Double = raw / density.toDouble()

  fun track(rawX: Float, rawY: Float) {
    val now = slide ?: return
    if (closing) return
    if (!now.move(HoldMenuPoint(dp(rawX), dp(rawY))) { itemAt(it) }) return
    highlighted = now.over
    if (now.over != null && theme.hapticsEnabled) {
      tickHaptic()
    }
  }

  fun letGo(at: Pair<Float, Float>?) {
    val now = slide ?: return
    if (closing) return
    val ending = at?.let { (x, y) -> now.end(HoldMenuPoint(dp(x), dp(y))) { itemAt(it) } } ?: now.cancel()
    slide = null
    highlighted = null
    if (ending is HoldMenuSlide.Ending.Pick) {
      items[ending.id]?.first?.let { choose(it) }
    }
  }

  private fun barItems(): List<OverlayItem> {
    val reactions = offer.reactions ?: return emptyList()
    val hasMore = reactions.moreButton != "none"
    val totalSlots = max(1, ((area.width - 2.0 * BAR_PADDING) / CELL).toInt())
    val emojiRoom = if (hasMore) max(0, totalSlots - 1) else totalSlots
    val kept = reactions.emojis.toMutableList()
    while (kept.size > emojiRoom) {
      val drop = kept.indexOfLast { it !in reactions.selected }
      if (drop >= 0) kept.removeAt(drop) else kept.removeAt(kept.lastIndex)
    }
    val list = kept.map { OverlayItem.Emoji(it) }.toMutableList<OverlayItem>()
    if (hasMore) list.add(OverlayItem.AnyEmoji)
    return list
  }

  private fun registerItem(item: OverlayItem, coords: LayoutCoordinates) {
    items[item.id] = item to coords
  }

  /**
   * Computes upward translation (<= 0 px) to keep the lifted bubble and reaction bar visible
   * above the "+" emoji sheet, clamped so the reaction bar never crosses the top safe viewport.
   */
  private fun computeSheetLift(shown: HoldMenuPlacement, sheetTop: Float?): Float {
    if (sheetTop == null) return 0f
    val copyBottom = ((shown.copy.y + shown.copy.height) * density).toFloat()
    val topBound = if (offer.hasReactions && shown.bar != null) {
      (shown.bar.y * density).toFloat()
    } else {
      (shown.copy.y * density).toFloat()
    }
    val viewportTop = (shown.viewport.y * density).toFloat()
    val gapPx = (HoldMenuLayoutOptions.DEFAULT.gap * density).toFloat()
    val wanted = min(0f, sheetTop - gapPx - copyBottom)
    return max(wanted, viewportTop - topBound)
  }

  @OptIn(ExperimentalComposeUiApi::class)
  @Composable
  private fun OverlayContent() {
    // Official Material 3 StandardMotionTokens: DefaultSpatial (0.9f, 700f) on open,
    // FastSpatial stiffness with critically damped settle (1.0f, 1400f) on close.
    val openMotion = remember { spring<Float>(dampingRatio = 0.9f, stiffness = 700f) }
    val closeMotion = remember { spring<Float>(dampingRatio = 1.0f, stiffness = 1400f) }
    val firstFocus = remember { FocusRequester() }
    val layoutDir = if (offer.rtl) LayoutDirection.Rtl else LayoutDirection.Ltr

    LaunchedEffect(handedOff, closing) {
      if (!closing) {
        if (!handedOff) return@LaunchedEffect
        if (reduceMotion) {
          progress.snapTo(1f)
        } else {
          // Wait one frame after the atomic p = 0 handoff draw so the open spring gets every frame.
          withFrameNanos {}
          progress.animateTo(1f, openMotion)
        }
        runCatching { firstFocus.requestFocus() }
      } else {
        clearPreDrawListener()
        if (!handedOff) {
          finish()
          return@LaunchedEffect
        }
        if (reduceMotion) {
          progress.snapTo(0f)
        } else {
          progress.animateTo(0f, closeMotion)
        }
        snapshotFlow { emojiSheet }.first { it == EmojiSheetState.NONE }
        finish()
      }
    }

    val backdropColor = when {
      theme.backdropKind == "none" -> Color.Transparent
      blurredBackdrop != null -> Color.Black.copy(alpha = if (resolvedColors.isDark) 0.22f else 0.12f)
      else -> resolvedColors.scrim
    }

    CompositionLocalProvider(LocalLayoutDirection provides layoutDir) {
      MaterialTheme(colorScheme = resolvedColors.colorScheme) {
        Box(
          Modifier
            .fillMaxSize()
            .semantics {
              testTagsAsResourceId = true
              paneTitle = offer.labels.closeMenu
            }
            .onSizeChanged { size ->
              val first = openedSize
              if (first == null) openedSize = size else if (first != size) close(null, fade = true)
            },
        ) {
          if (blurredBackdrop != null) {
            Image(
              bitmap = remember(blurredBackdrop) { blurredBackdrop.asImageBitmap() },
              contentDescription = null,
              contentScale = ContentScale.FillBounds,
              modifier = Modifier
                .fillMaxSize()
                // Reach full opaque blur early along the same clock so sharp chat text never shows through panels.
                .graphicsLayer { alpha = (progress.value * 2.2f).coerceIn(0f, 1f) },
            )
          }
          Box(
            Modifier
              .fillMaxSize()
              .testTag("holdmenu.backdrop")
              .graphicsLayer { alpha = progress.value.coerceIn(0f, 1f) }
              .background(backdropColor)
              .semantics {
                contentDescription = offer.labels.closeMenu
                role = Role.Button
              }
              .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
              ) { close(null) },
          )
          Stack(firstFocus)
          if (emojiSheet != EmojiSheetState.NONE) AnyEmojiSheet()
        }
      }
    }
  }

  @Composable
  private fun Stack(firstFocus: FocusRequester) {
    val hasReactions = offer.hasReactions
    val hasActions = offer.hasActions
    val actionsVisibility by animateFloatAsState(
      targetValue = if (emojiSheet == EmojiSheetState.NONE && !closing) 1f else 0f,
      animationSpec = tween(durationMillis = if (reduceMotion) 0 else 160),
      label = "actionsVisibility",
    )
    Layout(
      content = {
        Copy()
        if (hasReactions) Bar(firstFocus) else Box(Modifier.size(0.dp))
        if (hasActions) Actions(if (!hasReactions) firstFocus else null) else Box(Modifier.size(0.dp))
      },
      modifier = Modifier
        .fillMaxSize()
        .drawWithContent {
          val shown = placement
          if (shown == null) {
            drawContent()
          } else {
            clipRect(
              top = (shown.clip.y * density).toFloat(),
              bottom = (shown.clip.maxY * density).toFloat(),
            ) {
              this@drawWithContent.drawContent()
            }
          }
        },
    ) { measurables, constraints ->
      val widest = (area.width * density).roundToInt().coerceAtLeast(1)
      val copyH = picture.sumOf { it.height }.takeIf { it > 0 } ?: from.height().coerceAtLeast(1)
      val copyW = picture.firstOrNull()?.width ?: from.width().coerceAtLeast(1)
      val copyPlaceable = measurables[0].measure(Constraints.fixed(copyW, copyH))

      val barPlaceable = if (hasReactions) {
        measurables[1].measure(Constraints(maxWidth = widest))
      } else {
        measurables[1].measure(Constraints.fixed(0, 0))
      }

      val actionsNaturalWidth = if (hasActions) {
        measurables[2].maxIntrinsicWidth(Constraints.Infinity).coerceAtMost(widest)
      } else {
        0
      }
      val actionsNaturalHeight = if (hasActions) {
        measurables[2].maxIntrinsicHeight(actionsNaturalWidth)
      } else {
        0
      }

      val shown = placement ?: HoldMenuLayout.place(
        window = windowSize,
        safe = safe,
        copy = copyRect,
        bar = if (hasReactions) {
          HoldMenuSize(barPlaceable.width / density.toDouble(), barPlaceable.height / density.toDouble())
        } else {
          null
        },
        actions = if (hasActions) {
          HoldMenuSize(actionsNaturalWidth / density.toDouble(), actionsNaturalHeight / density.toDouble())
        } else {
          null
        },
        alignRight = offer.alignRight,
        options = HoldMenuLayoutOptions(pixelScale = density.toDouble()),
      ).also { placement = it }

      val actionsPlaceable = if (hasActions && shown.actions != null) {
        measurables[2].measure(
          Constraints(
            maxWidth = widest,
            maxHeight = min(actionsNaturalHeight, (shown.actions.height * density).roundToInt()).coerceAtLeast(0),
          ),
        )
      } else {
        measurables[2].measure(Constraints.fixed(0, 0))
      }

      fun px(value: Double) = (value * density).roundToInt()
      val target = shown.copy
      val rest = shown.scale.toFloat()
      val w = copyW.toFloat()
      val h = copyH.toFloat()
      val targetCenter = Offset(
        ((target.x + target.width / 2.0) * density).toFloat(),
        (target.y * density + h * rest / 2.0).toFloat(),
      )

      layout(constraints.maxWidth, constraints.maxHeight) {
        fun currentLiftY(p: Float): Float {
          return when {
            closing -> if (reduceMotion) 0f else frozenClosingLift * p
            emojiSheet != EmojiSheetState.NONE -> computeSheetLift(shown, sheetTop.value)
            else -> 0f
          }
        }

        fun copyNow(): Pair<Offset, Float> {
          val p = progress.value.coerceIn(0f, 1f)
          val end = back
          if (reduceMotion || (closing && end == null)) return targetCenter to rest
          val start = if (closing && end != null) end else from
          val startCenter = Offset(
            start.exactCenterX() - origin[0].toFloat(),
            start.top - origin[1].toFloat() + h / 2f,
          )
          val startScale = if (closing) 1f else shownScale
          return Offset(
            startCenter.x + (targetCenter.x - startCenter.x) * p,
            startCenter.y + (targetCenter.y - startCenter.y) * p,
          ) to (startScale + (rest - startScale) * p)
        }

        copyPlaceable.placeWithLayer(0, 0) {
          val p = progress.value.coerceIn(0f, 1f)
          val (center, scale) = copyNow()
          val liftY = currentLiftY(p)
          translationX = center.x - w / 2f
          translationY = center.y - h / 2f + liftY
          scaleX = scale
          scaleY = scale
          val pivotYFrac = if (closing || reduceMotion) 0.5f else shownPivotYFraction + (0.5f - shownPivotYFraction) * p
          transformOrigin = TransformOrigin(0.5f, pivotYFrac)
          alpha = if (reduceMotion || (closing && back == null)) p else 1f
          compositingStrategy = CompositingStrategy.ModulateAlpha
        }

        fun placePanel(
          placeable: androidx.compose.ui.layout.Placeable,
          rect: HoldMenuRect?,
          visibility: Float,
          followsSheetLift: Boolean,
        ) {
          if (rect == null || placeable.width == 0 || placeable.height == 0) return
          val x = px(rect.x)
          val y = px(rect.y)
          val side = if (offer.alignRight) 1f else -1f
          val aboveCopy = rect.y < target.y
          val restingX = targetCenter.x + side * w * rest / 2f
          val restingY = if (aboveCopy) {
            (target.y * density).toFloat()
          } else {
            ((target.y + target.height) * density).toFloat()
          }
          val activeClip = if (closing && back != null) (backClip ?: sourceClip) else sourceClip
          val clipTop0 = (activeClip.top - origin[1]).toFloat()
          val clipBottom0 = (activeClip.bottom - origin[1]).toFloat()
          placeable.placeWithLayer(x, y) {
            val p = progress.value.coerceIn(0f, 1f)
            val (center, scale) = copyNow()
            val end = back
            val start = if (closing && end != null) end else from
            val rawStartY = (if (aboveCopy) start.top else start.bottom) - origin[1].toFloat()
            val clampedStartY = if (clipBottom0 > clipTop0) {
              rawStartY.coerceIn(clipTop0, clipBottom0)
            } else {
              rawStartY
            }
            val nowX = center.x + side * w * scale / 2f
            val nowY = if (reduceMotion || (closing && end == null)) {
              restingY
            } else {
              clampedStartY + (restingY - clampedStartY) * p
            }
            val liftY = if (followsSheetLift) currentLiftY(p) else 0f
            translationX = if (reduceMotion) 0f else (nowX - restingX)
            translationY = (if (reduceMotion) 0f else (nowY - restingY)) + liftY
            val grown = if (reduceMotion) 1f else (SURFACE_FROM + (1f - SURFACE_FROM) * p)
            scaleX = grown
            scaleY = grown
            transformOrigin = TransformOrigin(
              (restingX - x) / placeable.width.coerceAtLeast(1),
              (restingY - y) / placeable.height.coerceAtLeast(1),
            )
            // Fade bar and panel out ahead of the scale tail on close so no tiny ghost lingers.
            val openCloseAlpha = if (closing) ((p - 0.25f) / 0.75f).coerceIn(0f, 1f) else p
            alpha = openCloseAlpha * visibility
          }
        }

        placePanel(barPlaceable, shown.bar, visibility = 1f, followsSheetLift = true)
        placePanel(actionsPlaceable, shown.actions, visibility = actionsVisibility, followsSheetLift = false)
      }
    }
  }

  @Composable
  private fun Copy() {
    val strips = remember { picture.map { it.asImageBitmap() } }
    Box(
      Modifier
        .fillMaxSize()
        .drawBehind {
          fun DrawScope.drawStrips() {
            var top = 0f
            for (strip in strips) {
              drawImage(strip, topLeft = Offset(0f, top))
              top += strip.height
            }
          }
          val shown = placement
          if (shown == null) {
            drawStrips()
            return@drawBehind
          }
          val p = progress.value.coerceIn(0f, 1f)
          val rest = shown.scale.toFloat()
          val h = size.height
          val fadingOut = reduceMotion || (closing && back == null)
          val activeClip = if (closing && back != null) (backClip ?: sourceClip) else sourceClip
          val startFrame = if (closing && back != null) (back ?: from) else from

          // Single visible window W(p) interpolated linearly on the same clock `p` as the flight.
          val restTop = (shown.copy.y * density).toFloat()
          val restBottom = ((shown.copy.y + shown.copy.height) * density).toFloat()
          val listTop = (maxOf(startFrame.top, activeClip.top) - origin[1]).toFloat()
          val listBottom = (minOf(startFrame.bottom, activeClip.bottom) - origin[1]).toFloat()
          val hasListWindow = listBottom > listTop
          val winTop = if (fadingOut || !hasListWindow) restTop else listTop + (restTop - listTop) * p
          val winBottom = if (fadingOut || !hasListWindow) restBottom else listBottom + (restBottom - listBottom) * p

          val targetCenterY = (shown.copy.y * density + h * rest / 2.0).toFloat()
          val startCenterY = startFrame.top - origin[1].toFloat() + h / 2f
          val startScale = if (closing) 1f else shownScale
          val centerY = if (fadingOut) targetCenterY else startCenterY + (targetCenterY - startCenterY) * p
          val scale = (if (fadingOut) rest else startScale + (rest - startScale) * p).coerceAtLeast(0.01f)

          val pivotYFrac = if (closing || reduceMotion) 0.5f else shownPivotYFraction + (0.5f - shownPivotYFraction) * p
          val pivotY = h * pivotYFrac
          val layerTop = centerY - h / 2f
          val localTop = pivotY + (winTop - (layerTop + pivotY)) / scale
          val localBottom = pivotY + (winBottom - (layerTop + pivotY)) / scale

          if (shown.arrangement != HoldMenuArrangement.CUT) {
            val aa = 2f * density / scale
            val clipTop = if (!fadingOut && startFrame.top < activeClip.top) localTop else localTop - aa
            val clipBottom = if (!fadingOut && startFrame.bottom > activeClip.bottom) localBottom else localBottom + aa
            clipRect(top = clipTop, bottom = clipBottom) { drawStrips() }
            return@drawBehind
          }

          val fadeHeight = CUT_FADE * density / scale
          val fadeStrength = if (fadingOut) 1f else p
          val solidBottom = max(localTop, localBottom - fadeHeight)
          clipRect(top = localTop, bottom = solidBottom) { drawStrips() }
          val band = androidx.compose.ui.geometry.Rect(0f, solidBottom, size.width, localBottom)
          if (band.height > 0.5f) {
            drawIntoCanvas { canvas ->
              canvas.saveLayer(band, Paint())
              clipRect(top = band.top, bottom = band.bottom) { drawStrips() }
              drawRect(
                Brush.verticalGradient(
                  listOf(Color.Black, Color.Black.copy(alpha = 1f - fadeStrength)),
                  startY = band.top,
                  endY = band.bottom,
                ),
                topLeft = band.topLeft,
                size = band.size,
                blendMode = BlendMode.DstIn,
              )
              canvas.restore()
            }
          }
        },
    )
  }

  @Composable
  private fun Bar(firstFocus: FocusRequester) {
    val localDensity = LocalDensity.current
    val reactions = offer.reactions ?: return
    val barShape = theme.barRadiusDp?.let { RoundedCornerShape(it.dp) } ?: CircleShape
    val border = resolvedColors.surfaceBorder?.let { BorderStroke(1.dp, it) }
    val items = barItems()
    val focusedIndex = items.indexOfFirst { it.id == highlighted && it is OverlayItem.Emoji }

    // Reserve FOCUS_REACH headroom above the pill so the lifted emoji never clips against the
    // pill shape or status bar, while keeping the pill's bottom gap uniform with the lifted item.
    Box(Modifier.padding(top = FOCUS_REACH.dp)) {
      Box {
        Surface(
          modifier = Modifier.matchParentSize(),
          shape = barShape,
          shadowElevation = BAR_ELEVATION.dp,
          color = resolvedColors.surface,
          border = border,
        ) {}
        Row(Modifier.padding(BAR_PADDING.toFloat().dp)) {
          items.forEachIndexed { index, item ->
            val isSelected = item is OverlayItem.Emoji && item.emoji in reactions.selected
            val isFocused = highlighted == item.id
            val lifts = isFocused && item is OverlayItem.Emoji && !reduceMotion
            val scale by animateFloatAsState(
              targetValue = if (lifts) FOCUS_SCALE else 1f,
              animationSpec = spring(dampingRatio = 0.72f, stiffness = 900f),
              label = "emojiScale",
            )
            val liftY by animateFloatAsState(
              targetValue = if (lifts) -FOCUS_RISE * density else 0f,
              animationSpec = spring(dampingRatio = 0.72f, stiffness = 900f),
              label = "emojiLift",
            )
            val nudgeTarget = when {
              reduceMotion || lifts || focusedIndex < 0 -> 0f
              index == focusedIndex - 1 -> -NEIGHBOR_NUDGE * density
              index == focusedIndex + 1 -> NEIGHBOR_NUDGE * density
              else -> 0f
            }
            val nudgeX by animateFloatAsState(
              targetValue = nudgeTarget,
              animationSpec = spring(dampingRatio = 0.78f, stiffness = 900f),
              label = "emojiNudge",
            )
            val tag = when (item) {
              is OverlayItem.Emoji -> "holdmenu.reaction.${item.emoji}"
              is OverlayItem.AnyEmoji -> "holdmenu.more"
              is OverlayItem.Action -> "holdmenu.action.${item.actionId}"
            }
            Box(
              Modifier
                .size(CELL.toFloat().dp)
                .testTag(tag)
                .onGloballyPositioned { registerItem(item, it) }
                .let { if (index == 0) it.focusRequester(firstFocus) else it }
                .graphicsLayer {
                  val p = progress.value.coerceIn(0f, 1f)
                  // Single-clock emoji entrance wave derived directly from `progress`.
                  val stagger = if (reduceMotion || closing) 0f else (index * 0.045f).coerceAtMost(0.32f)
                  val e = if (reduceMotion) 1f else ((p - stagger) / (1f - stagger)).coerceIn(0f, 1f)
                  val entryScale = 0.72f + 0.28f * e
                  val entryDrop = (1f - e) * 8f * density
                  alpha = e
                  scaleX = entryScale
                  scaleY = entryScale
                  translationX = nudgeX
                  translationY = entryDrop
                }
                .background(
                  when {
                    isSelected -> resolvedColors.reactionSelected
                    isFocused && !lifts -> resolvedColors.highlight
                    else -> Color.Transparent
                  },
                  CircleShape,
                )
                .semantics {
                  contentDescription = if (item is OverlayItem.Emoji) {
                    val origIdx = reactions.emojis.indexOf(item.emoji)
                    offer.labels.reactLabel(item.emoji, origIdx)
                  } else {
                    offer.labels.moreEmoji
                  }
                  role = Role.Button
                  if (isSelected) selected = true
                }
                .clickable(
                  interactionSource = remember { MutableInteractionSource() },
                  indication = ripple(bounded = false, radius = (CELL / 2.0).dp),
                ) { choose(item) },
              contentAlignment = Alignment.Center,
            ) {
              when (item) {
                is OverlayItem.Emoji -> Text(
                  text = item.emoji,
                  fontSize = with(localDensity) { theme.emojiSizeDp.dp.toSp() },
                  // Lift and scale only the glyph so a selected reaction's pill stays seated in the bar.
                  modifier = Modifier.graphicsLayer {
                    scaleX = scale
                    scaleY = scale
                    translationY = liftY
                  },
                )
                else -> HoldMenuActionIcon(
                  context = context,
                  kind = "builtin",
                  name = "add",
                  fontFamilyName = null,
                  defaultIconFont = theme.defaultIconFont,
                  tint = resolvedColors.secondaryText,
                  rtl = offer.rtl,
                  mirrorInRTL = false,
                )
              }
            }
          }
        }
      }
    }
  }

  @Composable
  private fun Actions(firstFocus: FocusRequester?) {
    val localDensity = LocalDensity.current
    val currentFontScale = localDensity.fontScale.coerceAtMost(theme.maxFontSizeMultiplier)
    val titleSize = (theme.titleSizeSp * currentFontScale / localDensity.fontScale).sp
    val subtitleSize = (theme.subtitleSizeSp * currentFontScale / localDensity.fontScale).sp
    val customFont = remember(theme.fontFamily) {
      theme.fontFamily?.takeIf { it.isNotEmpty() }?.let { family ->
        ReactFontManager.getInstance().getTypeface(family, Typeface.NORMAL, context.assets)?.let { FontFamily(it) }
      }
    }
    val panelShape = theme.panelRadiusDp?.let { RoundedCornerShape(it.dp) } ?: MaterialTheme.shapes.large
    val border = resolvedColors.surfaceBorder?.let { BorderStroke(1.dp, it) }
    var assignedFocus = false

    Surface(
      shape = panelShape,
      tonalElevation = MenuDefaults.TonalElevation,
      shadowElevation = MenuDefaults.ShadowElevation,
      color = resolvedColors.surface,
      border = border,
    ) {
      Column(
        Modifier
          .width(IntrinsicSize.Max)
          .widthIn(min = MENU_WIDTH.dp)
          .verticalScroll(rememberScrollState())
          .padding(vertical = 8.dp),
      ) {
        offer.sections.forEachIndexed { sectionIndex, section ->
          if (sectionIndex > 0) {
            HorizontalDivider(
              color = resolvedColors.separator,
              modifier = Modifier.padding(vertical = 4.dp),
            )
          }
          if (!section.title.isNullOrEmpty()) {
            Text(
              text = section.title,
              color = resolvedColors.secondaryText,
              fontSize = subtitleSize,
              fontWeight = FontWeight.SemiBold,
              fontFamily = customFont,
              modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
            )
          }
          for (action in section.items) {
            val item = OverlayItem.Action(action.id, action.disabled)
            val tint = when {
              action.disabled -> resolvedColors.secondaryText.copy(alpha = 0.5f)
              action.destructive -> resolvedColors.destructive
              else -> resolvedColors.text
            }
            val needsFocus = firstFocus != null && !assignedFocus && !action.disabled
            if (needsFocus) assignedFocus = true
            val iconKind = if (action.checked) "builtin" else action.iconKind
            val iconName = if (action.checked) "check" else action.iconName

            DropdownMenuItem(
              text = {
                Column {
                  Text(
                    text = action.title,
                    color = tint,
                    fontSize = titleSize,
                    fontFamily = customFont,
                  )
                  if (!action.subtitle.isNullOrEmpty()) {
                    Text(
                      text = action.subtitle,
                      color = if (action.disabled) tint else resolvedColors.secondaryText,
                      fontSize = subtitleSize,
                      fontFamily = customFont,
                    )
                  }
                }
              },
              leadingIcon = if (!iconName.isNullOrEmpty()) {
                {
                  HoldMenuActionIcon(
                    context = context,
                    kind = iconKind,
                    name = iconName,
                    fontFamilyName = action.iconFont,
                    defaultIconFont = theme.defaultIconFont,
                    tint = tint,
                    rtl = offer.rtl,
                    mirrorInRTL = action.mirrorInRTL,
                  )
                }
              } else {
                null
              },
              enabled = !action.disabled,
              onClick = { choose(item) },
              modifier = Modifier
                .fillMaxWidth()
                .testTag("holdmenu.action.${action.id}")
                .onGloballyPositioned { registerItem(item, it) }
                .let { if (needsFocus) it.focusRequester(firstFocus) else it }
                .semantics {
                  if (action.checked) selected = true
                  if (action.disabled) disabled()
                }
                .background(
                  if (!action.disabled && highlighted == item.id) resolvedColors.highlight else Color.Transparent,
                ),
            )
          }
        }
      }
    }
  }

  @Composable
  private fun AnyEmojiSheet() {
    val localDensity = LocalDensity.current
    val scope = rememberCoroutineScope()
    val expandedTop = (safe.top * density).toFloat()
    val halfTop = (sheetHiddenTop * 0.48f).coerceAtLeast(expandedTop)
    val sheetHeightDp = with(localDensity) { (sheetHiddenTop - expandedTop).coerceAtLeast(1f).toDp() }
    val openMotion = remember { spring<Float>(dampingRatio = 0.9f, stiffness = 700f) }
    val closeMotion = remember { spring<Float>(dampingRatio = 1.0f, stiffness = 1400f) }
    val border = resolvedColors.surfaceBorder?.let { BorderStroke(1.dp, it) }

    fun settleSheet(velocityPxPerSec: Float) {
      if (emojiSheet != EmojiSheetState.UP || closing) return
      val dismissThreshold = halfTop + (sheetHiddenTop - halfTop) * 0.35f
      val expandThreshold = (expandedTop + halfTop) * 0.5f
      when {
        velocityPxPerSec > 900f || sheetTop.value > dismissThreshold -> close(null)
        velocityPxPerSec < -900f || sheetTop.value < expandThreshold -> {
          scope.launch {
            if (reduceMotion) sheetTop.snapTo(expandedTop) else sheetTop.animateTo(expandedTop, openMotion)
          }
        }
        else -> {
          scope.launch {
            if (reduceMotion) sheetTop.snapTo(halfTop) else sheetTop.animateTo(halfTop, openMotion)
          }
        }
      }
    }

    LaunchedEffect(emojiSheet) {
      when (emojiSheet) {
        EmojiSheetState.UP -> {
          if (reduceMotion) {
            sheetTop.snapTo(halfTop)
          } else {
            // Let EmojiPickerView inflate while offscreen so the rise + bubble lift run in lockstep at 60fps.
            sheetTop.snapTo(sheetHiddenTop)
            withFrameNanos {}
            sheetTop.animateTo(halfTop, openMotion)
          }
        }
        EmojiSheetState.GOING -> {
          if (reduceMotion) {
            sheetTop.snapTo(sheetHiddenTop)
          } else {
            sheetTop.animateTo(sheetHiddenTop, closeMotion)
          }
          emojiSheet = EmojiSheetState.NONE
        }
        EmojiSheetState.NONE -> Unit
      }
    }

    val sheetNestedScroll = remember(expandedTop, halfTop) {
      object : NestedScrollConnection {
        override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
          if (emojiSheet != EmojiSheetState.UP || closing) return Offset.Zero
          val dy = available.y
          if (dy < 0f && sheetTop.value > expandedTop + 0.5f) {
            val next = (sheetTop.value + dy).coerceIn(expandedTop, sheetHiddenTop)
            val consumedY = next - sheetTop.value
            scope.launch(start = CoroutineStart.UNDISPATCHED) { sheetTop.snapTo(next) }
            return Offset(0f, consumedY)
          }
          return Offset.Zero
        }

        override fun onPostScroll(
          consumed: Offset,
          available: Offset,
          source: NestedScrollSource,
        ): Offset {
          if (emojiSheet != EmojiSheetState.UP || closing) return Offset.Zero
          val dy = available.y
          if (dy > 0f) {
            val next = (sheetTop.value + dy).coerceIn(expandedTop, sheetHiddenTop)
            val consumedY = next - sheetTop.value
            scope.launch(start = CoroutineStart.UNDISPATCHED) { sheetTop.snapTo(next) }
            return Offset(0f, consumedY)
          }
          return Offset.Zero
        }

        override suspend fun onPreFling(available: Velocity): Velocity {
          if (emojiSheet != EmojiSheetState.UP || closing) return Velocity.Zero
          if (sheetTop.value > expandedTop + 1f) {
            settleSheet(available.y)
            return available
          }
          return Velocity.Zero
        }

        override suspend fun onPostFling(consumed: Velocity, available: Velocity): Velocity {
          if (emojiSheet != EmojiSheetState.UP || closing) return Velocity.Zero
          if (sheetTop.value > expandedTop + 1f) {
            settleSheet(available.y)
            return available
          }
          return Velocity.Zero
        }
      }
    }

    val nestedInterop = rememberNestedScrollInteropConnection()
    Surface(
      modifier = Modifier
        .fillMaxWidth()
        .height(sheetHeightDp)
        .graphicsLayer { translationY = sheetTop.value }
        .clickable(
          interactionSource = remember { MutableInteractionSource() },
          indication = null,
        ) {},
      shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
      color = resolvedColors.surface,
      tonalElevation = 1.dp,
      shadowElevation = 8.dp,
      border = border,
    ) {
      Column(
        Modifier
          .fillMaxSize()
          .nestedScroll(sheetNestedScroll)
          .padding(bottom = safe.bottom.dp),
      ) {
        Box(
          Modifier
            .fillMaxWidth()
            .draggable(
              orientation = Orientation.Vertical,
              enabled = emojiSheet == EmojiSheetState.UP && !closing,
              state = rememberDraggableState { delta ->
                scope.launch(start = CoroutineStart.UNDISPATCHED) {
                  sheetTop.snapTo((sheetTop.value + delta).coerceIn(expandedTop, sheetHiddenTop))
                }
              },
              onDragStopped = { velocity -> settleSheet(velocity) },
            )
            .padding(vertical = 14.dp),
          contentAlignment = Alignment.Center,
        ) {
          Box(
            Modifier
              .size(width = 32.dp, height = 4.dp)
              .background(resolvedColors.secondaryText.copy(alpha = 0.4f), CircleShape),
          )
        }
        AndroidView(
          factory = { ctx ->
            val themeRes = if (resolvedColors.isDark) {
              android.R.style.Theme_DeviceDefault
            } else {
              android.R.style.Theme_DeviceDefault_Light
            }
            EmojiPickerView(ContextThemeWrapper(ctx, themeRes)).apply {
              setOnEmojiPickedListener { close(HoldMenuPick.Emoji(it.emoji)) }
            }
          },
          modifier = Modifier
            .fillMaxWidth()
            .weight(1f)
            .nestedScroll(nestedInterop),
        )
      }
    }
  }

  companion object {
    private const val BAR_PADDING = 6.0
    private const val CELL = 44.0
    private const val FOCUS_SCALE = 1.45f
    private const val FOCUS_RISE = 16f
    private const val NEIGHBOR_NUDGE = 5f
    private const val FOCUS_REACH = 22f
    private const val BAR_ELEVATION = 2f
    private const val MENU_WIDTH = 212f
    private const val SURFACE_FROM = 0.2f
    private const val CUT_FADE = 32f
  }
}
