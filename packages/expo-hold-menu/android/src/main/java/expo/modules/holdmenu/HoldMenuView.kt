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
import android.os.Bundle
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
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.inputmethod.InputMethodManager
import android.widget.FrameLayout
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
 * Hosts children inside an inner container so press-shrink and source hiding never collide
 * with user-supplied `style.transform` or `opacity`. Owns system long-press & secondary-click
 * recognition, TalkBack ACTION_LONG_CLICK, native IME dismissal before lift, bounded
 * hardware-bitmap strip capture with SurfaceView content, and overlay lifecycle.
 */
class HoldMenuView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var recyclingKey: String = ""
    set(value) {
      if (field != value) handleRecycle()
      field = value
    }
  var disabled: Boolean = false
  var menuId: String = ""
    set(value) {
      if (field == value) return
      HoldMenuRegistry.unregister(this, field)
      field = value
      HoldMenuRegistry.register(this, value)
    }

  /**
   * Set when the row is recycled to another item while its menu is closing, so a pick made for
   * the previous item is not delivered to the new one.
   */
  private var dropPendingPick = false

  private val onHoldStart by EventDispatcher()
  private val onOpen by EventDispatcher()
  private val onClose by EventDispatcher()

  private val content = object : FrameLayout(context) {
    init {
      clipChildren = false
      clipToPadding = false
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit
  }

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
  private val shrinkRunnable = Runnable { animatePress(true) }

  init {
    clipChildren = false
    clipToPadding = false
    isLongClickable = true
    setWillNotDraw(false)
    super.addView(
      content,
      0,
      LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT),
    )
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

  // MARK: - GroupView Inner Container Delegation

  val contentChildCount: Int get() = content.childCount

  fun addContentChild(child: View, index: Int) {
    val safeIndex = index.coerceIn(0, content.childCount)
    content.addView(child, safeIndex)
  }

  fun getContentChildAt(index: Int): View? = content.getChildAt(index)

  fun removeContentChildAt(index: Int) {
    if (index in 0 until content.childCount) {
      content.removeViewAt(index)
    }
  }

  fun removeContentChild(child: View) {
    content.removeView(child)
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    content.layout(0, 0, right - left, bottom - top)
  }

  override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(info)
    if (!disabled) {
      // No custom label: TalkBack announces the standard, localized long-press action.
      info.isLongClickable = true
      info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_LONG_CLICK)
    }
  }

  override fun performAccessibilityAction(action: Int, arguments: Bundle?): Boolean {
    if (action == AccessibilityNodeInfo.ACTION_LONG_CLICK && !disabled) {
      return begin(finger = null, grabEvent = null)
    }
    return super.performAccessibilityAction(action, arguments)
  }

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
            animatePress(false)
          }
        }
        pressing = Stage.Pressing(event.rawX, event.rawY, start, fire)
        stage = pressing
        postDelayed(fire, longPressTimeout)
        postDelayed(shrinkRunnable, REST_BEFORE_SHRINK_MS)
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
    removeCallbacks(shrinkRunnable)
    pressing.recycleStartOnce()
    stage = Stage.Resting
    animatePress(false)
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

  private fun computePressedScale(frame: Rect, clip: Rect?): Float {
    val density = resources.displayMetrics.density.coerceAtLeast(1f)
    val visW = if (clip != null) {
      (minOf(frame.right, clip.right) - maxOf(frame.left, clip.left)).coerceAtLeast(0)
    } else {
      frame.width()
    }
    val visH = if (clip != null) {
      (minOf(frame.bottom, clip.bottom) - maxOf(frame.top, clip.top)).coerceAtLeast(0)
    } else {
      frame.height()
    }
    val longestDp = maxOf(visW, visH, 1) / density
    return 1f - min(0.04f, 12f / longestDp)
  }

  private fun animatePress(down: Boolean) {
    if (stage !is Stage.Pressing && stage !is Stage.Resting) return
    var targetScale = 1f
    if (down && content.height > 0 && content.width > 0) {
      content.pivotX = content.width / 2f
      val host = resolveHost()
      val frame = computeWindowFrame()
      if (host != null) {
        val clip = computeSourceClipRect(host.container)
        val visibleTop = maxOf(frame.top, clip.top)
        val visibleBottom = minOf(frame.bottom, clip.bottom)
        content.pivotY = if (visibleBottom > visibleTop) {
          ((visibleTop + visibleBottom) / 2f - frame.top).coerceIn(0f, content.height.toFloat())
        } else {
          content.height / 2f
        }
        targetScale = computePressedScale(frame, clip)
      } else {
        content.pivotY = content.height / 2f
        targetScale = computePressedScale(frame, null)
      }
    }
    content.animate().scaleX(targetScale).scaleY(targetScale).setDuration(200).start()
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

  fun closeProgrammatically(): Boolean = when (val now = stage) {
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
      now.overlay.close(null)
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
      is Stage.Resting -> {
        content.animate().cancel()
        content.scaleX = 1f
        content.scaleY = 1f
        setSourceHidden(false)
      }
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

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    clearImeListener()
    when (val now = stage) {
      is Stage.Resting -> {
        releaseCoordinator()
        return
      }
      is Stage.Pressing -> {
        removeCallbacks(now.fire)
        removeCallbacks(shrinkRunnable)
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
    content.animate().cancel()
    content.scaleX = 1f
    content.scaleY = 1f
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
    if (disabled || stage is Stage.Waiting || stage is Stage.Open || !isAttachedToWindow) {
      return false
    }
    val token = HoldMenuCoordinator.tryAcquire(this) ?: return false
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

    val shownScale = content.scaleX
    val shownPivotYFraction = if (content.height > 0) {
      (content.pivotY / content.height.toFloat()).coerceIn(0f, 1f)
    } else {
      0.5f
    }
    content.animate().cancel()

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
        contentRoot = host.contentRoot,
        isModalHost = host.isModal,
        fallbackLifecycleOwner = host.activity as? LifecycleOwner,
        fallbackSavedStateOwner = host.activity as? SavedStateRegistryOwner,
        from = frame,
        sourceClip = sourceClip,
        picture = bitmaps,
        shownScale = shownScale,
        shownPivotYFraction = shownPivotYFraction,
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
            content.scaleX = 1f
            content.scaleY = 1f
            onOpen(emptyMap())
          }
        },
        fading = { setSourceHidden(false) },
        closed = { picked -> overlayClosed(picked, previousA11yFocus) },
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

  private fun overlayClosed(picked: HoldMenuPick?, previousA11yFocus: View?) {
    val sources = (stage as? Stage.Open)?.sources
    val deliver = !dropPendingPick
    dropPendingPick = false
    content.scaleX = 1f
    content.scaleY = 1f
    setSourceHidden(false)
    stage = Stage.Resting
    releaseCoordinator()
    val restoreTarget = if (previousA11yFocus != null && previousA11yFocus.isAttachedToWindow) {
      previousA11yFocus
    } else {
      this
    }
    if (restoreTarget.isAttachedToWindow) {
      restoreTarget.performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null)
    }
    if (deliver && picked != null) sources?.deliver(picked)
    onClose(emptyMap())
  }

  // MARK: - Window / Modal Resolution & Matrix Coordinate Mapping

  private class HostWindow(
    val container: ViewGroup,
    val contentRoot: View,
    val window: Window?,
    val activity: Activity?,
    val isModal: Boolean,
  )

  private fun resolveHost(): HostWindow? {
    val decor = rootView as? ViewGroup ?: return null
    val contentGroup = decor.findViewById<ViewGroup>(android.R.id.content) ?: decor
    val contentRoot = contentGroup.getChildAt(0) ?: contentGroup
    val activity = appContext.currentActivity ?: findActivity(context)
    val isActivityWindow = decor === activity?.window?.decorView
    val window = if (isActivityWindow) activity?.window else null
    return HostWindow(
      container = contentGroup,
      contentRoot = contentRoot,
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
    val w = content.width
    val h = content.height
    if (w <= 0 || h <= 0) return done(emptyList(), false)
    val captureHeight = maxHeightPx?.let { min(h, it) } ?: h
    if (Build.VERSION.SDK_INT >= 29) {
      copySurfaceViews(collectVisibleSurfaceViews(content)) { surfaces ->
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

  private fun drawTriggerUnscaled(canvas: Canvas) {
    val prevSX = content.scaleX
    val prevSY = content.scaleY
    val prevHidden = hideSourceForOverlay
    content.scaleX = 1f
    content.scaleY = 1f
    hideSourceForOverlay = false
    try {
      super.draw(canvas)
    } finally {
      content.scaleX = prevSX
      content.scaleY = prevSY
      hideSourceForOverlay = prevHidden
    }
  }

  private fun drawSoftwareFallback(w: Int, captureHeight: Int): List<Bitmap> {
    return runCatching {
      val bitmap = Bitmap.createBitmap(w, captureHeight, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(bitmap)
      drawTriggerUnscaled(canvas)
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
    // Rendering is synchronous and reads the children's RenderNode properties as it goes, so
    // the press-shrink and source hiding are undone until every strip is drawn.
    val prevSX = content.scaleX
    val prevSY = content.scaleY
    val prevHidden = hideSourceForOverlay
    content.scaleX = 1f
    content.scaleY = 1f
    hideSourceForOverlay = false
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
    } finally {
      content.scaleX = prevSX
      content.scaleY = prevSY
      hideSourceForOverlay = prevHidden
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
   * any transforms between them, but not the press-shrink on [content]).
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
      val at = matrixTo(sv, content)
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
    private const val REST_BEFORE_SHRINK_MS = 150L
    private const val KEYBOARD_DISMISS_CAP_MS = 600L
    private const val PRESENT_TIMEOUT_MS = 1000L
    private const val STRIP_PX = 2048
    private const val MAX_CAPTURE_PX = 16384
  }
}
