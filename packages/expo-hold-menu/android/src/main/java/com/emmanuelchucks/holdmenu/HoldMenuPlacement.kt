package com.emmanuelchucks.holdmenu

import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

// Pure placement geometry, deterministic pixel snapping, and slide-to-pick state machine.
// Zero Android imports so Linux CI compiles and tests this against its Swift twin.

data class HoldMenuPoint(val x: Double, val y: Double)

data class HoldMenuSize(val width: Double, val height: Double)

data class HoldMenuRect(val x: Double, val y: Double, val width: Double, val height: Double) {
  val maxX: Double get() = x + width
  val maxY: Double get() = y + height

  fun contains(point: HoldMenuPoint): Boolean =
    point.x >= x && point.x < maxX && point.y >= y && point.y < maxY
}

data class HoldMenuInsets(val top: Double, val left: Double, val bottom: Double, val right: Double)

data class HoldMenuLayoutOptions(
  val gap: Double = 8.0,
  /** Space between the reaction bar and the copy below it. */
  val barGap: Double = 8.0,
  val margin: Double = 8.0,
  val minScale: Double = 0.55,
  val leastShown: Double = 44.0,
  val pixelScale: Double = 0.0,
  /**
   * Points the lifted copy grows by on its longest side, about its middle, before it's placed; at most [maxLift]
   * times its size and never wider than the area.
   */
  val lift: Double = 0.0,
  val maxLift: Double = 1.0,
  /**
   * UIKit's rule for a menu short of room (iOS): the copy is never shrunk for the menu, nor cut; it's shrunk only as
   * far as it must be to show whole below the bar, moved up to leave the actions the rest, and the actions scroll in
   * that room. Only where that leaves them less than [leastActions] do they cover the copy's end, by what they lack.
   * Off, short of room the copy shrinks to fit whole with the menu, down to [minScale], or else is cut at its lifted
   * size.
   */
  val overlap: Boolean = false,
  /**
   * The least height the actions are given beside a copy that leaves them less, as a share of the area's height:
   * UIKit's context menu on iOS 18.5 gives its menu 0.45 of the screen's safe height (less its margins), 324 pt on a
   * 852 pt iPhone and 348 pt on an 896 pt one.
   */
  val leastActions: Double = 0.45,
) {
  companion object {
    val DEFAULT = HoldMenuLayoutOptions()
  }
}

/** Deterministic half-away-from-zero pixel snapping, identical in Swift and Kotlin. */
fun holdMenuSnap(value: Double, scale: Double): Double {
  if (scale <= 0.0 || !value.isFinite()) return value
  val scaled = value * scale
  val rounded = if (scaled >= 0.0) floor(scaled + 0.5) else ceil(scaled - 0.5)
  return if (rounded == 0.0) 0.0 else rounded / scale
}

fun holdMenuSnapRect(rect: HoldMenuRect, scale: Double): HoldMenuRect {
  if (scale <= 0.0) return rect
  val x = holdMenuSnap(rect.x, scale)
  val y = holdMenuSnap(rect.y, scale)
  val maxX = holdMenuSnap(rect.maxX, scale)
  val maxY = holdMenuSnap(rect.maxY, scale)
  return HoldMenuRect(
    x = x,
    y = y,
    width = max(0.0, maxX - x),
    height = max(0.0, maxY - y),
  )
}

enum class HoldMenuArrangement { KEEP, SHIFT, BESIDE, SHRINK, CUT, OVERLAP }

data class HoldMenuPlacement(
  val arrangement: HoldMenuArrangement,
  val copy: HoldMenuRect,
  val scale: Double,
  val bar: HoldMenuRect?,
  val actions: HoldMenuRect?,
  val viewport: HoldMenuRect,
  val clip: HoldMenuRect,
)

/** The reaction bar's cells across the room the screen gives it: how many fit, their pitch, and the end insets. */
data class HoldMenuRow(val count: Int, val pitch: Double, val inset: Double)

