package com.emmanuelchucks.holdmenu

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.ContextThemeWrapper
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.inputmethod.InputMethodManager
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.OnBackPressedDispatcherOwner
import androidx.activity.findViewTreeOnBackPressedDispatcherOwner
import androidx.annotation.RequiresApi
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FloatSpringSpec
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.detectTapGestures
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
import androidx.compose.material.ripple.RippleAlpha
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalRippleConfiguration
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuDefaults
import androidx.compose.material3.RippleConfiguration
import androidx.compose.material3.RippleDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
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
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.rememberNestedScrollInteropConnection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.semantics.traversalIndex
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsAnimationCompat
import androidx.core.view.WindowInsetsCompat
import androidx.emoji2.emojipicker.EmojiPickerView
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.findViewTreeLifecycleOwner
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.findViewTreeSavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import kotlin.coroutines.resume
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull

private enum class EmojiSheetState { NONE, UP, GOING }

/** A view a hold adds to the trigger's window (the shield it waits under, a menu's frame), never one of the window's own. */
internal interface HoldFrame

/** A view of the window behind the menu, as it was before the menu hid it, so a close puts it back exactly. */
private class Background(private val view: View) {
  private val accessibility = view.importantForAccessibility
  private val focusability = (view as? ViewGroup)?.descendantFocusability

  fun hide() {
    view.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    (view as? ViewGroup)?.descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
  }

  fun restore() {
    view.importantForAccessibility = accessibility
    if (focusability != null) (view as ViewGroup).descendantFocusability = focusability
  }
}

private sealed interface OverlayItem {
  val id: String

  data class Reaction(val reaction: HoldMenuOffer.Reaction) : OverlayItem {
    override val id: String get() = "reaction:${reaction.index}"
  }

  data object AnyEmoji : OverlayItem {
    override val id: String get() = "any-emoji"
  }

  data class Action(val actionIndex: Int, val disabled: Boolean) : OverlayItem {
    override val id: String get() = "action:$actionIndex"
  }
}

/**
 * Waits for the renderer to draw the frame being made now, so a spring starts where its first frame is shown, as the
 * platform's own motion does: started before, a first frame slow to draw (a draw's first use since install) put the first
 * frame seen 55% into a tall lift. Each spring has its own, so one never starts on another's frame.
 */
@RequiresApi(29)
private class FirstFrame(private val observer: ViewTreeObserver) : Runnable {
  private val drawn = CompletableDeferred<Unit>()

  init {
    observer.registerFrameCommitCallback(this)
  }

  override fun run() {
    drawn.complete(Unit)
  }

  /** At most [CAP_MS]: a draw can end without one (its surface gone mid-draw, as at Home), and a commit isn't reported. */
  suspend fun await() {
    try {
      withTimeoutOrNull(CAP_MS) { drawn.await() }
    } finally {
      cancel()
    }
  }

  fun cancel() {
    if (observer.isAlive) observer.unregisterFrameCommitCallback(this)
  }

  private companion object {
    // Three frames at 60 Hz. A first draw slower than that (66 ms on a phone) moves the spring on by the rest only.
    const val CAP_MS = 50L
  }
}

/**
 * Native Jetpack Compose + Material 3 overlay for expo-hold-menu on Android.
 * A frame in the trigger's own window, above everything else that window shows, whether that's the
 * activity's or a dialog's (a React Native `<Modal>`). The menu never has a window of its own: it
 * would have to copy the trigger's window (secure, immersive, bars, cutout), and when it went, the
 * system would hand window focus back some time later, so focus put back and a pick that focuses a
 * text field would have to wait for that or miss. In one window, a close ends in one step.
 * Back and Escape (sheet first), Material 3 scrim & Material You dynamic color, single-spring
 * animation, tactile emoji bounce, and deferred detach to avoid ScreenStack.drawAndRelease crashes.
 */
