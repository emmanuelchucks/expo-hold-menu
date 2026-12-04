package expo.modules.holdmenu

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.ColorSpace
import android.graphics.HardwareRenderer
import android.graphics.Matrix
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.Shader
import android.hardware.HardwareBuffer
import android.media.ImageReader
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.Window
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.HorizontalScrollView
import android.widget.ScrollView
import androidx.lifecycle.LifecycleOwner
import androidx.savedstate.SavedStateRegistryOwner
import com.facebook.react.uimanager.ReactOverflowView
import com.facebook.react.uimanager.events.NativeGestureUtil
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.ceil
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Native Android wrapper around the wrapped item (powers both <HoldMenu> and <HoldSurface>).
 * Derives host window/container from its own rootView (works inside RN <Modal> Dialog windows),
 * handles multi-touch cancellation, TalkBack ACTION_LONG_CLICK, full-matrix rect mapping,
 * bounded HardwareRenderer strip capture, and SurfaceView PixelCopy compositing.
 */
class HoldMenuView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var itemKey: String = ""
    set(value) {
      if (field != value) handleRecycle()
      field = value
    }
  var alignRight: Boolean = false
  var rtl: Boolean = false
  var disabled: Boolean = false
  var lazyMenu: Boolean = false
  var headless: Boolean = false
  var hideSourceWhileHeld: Boolean = false
  var trackFinger: Boolean = false
  var hapticsEnabled: Boolean = true
  var declarativePayload: HoldMenuPayloadRecord? = null

  private val onHoldStart by EventDispatcher()
  private val onOpen by EventDispatcher()
  private val onPick by EventDispatcher()
  private val onClose by EventDispatcher()
  private val onFingerMove by EventDispatcher()
  private val onFingerRelease by EventDispatcher()

  private sealed interface Stage {
    data object Resting : Stage
    class Pressing(val downX: Float, val downY: Float, val fire: Runnable) : Stage
    class Waiting(
      val holdToken: Long,
      var finger: Pair<Float, Float>?,
      var payload: HoldMenuPayloadRecord?,
      var atRestReady: Boolean,
      var atRestCap: Runnable?,
      val hardTimeout: Runnable,
    ) : Stage
    class HeadlessActive(val holdToken: Long, var fingerDown: Boolean) : Stage
    class Open(val holdToken: Long, val overlay: HoldMenuOverlay, var fingerDown: Boolean) : Stage
  }

  private var stage: Stage = Stage.Resting
  private var coordinatorToken: Long? = null
  private var activeItemKey: String = ""
  private var sourceHidden: Boolean = false
  private var savedSourceAlpha: Float = 1f

  private fun hideSource() {
    if (sourceHidden) return
    savedSourceAlpha = alpha
    sourceHidden = true
    alpha = 0f
  }

  private fun restoreSource() {
    if (!sourceHidden) return
    sourceHidden = false
    alpha = savedSourceAlpha
  }

  private fun rawToWindowDp(rawX: Float, rawY: Float): Pair<Double, Double> {
    val origin = IntArray(2)
    rootView.getLocationOnScreen(origin)
    val density = resources.displayMetrics.density.toDouble().coerceAtLeast(1.0)
    return ((rawX - origin[0]) / density) to ((rawY - origin[1]) / density)
  }

  private val slop = ViewConfiguration.get(context).scaledTouchSlop
  private val longPressTimeout = ViewConfiguration.getLongPressTimeout().toLong()
  private val shrinkRunnable = Runnable { animatePress(true) }

  init {
    clipChildren = false
    isLongClickable = true
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

  override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(info)
    if (!disabled) {
      info.isLongClickable = true
      info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_LONG_CLICK)
    }
  }

  override fun performAccessibilityAction(action: Int, arguments: Bundle?): Boolean {
    if (action == AccessibilityNodeInfo.ACTION_LONG_CLICK && !disabled) {
      return begin(null)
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
          grab(event)
          begin(null)
          return true
        }
        val start = MotionEvent.obtain(event)
        val fire = Runnable {
          grab(start)
          begin(start.rawX to start.rawY)
          start.recycle()
        }
        stage = Stage.Pressing(event.rawX, event.rawY, fire)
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

      is Stage.HeadlessActive -> {
        if (!now.fingerDown) return super.dispatchTouchEvent(event)
        when (event.actionMasked) {
          MotionEvent.ACTION_MOVE ->
            if (trackFinger) {
              val (wx, wy) = rawToWindowDp(event.rawX, event.rawY)
              onFingerMove(mapOf("x" to wx, "y" to wy))
            }
          MotionEvent.ACTION_UP -> {
            now.fingerDown = false
            val (wx, wy) = rawToWindowDp(event.rawX, event.rawY)
            onFingerRelease(mapOf("x" to wx, "y" to wy))
            resetToResting("dismissed")
          }
          MotionEvent.ACTION_CANCEL -> {
            now.fingerDown = false
            onFingerRelease(emptyMap())
            resetToResting("cancelled")
          }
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
    stage = Stage.Resting
    animatePress(false)
  }

  private fun computeSourceClipRect(hostContainer: ViewGroup): Rect {
    val hostRect = mapViewBoundsToWindow(hostContainer)
    val clip = Rect(hostRect)
    var cursor = parent
    while (cursor is ViewGroup && cursor !== hostContainer) {
      // React Native's ReactScrollView and ReactViewGroup set clipChildren = false and clip via
      // ReactOverflowView.overflow ("hidden" | "scroll"), so check both RN overflow and Android view clipping.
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

  private fun animatePress(down: Boolean) {
    if (stage !is Stage.Pressing && stage !is Stage.Resting) return
    if (down && height > 0) {
      pivotX = width / 2f
      val host = resolveHost()
      if (host != null) {
        val frame = computeWindowFrame()
        val clip = computeSourceClipRect(host.container)
        val visibleTop = maxOf(frame.top, clip.top)
        val visibleBottom = minOf(frame.bottom, clip.bottom)
        pivotY = if (visibleBottom > visibleTop) {
          ((visibleTop + visibleBottom) / 2f - frame.top).coerceIn(0f, height.toFloat())
        } else {
          height / 2f
        }
      } else {
        pivotY = height / 2f
      }
    }
    val scale = if (down) PRESSED_SCALE else 1f
    animate().scaleX(scale).scaleY(scale).setDuration(200).start()
  }

  private fun grab(event: MotionEvent) {
    parent?.requestDisallowInterceptTouchEvent(true)
    NativeGestureUtil.notifyNativeGestureStarted(this, event)
    val cancel = MotionEvent.obtain(event)
    cancel.action = MotionEvent.ACTION_CANCEL
    super.dispatchTouchEvent(cancel)
    cancel.recycle()
  }

  // MARK: - Imperative & Prop Entrypoints

  fun openProgrammatically(): Boolean = begin(null)

  fun closeProgrammatically(): Boolean = when (val now = stage) {
    is Stage.Resting -> false
    is Stage.Pressing -> {
      stopPressing(now)
      true
    }
    is Stage.Waiting -> {
      now.atRestCap?.let { removeCallbacks(it) }
      removeCallbacks(now.hardTimeout)
      resetToResting("dismissed")
      true
    }
    is Stage.HeadlessActive -> {
      resetToResting("dismissed")
      true
    }
    is Stage.Open -> {
      now.overlay.close(null)
      true
    }
  }

  fun back() {
    when (val now = stage) {
      is Stage.Open -> now.overlay.back()
      is Stage.Waiting -> {
        now.atRestCap?.let { removeCallbacks(it) }
        removeCallbacks(now.hardTimeout)
        resetToResting("dismissed")
      }
      is Stage.HeadlessActive -> resetToResting("dismissed")
      is Stage.Resting, is Stage.Pressing -> Unit
    }
  }

  fun cancelHold() {
    when (val now = stage) {
      is Stage.Waiting -> {
        now.atRestCap?.let { removeCallbacks(it) }
        removeCallbacks(now.hardTimeout)
        resetToResting("cancelled")
      }
      is Stage.HeadlessActive -> resetToResting("cancelled")
      is Stage.Resting, is Stage.Pressing, is Stage.Open -> Unit
    }
  }

  fun setAtRest(atRest: Boolean) {
    val waiting = stage as? Stage.Waiting ?: return
    if (!atRest || waiting.atRestReady) return
    waiting.atRestReady = true
    waiting.atRestCap?.let { removeCallbacks(it) }
    waiting.atRestCap = null
    if (waiting.payload != null) {
      post { presentIfReady(waiting.holdToken) }
    }
  }

  fun setMenuPayload(payload: HoldMenuPayloadRecord) {
    val waiting = stage as? Stage.Waiting ?: return
    if (payload.token != 0.0 && payload.token.toLong() != waiting.holdToken) return
    waiting.payload = payload
    if (waiting.atRestReady) {
      waiting.atRestCap?.let { removeCallbacks(it) }
      waiting.atRestCap = null
      post { presentIfReady(waiting.holdToken) }
    } else if (waiting.atRestCap == null) {
      val cap = Runnable { presentIfReady(waiting.holdToken) }
      waiting.atRestCap = cap
      postDelayed(cap, AT_REST_CAP_MS)
    }
  }

  // MARK: - Lifecycle

  private fun handleRecycle() {
    when (val now = stage) {
      is Stage.Resting -> {
        animate().cancel()
        scaleX = 1f
        scaleY = 1f
        restoreSource()
      }
      is Stage.Pressing -> stopPressing(now)
      is Stage.Waiting -> {
        now.atRestCap?.let { removeCallbacks(it) }
        removeCallbacks(now.hardTimeout)
        resetToResting("cancelled")
      }
      is Stage.HeadlessActive -> resetToResting("cancelled")
      is Stage.Open -> now.overlay.close(null, fade = true)
    }
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    when (val now = stage) {
      is Stage.Resting -> {
        releaseCoordinator()
        return
      }
      is Stage.Pressing -> {
        removeCallbacks(now.fire)
        removeCallbacks(shrinkRunnable)
      }
      is Stage.Waiting -> {
        now.atRestCap?.let { removeCallbacks(it) }
        removeCallbacks(now.hardTimeout)
      }
      is Stage.HeadlessActive -> Unit
      is Stage.Open -> now.overlay.removeNow()
    }
    resetToResting("cancelled")
  }

  private fun resetToResting(reason: String?) {
    animate().cancel()
    scaleX = 1f
    scaleY = 1f
    restoreSource()
    stage = Stage.Resting
    releaseCoordinator()
    val closingKey = activeItemKey.ifEmpty { itemKey }
    activeItemKey = ""
    if (reason != null) {
      onClose(mapOf("itemKey" to closingKey, "reason" to reason))
    }
  }

  private fun releaseCoordinator() {
    val token = coordinatorToken ?: return
    HoldMenuCoordinator.release(token)
    coordinatorToken = null
  }

  private fun begin(finger: Pair<Float, Float>?): Boolean {
    if (disabled || stage is Stage.Waiting || stage is Stage.Open || stage is Stage.HeadlessActive || !isAttachedToWindow) {
      return false
    }
    val token = HoldMenuCoordinator.tryAcquire(this) ?: return false
    coordinatorToken = token
    activeItemKey = itemKey

    if (finger != null && hapticsEnabled) {
      performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
    }

    val frame = computeWindowFrame()
    val density = resources.displayMetrics.density.toDouble()
    val framePayload = mapOf(
      "x" to frame.left / density,
      "y" to frame.top / density,
      "width" to frame.width() / density,
      "height" to frame.height() / density,
    )

    if (headless) {
      stage = Stage.HeadlessActive(holdToken = token, fingerDown = finger != null)
      if (hideSourceWhileHeld) hideSource()
      onHoldStart(mapOf("itemKey" to itemKey, "token" to token.toDouble(), "frame" to framePayload))
      return true
    }

    val initialPayload = if (lazyMenu) null else declarativePayload
    val hardTimeout = Runnable {
      val current = stage as? Stage.Waiting ?: return@Runnable
      if (current.holdToken != token) return@Runnable
      Log.w(TAG, "getMenu() did not resolve within 1.0s for itemKey='$itemKey'; aborting hold.")
      resetToResting("cancelled")
    }
    val atRestCap = if (initialPayload != null) {
      Runnable { presentIfReady(token) }.also { postDelayed(it, AT_REST_CAP_MS) }
    } else {
      null
    }

    stage = Stage.Waiting(
      holdToken = token,
      finger = finger,
      payload = initialPayload,
      atRestReady = false,
      atRestCap = atRestCap,
      hardTimeout = hardTimeout,
    )
    postDelayed(hardTimeout, LAZY_MENU_TIMEOUT_MS)
    onHoldStart(mapOf("itemKey" to itemKey, "token" to token.toDouble(), "frame" to framePayload))
    return true
  }

  private fun presentIfReady(expectedToken: Long) {
    val waiting = stage as? Stage.Waiting ?: return
    if (waiting.holdToken != expectedToken) return
    val payload = waiting.payload ?: return
    waiting.atRestCap?.let { removeCallbacks(it) }
    removeCallbacks(waiting.hardTimeout)

    val host = resolveHost()
    if (host == null || !isAttachedToWindow) {
      resetToResting("cancelled")
      return
    }

    val offer = HoldMenuOffer.from(payload, alignRight, rtl)
    if (offer.isEmpty) {
      resetToResting("cancelled")
      return
    }

    val shownScale = scaleX
    val shownPivotYFraction = if (height > 0) (pivotY / height.toFloat()).coerceIn(0f, 1f) else 0.5f
    animate().cancel()

    val frame = computeUnscaledWindowFrame()
    val sourceClip = computeSourceClipRect(host.container)
    val windowHeightPx = host.container.height.coerceAtLeast(1)
    // Cap capture only at truly extreme heights (> 4 strips, 16,384 px) while always covering at
    // least everything currently visible on screen plus the top slice needed by `cut`.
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

    capturePicture(frame, maxCaptureHeightPx, host.window) { bitmaps ->
      if (stage !== waiting) return@capturePicture
      if (bitmaps.isEmpty()) {
        resetToResting("cancelled")
        return@capturePicture
      }
      val wantsBlur = offer.theme.backdropKind == "platform" || offer.theme.backdropKind == "blur"
      val blurredBackdrop = if (Build.VERSION.SDK_INT >= 31 && wantsBlur) {
        val radiusPx = offer.theme.blurRadiusDp * resources.displayMetrics.density
        runCatching { renderBlurredBackdropApi31(host.blurTarget, radiusPx) }.getOrNull()
      } else {
        null
      }
      val overlay = HoldMenuOverlay(
        context = context,
        hostContainer = host.container,
        blurTarget = host.blurTarget,
        fallbackLifecycleOwner = host.activity as? LifecycleOwner,
        fallbackSavedStateOwner = host.activity as? SavedStateRegistryOwner,
        from = frame,
        sourceClip = sourceClip,
        picture = bitmaps,
        blurredBackdrop = blurredBackdrop,
        shownScale = shownScale,
        shownPivotYFraction = shownPivotYFraction,
        offer = offer,
        finger = waiting.finger,
        restingFrame = { if (isAttachedToWindow) computeWindowFrame() else null },
        restingClip = { if (isAttachedToWindow) computeSourceClipRect(host.container) else null },
        ready = {
          if ((stage as? Stage.Open)?.holdToken == expectedToken) {
            hideSource()
            scaleX = 1f
            scaleY = 1f
            onOpen(mapOf("itemKey" to activeItemKey.ifEmpty { itemKey }))
          }
        },
        fading = { restoreSource() },
        closed = { picked -> overlayClosed(picked) },
      )
      stage = Stage.Open(expectedToken, overlay, fingerDown = waiting.finger != null)
      overlay.attach()

      HoldMenuDebugHooks.closeNextAfterMs?.let { after ->
        HoldMenuDebugHooks.closeNextAfterMs = null
        postDelayed({ overlay.close(null) }, after)
      }
    }
  }

  private fun overlayClosed(picked: HoldMenuPick?) {
    scaleX = 1f
    scaleY = 1f
    restoreSource()
    stage = Stage.Resting
    releaseCoordinator()
    val closingKey = activeItemKey.ifEmpty { itemKey }
    activeItemKey = ""
    when (picked) {
      is HoldMenuPick.Emoji -> {
        onPick(mapOf("itemKey" to closingKey, "kind" to "emoji", "emoji" to picked.emoji))
        onClose(mapOf("itemKey" to closingKey, "reason" to "picked"))
      }
      is HoldMenuPick.Action -> {
        onPick(mapOf("itemKey" to closingKey, "kind" to "action", "id" to picked.id))
        onClose(mapOf("itemKey" to closingKey, "reason" to "picked"))
      }
      is HoldMenuPick.More -> {
        onPick(mapOf("itemKey" to closingKey, "kind" to "more"))
        onClose(mapOf("itemKey" to closingKey, "reason" to "picked"))
      }
      null -> onClose(mapOf("itemKey" to closingKey, "reason" to "dismissed"))
    }
  }

  // MARK: - Window / Modal Resolution & Matrix Coordinate Mapping

  private class HostWindow(
    val container: ViewGroup,
    val blurTarget: View,
    val window: Window?,
    val activity: Activity?,
  )

  private fun resolveHost(): HostWindow? {
    val decor = rootView as? ViewGroup ?: return null
    val content = decor.findViewById<ViewGroup>(android.R.id.content) ?: decor
    val blurTarget = content.getChildAt(0) ?: content
    val activity = appContext.currentActivity ?: findActivity(context)
    val window = if (decor === activity?.window?.decorView) activity.window else null
    return HostWindow(container = content, blurTarget = blurTarget, window = window, activity = activity)
  }

  private fun findActivity(ctx: Context): Activity? {
    var current: Context? = ctx
    while (current is ContextWrapper) {
      if (current is Activity) return current
      current = current.baseContext
    }
    return null
  }

  /**
   * Maps all four corners through ancestor matrices so inverted lists (scaleY = -1) and
   * transformed containers report accurate positive-width/height window bounds.
   */
  private fun computeWindowFrame(): Rect = mapViewBoundsToWindow(this, includeSelfMatrix = true)

  /**
   * Maps the unscaled local bounds directly through ancestor matrices without mutating `scaleX`/`scaleY`,
   * avoiding a 0.96 -> 1.0 -> 0.96 visual pop on async capture paths.
   */
  private fun computeUnscaledWindowFrame(): Rect = mapViewBoundsToWindow(this, includeSelfMatrix = false)

  private fun mapViewBoundsToWindow(target: View, includeSelfMatrix: Boolean = true): Rect {
    val rect = RectF(0f, 0f, target.width.toFloat(), target.height.toFloat())
    val matrix = Matrix()
    if (includeSelfMatrix) {
      matrix.set(target.matrix)
    }
    matrix.postTranslate(target.left.toFloat(), target.top.toFloat())
    matrix.mapRect(rect)
    var current: View? = target.parent as? View
    while (current != null && current !== rootView) {
      matrix.setTranslate(-current.scrollX.toFloat(), -current.scrollY.toFloat())
      matrix.postConcat(current.matrix)
      matrix.postTranslate(current.left.toFloat(), current.top.toFloat())
      matrix.mapRect(rect)
      current = current.parent as? View
    }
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
    done: (List<Bitmap>) -> Unit,
  ) {
    if (width <= 0 || height <= 0) return done(emptyList())
    val captureHeight = maxHeightPx?.let { min(height, it) } ?: height
    if (Build.VERSION.SDK_INT >= 29) {
      val strips = runCatching { renderStripsApi29(captureHeight) }.getOrDefault(emptyList())
      if (strips.isNotEmpty()) {
        val surfaceViews = collectVisibleSurfaceViews(this)
        if (surfaceViews.isEmpty()) {
          return done(strips)
        }
        compositeSurfaceViews(strips, surfaceViews, done)
        return
      }
    }
    if (Build.VERSION.SDK_INT >= 26 && hostWindow != null) {
      val clippedFrame = Rect(frame.left, frame.top, frame.right, frame.top + captureHeight)
      val bitmap = Bitmap.createBitmap(width, captureHeight, Bitmap.Config.ARGB_8888)
      postOnAnimation {
        PixelCopy.request(
          hostWindow,
          clippedFrame,
          bitmap,
          { result ->
            if (result == PixelCopy.SUCCESS) {
              done(listOf(bitmap))
            } else {
              bitmap.recycle()
              done(drawSoftwareFallback(captureHeight))
            }
          },
          Handler(Looper.getMainLooper()),
        )
      }
      return
    }
    done(drawSoftwareFallback(captureHeight))
  }

  private fun drawSoftwareFallback(captureHeight: Int): List<Bitmap> {
    return runCatching {
      val bitmap = Bitmap.createBitmap(width, captureHeight, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(bitmap)
      draw(canvas)
      listOf(bitmap)
    }.getOrDefault(emptyList())
  }

  @androidx.annotation.RequiresApi(29)
  private fun renderStripsApi29(captureHeight: Int): List<Bitmap> {
    return (0 until captureHeight step STRIP_PX).map { top ->
      renderOneStrip(top, min(STRIP_PX, captureHeight - top)) ?: return emptyList()
    }
  }

  @androidx.annotation.RequiresApi(29)
  private fun renderOneStrip(
    top: Int,
    stripHeight: Int,
  ): Bitmap? {
    // Record each strip into its own fresh RenderNode rather than reusing a RenderNode across
    // destroyed HardwareRenderer instances (which can drop subsequent strips past the first slice).
    val stripNode = RenderNode("hold-menu-strip-$top")
    stripNode.setPosition(0, 0, width, stripHeight)
    val canvas = stripNode.beginRecording(width, stripHeight)
    canvas.translate(0f, -top.toFloat())
    draw(canvas)
    stripNode.endRecording()

    val reader = ImageReader.newInstance(
      width,
      stripHeight,
      PixelFormat.RGBA_8888,
      1,
      HardwareBuffer.USAGE_GPU_SAMPLED_IMAGE or HardwareBuffer.USAGE_GPU_COLOR_OUTPUT,
    )
    // Use a per-strip HardwareRenderer and tear it down via destroy() without calling
    // setSurface(null): Android 10-11 (API 29-30) libhwui dereferences nullptr inside
    // ANativeWindow_acquire when setSurface(null) is called.
    val renderer = HardwareRenderer()
    return try {
      val surface = reader.surface
      if (!surface.isValid) return null
      renderer.setContentRoot(stripNode)
      renderer.setSurface(surface)
      renderer.createRenderRequest().setWaitForPresent(true).syncAndDraw()
      reader.acquireNextImage()?.use { image ->
        image.hardwareBuffer?.use { buffer ->
          Bitmap.wrapHardwareBuffer(buffer, ColorSpace.get(ColorSpace.Named.SRGB))
            ?.copy(Bitmap.Config.ARGB_8888, true)
        }
      }
    } finally {
      renderer.destroy()
      reader.close()
      stripNode.discardDisplayList()
    }
  }

  @androidx.annotation.RequiresApi(31)
  private fun renderBlurredBackdropApi31(target: View, radiusPx: Float): Bitmap? {
    val srcW = target.width
    val srcH = target.height
    if (srcW <= 0 || srcH <= 0 || radiusPx < 0.5f) return null
    val scale = 0.5f
    val dstW = (srcW * scale).roundToInt().coerceAtLeast(1)
    val dstH = (srcH * scale).roundToInt().coerceAtLeast(1)
    val scaledRadius = (radiusPx * scale).coerceAtLeast(0.5f)

    val node = RenderNode("hold-menu-backdrop").apply {
      setPosition(0, 0, dstW, dstH)
      setRenderEffect(
        RenderEffect.createBlurEffect(scaledRadius, scaledRadius, Shader.TileMode.CLAMP),
      )
    }
    val canvas = node.beginRecording(dstW, dstH)
    canvas.scale(scale, scale)
    rootView?.background?.draw(canvas)
    // Exclude the lifted source item from the blurred backdrop via alpha (no visibility/focus side effects).
    val prevAlpha = alpha
    alpha = 0f
    try {
      target.draw(canvas)
    } finally {
      alpha = prevAlpha
    }
    node.endRecording()

    val reader = ImageReader.newInstance(
      dstW,
      dstH,
      PixelFormat.RGBA_8888,
      1,
      HardwareBuffer.USAGE_GPU_SAMPLED_IMAGE or HardwareBuffer.USAGE_GPU_COLOR_OUTPUT,
    )
    val renderer = HardwareRenderer()
    return try {
      val surface = reader.surface
      if (!surface.isValid) return null
      renderer.setContentRoot(node)
      renderer.setSurface(surface)
      renderer.createRenderRequest().setWaitForPresent(true).syncAndDraw()
      reader.acquireNextImage()?.use { image ->
        image.hardwareBuffer?.use { buffer ->
          Bitmap.wrapHardwareBuffer(buffer, ColorSpace.get(ColorSpace.Named.SRGB))
            ?.copy(Bitmap.Config.ARGB_8888, false)
        }
      }
    } finally {
      renderer.destroy()
      reader.close()
      node.discardDisplayList()
    }
  }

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
   * Composites any visible SurfaceView children (e.g. expo-video, Skia) into the captured strips
   * using public PixelCopy.request(SurfaceView, ...), so video bubbles never lift blank.
   */
  private fun compositeSurfaceViews(
    strips: List<Bitmap>,
    surfaceViews: List<SurfaceView>,
    done: (List<Bitmap>) -> Unit,
  ) {
    val selfOrigin = IntArray(2).also { getLocationInWindow(it) }
    val handler = Handler(Looper.getMainLooper())
    var remaining = surfaceViews.size
    for (sv in surfaceViews) {
      val svOrigin = IntArray(2).also { sv.getLocationInWindow(it) }
      val relX = (svOrigin[0] - selfOrigin[0]).toFloat()
      val relY = (svOrigin[1] - selfOrigin[1]).toFloat()
      val copy = Bitmap.createBitmap(sv.width, sv.height, Bitmap.Config.ARGB_8888)
      try {
        PixelCopy.request(
          sv,
          copy,
          { result ->
            if (result == PixelCopy.SUCCESS) {
              var stripTop = 0
              for (strip in strips) {
                val stripBottom = stripTop + strip.height
                if (relY + sv.height > stripTop && relY < stripBottom) {
                  val c = Canvas(strip)
                  c.drawBitmap(copy, relX, relY - stripTop, null)
                }
                stripTop = stripBottom
              }
            }
            copy.recycle()
            remaining -= 1
            if (remaining == 0) done(strips)
          },
          handler,
        )
      } catch (_: IllegalArgumentException) {
        copy.recycle()
        remaining -= 1
        if (remaining == 0) done(strips)
      }
    }
  }

  companion object {
    private const val TAG = "ExpoHoldMenu"
    private const val PRESSED_SCALE = 0.96f
    private const val REST_BEFORE_SHRINK_MS = 150L
    private const val AT_REST_CAP_MS = 150L
    private const val LAZY_MENU_TIMEOUT_MS = 1000L
    private const val STRIP_PX = 2048
    private const val MAX_CAPTURE_PX = 16384
  }
}
