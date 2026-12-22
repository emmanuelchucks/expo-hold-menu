package com.emmanuelchucks.holdmenu

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Picture
import android.graphics.Rect
import android.graphics.RectF
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.view.Display
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.Window
import android.view.WindowInsets
import android.view.accessibility.AccessibilityManager
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.HorizontalScrollView
import android.widget.ScrollView
import androidx.activity.BackEventCompat
import androidx.activity.OnBackPressedCallback
import androidx.activity.OnBackPressedDispatcherOwner
import androidx.activity.findViewTreeOnBackPressedDispatcherOwner
import androidx.core.view.SoftwareKeyboardControllerCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsAnimationCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.LifecycleOwner
import androidx.savedstate.SavedStateRegistryOwner
import com.facebook.react.uimanager.ReactOverflowView
import com.facebook.react.uimanager.events.NativeGestureUtil
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.atan2
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Native Android wrapper around the trigger element.
 * The held bubble shows no press feedback before the menu lifts, as in Google Messages. Owns
 * system long-press & secondary-click recognition, TalkBack ACTION_LONG_CLICK, native IME
 * dismissal before lift, bounded hardware-bitmap strip capture with SurfaceView content, source
 * hiding while the menu is up (by not drawing, so the app's own `transform` and `opacity` are
 * never touched), and overlay lifecycle.
 */