class HoldMenuOverlay(
  private val context: Context,
  private val themeContext: Context,
  private val hostContainer: ViewGroup,
  private val fallbackLifecycleOwner: LifecycleOwner?,
  private val fallbackSavedStateOwner: SavedStateRegistryOwner?,
  private val from: Rect,
  private val sourceClip: Rect,
  private val picture: List<Bitmap>,
  private val sourceRotation: Float = 0f,
  private val sourceScaleX: Float = 1f,
  private val sourceScaleY: Float = 1f,
  private val offer: HoldMenuOffer,
  finger: Pair<Float, Float>?,
  /** A keyboard is up: the open puts it away as it shows. */
  private val typing: Boolean,
  /** Where the trigger is now, in the window, and the clip around it (null once it's gone). */
  private val restingFrame: () -> Rect?,
  private val restingClip: () -> Rect?,
  private val ready: () -> Unit,
  private val fading: () -> Unit,
  private val returnFocus: () -> Unit,
  private val closed: (HoldMenuPick?) -> Unit,
) {
  private val resolvedColors = HoldMenuResolvedColors.resolve(themeContext, offer.materialColors)
  private val composeView = ComposeView(context)
  private val hostFrame = object : FrameLayout(context), HoldFrame {
    init {
      // Never a TalkBack stop itself, also once emptied while it holds a Back key's release; its items are.
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
      isFocusable = true
      isFocusableInTouchMode = true
      // Drawn over, and taking the touches of, any view the app raised in the window.
      outlineProvider = null
      translationZ = HoldMenuView.ABOVE_WINDOW_Z
    }

    // Takes focus itself when the menu attaches, for Back and Escape, so the open's request on the first
    // item is a change TalkBack follows; but a keyboard or D-pad never stops on it beside the menu's items.
    override fun addFocusables(views: ArrayList<View>, direction: Int, focusableMode: Int) {
      val before = views.size
      super.addFocusables(views, direction, focusableMode)
      if (views.size - before > 1) views.remove(this)
    }

    // Back and Escape, every part of them, taken where a view gets a key first: a dialog's own key listener (React
    // Native's `<Modal>` closes itself from one on any release, cancelled or not) runs before its views'
    // `dispatchKeyEvent`, but after this. A key that went down here is closed by its own release, unless that's
    // cancelled: given up (a finger dragged off a nav bar's Back) or taken by the system, which then calls [backCallback]
    // (Android 16 with predictive back, before the release if the key is held).
    override fun dispatchKeyEventPreIme(event: KeyEvent): Boolean {
      if (event.keyCode != KeyEvent.KEYCODE_BACK && event.keyCode != KeyEvent.KEYCODE_ESCAPE) {
        return super.dispatchKeyEventPreIme(event)
      }
      when (event.action) {
        KeyEvent.ACTION_DOWN -> backKeyDown = true
        KeyEvent.ACTION_UP -> {
          val ours = backKeyDown
          backKeyDown = false
          if (removed) leaveWindow() else if (ours && !event.isCanceled) back()
        }
      }
      return true
    }

    // Focus taken from the frame left holding a key's release (an app's `requestFocus`, another hold): the release
    // isn't the menu's to take any more.
    override fun onFocusChanged(gainFocus: Boolean, direction: Int, previouslyFocusedRect: Rect?) {
      super.onFocusChanged(gainFocus, direction, previouslyFocusedRect)
      if (!gainFocus && removed && keyHeldBack) leaveWindow(returnFocus = false)
    }

    // Leaving touch mode by a key, as `ViewRootImpl` does for views: an item that held focus unseen (put there for
    // TalkBack) now shows it, and a navigation key does only that, so the first TAB, arrow or ENTER lands on it.
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
      if (event.action == KeyEvent.ACTION_DOWN && focusUnseen) {
        focusUnseen = false
        if (event.keyCode in NAVIGATION_KEYS) {
          revealedBy = event.keyCode
          return true
        }
      }
      if (event.action == KeyEvent.ACTION_UP && event.keyCode == revealedBy) {
        revealedBy = null
        return true
      }
      return super.dispatchKeyEvent(event)
    }

    // Focus that leaves the menu's views with nowhere to go (a touch after keyboard use, on a view that takes none in
    // touch mode, such as the emoji sheet's cells) comes back here, so Back and Escape still reach the menu first
    // rather than a `<Modal>`'s own key listener.
    override fun clearChildFocus(child: View?) {
      super.clearChildFocus(child)
      post { if (!removed && isAttachedToWindow && rootView.findFocus() == null) requestFocus() }
    }

    // A close under way when its window stops being visible ends here; one asked for after that ends in [close].
    override fun onWindowVisibilityChanged(visibility: Int) {
      super.onWindowVisibilityChanged(visibility)
      if (visibility != View.VISIBLE && closing) finish()
    }
  }.also { frame ->
    frame.addView(
      composeView,
      ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
    )
  }

  private val density = context.resources.displayMetrics.density
  private val reduceMotion: Boolean = run {
    val scale = Settings.Global.getFloat(
      context.contentResolver,
      Settings.Global.ANIMATOR_DURATION_SCALE,
      1f,
    )
    scale == 0f
  }
  // Already open under reduced motion: the first frame draws the copy at full opacity in the
  // same pass that hides the source.
  private val progress = Animatable(if (reduceMotion) 1f else 0f)

  // The menu opens on the message wherever it is, until it has landed: the lift has played, the row is still and the
  // keyboard the open put away has gone. A row that moves meanwhile moves its whole menu by one distance
  // (`HoldMenuLayout.place`), or, once closing, moves its home. This spring carries the copy and its menu that distance,
  // so it's the one motion whether the row glides, jumps or turns back. Landed, the menu stays where it is.
  private var carry by mutableFloatStateOf(0f)
  private var carrySpeed = 0f
  private var carryAim by mutableFloatStateOf(0f)
  private var row: Rect? = null
  private var rowMovedAt: Long? = null
  private var lifted = false
  private var landed by mutableStateOf(false)
  /** The row is on the move under the menu, or about to be. */
  private val settling get() = !landed && (typing || rowMovedAt != null)
  private var keyboardMoves = false
  /** The emoji button was chosen while the row was still moving: its sheet waits for the landing. */
  private var emojiWanted = false
  private var closing by mutableStateOf(false)
  private var handedOff by mutableStateOf(false)
  // Each spring's wait for the frame that shows its first state to be drawn, while there is one.
  private var openDrawn: FirstFrame? = null
  private var closeDrawn: FirstFrame? = null
  private var emojiSheet by mutableStateOf(EmojiSheetState.NONE)
  private var frozenClosingLift = 0f
  private var highlighted by mutableStateOf<String?>(null)
  private var back by mutableStateOf<Rect?>(null)
  private var backClip by mutableStateOf<Rect?>(null)
  private var picked: HoldMenuPick? = null
  private var fingerAt = finger
  private var slide = finger?.let { (x, y) ->
    HoldMenuSlide(HoldMenuPoint(x / density.toDouble(), y / density.toDouble()))
  }
  private val items = mutableMapOf<String, Pair<OverlayItem, LayoutCoordinates>>()
  private var placement by mutableStateOf<HoldMenuPlacement?>(null)
  private var openedSize: IntSize? = null
  private var background = emptyList<Background>()
  private var removed = false
  private var preDrawListener: ViewTreeObserver.OnPreDrawListener? = null
  private var detachListener: View.OnAttachStateChangeListener? = null
  private var itemFocused = false
  private var focusUnseen = false
  private var revealedBy: Int? = null
  private val touchModeListener = ViewTreeObserver.OnTouchModeChangeListener { touch ->
    // A Compose item has focus (not the emoji picker's views, which show their own).
    focusUnseen = !touch && itemFocused && hostFrame.findFocus()?.parent === composeView
  }
  private var backCallback: OnBackPressedCallback? = null
  /** A Back or Escape key went down on the menu, and its release hasn't come. */
  private var backKeyDown = false
  /** The frame, its menu taken down, stays focused only to take that release; the trigger's focus goes back after it. */
  private var keyHeldBack = false
  private var giveFocusBack = false

  /** The host in its window, where [restingFrame] measures; an `adjustPan` window's own scroll counts in neither. */
  private val origin = Rect().also { (hostContainer.rootView as ViewGroup).offsetDescendantRectToMyCoords(hostContainer, it) }
    .let { intArrayOf(it.left, it.top) }
  // The window as it is without a keyboard, which may be up and leaving: one that resizes for it grows by it meanwhile.
  // Its safe insets are the system bars and cutout where they overlap the menu's frame, as a window that isn't
  // edge-to-edge already keeps its content between them.
  private val windowHeight: Int
  private val safe: HoldMenuInsets

  init {
    val root = hostContainer.rootView
    val insets = hostContainer.rootWindowInsets?.let { WindowInsetsCompat.toWindowInsetsCompat(it, hostContainer) }
    val bars = insets?.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
    val keyboard = insets?.getInsets(WindowInsetsCompat.Type.ime())?.bottom ?: 0
    val below = root.height - origin[1] - hostContainer.height
    val resized = typing && keyboard > 0 && below >= keyboard
    windowHeight = if (resized) root.height - origin[1] - (bars?.bottom ?: 0) else hostContainer.height
    fun overlap(inset: Int?, gap: Int) = max(0, (inset ?: 0) - gap) / density.toDouble()
    safe = HoldMenuInsets(
      overlap(bars?.top, origin[1]),
      overlap(bars?.left, origin[0]),
      overlap(bars?.bottom, root.height - origin[1] - windowHeight),
      overlap(bars?.right, root.width - origin[0] - hostContainer.width),
    )
  }

  private val windowSize = HoldMenuSize(hostContainer.width / density.toDouble(), windowHeight / density.toDouble())
  private val area = HoldMenuLayout.area(windowSize, safe)
  private val sheetHiddenTop = windowHeight.toFloat().coerceAtLeast(1f)
  private val sheetTop = Animatable(sheetHiddenTop)
  private var barSize: HoldMenuSize? = null
  private var actionsSize: HoldMenuSize? = null

  fun attach() {
    hostFrame.alpha = 0f
    row = from
    // A window that animates with the keyboard says it's hidden as the animation starts, while it, and the list riding
    // on it, still move; the animation's start is reported before that. As a direct child of the window's content, this
    // hears it wherever the trigger sits: no ancestor of the trigger that consumes insets (a `ComposeView`) is above it.
    if (typing) {
      ViewCompat.setWindowInsetsAnimationCallback(
        hostFrame,
        object : WindowInsetsAnimationCompat.Callback(DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
          override fun onPrepare(animation: WindowInsetsAnimationCompat) {
            if (animation.typeMask and WindowInsetsCompat.Type.ime() != 0) keyboardMoves = true
          }

          override fun onProgress(
            insets: WindowInsetsCompat,
            runningAnimations: MutableList<WindowInsetsAnimationCompat>,
          ): WindowInsetsCompat = insets

          override fun onEnd(animation: WindowInsetsAnimationCompat) {
            if (animation.typeMask and WindowInsetsCompat.Type.ime() != 0) keyboardMoves = false
          }
        },
      )
    }
    // Everything the window shows besides the menu: hidden from screen readers, and out of reach of a keyboard or
    // D-pad, so Tab wraps within the menu as it does in a dialog's window.
    background = (0 until hostContainer.childCount).map { hostContainer.getChildAt(it) }.filterNot { it is HoldFrame }
      .map { Background(it) }
    composeView.setContent { OverlayContent() }

    // Compose needs these owners above it; where the window's tree has none (a plain dialog), our own
    // frame carries the activity's, so the app's views are never changed.
    if (hostContainer.findViewTreeLifecycleOwner() == null && fallbackLifecycleOwner != null) {
      hostFrame.setViewTreeLifecycleOwner(fallbackLifecycleOwner)
    }
    if (hostContainer.findViewTreeSavedStateRegistryOwner() == null && fallbackSavedStateOwner != null) {
      hostFrame.setViewTreeSavedStateRegistryOwner(fallbackSavedStateOwner)
    }

    // The window's own dispatcher (the activity's, or a `<Modal>`'s dialog's), where the newest callback wins:
    // Back as a gesture, which sends no key.
    val backOwner = hostContainer.findViewTreeOnBackPressedDispatcherOwner()
      ?: (fallbackLifecycleOwner as? OnBackPressedDispatcherOwner)
    if (backOwner != null) {
      val cb = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
          back()
        }
      }
      backCallback = cb
      backOwner.onBackPressedDispatcher.addCallback(cb)
    }

    hostContainer.addView(
      hostFrame,
      ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
    )
    // While the keyboard is up, Back is the keyboard's; the frame takes the focus as it goes, below.
    if (!typing) hostFrame.requestFocus()

    val listener = object : ViewTreeObserver.OnPreDrawListener {
      override fun onPreDraw(): Boolean {
        if (placement == null) return true
        clearPreDrawListener()
        if (!closing) {
          hostFrame.alpha = 1f
          ready()
          handedOff = true
          openDrawn = firstFrame()
          // As the menu shows, as UIKit's does, not before: a hold that ends without a menu leaves the typing alone.
          // Through the input method's own request, not the window's insets controller, which tells the system only once
          // the hide's animation has ended: until then a view that takes the focus (the menu's first item) counts as more
          // typing, and brings the keyboard back (Android 13).
          if (typing) {
            hostFrame.post {
              if (removed) return@post
              context.getSystemService(InputMethodManager::class.java)?.hideSoftInputFromWindow(hostFrame.windowToken, 0)
              hostFrame.requestFocus()
            }
          }
        }
        return true
      }
    }
    preDrawListener = listener
    hostFrame.viewTreeObserver.addOnPreDrawListener(listener)
    // Taken away by anything but its own close (its window torn down), it still ends as a close does.
    val onDetach = object : View.OnAttachStateChangeListener {
      override fun onViewAttachedToWindow(v: View) = Unit
      override fun onViewDetachedFromWindow(v: View) = finish()
    }
    detachListener = onDetach
    hostFrame.addOnAttachStateChangeListener(onDetach)
    hostFrame.viewTreeObserver.addOnTouchModeChangeListener(touchModeListener)
    background.forEach { it.hide() }
  }

  /**
   * The wait for the frame being made now to be drawn, where a spring starts; none where nothing would draw it soon (the
   * window hidden, the screen off or dozing), under reduced motion (no spring), or in a window drawn in software, which
   * reports no commits.
   */
  private fun firstFrame(): FirstFrame? {
    val drawn = Build.VERSION.SDK_INT >= 29 && !reduceMotion && hostFrame.isHardwareAccelerated &&
      hostFrame.windowVisibility == View.VISIBLE && hostFrame.screenOn() && hostFrame.viewTreeObserver.isAlive
    return if (drawn) FirstFrame(hostFrame.viewTreeObserver) else null
  }

  private fun clearPreDrawListener() {
    val listener = preDrawListener ?: return
    preDrawListener = null
    if (hostFrame.viewTreeObserver.isAlive) {
      hostFrame.viewTreeObserver.removeOnPreDrawListener(listener)
    }
  }

  fun back() {
    if (closing) return
    when (emojiSheet) {
      EmojiSheetState.UP -> emojiSheet = EmojiSheetState.GOING
      EmojiSheetState.NONE -> close(null)
      EmojiSheetState.GOING -> Unit
    }
  }

  fun close(pick: HoldMenuPick?, fade: Boolean = false) {
    if (closing) {
      // On its way home to a row that now shows another item.
      if (fade) stopCarrying()
      return
    }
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
    // Where the carry, once it has arrived, puts them there.
    val carried = carryAim.roundToInt()
    back = visibleBack?.let { Rect(it).apply { offset(0, -carried) } }
    backClip = if (visibleBack != null) clip?.let { Rect(it).apply { offset(0, -carried) } } else null
    if (visibleBack == null) {
      stopCarrying()
      fading()
    } else {
      row = visibleBack
      // Mid-lift the copy is still part of the way from where its row was: it goes on from there, not from where the
      // row is now.
      carry += (1f - progress.value.coerceIn(0f, 1f)) * (from.top - (visibleBack.top - carried))
    }
    if (emojiSheet == EmojiSheetState.UP) emojiSheet = EmojiSheetState.GOING
    closing = true
    // A close nobody can watch ends at once: the menu isn't shown yet, or its window isn't visible (Home, the screen
    // off), where the window's frame clock, which runs the animation, has stopped. Its pick and its report never wait
    // for the app to come back.
    if (!handedOff || hostFrame.windowVisibility != View.VISIBLE) {
      finish()
      return
    }
    // A copy not lifted yet has nowhere to go back from, so its close has no first frame to wait for.
    if (progress.value > 0f) closeDrawn = firstFrame()?.also { hostFrame.invalidate() }
  }

  /** Takes the overlay down at once for a trigger that's going, without reporting a close; it does nothing after that. */
  fun removeNow() = takeDown(returnFocus = false)

  private fun takeDown(returnFocus: Boolean) {
    if (removed) return
    removed = true
    clearPreDrawListener()
    openDrawn?.cancel()
    closeDrawn?.cancel()
    detachListener?.let { hostFrame.removeOnAttachStateChangeListener(it) }
    detachListener = null
    if (hostFrame.viewTreeObserver.isAlive) hostFrame.viewTreeObserver.removeOnTouchModeChangeListener(touchModeListener)
    backCallback?.remove()
    backCallback = null
    background.forEach { it.restore() }
    giveFocusBack = returnFocus
    if (backKeyDown && hostFrame.hasFocus()) {
      // Its release would otherwise reach the window's own key handling (a `<Modal>` closes on it): the frame, emptied,
      // keeps the focus until then, and takes no touch.
      keyHeldBack = true
      hostFrame.requestFocus()
      composeView.visibility = View.GONE
    } else {
      leaveWindow()
    }
    // Hardware bitmaps hold GPU memory the GC barely sees; free them once the frame can't draw them again.
    Handler(Looper.getMainLooper()).post {
      picture.forEach { if (!it.isRecycled) it.recycle() }
    }
  }

  private fun leaveWindow(returnFocus: Boolean = giveFocusBack) {
    if (hostFrame.visibility == View.GONE) return
    keyHeldBack = false
    // Before the frame goes: hiding a frame that holds keyboard focus would hand it to the window's first view.
    if (returnFocus) returnFocus()
    hostFrame.visibility = View.GONE
    hostContainer.post { hostContainer.removeView(hostFrame) }
  }

  /**
   * Ends at once, skipping what's left of the close, and reports it with a pick already made, as
   * at the end of a normal close.
   */
  fun finish() {
    if (removed) return
    takeDown(returnFocus = true)
    closed(picked)
  }

  private fun choose(item: OverlayItem) {
    if (closing) return
    val directTap = slide == null
    when (item) {
      is OverlayItem.AnyEmoji -> {
        val reactions = offer.reactions ?: return
        if (reactions.emojiPicker != null) {
          if (settling) emojiWanted = true else emojiSheet = EmojiSheetState.UP
        } else {
          if (directTap) tickHaptic()
          close(HoldMenuPick.More)
        }
      }
      is OverlayItem.Reaction -> {
        if (directTap) tickHaptic()
        close(HoldMenuPick.Reaction(item.reaction.index))
      }
      is OverlayItem.Action -> if (!item.disabled) {
        if (directTap) tickHaptic()
        close(HoldMenuPick.Action(item.actionIndex))
      }
    }
  }

  private fun tickHaptic() {
    composeView.performHapticFeedback(
      if (Build.VERSION.SDK_INT >= 34) {
        HapticFeedbackConstants.SEGMENT_TICK
      } else {
        HapticFeedbackConstants.CLOCK_TICK
      },
    )
  }

  private fun itemAt(point: HoldMenuPoint): String? {
    val screen = IntArray(2).also { hostFrame.rootView.getLocationOnScreen(it) }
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
    fingerAt = rawX to rawY
    if (!now.move(HoldMenuPoint(dp(rawX), dp(rawY))) { itemAt(it) }) return
    highlighted = now.over
    if (now.over != null) {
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

  private fun barItems(): Pair<HoldMenuRow, List<OverlayItem>>? {
    val reactions = offer.reactions ?: return null
    val hasMore = reactions.moreEmoji != null
    val buttonSlot = if (hasMore) 1 else 0
    val row = HoldMenuLayout.row(
      count = reactions.items.size + buttonSlot,
      room = area.width,
      cell = CELL,
      // Material's least touch target is 48 dp, the cell itself, so the row never narrows its cells.
      minCell = CELL,
      inset = BAR_INSET,
      minInset = (BAR_HEIGHT - CELL) / 2.0,
    )
    val emojiRoom = max(0, row.count - buttonSlot)
    val kept = reactions.items.toMutableList()
    while (kept.size > emojiRoom) {
      val drop = kept.indexOfLast { !it.selected }
      if (drop >= 0) kept.removeAt(drop) else kept.removeAt(kept.lastIndex)
    }
    val list = kept.map { OverlayItem.Reaction(it) }.toMutableList<OverlayItem>()
    if (hasMore) list.add(OverlayItem.AnyEmoji)
    return row to list
  }

  /** Where the copy, the bar and the actions go for a trigger at [frame], once they've been measured. */
  private fun place(frame: Rect): HoldMenuPlacement = HoldMenuLayout.place(
    window = windowSize,
    safe = safe,
    trigger = HoldMenuRect(
      (frame.left - origin[0]) / density.toDouble(),
      (frame.top - origin[1]) / density.toDouble(),
      frame.width() / density.toDouble(),
      frame.height() / density.toDouble(),
    ),
    bar = barSize,
    actions = actionsSize,
    alignRight = offer.alignRight,
    options = HoldMenuLayoutOptions(pixelScale = density.toDouble(), barGap = BAR_GAP),
  )

  /** Carries the menu after its row until it has landed, a frame at a time. */
  private suspend fun follow() {
    val opened = withFrameNanos { it }
    var last = opened
    while (!landed || carry != carryAim) {
      val now = withFrameNanos { it }
      val before = row
      val current = restingFrame()
      val shown = placement
      if (!landed && before != null && current != null && shown != null && current != before) {
        carryAim = if (closing) {
          carryAim + current.top - before.top
        } else {
          ((place(current).copy.y - shown.copy.y) * density).toFloat()
        }
        row = current
        rowMovedAt = now
      }
      if (carry != carryAim) {
        val time = now - last
        val next = CARRY.getValueFromNanos(time, carry, carryAim, carrySpeed)
        carrySpeed = CARRY.getVelocityFromNanos(time, carry, carryAim, carrySpeed)
        val arrived = reduceMotion || (abs(next - carryAim) < 0.5f && abs(carrySpeed) < 10f)
        carry = if (arrived) carryAim else next
        if (arrived) carrySpeed = 0f
      }
      last = now
      // What's under a finger that rests changes as the menu moves.
      fingerAt?.let { (x, y) -> track(x, y) }
      // A list settles a frame or two after its keyboard has gone; one that never does isn't waited for.
      val still = rowMovedAt.let { it == null || now - it > ROW_STILL_NS } || now - opened > MOST_NS
      if (!landed && (lifted || closing) && !keyboardLeaving(now - opened) && still) {
        landed = true
        if (emojiWanted && !closing) emojiSheet = EmojiSheetState.UP
        emojiWanted = false
      }
    }
  }

  /** The keyboard the open put away is still going, for as long as one takes: Android 11 can leave out a hide's end. */
  private fun keyboardLeaving(sinceOpen: Long): Boolean {
    if (!typing || sinceOpen > KEYBOARD_NS) return false
    val insets = hostFrame.rootWindowInsets ?: return false
    return keyboardMoves || WindowInsetsCompat.toWindowInsetsCompat(insets, hostFrame).isVisible(WindowInsetsCompat.Type.ime())
  }

  /** The menu stays where it's drawn, whatever its row does. */
  private fun stopCarrying() {
    row = null
    carryAim = carry
    carrySpeed = 0f
  }

  private fun registerItem(item: OverlayItem, coords: LayoutCoordinates) {
    items[item.id] = item to coords
  }

  private fun computeSheetLift(shown: HoldMenuPlacement, sheetTop: Float?): Float {
    if (sheetTop == null) return 0f
    val copyBottom = ((shown.copy.y + shown.copy.height) * density).toFloat() + carry
    val topBound = carry + if (offer.hasReactions && shown.bar != null) {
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
    val openMotion = remember { spring<Float>(dampingRatio = OPEN_DAMPING, stiffness = OPEN_STIFFNESS) }
    val closeMotion = remember { spring<Float>(dampingRatio = 1.0f, stiffness = 1400f) }
    val firstFocus = remember { FocusRequester() }
    val moreFocus = remember { FocusRequester() }
    val cancelLabel = stringResource(android.R.string.cancel)
    val layoutDir = if (offer.rtl) LayoutDirection.Rtl else LayoutDirection.Ltr

    LaunchedEffect(Unit) {
      // Back or a drag down: once the sheet's views are gone, focus, and TalkBack's with it, goes back to
      // More emoji.
      var sheetWasUp = false
      snapshotFlow { emojiSheet }.collect { sheet ->
        if (sheet == EmojiSheetState.NONE && sheetWasUp && !closing) {
          withFrameNanos {}
          runCatching { moreFocus.requestFocus() }
        }
        sheetWasUp = sheet != EmojiSheetState.NONE
      }
    }

    LaunchedEffect(Unit) {
      snapshotFlow { handedOff }.first { it }
      follow()
    }

    LaunchedEffect(closing) {
      if (!closing) {
        // Opens on the hand-off frame once it's drawn, not on the recomposition it schedules a frame later.
        snapshotFlow { handedOff }.first { it }
        openDrawn?.await()
        if (reduceMotion) {
          progress.snapTo(1f)
        } else {
          progress.animateTo(1f, openMotion)
        }
        lifted = true
        runCatching { firstFocus.requestFocus() }
      } else {
        clearPreDrawListener()
        if (reduceMotion) {
          progress.snapTo(0f)
        } else {
          closeDrawn?.await()
          progress.animateTo(0f, closeMotion)
        }
        // Wait for the emoji sheet to leave the screen, not for its spring to settle: the last
        // ~0.13 s of a 1,200 px spring is sub-pixel motion off-screen, and the pick waited on it.
        snapshotFlow { emojiSheet == EmojiSheetState.NONE || sheetHiddenTop - sheetTop.value < 1f }.first { it }
        // Over its row, and with the keyboard gone, so a pick can bring it back.
        if (settling) snapshotFlow { landed && carry == carryAim }.first { it }
        finish()
      }
    }

    CompositionLocalProvider(LocalLayoutDirection provides layoutDir) {
      MaterialTheme(colorScheme = resolvedColors.colorScheme) {
        CompositionLocalProvider(LocalRippleConfiguration provides PRESS_RIPPLE) {
          Box(
            Modifier
              .fillMaxSize()
              .onFocusChanged { itemFocused = it.hasFocus }
              .let { mod -> offer.testID?.let { mod.testTag(it) } ?: mod }
              .semantics {
                testTagsAsResourceId = true
                isTraversalGroup = true
              }
              .onSizeChanged { size ->
                val first = openedSize
                // A window that resizes for the keyboard grows as it leaves, to the one the menu is laid out for.
                val growing = typing && first != null && size.width == first.width && size.height in first.height..windowHeight
                if (first == null || growing) openedSize = size else if (first != size) close(null, fade = true)
              },
          ) {
            Box(
              Modifier
                .fillMaxSize()
                .graphicsLayer { alpha = progress.value.coerceIn(0f, 1f) }
                .background(resolvedColors.scrim)
                // As Material's modal sheet scrim: a tap, and a named screen-reader stop read after the menu,
                // but never a keyboard focus stop.
                .pointerInput(Unit) { detectTapGestures { close(null) } }
                .semantics {
                  contentDescription = cancelLabel
                  traversalIndex = 1f
                  onClick {
                    close(null)
                    true
                  }
                },
            )
            Stack(firstFocus, moreFocus)
            if (emojiSheet != EmojiSheetState.NONE) {
              AnyEmojiSheet()
              if (safe.bottom > 0.0) {
                Box(
                  Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .height(safe.bottom.dp)
                    .graphicsLayer {
                      val bottomPx = (safe.bottom * density).toFloat().coerceAtLeast(1f)
                      alpha = ((sheetHiddenTop - sheetTop.value) / bottomPx).coerceIn(0f, 1f)
                    }
                    .background(resolvedColors.surface),
                )
              }
            }
          }
        }
      }
    }
  }

  @Composable
  private fun Stack(firstFocus: FocusRequester, moreFocus: FocusRequester) {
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
        if (hasReactions) Bar(firstFocus, moreFocus) else Box(Modifier.size(0.dp))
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
        }
        .graphicsLayer { translationY = carry },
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

      barSize = if (hasReactions) {
        HoldMenuSize(barPlaceable.width / density.toDouble(), barPlaceable.height / density.toDouble())
      } else {
        null
      }
      actionsSize = if (hasActions) {
        HoldMenuSize(actionsNaturalWidth / density.toDouble(), actionsNaturalHeight / density.toDouble())
      } else {
        null
      }
      val shown = placement ?: place(from).also { placement = it }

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
      val isCut = shown.arrangement == HoldMenuArrangement.CUT
      val targetCenter = Offset(
        ((target.x + target.width / 2.0) * density).toFloat(),
        if (isCut) {
          (target.y * density + h * rest * abs(sourceScaleY) / 2.0).toFloat()
        } else {
          ((target.y + target.height / 2.0) * density).toFloat()
        },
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
            if (isCut) {
              start.top - origin[1].toFloat() + h * abs(sourceScaleY) / 2f
            } else {
              start.exactCenterY() - origin[1].toFloat()
            },
          )
          return Offset(
            startCenter.x + (targetCenter.x - startCenter.x) * p,
            startCenter.y + (targetCenter.y - startCenter.y) * p,
          ) to (1f + (rest - 1f) * p)
        }

        copyPlaceable.placeWithLayer(0, 0) {
          val p = progress.value.coerceIn(0f, 1f)
          val (center, scale) = copyNow()
          val liftY = currentLiftY(p)
          translationX = center.x - w / 2f
          translationY = center.y - h / 2f + liftY
          scaleX = scale * sourceScaleX
          scaleY = scale * sourceScaleY
          rotationZ = sourceRotation
          transformOrigin = TransformOrigin(0.5f, 0.5f)
          alpha = if (reduceMotion || (closing && back == null)) p else 1f
          compositingStrategy = CompositingStrategy.ModulateAlpha
        }

        fun placePanel(
          placeable: androidx.compose.ui.layout.Placeable,
          rect: HoldMenuRect?,
          visibility: Float,
          followsSheetLift: Boolean,
        ) {
          // Hidden (the actions behind the emoji sheet), it isn't placed, so nothing can reach it: no touch, no
          // keyboard or D-pad stop, no screen reader.
          if (rect == null || placeable.width == 0 || placeable.height == 0 || visibility <= 0f) return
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

          val restTop = (shown.copy.y * density).toFloat()
          val restBottom = ((shown.copy.y + shown.copy.height) * density).toFloat()
          val listTop = (maxOf(startFrame.top, activeClip.top) - origin[1]).toFloat()
          val listBottom = (minOf(startFrame.bottom, activeClip.bottom) - origin[1]).toFloat()
          val hasListWindow = listBottom > listTop
          val winTop = if (fadingOut || !hasListWindow) restTop else listTop + (restTop - listTop) * p
          val winBottom = if (fadingOut || !hasListWindow) restBottom else listBottom + (restBottom - listBottom) * p

          val isCut = shown.arrangement == HoldMenuArrangement.CUT
          val scaleYMag = abs(sourceScaleY).coerceAtLeast(0.01f)
          val targetCenterY = if (isCut) {
            (shown.copy.y * density + h * rest * scaleYMag / 2.0).toFloat()
          } else {
            ((shown.copy.y + shown.copy.height / 2.0) * density).toFloat()
          }
          val startCenterY = if (isCut) {
            startFrame.top - origin[1].toFloat() + h * scaleYMag / 2f
          } else {
            startFrame.exactCenterY() - origin[1].toFloat()
          }
          val centerY = if (fadingOut) targetCenterY else startCenterY + (targetCenterY - startCenterY) * p
          val scale = (if (fadingOut) rest else 1f + (rest - 1f) * p).coerceAtLeast(0.01f)
          val effectiveScale = (scale * scaleYMag).coerceAtLeast(0.01f)

          val pivotY = h / 2f
          val layerTop = centerY - h / 2f
          val localTop = pivotY + (winTop - (layerTop + pivotY)) / effectiveScale
          val localBottom = pivotY + (winBottom - (layerTop + pivotY)) / effectiveScale

          if (!isCut) {
            val needsClip = !fadingOut && (startFrame.top < activeClip.top || startFrame.bottom > activeClip.bottom)
            if (abs(sourceRotation) > 0.01f && !needsClip) {
              drawStrips()
              return@drawBehind
            }
            val aa = 2f * density / effectiveScale
            val clipTop = if (!fadingOut && startFrame.top < activeClip.top) localTop else localTop - aa
            val clipBottom = if (!fadingOut && startFrame.bottom > activeClip.bottom) localBottom else localBottom + aa
            clipRect(top = clipTop, bottom = clipBottom) { drawStrips() }
            return@drawBehind
          }

          val fadeHeight = CUT_FADE * density / effectiveScale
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
  private fun Bar(firstFocus: FocusRequester, moreFocus: FocusRequester) {
    val localDensity = LocalDensity.current
    val reactions = offer.reactions ?: return
    val (row, items) = barItems() ?: return
    // graphicsLayer offsets aren't mirrored in right-to-left layouts, so the nudge follows the screen.
    val away = if (offer.rtl) -1f else 1f
    val focusedIndex = items.indexOfFirst { it.id == highlighted && it is OverlayItem.Reaction }
    val keyboard = LocalInputModeManager.current.inputMode == InputMode.Keyboard

    Box(Modifier.padding(top = FOCUS_REACH.toFloat().dp)) {
      Box {
        Surface(
          modifier = Modifier.matchParentSize(),
          shape = CircleShape,
          shadowElevation = BAR_ELEVATION.dp,
          color = resolvedColors.barSurface,
        ) {}
        // No group name from `accessibilityLabel`: Compose has no container title, and a described row is a TalkBack
        // stop of its own that does nothing.
        Row(Modifier.padding(horizontal = row.inset.toFloat().dp)) {
          items.forEachIndexed { index, item ->
            val isSelected = item is OverlayItem.Reaction && item.reaction.selected
            val isFocused = highlighted == item.id
            val lifts = isFocused && item is OverlayItem.Reaction && !reduceMotion
            var keyFocused by remember { mutableStateOf(false) }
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
              index == focusedIndex - 1 -> -away * NEIGHBOR_NUDGE * density
              index == focusedIndex + 1 -> away * NEIGHBOR_NUDGE * density
              else -> 0f
            }
            val nudgeX by animateFloatAsState(
              targetValue = nudgeTarget,
              animationSpec = spring(dampingRatio = 0.78f, stiffness = 900f),
              label = "emojiNudge",
            )
            val itemTestTag = when (item) {
              is OverlayItem.Reaction -> item.reaction.testID
              is OverlayItem.AnyEmoji -> reactions.moreEmoji?.testID
              is OverlayItem.Action -> null
            }
            Box(
              Modifier
                .width(row.pitch.toFloat().dp)
                .height(BAR_HEIGHT.toFloat().dp)
                .let { mod -> itemTestTag?.let { mod.testTag(it) } ?: mod }
                .onGloballyPositioned { registerItem(item, it) }
                .takesFocus(
                  listOfNotNull(
                    firstFocus.takeIf { index == 0 },
                    moreFocus.takeIf { item is OverlayItem.AnyEmoji },
                  ),
                )
                .onFocusChanged { keyFocused = it.isFocused }
                .graphicsLayer {
                  val p = progress.value.coerceIn(0f, 1f)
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
                .drawBehind {
                  // The whole height takes touches; the circle stays a cell wide, in the middle.
                  val radius = min(CELL, row.pitch).toFloat().dp.toPx() / 2f
                  if (isSelected) drawCircle(resolvedColors.reactionSelected, radius)
                  // Over the cell, as Material's state layers, so a chosen emoji shows it too.
                  if ((isFocused && !lifts) || (keyFocused && keyboard)) drawCircle(resolvedColors.highlight, radius)
                }
                .semantics {
                  val desc = when (item) {
                    is OverlayItem.Reaction -> item.reaction.accessibilityLabel
                    is OverlayItem.AnyEmoji -> reactions.moreEmoji?.accessibilityLabel
                    is OverlayItem.Action -> null
                  }
                  if (!desc.isNullOrEmpty()) contentDescription = desc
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
                is OverlayItem.Reaction -> Text(
                  text = item.reaction.emoji,
                  fontSize = with(localDensity) { EMOJI_SIZE_DP.dp.toSp() },
                  modifier = Modifier.graphicsLayer {
                    scaleX = scale
                    scaleY = scale
                    translationY = liftY
                  },
                )
                else -> AddReactionGlyph(tint = resolvedColors.secondaryText)
              }
            }
          }
        }
      }
    }
  }

  /**
   * Keeps every enabled item a focus target in touch mode too, where a clickable otherwise takes none, so a touch
   * after keyboard use doesn't take focus out of the menu (and Back and Escape with it), and lets [requesters] move
   * focus here, and TalkBack's with it: the item's own clickable stays its one focus target in every input mode.
   * Keyboard focus is drawn only in keyboard mode, as Android draws its own, so focus put here by a touch open isn't
   * seen until a key comes.
   */
  private fun Modifier.takesFocus(requesters: List<FocusRequester>): Modifier =
    requesters.fold(this) { mod, requester -> mod.focusRequester(requester) }.focusProperties { canFocus = true }

  @Composable
  private fun AddReactionGlyph(tint: Color) {
    Icon(
      painter = painterResource(id = R.drawable.ic_hold_menu_add_reaction),
      contentDescription = null,
      tint = tint,
      modifier = Modifier
        .size(MORE_ICON_SIZE_DP.dp)
        .clearAndSetSemantics {},
    )
  }

  @Composable
  private fun ActionIcon(icon: Bitmap, tint: Color, mirrorInRtl: Boolean) {
    val image = remember(icon) { icon.asImageBitmap() }
    val mirror = offer.rtl && mirrorInRtl
    Icon(
      bitmap = image,
      contentDescription = null,
      tint = tint,
      modifier = Modifier
        .size(24.dp)
        .graphicsLayer { if (mirror) scaleX = -1f }
        .clearAndSetSemantics {},
    )
  }

  @Composable
  private fun Actions(firstFocus: FocusRequester?) {
    val localDensity = LocalDensity.current
    val currentFontScale = localDensity.fontScale.coerceAtMost(MAX_FONT_SCALE)
    val titleSize = (TITLE_SIZE_SP * currentFontScale / localDensity.fontScale).sp
    // From the offer, not counted while composing: the rows recompose on their own (focus, the slide's highlight).
    val focusIndex = if (firstFocus == null) null else offer.groups.flatMap { it.items }.firstOrNull { !it.disabled }?.index
    val keyboard = LocalInputModeManager.current.inputMode == InputMode.Keyboard

    Surface(
      shape = MaterialTheme.shapes.large,
      tonalElevation = MenuDefaults.TonalElevation,
      shadowElevation = if (resolvedColors.isDark) 8.dp else MenuDefaults.ShadowElevation,
      color = resolvedColors.surface,
    ) {
      Column(
        Modifier
          .width(IntrinsicSize.Max)
          .widthIn(min = MENU_WIDTH.dp)
          .verticalScroll(rememberScrollState())
          .padding(vertical = 8.dp),
      ) {
        offer.groups.forEachIndexed { groupIndex, group ->
          if (groupIndex > 0) {
            HorizontalDivider(
              color = resolvedColors.separator,
              modifier = Modifier.padding(vertical = 4.dp),
            )
          }
          for (action in group.items) {
            val item = OverlayItem.Action(action.index, action.disabled)
            val tint = when {
              action.disabled -> resolvedColors.secondaryText.copy(alpha = 0.5f)
              action.destructive -> resolvedColors.destructive
              else -> resolvedColors.text
            }
            val needsFocus = action.index == focusIndex
            var keyFocused by remember { mutableStateOf(false) }
            val icon = action.icon

            DropdownMenuItem(
              text = {
                Text(
                  text = action.title,
                  color = tint,
                  fontSize = titleSize,
                )
              },
              leadingIcon = icon?.let { { ActionIcon(it, tint, action.mirrorIconInRtl) } },
              enabled = !action.disabled,
              onClick = { choose(item) },
              modifier = Modifier
                .fillMaxWidth()
                .let { mod -> action.testID?.let { mod.testTag(it) } ?: mod }
                .onGloballyPositioned { registerItem(item, it) }
                .takesFocus(listOfNotNull(firstFocus?.takeIf { needsFocus }))
                .onFocusChanged { keyFocused = it.isFocused }
                .semantics {
                  if (action.disabled) disabled()
                }
                .background(
                  if (!action.disabled && (highlighted == item.id || (keyFocused && keyboard))) {
                    resolvedColors.highlight
                  } else {
                    Color.Transparent
                  },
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
    val openMotion = remember { spring<Float>(dampingRatio = OPEN_DAMPING, stiffness = OPEN_STIFFNESS) }
    val closeMotion = remember { spring<Float>(dampingRatio = 1.0f, stiffness = 1400f) }
    val flingThresholdPx = FLING_THRESHOLD_DP * density
    val pickerFocus = remember { FocusRequester() }
    val picker = remember { arrayOfNulls<EmojiPickerView>(1) }

    fun settleSheet(velocityPxPerSec: Float) {
      if (emojiSheet != EmojiSheetState.UP || closing) return
      val dismissThreshold = halfTop + (sheetHiddenTop - halfTop) * 0.35f
      val expandThreshold = (expandedTop + halfTop) * 0.5f
      when {
        velocityPxPerSec > flingThresholdPx || sheetTop.value > dismissThreshold -> {
          emojiSheet = EmojiSheetState.GOING
        }
        velocityPxPerSec < -flingThresholdPx || sheetTop.value < expandThreshold -> {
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
            sheetTop.snapTo(sheetHiddenTop)
            withFrameNanos {}
            sheetTop.animateTo(halfTop, openMotion)
          }
          // Focus moves into the sheet, as into a sheet in a window of its own, and back to More emoji when it goes.
          // The picker fills itself in after loading its emoji off the main thread, and has nothing to take focus
          // until then.
          picker[0]?.awaitFilled()
          runCatching { pickerFocus.requestFocus() }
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
        .graphicsLayer { translationY = sheetTop.value },
      shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
      color = resolvedColors.surface,
      shadowElevation = 8.dp,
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
            // The picker's own views take their text from the platform's theme, so it's the one that reads on the sheet.
            val themeRes = if (resolvedColors.surface.luminance() < 0.5f) {
              android.R.style.Theme_DeviceDefault
            } else {
              android.R.style.Theme_DeviceDefault_Light
            }
            val pickerContext = ContextThemeWrapper(ctx, themeRes)
            if (offer.materialColors != null) pickerContext.theme.applyStyle(R.style.HoldMenuPickerInk, true)
            EmojiPickerView(pickerContext).apply {
              setOnEmojiPickedListener { close(HoldMenuPick.Emoji(it.emoji)) }
              picker[0] = this
            }
          },
          modifier = Modifier
            .fillMaxWidth()
            .weight(1f)
            .nestedScroll(nestedInterop)
            .focusRequester(pickerFocus),
        )
      }
    }
  }

  /** Returns once the picker has laid out what it shows. */
  private suspend fun EmojiPickerView.awaitFilled() {
    if (childCount > 0 && isLaidOut && !isLayoutRequested) return
    suspendCancellableCoroutine { done ->
      val listener = object : View.OnLayoutChangeListener {
        override fun onLayoutChange(v: View, l: Int, t: Int, r: Int, b: Int, ol: Int, ot: Int, or: Int, ob: Int) {
          if (childCount == 0) return
          removeOnLayoutChangeListener(this)
          done.resume(Unit)
        }
      }
      addOnLayoutChangeListener(listener)
      done.invokeOnCancellation { removeOnLayoutChangeListener(listener) }
    }
  }

  companion object {
    // Google Messages' own reaction row, measured: a 56 dp pill of 48 dp cells, 8 dp in from each
    // end, 4 dp above the message, its emoji drawn at a fixed 22 dp and its add_reaction icon 24 dp.
    private const val BAR_HEIGHT = 56.0
    private const val BAR_INSET = 8.0
    private const val BAR_GAP = 4.0
    private const val CELL = 48.0
    private const val EMOJI_SIZE_DP = 22.0
    private const val MORE_ICON_SIZE_DP = 24f
    private const val TITLE_SIZE_SP = 16.0
    private const val MAX_FONT_SCALE = 2.0f
    private const val FOCUS_SCALE = 1.45f
    private const val FOCUS_RISE = 16f
    private const val NEIGHBOR_NUDGE = 5f
    // Room above the bar for a lifted emoji.
    private val FOCUS_REACH = ceil(FOCUS_RISE + (CELL * FOCUS_SCALE - BAR_HEIGHT) / 2.0)
    private const val BAR_ELEVATION = 2f
    private const val MENU_WIDTH = 212f
    private const val SURFACE_FROM = 0.2f
    private const val CUT_FADE = 32f
    private const val FLING_THRESHOLD_DP = 125f

    // The open's own spring, so a menu carried as it lifts moves as one thing.
    private const val OPEN_DAMPING = 0.9f
    private const val OPEN_STIFFNESS = 700f
    private val CARRY = FloatSpringSpec(OPEN_DAMPING, OPEN_STIFFNESS)
    private const val ROW_STILL_NS = 100_000_000L
    private const val MOST_NS = 1_000_000_000L
    // How long a hide whose end is never reported is waited for.
    private const val KEYBOARD_NS = 800_000_000L

    // Keyboard focus is drawn as the slide's highlight, in keyboard mode only; the ripple draws presses.
    private val PRESS_RIPPLE = RippleConfiguration(rippleAlpha = RippleDefaults.RippleAlpha.let {
      RippleAlpha(draggedAlpha = it.draggedAlpha, focusedAlpha = 0f, hoveredAlpha = it.hoveredAlpha, pressedAlpha = it.pressedAlpha)
    })

    // `ViewRootImpl`'s navigation keys: on leaving touch mode, one of these only reveals the focus.
    private val NAVIGATION_KEYS = setOf(
      KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN,
      KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_PAGE_UP, KeyEvent.KEYCODE_PAGE_DOWN, KeyEvent.KEYCODE_MOVE_HOME,
      KeyEvent.KEYCODE_MOVE_END, KeyEvent.KEYCODE_TAB, KeyEvent.KEYCODE_SPACE, KeyEvent.KEYCODE_ENTER,
    )
  }
}