object HoldMenuLayout {
  /**
   * Fits [count] cells of [cell] across [room], [inset] in from each end. Short of room, the ends close in to
   * [minInset], then the cells narrow to [minCell] (the platform's least touch target), and only then are cells
   * left out.
   */
  fun row(count: Int, room: Double, cell: Double, minCell: Double, inset: Double, minInset: Double): HoldMenuRow {
    val span = max(0.0, room - 2.0 * minInset)
    val fits = min(count, max(1, ((span + 1e-6) / minCell).toInt()))
    val pitch = if (fits > 0) min(cell, max(minCell, span / fits.toDouble())) else cell
    return HoldMenuRow(fits, pitch, min(inset, (room - fits.toDouble() * pitch) / 2.0))
  }

  fun area(
    window: HoldMenuSize,
    safe: HoldMenuInsets,
    margin: Double = HoldMenuLayoutOptions.DEFAULT.margin,
  ): HoldMenuRect = HoldMenuRect(
    x = safe.left + margin,
    y = safe.top + margin,
    width = max(0.0, window.width - safe.left - safe.right - 2.0 * margin),
    height = max(0.0, window.height - safe.top - safe.bottom - 2.0 * margin),
  )

  /**
   * Places the lifted copy and the menu around it. `scale` is the copy's size against the [trigger]'s: the lift's
   * grow times any shrink the screen needs.
   */
  fun place(
    window: HoldMenuSize,
    safe: HoldMenuInsets,
    trigger: HoldMenuRect,
    bar: HoldMenuSize?,
    actions: HoldMenuSize?,
    alignRight: Boolean,
    options: HoldMenuLayoutOptions = HoldMenuLayoutOptions.DEFAULT,
  ): HoldMenuPlacement {
    val gap = options.gap
    val leastShown = options.leastShown
    val area = area(window, safe, options.margin)
    val clip = HoldMenuRect(
      x = 0.0,
      y = area.y,
      width = max(0.0, window.width),
      height = max(0.0, window.height - area.y),
    )

    val lift = liftScale(trigger, area, options)
    val copy = if (lift > 1.0) lifted(trigger, lift, area) else trigger
    // Against the lifted copy, so a trigger is never shown smaller than `options.minScale` of itself.
    val minScale = options.minScale / lift

    val activeBar = bar?.takeIf { it.width > 0.0 && it.height > 0.0 }
    val activeActions = actions?.takeIf { it.width > 0.0 && it.height > 0.0 }

    val barWidth = activeBar?.let { min(it.width, area.width) } ?: 0.0
    val barHeight = activeBar?.height ?: 0.0
    val actionsWidth = activeActions?.let { min(it.width, area.width) } ?: 0.0
    val actionsHeight = activeActions?.height ?: 0.0

    val above = if (activeBar != null) barHeight + options.barGap else 0.0
    val below = if (activeActions != null) gap + actionsHeight else 0.0

    val widthCapScale =
      if (copy.width > 0.0 && area.width > 0.0 && copy.width > area.width) {
        area.width / copy.width
      } else {
        1.0
      }

    // The scale that shows the copy whole below the bar, shrinking it only as far as the area makes it.
    val wholeFit =
      if (copy.height > 0.0) {
        max(0.0, min(1.0, min(widthCapScale, (area.height - above) / copy.height)))
      } else {
        min(1.0, widthCapScale)
      }

    fun clampX(x: Double, width: Double): Double = clamp(x, width, area)

    fun edgeX(width: Double, copyX: Double, copyWidth: Double): Double {
      val wanted = if (alignRight) copyX + copyWidth - width else copyX
      return clampX(wanted, width)
    }

    fun shrunk(scale: Double, y: Double): HoldMenuRect {
      val width = copy.width * scale
      val height = copy.height * scale
      val rawX = if (alignRight) copy.maxX - width else copy.x
      return HoldMenuRect(clampX(rawX, width), y, width, height)
    }

    fun finalize(unlifted: HoldMenuPlacement): HoldMenuPlacement {
      val placement = unlifted.copy(scale = unlifted.scale * lift)
      val ps = options.pixelScale
      if (ps <= 0.0) return placement
      return HoldMenuPlacement(
        arrangement = placement.arrangement,
        copy = holdMenuSnapRect(placement.copy, ps),
        scale = placement.scale,
        bar = placement.bar?.let { holdMenuSnapRect(it, ps) },
        actions = placement.actions?.let { holdMenuSnapRect(it, ps) },
        viewport = holdMenuSnapRect(placement.viewport, ps),
        clip = holdMenuSnapRect(placement.clip, ps),
      )
    }

    fun stacked(
      arrangement: HoldMenuArrangement,
      scale: Double,
      shown: Double? = null,
      placedActionsHeight: Double = actionsHeight,
    ): HoldMenuPlacement {
      val drawn = shrunk(scale, 0.0)
      val height = shown ?: drawn.height
      val actH = if (activeActions != null) placedActionsHeight else 0.0
      val belowSpace = if (activeActions != null) gap + actH else 0.0
      val lowest = area.maxY - belowSpace - height
      val placedY = max(min(copy.y, lowest), area.y + above)
      val placedCopy = HoldMenuRect(drawn.x, placedY, drawn.width, height)

      val placedBar = activeBar?.let {
        HoldMenuRect(
          edgeX(barWidth, placedCopy.x, placedCopy.width),
          placedCopy.y - above,
          barWidth,
          barHeight,
        )
      }
      val placedActions = activeActions?.let {
        HoldMenuRect(
          edgeX(actionsWidth, placedCopy.x, placedCopy.width),
          placedCopy.maxY + gap,
          actionsWidth,
          actH,
        )
      }

      return finalize(
        HoldMenuPlacement(
          arrangement = arrangement,
          copy = placedCopy,
          scale = scale,
          bar = placedBar,
          actions = placedActions,
          viewport = area,
          clip = clip,
        ),
      )
    }

    if (
      widthCapScale >= 1.0 &&
      copy.x >= area.x &&
      copy.maxX <= area.maxX &&
      copy.y - above >= area.y &&
      copy.maxY + below <= area.maxY
    ) {
      return stacked(HoldMenuArrangement.KEEP, 1.0)
    }

    if (widthCapScale >= 1.0 && above + copy.height + below <= area.height) {
      return stacked(HoldMenuArrangement.SHIFT, 1.0)
    }

    // Landscape: the actions go beside the copy, and scroll when they're taller than the room there, so a
    // message that fits isn't shrunk and cut to make room for a long action list. With `overlap` there's no
    // `minScale`: beside wins wherever it shows the copy as large as `overlap` would, since it covers none of it.
    if (
      activeActions != null &&
      window.width > window.height &&
      copy.width > 0.0 &&
      copy.height > 0.0
    ) {
      val availableW = area.width - gap - actionsWidth
      val availableH = area.height - above
      if (availableW > 0.0 && availableH > 0.0) {
        val scale = min(1.0, min(availableH / copy.height, availableW / copy.width))
        if (scale >= minScale || (options.overlap && scale >= wholeFit - 1e-9)) {
          val width = copy.width * scale
          val height = copy.height * scale
          val besideActionsHeight = min(actionsHeight, availableH)
          val besideWidth = width + gap + actionsWidth
          val besideHeight = max(height, besideActionsHeight)
          val pairX = if (alignRight) copy.maxX - besideWidth else copy.x
          val left = clampX(pairX, besideWidth)
          val copyX = if (alignRight) left + actionsWidth + gap else left
          val copyY = max(min(copy.y, area.maxY - besideHeight), area.y + above)
          val placedCopy = HoldMenuRect(copyX, copyY, width, height)
          val placedBar = activeBar?.let {
            HoldMenuRect(edgeX(barWidth, copyX, width), copyY - above, barWidth, barHeight)
          }
          val placedActions = HoldMenuRect(
            if (alignRight) left else copyX + width + gap,
            copyY,
            actionsWidth,
            besideActionsHeight,
          )
          return finalize(
            HoldMenuPlacement(
              arrangement = HoldMenuArrangement.BESIDE,
              copy = placedCopy,
              scale = scale,
              bar = placedBar,
              actions = placedActions,
              viewport = area,
              clip = clip,
            ),
          )
        }
      }
    }

    if (options.overlap) {
      val drawnHeight = copy.height * wholeFit
      val room = max(0.0, area.height - above - drawnHeight - gap)
      // However tall the actions, at least `leastShown` of the copy stays in sight, as in a cut.
      val most = area.height - above - min(drawnHeight, leastShown)
      val shownActions = max(0.0, min(actionsHeight, min(most, max(room, options.leastActions * area.height))))
      if (shownActions <= room) {
        val arrangement = if (wholeFit < 1.0) HoldMenuArrangement.SHRINK else HoldMenuArrangement.SHIFT
        return stacked(arrangement, wholeFit, placedActionsHeight = shownActions)
      }
      val drawn = shrunk(wholeFit, 0.0)
      val placedCopy = HoldMenuRect(drawn.x, area.y + above, drawn.width, drawn.height)
      return finalize(
        HoldMenuPlacement(
          arrangement = HoldMenuArrangement.OVERLAP,
          copy = placedCopy,
          scale = wholeFit,
          bar = activeBar?.let {
            HoldMenuRect(
              edgeX(barWidth, placedCopy.x, placedCopy.width),
              placedCopy.y - above,
              barWidth,
              barHeight,
            )
          },
          actions = HoldMenuRect(
            edgeX(actionsWidth, placedCopy.x, placedCopy.width),
            area.maxY - shownActions,
            actionsWidth,
            shownActions,
          ),
          viewport = area,
          clip = clip,
        ),
      )
    }

    val room = area.height - above - below
    if (copy.height > 0.0) {
      val candidateScale = min(widthCapScale, room / copy.height)
      if (candidateScale >= minScale && candidateScale <= 1.0) {
        return stacked(HoldMenuArrangement.SHRINK, candidateScale)
      }
    } else {
      return stacked(HoldMenuArrangement.SHIFT, min(1.0, widthCapScale))
    }

    val effectiveScale = min(widthCapScale, 1.0)
    val drawnHeight = copy.height * effectiveScale
    val actionsGap = if (activeActions != null) gap else 0.0
    val maxForCopyAndActions = max(0.0, area.height - above - actionsGap)
    val minCopyShown = min(drawnHeight, min(leastShown, maxForCopyAndActions))
    val shown = max(0.0, min(drawnHeight, max(room, minCopyShown)))
    val remainingForActions = max(0.0, area.height - above - shown - actionsGap)
    val cutActionsHeight = if (activeActions != null) min(actionsHeight, remainingForActions) else 0.0

    return stacked(HoldMenuArrangement.CUT, effectiveScale, shown, cutActionsHeight)
  }