class HoldMenuView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var recyclingKey: String? = null
    set(value) {
      if (field != value) handleRecycle()
      field = value
    }
  var disabled: Boolean = false
    set(value) {
      field = value
      (stage as? Stage.Pressing)?.let { if (value) stopPressing(it) }
    }
  var menuId: String = ""
    set(value) {
      if (field == value) return
      if (isAttachedToWindow) HoldMenuRegistry.unregister(this, field)
      field = value
      if (isAttachedToWindow) HoldMenuRegistry.register(this, value)
    }

  /**
   * Set when the row is recycled to another item while its menu is closing, so a pick made for
   * the previous item is not delivered to the new one.
   */
  private var dropPendingPick = false

  private val onHoldStart by EventDispatcher()
  private val onOpen by EventDispatcher()
  private val onClose by EventDispatcher()

  private sealed interface Stage {
    data object Resting : Stage
    class Pressing(val downX: Float, val downY: Float, val fire: Runnable) : Stage
    class Waiting(
      val holdToken: Long,
      var finger: Pair<Float, Float>?,
      var content: HoldMenuContentView?,
      var keyboardReady: Boolean,
      var keyboardCap: Runnable?,
      val hardTimeout: Runnable,
      val focusBefore: FocusBefore,
      /** `open()`'s answer: the hold's token once its menu is on screen, 0 when the hold ends without one. */
      val opened: ((Double) -> Unit)?,
    ) : Stage {
      var shield: View? = null
      var backCallback: OnBackPressedCallback? = null
      /** Back or Escape is down, as a key or a gesture: it ends the hold once released. */
      var backDown = false
      /** As a key, whose release ends the hold, however else the system reports that Back. */
      var backKeyDown = false
      /**
       * A touch on the shield, which ends the hold as it lifts. One the system takes for a gesture of its own stays set:
       * that gesture settles the hold, or else the wait's time ends it.
       */
      var touched = false
      /** The wait ran out while Back was down: it's settled once Back is given up. */
      var overdue = false
      /** No menu presents while Back or a touch that ends the hold is under way. */
      val interrupted get() = backDown || touched
    }
    class Open(
      val holdToken: Long,
      val overlay: HoldMenuOverlay,
      val sources: HoldMenuSources,
      var fingerDown: Boolean,
      /** `open()`'s answer, until the menu is on screen. */
      var opened: ((Double) -> Unit)?,
    ) : Stage {
      var shown = false
    }
  }

  private var stage: Stage = Stage.Resting
    set(value) {
      val old = field
      field = value
      if (old === value) return
      if (old is Stage.Pressing) removeCallbacks(old.fire)
      if (old is Stage.Waiting) {
        old.keyboardCap?.let { removeCallbacks(it) }
        removeCallbacks(old.hardTimeout)
        old.backCallback?.remove()
        // A wait that ends without a menu puts focus back as it was; a menu has already taken it from the shield.
        if (value is Stage.Resting) returnFocus(old.focusBefore, afterMenu = false)
        old.shield?.let { shield ->
          // Gone at once, once focus is back, so it takes no other touch or focus; removed after, as it may be what's
          // dispatching the touch or key that ended the wait.
          shield.visibility = View.GONE
          (shield.parent as? ViewGroup)?.let { host -> host.post { host.removeView(shield) } }
        }
      }
    }

  /** The touch the trigger is taking, as of its last event, in any stage; null once it's lifted. */
  private var fingerOnTrigger: MotionEvent? = null
  /**
   * The hold took the touch from React Native ([grab]) and its end hasn't been reported yet. React Native's pointer
   * events (`JSPointerDispatcher`) drop every later event on the surface until a native gesture is reported ended.
   */
  private var touchTaken = false
  private var coordinatorToken: Long? = null
  private var hideSourceForOverlay = false

  private val slop = ViewConfiguration.get(context).scaledTouchSlop
  private val longPressTimeout = ViewConfiguration.getLongPressTimeout().toLong()

  init {
    clipChildren = false
    clipToPadding = false
    setWillNotDraw(false)
  }

  private fun setSourceHidden(hidden: Boolean) {
    if (hideSourceForOverlay == hidden) return
    hideSourceForOverlay = hidden
    invalidate()
  }

  override fun draw(canvas: Canvas) {
    if (hideSourceForOverlay) return
    super.draw(canvas)
  }

  /** React Native places the children; `LinearLayout`'s own layout pass would move them. */
  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

  /**
   * Follows the touch while the trigger takes it. A down it doesn't take (its long press off, and nothing in it takes
   * touches) makes it no touch target, so it hears nothing more of that touch, not even its lift.
   */
  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    val taken = takeTouch(event)
    val lifted = event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL
    fingerOnTrigger?.recycle()
    fingerOnTrigger = when {
      lifted -> null
      event.actionMasked == MotionEvent.ACTION_DOWN && !taken -> null
      else -> MotionEvent.obtain(event)
    }
    // A touch ends here however the menu went (a view removed mid-touch is sent a cancel first, as is an ancestor).
    if (lifted && touchTaken) {
      touchTaken = false
      NativeGestureUtil.notifyNativeGestureEnded(this, event)
    }
    return taken
  }

  private fun takeTouch(event: MotionEvent): Boolean {
    if (disabled && stage is Stage.Resting) {
      return super.dispatchTouchEvent(event)
    }
    when (val now = stage) {
      is Stage.Resting -> if (event.actionMasked == MotionEvent.ACTION_DOWN) {
        if (event.isButtonPressed(MotionEvent.BUTTON_SECONDARY)) {
          begin(finger = null, grabEvent = event)
          return true
        }
        val pressing = Stage.Pressing(event.rawX, event.rawY, fire = Runnable { if (!beginUnderFinger()) stage = Stage.Resting })
        stage = pressing
        postDelayed(pressing.fire, longPressTimeout)
      }

      is Stage.Pressing -> when (event.actionMasked) {
        MotionEvent.ACTION_POINTER_DOWN -> stopPressing(now)
        MotionEvent.ACTION_MOVE ->
          if (hypot(event.rawX - now.downX, event.rawY - now.downY) > slop) stopPressing(now)
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> stopPressing(now)
      }

      is Stage.Waiting -> {
        when (event.actionMasked) {
          MotionEvent.ACTION_MOVE -> if (now.finger != null) now.finger = event.rawX to event.rawY
          MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> now.finger = null
        }
        return true
      }

      is Stage.Open -> {
        if (!now.fingerDown) return super.dispatchTouchEvent(event)
        when (event.actionMasked) {
          MotionEvent.ACTION_MOVE -> now.overlay.track(event.rawX, event.rawY)
          MotionEvent.ACTION_UP -> {
            now.fingerDown = false
            now.overlay.letGo(event.rawX to event.rawY)
          }
          MotionEvent.ACTION_CANCEL -> {
            now.fingerDown = false
            now.overlay.letGo(null)
          }
        }
        return true
      }
    }
    super.dispatchTouchEvent(event)
    return true
  }

  private fun stopPressing(pressing: Stage.Pressing) {
    if (stage === pressing) stage = Stage.Resting
  }

  private fun computeSourceClipRect(hostContainer: ViewGroup): Rect {
    val hostRect = mapViewBoundsToWindow(hostContainer)
    val clip = Rect(hostRect)
    var cursor = parent
    while (cursor is ViewGroup && cursor !== hostContainer) {
      val overflowClips = (cursor as? ReactOverflowView)?.overflow.let {
        it == "hidden" || it == "scroll"
      }
      val clips = overflowClips ||
        cursor.clipChildren ||
        cursor is ScrollView ||
        cursor is HorizontalScrollView
      if (clips) {
        val rect = mapViewBoundsToWindow(cursor)
        if (!clip.intersect(rect)) {
          return hostRect
        }
      }
      cursor = cursor.parent
    }
    return clip
  }

  private fun grab(event: MotionEvent) {
    parent?.requestDisallowInterceptTouchEvent(true)
    NativeGestureUtil.notifyNativeGestureStarted(this, event)
    touchTaken = true
    val cancel = MotionEvent.obtain(event)
    cancel.action = MotionEvent.ACTION_CANCEL
    super.dispatchTouchEvent(cancel)
    cancel.recycle()
  }

  // MARK: - Imperative Entrypoints

  /** [opened] is called once: with the hold's token as the menu shows (after `onOpen`), 0 if no menu opens. */
  fun openProgrammatically(opened: (Double) -> Unit) {
    if (!beginUnderFinger(opened)) opened(0.0)
  }

  /**
   * A finger on the trigger holds the menu that opens now, as its long press does, whether the trigger is pressed, its
   * long press is off (`disabled`) or the finger has moved too far for one: the menu takes the touch from what's under
   * it, so the finger's lift never reaches the trigger's own `Pressable`s.
   */
  private fun beginUnderFinger(opened: ((Double) -> Unit)? = null): Boolean {
    val finger = fingerOnTrigger
    return begin(finger = finger?.let { it.rawX to it.rawY }, grabEvent = finger, opened = opened)
  }

  /**
   * Ends a press or a hold, or closes the menu. Returns the token of the menu it closes, or of one already closing,
   * whose `onClose` then ends it (JS waits for that); 0 when no menu was on screen. Not animated, the menu is gone and
   * its close reported (after a pick already made) on return.
   */
  fun closeProgrammatically(animated: Boolean = true): Double = when (val now = stage) {
    is Stage.Resting -> 0.0
    is Stage.Pressing -> {
      stopPressing(now)
      0.0
    }
    is Stage.Waiting -> {
      resetToResting()
      0.0
    }
    is Stage.Open -> {
      val token = if (now.shown) now.holdToken.toDouble() else 0.0
      if (animated) now.overlay.close(null) else now.overlay.finish()
      token
    }
  }

  /** Called when the `<HoldMenu.Content>` mounted for this hold is attached. */
  fun contentArrived(view: HoldMenuContentView) {
    val waiting = stage as? Stage.Waiting ?: return
    if (view.token != waiting.holdToken.toDouble()) return
    waiting.content = view
    if (waiting.keyboardReady) presentIfReady(waiting.holdToken)
  }

  // MARK: - Lifecycle

  private fun isImeVisible(): Boolean {
    val insets = rootWindowInsets ?: return false
    return WindowInsetsCompat.toWindowInsetsCompat(insets, this).isVisible(WindowInsetsCompat.Type.ime())
  }

  private fun handleRecycle() {
    when (val now = stage) {
      is Stage.Resting -> setSourceHidden(false)
      is Stage.Pressing -> stopPressing(now)
      is Stage.Waiting -> resetToResting()
      is Stage.Open -> {
        dropPendingPick = true
        // The row now shows another item: show it at once rather than when the old item's
        // menu finishes closing (which may already be flying back and ignore the fade).
        setSourceHidden(false)
        now.overlay.close(null, fade = true)
      }
    }
  }

  /** Only an attached trigger is registered, so the registry never holds a stale view. */
  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    HoldMenuRegistry.register(this, menuId)
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    HoldMenuRegistry.unregister(this, menuId)
    fingerOnTrigger?.recycle()
    fingerOnTrigger = null
    when (val now = stage) {
      is Stage.Resting -> {
        releaseCoordinator()
        return
      }
      is Stage.Pressing, is Stage.Waiting -> Unit
      is Stage.Open -> now.overlay.removeNow()
    }
    resetToResting()
  }

  /**
   * A hold ends if, before its menu shows, its window loses focus (Home, the notification shade, a dialog on top), the
   * screen goes off, or the window stops being visible: no menu opens behind them, or unseen, to be found open when
   * the app comes back. Once shown, a menu stays open as the window left it.
   */
  override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
    super.onWindowFocusChanged(hasWindowFocus)
    if (!hasWindowFocus) endUnshownHold()
  }

  override fun onScreenStateChanged(screenState: Int) {
    super.onScreenStateChanged(screenState)
    if (screenState == View.SCREEN_STATE_OFF) endUnshownHold()
  }

  override fun onWindowVisibilityChanged(visibility: Int) {
    super.onWindowVisibilityChanged(visibility)
    if (visibility != View.VISIBLE) endUnshownHold()
  }

  private fun endUnshownHold() {
    when (val now = stage) {
      is Stage.Pressing -> stopPressing(now)
      is Stage.Waiting -> resetToResting()
      is Stage.Open -> if (!now.shown) now.overlay.close(null)
      is Stage.Resting -> Unit
    }
  }

  private fun resetToResting() {
    val opened = when (val now = stage) {
      is Stage.Waiting -> now.opened
      is Stage.Open -> now.opened
      else -> null
    }
    setSourceHidden(false)
    stage = Stage.Resting
    releaseCoordinator()
    onClose(emptyMap())
    opened?.invoke(0.0)
  }

  private fun releaseCoordinator() {
    val token = coordinatorToken ?: return
    HoldMenuCoordinator.release(token)
    coordinatorToken = null
  }

  /**
   * A hold starts only in a window that's the user's: attached, visible, on a screen that's on, and, unless a touch on
   * it is what started the hold (a long press, or a secondary click in a split-screen pane not yet focused), focused;
   * and only on a trigger that's shown there, with no view it's in hidden.
   * Otherwise, an `open()` or a screen reader's long press that arrives once Home, the power key, the notification
   * shade, a dialog or a `<Modal>` has taken the window would open a menu behind them: no focus or screen change would
   * come after it to end the hold.
   */
  private fun begin(finger: Pair<Float, Float>?, grabEvent: MotionEvent?, opened: ((Double) -> Unit)? = null): Boolean {
    if (stage is Stage.Waiting || stage is Stage.Open || !isAttachedToWindow || windowVisibility != View.VISIBLE ||
      !isShown || !screenOn() || (grabEvent == null && !hasWindowFocus())
    ) {
      return false
    }
    val token = HoldMenuCoordinator.acquire(this)
    coordinatorToken = token
    if (grabEvent != null) {
      grab(grabEvent)
    }

    val hardTimeout = Runnable {
      val current = waitingFor(token) ?: return@Runnable
      when {
        // Back's own end settles it: the hold isn't ended under a Back gesture, which would then go to the app.
        current.backDown -> current.overdue = true
        // Content that's only waiting on icons opens without them rather than not at all.
        current.content != null && current.keyboardReady && !current.touched -> presentIfReady(token, waitForIcons = false)
        else -> resetToResting()
      }
    }

    val host = resolveHost()
    val keyboardUp = isImeVisible()
    val waiting = Stage.Waiting(
      holdToken = token,
      finger = finger,
      content = null,
      keyboardReady = !keyboardUp,
      keyboardCap = null,
      hardTimeout = hardTimeout,
      // Before the shield takes the focus. A hold that puts the keyboard down ends the typing, as iOS's `endEditing` and
      // React Native's `Keyboard.dismiss()` do, so the text field the keyboard was up for isn't focused again.
      focusBefore = FocusBefore(
        a11y = host?.let { findAccessibilityFocusedView(it.container) },
        // Not a previous menu's own frame, still holding a key's release: it's about to go.
        input = rootView.findFocus()?.takeUnless { (keyboardUp && it.onCheckIsTextEditor()) || it is HoldFrame },
        byKeyboard = !isInTouchMode,
        reader = context.getSystemService(AccessibilityManager::class.java)?.isTouchExplorationEnabled == true,
      ),
      opened = opened,
    )
    stage = waiting
    postDelayed(hardTimeout, PRESENT_TIMEOUT_MS)
    if (host != null) {
      val shield = WaitShield(token)
      waiting.shield = shield
      host.container.addView(shield, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
      // Laid out now, so a touch before the next frame already lands on it, and focused, so Back and Escape do.
      shield.measure(
        MeasureSpec.makeMeasureSpec(host.container.width, MeasureSpec.EXACTLY),
        MeasureSpec.makeMeasureSpec(host.container.height, MeasureSpec.EXACTLY),
      )
      shield.layout(0, 0, host.container.width, host.container.height)
      // Back as a gesture, which sends no key, through the window's own dispatcher (the activity's, or a `<Modal>`'s);
      // with predictive back, a held Back key comes this way too.
      val backOwner = host.container.findViewTreeOnBackPressedDispatcherOwner() ?: (host.activity as? OnBackPressedDispatcherOwner)
      waiting.backCallback = backOwner?.let { owner ->
        object : OnBackPressedCallback(true) {
          override fun handleOnBackStarted(backEvent: BackEventCompat) = backStarted(token)
          override fun handleOnBackCancelled() = backGivenUp(token)
          // A key still down is ended by its release: ended now, that release would reach the app (a `<Modal>` closes
          // on any Back release), as Android 16 reports a held Back key here before its release.
          override fun handleOnBackPressed() {
            if (waitingFor(token)?.backKeyDown != true) endWait(token)
          }
        }.also { owner.onBackPressedDispatcher.addCallback(it) }
      }
      shield.requestFocus()
    }
    // After the shield is in the window: the hide reports its animation's start to the views there as it's asked.
    if (keyboardUp) {
      // The view's own window (the activity's or a `<Modal>`'s), through its insets controller where it has one.
      SoftwareKeyboardControllerCompat(this).hide()
      val cap = Runnable { markKeyboardReady(token) }
      waiting.keyboardCap = cap
      postDelayed(cap, KEYBOARD_DISMISS_CAP_MS)
    }
    onHoldStart(mapOf("token" to token.toDouble()))
    return true
  }

  /**
   * Covers the hold's window while it waits for its menu (Content mounting, the keyboard going down), as UIKit's menu
   * owns the screen from the start of its lift: a touch there ends the hold, without a menu, and doesn't reach the app.
   * The holding finger's touches keep going to the trigger, which took them first. A touch the system takes for a
   * gesture of its own (Back swiped in from an edge, Home, the shade) doesn't end the hold, as the gesture would then go
   * to the app: Back ends it, Home and the shade take the window's focus, which does too, and a gesture given up leaves
   * it to the wait's time.
   *
   * It also says when the keyboard is down: once it's hidden and its animation, where the window plays one, has ended.
   * A window that animates its content with the keyboard (react-native-keyboard-controller, Compose's `imePadding`) is
   * told the keyboard is hidden as the animation starts, while the keyboard, and the list riding on it, still move;
   * the animation's start is reported before that. As a direct child of the window's content, it hears the insets and
   * their animation wherever the trigger sits: no ancestor of the trigger that consumes them or stops their animation
   * (a `ComposeView`) is above it.
   */
  private inner class WaitShield(private val token: Long) : View(context), HoldFrame {
    private var imeAnimating = false

    init {
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
      isFocusable = true
      isFocusableInTouchMode = true
      outlineProvider = null
      translationZ = ABOVE_WINDOW_Z
      val ime = WindowInsetsCompat.Type.ime()
      ViewCompat.setWindowInsetsAnimationCallback(
        this,
        object : WindowInsetsAnimationCompat.Callback(DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
          override fun onPrepare(animation: WindowInsetsAnimationCompat) {
            if (animation.typeMask and ime != 0) imeAnimating = true
          }

          override fun onProgress(
            insets: WindowInsetsCompat,
            runningAnimations: MutableList<WindowInsetsAnimationCompat>,
          ): WindowInsetsCompat = insets

          override fun onEnd(animation: WindowInsetsAnimationCompat) {
            if (animation.typeMask and ime == 0) return
            imeAnimating = false
            keyboardMaybeDown()
          }
        },
      )
    }

    private fun keyboardMaybeDown() {
      if (!imeAnimating && !isImeVisible()) markKeyboardReady(token)
    }

    override fun onApplyWindowInsets(insets: WindowInsets): WindowInsets {
      keyboardMaybeDown()
      return super.onApplyWindowInsets(insets)
    }

    // A window that resizes for the keyboard but gets no insets below its decor (not edge-to-edge).
    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) = keyboardMaybeDown()

    override fun onTouchEvent(event: MotionEvent): Boolean {
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> waitingFor(token)?.touched = true
        MotionEvent.ACTION_UP -> endWait(token)
      }
      return true
    }

    // Taken before the window's own key handling (a `<Modal>` closes itself from a key listener that runs before its
    // views' `dispatchKeyEvent`). Back and Escape end the hold once released, so their release doesn't reach the app
    // either; other keys, save the system's (volume, media), go nowhere while the hold waits.
    override fun dispatchKeyEventPreIme(event: KeyEvent): Boolean {
      waitingFor(token) ?: return super.dispatchKeyEventPreIme(event)
      if (event.keyCode == KeyEvent.KEYCODE_BACK || event.keyCode == KeyEvent.KEYCODE_ESCAPE) {
        when (event.action) {
          KeyEvent.ACTION_DOWN -> {
            waitingFor(token)?.backKeyDown = true
            backStarted(token)
          }
          // Cancelled too: that's the system taking the Back to handle itself (Android 16 with predictive back sends
          // the window a cancelled release for every Back press) or the window losing focus, never Back given up.
          // Only a key that went down here: the release of one held from before (a previous menu closed on it) is
          // swallowed, not this hold's to end.
          KeyEvent.ACTION_UP -> if (waitingFor(token)?.backKeyDown == true) endWait(token)
        }
        return true
      }
      return !event.isSystem || super.dispatchKeyEventPreIme(event)
    }
  }

  private fun waitingFor(token: Long): Stage.Waiting? = (stage as? Stage.Waiting)?.takeIf { it.holdToken == token }

  private fun backStarted(token: Long) {
    waitingFor(token)?.backDown = true
  }

  /**
   * A Back gesture was given up: the hold goes on, and its menu presents if it's ready. A Back swiped in from an edge
   * started as a touch on the shield, given up with it.
   */
  private fun backGivenUp(token: Long) {
    val waiting = waitingFor(token)?.takeUnless { it.backKeyDown } ?: return
    waiting.backDown = false
    waiting.touched = false
    if (waiting.overdue) waiting.hardTimeout.run() else presentIfReady(token)
  }

  /** The hold ends without a menu. */
  private fun endWait(token: Long) {
    if (waitingFor(token) != null) resetToResting()
  }

  private fun markKeyboardReady(expectedToken: Long) {
    val waiting = stage as? Stage.Waiting ?: return
    if (waiting.holdToken != expectedToken || waiting.keyboardReady) return
    waiting.keyboardReady = true
    waiting.keyboardCap?.let { removeCallbacks(it) }
    waiting.keyboardCap = null
    if (waiting.content != null) {
      postOnAnimation { presentIfReady(expectedToken) }
    }
  }

  private fun presentIfReady(expectedToken: Long, waitForIcons: Boolean = true) {
    val waiting = stage as? Stage.Waiting ?: return
    if (waiting.holdToken != expectedToken || !waiting.keyboardReady || waiting.interrupted) return
    val menuContent = waiting.content ?: return
    // Its icons are being drawn (first use of a symbol); the last one to finish calls back here.
    if (waitForIcons && menuContent.drawingIcons) return
    removeCallbacks(waiting.hardTimeout)

    val host = resolveHost()
    // A screen gone off since the hold started (the window hears of it only once the power key's fade has ended).
    if (host == null || !isAttachedToWindow || !screenOn()) {
      resetToResting()
      return
    }

    val rtl = layoutDirection == View.LAYOUT_DIRECTION_RTL
    val (offer, sources) = HoldMenuSources.read(menuContent, rtl)
    if (offer.isEmpty) {
      resetToResting()
      return
    }

    val frame = computeWindowFrame()
    val sourceTransform = computeWindowTransform()
    val sourceClip = computeSourceClipRect(host.container)
    // A trigger this tall is never shrunk (it would need a window over 0.55 of the cap tall to fit at the least
    // scale), so its copy is cut at its own size: only what's in the window down from its top shows.
    val maxCaptureHeightPx: Int? = if (frame.height() > MAX_CAPTURE_PX) {
      val neededHeightPx = maxOf(0, -frame.top) + host.container.height.coerceAtLeast(1)
      min(MAX_CAPTURE_PX, maxOf(neededHeightPx, STRIP_PX))
    } else {
      null
    }

    val focusBefore = waiting.focusBefore
    capturePicture(frame, maxCaptureHeightPx, host.window) { bitmaps, capturedTransformed ->
      if (stage !== waiting || waiting.interrupted || bitmaps.isEmpty() || !screenOn()) {
        bitmaps.forEach { it.recycle() }
        when {
          stage !== waiting -> Unit
          // What interrupted it ends the hold or gives way, and presents again; meanwhile the wait's time runs again.
          waiting.interrupted -> postDelayed(waiting.hardTimeout, PRESENT_TIMEOUT_MS)
          // Nothing to show, or a screen gone off while SurfaceViews were being copied.
          else -> resetToResting()
        }
        return@capturePicture
      }
      if (waiting.finger != null) performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
      val themeContext = host.activity ?: host.container.context
      val overlay = HoldMenuOverlay(
        context = context,
        themeContext = themeContext,
        hostContainer = host.container,
        fallbackLifecycleOwner = host.activity as? LifecycleOwner,
        fallbackSavedStateOwner = host.activity as? SavedStateRegistryOwner,
        from = frame,
        sourceClip = sourceClip,
        picture = bitmaps,
        sourceRotation = if (capturedTransformed) 0f else sourceTransform.rotation,
        sourceScaleX = if (capturedTransformed) 1f else sourceTransform.scaleX,
        sourceScaleY = if (capturedTransformed) 1f else sourceTransform.scaleY,
        offer = offer,
        finger = waiting.finger,
        restingFrame = { if (isAttachedToWindow) computeWindowFrame() else null },
        restingClip = { if (isAttachedToWindow) computeSourceClipRect(host.container) else null },
        ready = {
          val open = stage as? Stage.Open
          if (open?.holdToken == expectedToken) {
            open.shown = true
            setSourceHidden(true)
            onOpen(emptyMap())
            open.opened?.invoke(expectedToken.toDouble())
            open.opened = null
          }
        },
        fading = { setSourceHidden(false) },
        returnFocus = { returnFocus(focusBefore, afterMenu = true) },
        closed = { picked -> overlayClosed(picked) },
      )
      dropPendingPick = false
      // Before the shield goes: the menu takes focus from it, so focus never falls to the window's first view between.
      overlay.attach()
      stage = Stage.Open(expectedToken, overlay, sources, fingerDown = waiting.finger != null, opened = waiting.opened)
    }
  }

  private fun findAccessibilityFocusedView(root: View): View? {
    if (root.isAccessibilityFocused) return root
    if (root is ViewGroup) {
      for (i in 0 until root.childCount) {
        val match = findAccessibilityFocusedView(root.getChildAt(i))
        if (match != null) return match
      }
    }
    return null
  }

  private fun isSelfOrDescendant(view: View): Boolean {
    var cursor: View? = view
    while (cursor != null) {
      if (cursor === this) return true
      cursor = cursor.parent as? View
    }
    return false
  }

  /**
   * The end of every close, in one step: the menu is in the trigger's own window, so nothing here waits on another
   * window. The pick runs after the focus is back (the overlay calls [returnFocus] first) and before the close is
   * reported.
   */
  private fun overlayClosed(picked: HoldMenuPick?) {
    val open = stage as? Stage.Open
    val deliver = !dropPendingPick
    dropPendingPick = false
    setSourceHidden(false)
    stage = Stage.Resting
    releaseCoordinator()
    if (deliver && picked != null) open?.sources?.deliver(picked)
    onClose(emptyMap())
    open?.opened?.invoke(0.0)
  }

  /**
   * Where focus was when the hold started, before its shield or menu took it, and whether a screen reader was on: one
   * that explores by touch, which can be on with its focus nowhere, while another service can leave accessibility
   * focus somewhere with none on.
   */
  private class FocusBefore(val a11y: View?, val input: View?, val byKeyboard: Boolean, val reader: Boolean)

  /**
   * Called when a hold ends without a menu, and by a closing menu just before it hides and before the pick runs, so
   * `onSelect` can move focus on from here. A screen reader's focus goes back where it was when the hold started; if
   * it was nowhere or that's gone, it goes to the trigger only after a menu, which hid the rest of the window from it,
   * and otherwise stays where it is. TalkBack moves its focus to what takes input focus (a text field in touch mode,
   * any view from the keyboard), so while it has somewhere to go, input focus goes nowhere else: in touch mode back to
   * what had it only if that's where the reader goes, and from the keyboard to that view or, if it can't take input
   * focus (a text in a card), the nearest view around it that can. Without one, in touch mode input focus goes back to
   * what had it (a text field the keyboard wasn't up for), or nowhere; a keyboard's goes back to what in the trigger had
   * it, else, for a hold started from the keyboard, to what had it then (a button that opened it), else to the trigger.
   * Only if none of those can take it does the window give it to its first view.
   */
  private fun returnFocus(before: FocusBefore, afterMenu: Boolean) {
    if (!isAttachedToWindow) return
    val a11y = before.a11y?.takeIf { it.isAttachedToWindow } ?: this.takeIf { afterMenu }
    val input = when {
      before.reader && a11y != null ->
        if (isInTouchMode) {
          listOfNotNull(before.input?.takeIf { it === a11y })
        } else {
          generateSequence(a11y) { it.parent as? View }.filter { it.isFocusable }.toList()
        }
      isInTouchMode -> listOfNotNull(before.input)
      else -> listOfNotNull(
        before.input?.takeIf { isSelfOrDescendant(it) },
        before.input?.takeIf { before.byKeyboard },
        this,
      )
    }
    input.firstOrNull { it.isAttachedToWindow && it.requestFocus() }
    a11y?.performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null)
  }

  // MARK: - Host Window Resolution & Matrix Coordinate Mapping

  private class HostWindow(
    val container: ViewGroup,
    val window: Window?,
    val activity: Activity?,
  )

  private fun resolveHost(): HostWindow? {
    val decor = rootView as? ViewGroup ?: return null
    val contentGroup = decor.findViewById<ViewGroup>(android.R.id.content) ?: decor
    val activity = appContext.currentActivity ?: findActivity(context)
    val isActivityWindow = decor === activity?.window?.decorView
    val window = if (isActivityWindow) activity?.window else null
    return HostWindow(
      container = contentGroup,
      window = window,
      activity = activity,
    )
  }

  private fun findActivity(ctx: Context): Activity? {
    var current: Context? = ctx
    while (current is ContextWrapper) {
      if (current is Activity) return current
      current = current.baseContext
    }
    return null
  }

  private data class SourceTransform(
    val rotation: Float,
    val scaleX: Float,
    val scaleY: Float,
  )

  private fun computeWindowFrame(): Rect = mapViewBoundsToWindow(this)

  private fun matrixToWindow(target: View): Matrix = matrixTo(target, rootView)

  /** Maps [target]'s coordinates into [ancestor]'s, through every transform in between. */
  private fun matrixTo(target: View, ancestor: View): Matrix {
    val result = Matrix()
    result.set(target.matrix)
    result.postTranslate(target.left.toFloat(), target.top.toFloat())
    var current: View? = target.parent as? View
    while (current != null && current !== ancestor) {
      result.postTranslate(-current.scrollX.toFloat(), -current.scrollY.toFloat())
      result.postConcat(current.matrix)
      result.postTranslate(current.left.toFloat(), current.top.toFloat())
      current = current.parent as? View
    }
    return result
  }

  private fun computeWindowTransform(): SourceTransform {
    val values = FloatArray(9)
    matrixToWindow(this).getValues(values)
    val a = values[Matrix.MSCALE_X]
    val b = values[Matrix.MSKEW_X]
    val c = values[Matrix.MSKEW_Y]
    val d = values[Matrix.MSCALE_Y]
    val sxMag = hypot(a.toDouble(), c.toDouble()).toFloat().takeIf { it > 0.001f } ?: 1f
    val syMag = hypot(b.toDouble(), d.toDouble()).toFloat().takeIf { it > 0.001f } ?: 1f
    val det = a * d - b * c
    val sx = sxMag
    val sy = if (det < 0f) -syMag else syMag
    val rotation = Math.toDegrees(atan2(c.toDouble(), a.toDouble())).toFloat()
    return SourceTransform(
      rotation = if (rotation.isFinite()) rotation else 0f,
      scaleX = if (sx.isFinite()) sx else 1f,
      scaleY = if (sy.isFinite()) sy else 1f,
    )
  }

  private fun mapViewBoundsToWindow(target: View): Rect {
    val rect = RectF(0f, 0f, target.width.toFloat(), target.height.toFloat())
    matrixToWindow(target).mapRect(rect)
    return Rect(
      rect.left.roundToInt(),
      rect.top.roundToInt(),
      rect.right.roundToInt(),
      rect.bottom.roundToInt(),
    )
  }

  // MARK: - Bounded Strip Snapshot + SurfaceView Compositing

  private fun capturePicture(
    frame: Rect,
    maxHeightPx: Int?,
    hostWindow: Window?,
    done: (List<Bitmap>, Boolean) -> Unit,
  ) {
    val w = width
    val h = height
    if (w <= 0 || h <= 0) return done(emptyList(), false)
    val captureHeight = maxHeightPx?.let { min(h, it) } ?: h
    if (Build.VERSION.SDK_INT >= 29) {
      copySurfaceViews(collectVisibleSurfaceViews(this)) { surfaces ->
        val strips = runCatching { renderStripsApi29(w, captureHeight, surfaces) }.getOrDefault(emptyList())
        surfaces.forEach { it.bitmap.recycle() }
        if (strips.isNotEmpty()) {
          done(strips, false)
        } else {
          captureWindow(frame, maxHeightPx, hostWindow, w, captureHeight, done)
        }
      }
      return
    }
    captureWindow(frame, maxHeightPx, hostWindow, w, captureHeight, done)
  }

  /** Before Android 10, or if rendering fails: the window's pixels where the trigger is. */
  private fun captureWindow(
    frame: Rect,
    maxHeightPx: Int?,
    hostWindow: Window?,
    w: Int,
    captureHeight: Int,
    done: (List<Bitmap>, Boolean) -> Unit,
  ) {
    if (Build.VERSION.SDK_INT >= 26 && hostWindow != null) {
      val frameW = frame.width().coerceAtLeast(1)
      val frameH = maxHeightPx?.let { min(frame.height(), it) } ?: frame.height()
      if (frameH > 0) {
        val clippedFrame = Rect(frame.left, frame.top, frame.left + frameW, frame.top + frameH)
        val bitmap = Bitmap.createBitmap(frameW, frameH, Bitmap.Config.ARGB_8888)
        postOnAnimation {
          PixelCopy.request(
            hostWindow,
            clippedFrame,
            bitmap,
            { result ->
              if (result == PixelCopy.SUCCESS) {
                done(listOf(bitmap), true)
              } else {
                bitmap.recycle()
                done(drawSoftwareFallback(w, captureHeight), false)
              }
            },
            Handler(Looper.getMainLooper()),
          )
        }
        return
      }
    }
    done(drawSoftwareFallback(w, captureHeight), false)
  }

  private fun drawSoftwareFallback(w: Int, captureHeight: Int): List<Bitmap> {
    return runCatching {
      val bitmap = Bitmap.createBitmap(w, captureHeight, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(bitmap)
      drawTrigger(canvas)
      listOf(bitmap)
    }.getOrDefault(emptyList())
  }

  /**
   * The trigger's drawing at rest, top to bottom in strips of at most [STRIP_PX], each rendered
   * by the GPU straight into a hardware bitmap (what Compose's `GraphicsLayer.toImageBitmap()`
   * does): photos (hardware bitmaps, which a software canvas can't draw) come out right, and no
   * pixels are read back to the CPU. SurfaceView content, which the view tree only draws as a
   * hole, is drawn into the same recording from [surfaces].
   */
  @androidx.annotation.RequiresApi(29)
  private fun renderStripsApi29(w: Int, captureHeight: Int, surfaces: List<SurfaceCopy>): List<Bitmap> {
    val strips = ArrayList<Bitmap>()
    return try {
      for (top in 0 until captureHeight step STRIP_PX) {
        val strip = StripPicture(w, min(STRIP_PX, captureHeight - top), top, surfaces)
        // Null when the GPU can't allocate it, despite the annotation.
        val bitmap: Bitmap? = Bitmap.createBitmap(strip, strip.width, strip.height, Bitmap.Config.HARDWARE)
        if (bitmap == null) {
          strips.forEach { it.recycle() }
          return emptyList()
        }
        strips.add(bitmap)
      }
      strips
    } catch (error: Throwable) {
      strips.forEach { it.recycle() }
      throw error
    }
  }

  /** One strip of the trigger, recorded when `Bitmap.createBitmap` draws it on the GPU. */
  @androidx.annotation.RequiresApi(28)
  private inner class StripPicture(
    private val w: Int,
    private val h: Int,
    private val top: Int,
    private val surfaces: List<SurfaceCopy>,
  ) : Picture() {
    override fun getWidth(): Int = w
    override fun getHeight(): Int = h
    override fun requiresHardwareAcceleration(): Boolean = true

    override fun draw(canvas: Canvas) {
      canvas.translate(0f, -top.toFloat())
      drawTrigger(canvas)
      for (surface in surfaces) canvas.drawBitmap(surface.bitmap, surface.at, null)
    }
  }

  /** The trigger as it looks at rest, even while it's hidden for the overlay. */
  private fun drawTrigger(canvas: Canvas) = super.draw(canvas)

  private class SurfaceCopy(val bitmap: Bitmap, val at: Matrix)

  private fun collectVisibleSurfaceViews(view: View): List<SurfaceView> {
    val out = mutableListOf<SurfaceView>()
    fun walk(v: View) {
      if (v.visibility != View.VISIBLE || v.width <= 0 || v.height <= 0) return
      if (v is SurfaceView && v.holder.surface.isValid) {
        out.add(v)
      } else if (v is ViewGroup) {
        for (i in 0 until v.childCount) walk(v.getChildAt(i))
      }
    }
    walk(view)
    return out
  }

  /**
   * The current frame of each SurfaceView, placed in the trigger's coordinates at rest (through
   * any transforms between them).
   */
  private fun copySurfaceViews(surfaceViews: List<SurfaceView>, done: (List<SurfaceCopy>) -> Unit) {
    if (surfaceViews.isEmpty()) return done(emptyList())
    val handler = Handler(Looper.getMainLooper())
    val copies = ArrayList<SurfaceCopy>()
    var remaining = surfaceViews.size
    fun settled() {
      remaining -= 1
      if (remaining == 0) done(copies)
    }
    for (sv in surfaceViews) {
      val at = matrixTo(sv, this)
      val copy = Bitmap.createBitmap(sv.width, sv.height, Bitmap.Config.ARGB_8888)
      try {
        PixelCopy.request(
          sv,
          copy,
          { result ->
            if (result == PixelCopy.SUCCESS) {
              copies.add(SurfaceCopy(copy, at))
            } else {
              copy.recycle()
            }
            settled()
          },
          handler,
        )
      } catch (_: IllegalArgumentException) {
        copy.recycle()
        settled()
      }
    }
  }

  companion object {
    private const val KEYBOARD_DISMISS_CAP_MS = 600L
    private const val PRESENT_TIMEOUT_MS = 1000L
    private const val STRIP_PX = 2048
    private const val MAX_CAPTURE_PX = 16384

    /** Above any view an app raises in its window (`elevation`), for the menu and the shield before it. */
    internal const val ABOVE_WINDOW_Z = 100_000f
  }
}

/**
 * The screen is on for the user: not off, dozing (an always-on display), or fading out after the power key, which the
 * window hears of (focus, screen state) only once the fade has ended, up to 0.8 s later.
 */
internal fun View.screenOn(): Boolean =
  (context.getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive && display?.state != Display.STATE_OFF
