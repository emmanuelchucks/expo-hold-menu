package expo.modules.holdmenu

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
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.Window
import android.view.accessibility.AccessibilityNodeInfo
import android.view.inputmethod.InputMethodManager
import android.widget.HorizontalScrollView
import android.widget.ScrollView
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.LifecycleOwner
import androidx.savedstate.SavedStateRegistryOwner
import com.facebook.react.uimanager.ReactOverflowView
import com.facebook.react.uimanager.events.NativeGestureUtil
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.atan2
import kotlin.math.ceil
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
  var recyclingKey: String = ""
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
    class Pressing(
      val downX: Float,
      val downY: Float,
      private val startEvent: MotionEvent,
      val fire: Runnable,
    ) : Stage {
      private var recycled = false
      fun recycleStartOnce() {
        if (!recycled) {
          recycled = true
          startEvent.recycle()
        }
      }
    }
    class Waiting(
      val holdToken: Long,
      var finger: Pair<Float, Float>?,
      var content: HoldMenuContentView?,
      var keyboardReady: Boolean,
      var keyboardCap: Runnable?,
      val hardTimeout: Runnable,
    ) : Stage
    class Open(
      val holdToken: Long,
      val overlay: HoldMenuOverlay,
      val sources: HoldMenuSources,
      var fingerDown: Boolean,
    ) : Stage
  }

  private var stage: Stage = Stage.Resting
  private var coordinatorToken: Long? = null
  private var imeLayoutListener: ViewTreeObserver.OnGlobalLayoutListener? = null
  private var imeRootView: View? = null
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

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (disabled && stage is Stage.Resting) {
      return super.dispatchTouchEvent(event)
    }
    when (val now = stage) {
      is Stage.Resting -> if (event.actionMasked == MotionEvent.ACTION_DOWN) {
        if (event.isButtonPressed(MotionEvent.BUTTON_SECONDARY)) {
          begin(finger = null, grabEvent = event)
          return true
        }
        val start = MotionEvent.obtain(event)
        lateinit var pressing: Stage.Pressing
        val fire = Runnable {
          if (stage !== pressing) {
            pressing.recycleStartOnce()
            return@Runnable
          }
          val started = try {
            begin(finger = start.rawX to start.rawY, grabEvent = start)
          } finally {
            pressing.recycleStartOnce()
          }
          if (!started && stage === pressing) {
            stage = Stage.Resting
          }
        }
        pressing = Stage.Pressing(event.rawX, event.rawY, start, fire)
        stage = pressing
        postDelayed(fire, longPressTimeout)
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
    removeCallbacks(pressing.fire)
    pressing.recycleStartOnce()
    stage = Stage.Resting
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
    val cancel = MotionEvent.obtain(event)
    cancel.action = MotionEvent.ACTION_CANCEL
    super.dispatchTouchEvent(cancel)
    cancel.recycle()
  }

  // MARK: - Imperative Entrypoints

  fun openProgrammatically(): Boolean = begin(finger = null, grabEvent = null)

  /** Not animated, the menu is gone and its close reported (after a pick already made) on return. */
  fun closeProgrammatically(animated: Boolean = true): Boolean = when (val now = stage) {
    is Stage.Resting -> false
    is Stage.Pressing -> {
      stopPressing(now)
      true
    }
    is Stage.Waiting -> {
      now.keyboardCap?.let { removeCallbacks(it) }
      removeCallbacks(now.hardTimeout)
      resetToResting(emitClose = true)
      true
    }
    is Stage.Open -> {
      if (animated) now.overlay.close(null) else now.overlay.finish()
      true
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

  private fun clearImeListener() {
    val listener = imeLayoutListener ?: return
    imeLayoutListener = null
    val rv = imeRootView
    imeRootView = null
    if (rv != null && rv.viewTreeObserver.isAlive) {
      rv.viewTreeObserver.removeOnGlobalLayoutListener(listener)
    }
  }

  private fun isImeVisible(): Boolean {
    val insets = rootWindowInsets ?: return false
    return WindowInsetsCompat.toWindowInsetsCompat(insets, this).isVisible(WindowInsetsCompat.Type.ime())
  }

  private fun hideIme(hostWindow: Window?) {
    if (hostWindow != null) {
      WindowInsetsControllerCompat(hostWindow, this).hide(WindowInsetsCompat.Type.ime())
    }
    val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
    imm?.hideSoftInputFromWindow(windowToken, 0)
  }

  private fun handleRecycle() {
    when (val now = stage) {
      is Stage.Resting -> setSourceHidden(false)
      is Stage.Pressing -> stopPressing(now)
      is Stage.Waiting -> {
        now.keyboardCap?.let { removeCallbacks(it) }
        removeCallbacks(now.hardTimeout)
        resetToResting(emitClose = true)
      }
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
    clearImeListener()
    when (val now = stage) {
      is Stage.Resting -> {
        releaseCoordinator()
        return
      }
      is Stage.Pressing -> {
        removeCallbacks(now.fire)
        now.recycleStartOnce()
      }
      is Stage.Waiting -> {
        now.keyboardCap?.let { removeCallbacks(it) }
        removeCallbacks(now.hardTimeout)
      }
      is Stage.Open -> now.overlay.removeNow()
    }
    resetToResting(emitClose = true)
  }

  private fun resetToResting(emitClose: Boolean) {
    clearImeListener()
    setSourceHidden(false)
    stage = Stage.Resting
    releaseCoordinator()
    if (emitClose) {
      onClose(emptyMap())
    }
  }

  private fun releaseCoordinator() {
    val token = coordinatorToken ?: return
    HoldMenuCoordinator.release(token)
    coordinatorToken = null
  }

  private fun begin(finger: Pair<Float, Float>?, grabEvent: MotionEvent?): Boolean {
    if (stage is Stage.Waiting || stage is Stage.Open || !isAttachedToWindow) {
      return false
    }
    val token = HoldMenuCoordinator.acquire(this)
    coordinatorToken = token
    if (grabEvent != null) {
      grab(grabEvent)
    }

    val hardTimeout = Runnable {
      val current = stage as? Stage.Waiting ?: return@Runnable
      if (current.holdToken != token) return@Runnable
      // Content that's only waiting on icons opens without them rather than not at all.
      if (current.content != null && current.keyboardReady) {
        presentIfReady(token, waitForIcons = false)
      } else {
        resetToResting(emitClose = true)
      }
    }

    var keyboardReady = true
    var keyboardCap: Runnable? = null
    if (isImeVisible()) {
      keyboardReady = false
      val host = resolveHost()
      hideIme(host?.window)
      val cap = Runnable { markKeyboardReady(token) }
      keyboardCap = cap
      postDelayed(cap, KEYBOARD_DISMISS_CAP_MS)

      val rv = rootView
      val listener = ViewTreeObserver.OnGlobalLayoutListener {
        if (!isImeVisible()) {
          markKeyboardReady(token)
        }
      }
      imeRootView = rv
      imeLayoutListener = listener
      rv.viewTreeObserver.addOnGlobalLayoutListener(listener)
    }

    stage = Stage.Waiting(
      holdToken = token,
      finger = finger,
      content = null,
      keyboardReady = keyboardReady,
      keyboardCap = keyboardCap,
      hardTimeout = hardTimeout,
    )
    postDelayed(hardTimeout, PRESENT_TIMEOUT_MS)
    onHoldStart(mapOf("token" to token.toDouble()))
    return true
  }

  private fun markKeyboardReady(expectedToken: Long) {
    val waiting = stage as? Stage.Waiting ?: return
    if (waiting.holdToken != expectedToken || waiting.keyboardReady) return
    waiting.keyboardReady = true
    waiting.keyboardCap?.let { removeCallbacks(it) }
    waiting.keyboardCap = null
    clearImeListener()
    if (waiting.content != null) {
      postOnAnimation { presentIfReady(expectedToken) }
    }
  }

  private fun presentIfReady(expectedToken: Long, waitForIcons: Boolean = true) {
    val waiting = stage as? Stage.Waiting ?: return
    if (waiting.holdToken != expectedToken || !waiting.keyboardReady) return
    val menuContent = waiting.content ?: return
    // Its icons are being drawn (first use of a symbol); the last one to finish calls back here.
    if (waitForIcons && menuContent.drawingIcons) return
    waiting.keyboardCap?.let { removeCallbacks(it) }
    removeCallbacks(waiting.hardTimeout)
    clearImeListener()

    val host = resolveHost()
    if (host == null || !isAttachedToWindow) {
      resetToResting(emitClose = true)
      return
    }

    val rtl = layoutDirection == View.LAYOUT_DIRECTION_RTL
    val (offer, sources) = HoldMenuSources.read(menuContent, rtl)
    if (offer.isEmpty) {
      resetToResting(emitClose = true)
      return
    }

    if (waiting.finger != null) {
      performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
    }

    val previousA11yFocus = findAccessibilityFocusedView(host.container) ?: this
    val previousInputFocus = rootView.findFocus()?.takeIf { isSelfOrDescendant(it) }

    val frame = computeWindowFrame()
    val sourceTransform = computeWindowTransform()
    val sourceClip = computeSourceClipRect(host.container)
    val windowHeightPx = host.container.height.coerceAtLeast(1)
    val neededHeightPx = maxOf(
      ceil(windowHeightPx / HoldMenuLayoutOptions.DEFAULT.minScale).toInt(),
      maxOf(0, -frame.top) + windowHeightPx,
    )
    val hardCapPx = MAX_CAPTURE_PX
    val maxCaptureHeightPx: Int? = if (frame.height() > hardCapPx) {
      min(hardCapPx, maxOf(neededHeightPx, STRIP_PX))
    } else {
      null
    }

    capturePicture(frame, maxCaptureHeightPx, host.window) { bitmaps, capturedTransformed ->
      if (stage !== waiting) {
        bitmaps.forEach { it.recycle() }
        return@capturePicture
      }
      if (bitmaps.isEmpty()) {
        resetToResting(emitClose = true)
        return@capturePicture
      }
      val themeContext = host.activity ?: host.container.context
      val overlay = HoldMenuOverlay(
        context = context,
        themeContext = themeContext,
        hostContainer = host.container,
        isModalHost = host.isModal,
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
          if ((stage as? Stage.Open)?.holdToken == expectedToken) {
            setSourceHidden(true)
            onOpen(emptyMap())
          }
        },
        fading = { setSourceHidden(false) },
        // Inside a <Modal> the menu has a window of its own, and focus goes back once it's gone (overlayClosed).
        returnFocus = { if (!host.isModal) returnFocus(previousA11yFocus, previousInputFocus, !isInTouchMode) },
        closed = { picked ->
          overlayClosed(picked, host.isModal) { keyboard -> returnFocus(previousA11yFocus, previousInputFocus, keyboard) }
        },
      )
      dropPendingPick = false
      stage = Stage.Open(expectedToken, overlay, sources, fingerDown = waiting.finger != null)
      overlay.attach()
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

  private fun overlayClosed(picked: HoldMenuPick?, isModal: Boolean, focusBack: (keyboard: Boolean) -> Unit) {
    val open = stage as? Stage.Open
    val sources = open?.sources
    // Read in the menu's own window, where the keys were pressed: on Android 13 a `<Modal>`'s window isn't told the
    // keyboard ended touch mode while the menu's window had focus.
    val keyboard = open?.overlay?.isInTouchMode == false
    val deliver = !dropPendingPick
    dropPendingPick = false
    setSourceHidden(false)
    stage = Stage.Resting
    releaseCoordinator()
    var leaving = false
    val steps = {
      if (isModal && !leaving) focusBack(keyboard)
      if (deliver && picked != null) sources?.deliver(picked)
      onClose(emptyMap())
    }
    if (isModal && isAttachedToWindow && !hasWindowFocus()) {
      settleWithWindow(steps) { leaving = true }
    } else {
      steps()
    }
  }

  /**
   * Puts focus back before the pick runs, so `onSelect` can move it on from here: a keyboard's to the trigger (or what
   * in it had focus), not the window's first view, and a screen reader's where it was when the menu opened.
   */
  private fun returnFocus(a11yTarget: View, inputTarget: View?, keyboard: Boolean) {
    if (!isAttachedToWindow) return
    // From touch: so a window that missed the keyboard's leaving touch mode (above) leaves it too, as the user has.
    if (keyboard && inputTarget?.takeIf { it.isAttachedToWindow }?.requestFocusFromTouch() != true) {
      requestFocusFromTouch()
    }
    (a11yTarget.takeIf { it.isAttachedToWindow } ?: this)
      .performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null)
  }

  /**
   * Inside a `<Modal>` the menu has a window of its own. Until the trigger's window has window focus again, TalkBack
   * drops focus put back there (Samsung's) or misses focus `onSelect` moves there (Google's, a Reply focusing a
   * composer), so the close's last steps (focus back, the pick, the close event) wait for it. A newer menu runs them
   * first; a trigger that leaves its window runs them at once, without the focus.
   */
  private fun settleWithWindow(steps: () -> Unit, leaving: () -> Unit) {
    val observer = viewTreeObserver
    lateinit var onDetach: View.OnAttachStateChangeListener
    val onWindowFocus = object : ViewTreeObserver.OnWindowFocusChangeListener {
      override fun onWindowFocusChanged(hasFocus: Boolean) {
        if (!hasFocus) return
        if (observer.isAlive) observer.removeOnWindowFocusChangeListener(this)
        removeOnAttachStateChangeListener(onDetach)
        HoldMenuCoordinator.settle(steps)
      }
    }
    onDetach = object : View.OnAttachStateChangeListener {
      override fun onViewAttachedToWindow(v: View) = Unit
      override fun onViewDetachedFromWindow(v: View) {
        if (observer.isAlive) observer.removeOnWindowFocusChangeListener(onWindowFocus)
        removeOnAttachStateChangeListener(this)
        leaving()
        HoldMenuCoordinator.settle(steps)
      }
    }
    observer.addOnWindowFocusChangeListener(onWindowFocus)
    addOnAttachStateChangeListener(onDetach)
    HoldMenuCoordinator.settleLater(steps)
  }

  // MARK: - Window / Modal Resolution & Matrix Coordinate Mapping

  private class HostWindow(
    val container: ViewGroup,
    val window: Window?,
    val activity: Activity?,
    val isModal: Boolean,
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
      isModal = !isActivityWindow,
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
  }
}