  private fun liftScale(copy: HoldMenuRect, area: HoldMenuRect, options: HoldMenuLayoutOptions): Double {
    val longest = max(copy.width, copy.height)
    if (options.lift <= 0.0 || longest <= 0.0 || copy.width <= 0.0) return 1.0
    return max(1.0, min(options.maxLift, min(1.0 + options.lift / longest, area.width / copy.width)))
  }

  /** [x] for something [width] wide, moved into the area; as wide as the area or wider, it starts at its left edge. */
  private fun clamp(x: Double, width: Double, area: HoldMenuRect): Double =
    if (width >= area.width) area.x else min(max(x, area.x), area.maxX - width)

  /** [copy] grown about its middle, moved sideways into the area where the grow takes it past an edge. */
  private fun lifted(copy: HoldMenuRect, scale: Double, area: HoldMenuRect): HoldMenuRect {
    val width = min(copy.width * scale, area.width)
    val height = copy.height * scale
    return HoldMenuRect(
      x = clamp(copy.x + (copy.width - width) / 2.0, width, area),
      y = copy.y + (copy.height - height) / 2.0,
      width = width,
      height = height,
    )
  }
}

/** Continuous hold-to-slide state machine. */
class HoldMenuSlide(
  val start: HoldMenuPoint,
  val startDistance: Double = DEFAULT_START_DISTANCE,
) {
  sealed interface Ending {
    data class Pick(val id: String) : Ending
    data object StayOpen : Ending
  }

  var sliding: Boolean = false
    private set
  var over: String? = null
    private set

  fun move(point: HoldMenuPoint, itemAt: (HoldMenuPoint) -> String?): Boolean {
    if (!sliding) {
      if (hypot(point.x - start.x, point.y - start.y) < startDistance) return false
      sliding = true
    }
    val now = itemAt(point)
    if (now == over) return false
    over = now
    return true
  }

  fun end(point: HoldMenuPoint, itemAt: (HoldMenuPoint) -> String?): Ending {
    val picked = if (sliding) itemAt(point) else null
    reset()
    return if (picked == null) Ending.StayOpen else Ending.Pick(picked)
  }

  fun cancel(): Ending {
    reset()
    return Ending.StayOpen
  }

  private fun reset() {
    sliding = false
    over = null
  }

  companion object {
    const val DEFAULT_START_DISTANCE = 10.0
  }
}
