import Foundation

// Pure placement geometry, deterministic pixel snapping, and slide-to-pick state machine.
// Foundation-only so CI compiles and tests this with plain swiftc against its Kotlin twin.

public struct HoldMenuPoint: Equatable, Sendable {
  public var x: Double
  public var y: Double

  public init(x: Double, y: Double) {
    self.x = x
    self.y = y
  }
}

public struct HoldMenuSize: Equatable, Sendable {
  public var width: Double
  public var height: Double

  public init(width: Double, height: Double) {
    self.width = width
    self.height = height
  }
}

public struct HoldMenuRect: Equatable, Sendable {
  public var x: Double
  public var y: Double
  public var width: Double
  public var height: Double

  public init(x: Double, y: Double, width: Double, height: Double) {
    self.x = x
    self.y = y
    self.width = width
    self.height = height
  }

  public var maxX: Double { x + width }
  public var maxY: Double { y + height }

  public func contains(_ point: HoldMenuPoint) -> Bool {
    point.x >= x && point.x < maxX && point.y >= y && point.y < maxY
  }
}

public struct HoldMenuInsets: Equatable, Sendable {
  public var top: Double
  public var left: Double
  public var bottom: Double
  public var right: Double

  public init(top: Double, left: Double, bottom: Double, right: Double) {
    self.top = top
    self.left = left
    self.bottom = bottom
    self.right = right
  }
}

public struct HoldMenuLayoutOptions: Equatable, Sendable {
  public var gap: Double
  /// Space between the reaction bar and the copy below it.
  public var barGap: Double
  public var margin: Double
  public var minScale: Double
  public var leastShown: Double
  /// Pixel density scale for output snapping (0 disables snapping).
  public var pixelScale: Double
  /// Points the lifted copy grows by on its longest side, about its middle, before it's placed; at most `maxLift`
  /// times its size and never wider than the area.
  public var lift: Double
  public var maxLift: Double
  /// UIKit's rule for a menu short of room (iOS): the copy is never shrunk for the menu, nor cut; it's shrunk only as
  /// far as it must be to show whole below the bar, moved up to leave the actions the rest, and the actions scroll in
  /// that room. Only where that leaves them less than `leastActions` do they cover the copy's end, by what they lack.
  /// Off, short of room the copy shrinks to fit whole with the menu, down to `minScale`, or else is cut at its lifted
  /// size.
  public var overlap: Bool
  /// The least height the actions are given beside a copy that leaves them less, as a share of the area's height:
  /// UIKit's context menu on iOS 18.5 gives its menu 0.45 of the screen's safe height (less its margins), 324 pt on a
  /// 852 pt iPhone and 348 pt on an 896 pt one.
  public var leastActions: Double

  public init(
    gap: Double = 8.0,
    barGap: Double = 8.0,
    margin: Double = 8.0,
    minScale: Double = 0.55,
    leastShown: Double = 44.0,
    pixelScale: Double = 0.0,
    lift: Double = 0.0,
    maxLift: Double = 1.0,
    overlap: Bool = false,
    leastActions: Double = 0.45
  ) {
    self.gap = gap
    self.barGap = barGap
    self.margin = margin
    self.minScale = minScale
    self.leastShown = leastShown
    self.pixelScale = pixelScale
    self.lift = lift
    self.maxLift = maxLift
    self.overlap = overlap
    self.leastActions = leastActions
  }

  public static let `default` = HoldMenuLayoutOptions()
}

/// Deterministic half-away-from-zero pixel snapping, identical in Swift and Kotlin.
public func holdMenuSnap(_ value: Double, scale: Double) -> Double {
  guard scale > 0, value.isFinite else { return value }
  let scaled = value * scale
  let rounded = scaled >= 0 ? floor(scaled + 0.5) : ceil(scaled - 0.5)
  return rounded == 0 ? 0 : rounded / scale
}

public func holdMenuSnapRect(_ rect: HoldMenuRect, scale: Double) -> HoldMenuRect {
  guard scale > 0 else { return rect }
  let x = holdMenuSnap(rect.x, scale: scale)
  let y = holdMenuSnap(rect.y, scale: scale)
  let maxX = holdMenuSnap(rect.maxX, scale: scale)
  let maxY = holdMenuSnap(rect.maxY, scale: scale)
  return HoldMenuRect(
    x: x,
    y: y,
    width: max(0.0, maxX - x),
    height: max(0.0, maxY - y)
  )
}

public enum HoldMenuArrangement: String, Equatable, Sendable {
  case keep
  case shift
  case beside
  case shrink
  case cut
  case overlap
}

public struct HoldMenuPlacement: Equatable, Sendable {
  public var arrangement: HoldMenuArrangement
  public var copy: HoldMenuRect
  public var scale: Double
  public var bar: HoldMenuRect?
  public var actions: HoldMenuRect?
  public var viewport: HoldMenuRect
  public var clip: HoldMenuRect

  public init(
    arrangement: HoldMenuArrangement,
    copy: HoldMenuRect,
    scale: Double,
    bar: HoldMenuRect?,
    actions: HoldMenuRect?,
    viewport: HoldMenuRect,
    clip: HoldMenuRect
  ) {
    self.arrangement = arrangement
    self.copy = copy
    self.scale = scale
    self.bar = bar
    self.actions = actions
    self.viewport = viewport
    self.clip = clip
  }
}

/// The reaction bar's cells across the room the screen gives it: how many fit, their pitch, and the end insets.
public struct HoldMenuRow: Equatable, Sendable {
  public var count: Int
  public var pitch: Double
  public var inset: Double
}

public enum HoldMenuLayout {
  /// Fits `count` cells of `cell` across `room`, `inset` in from each end. Short of room, the ends close in to
  /// `minInset`, then the cells narrow to `minCell` (the platform's least touch target), and only then are cells
  /// left out.
  public static func row(
    count: Int,
    room: Double,
    cell: Double,
    minCell: Double,
    inset: Double,
    minInset: Double
  ) -> HoldMenuRow {
    let span = max(0.0, room - 2.0 * minInset)
    let fits = min(count, max(1, Int((span + 1e-6) / minCell)))
    let pitch = fits > 0 ? min(cell, max(minCell, span / Double(fits))) : cell
    return HoldMenuRow(count: fits, pitch: pitch, inset: min(inset, (room - Double(fits) * pitch) / 2.0))
  }

  public static func area(
    window: HoldMenuSize,
    safe: HoldMenuInsets,
    margin: Double = HoldMenuLayoutOptions.default.margin
  ) -> HoldMenuRect {
    HoldMenuRect(
      x: safe.left + margin,
      y: safe.top + margin,
      width: max(0.0, window.width - safe.left - safe.right - 2.0 * margin),
      height: max(0.0, window.height - safe.top - safe.bottom - 2.0 * margin)
    )
  }

  /// Places the lifted copy and the menu around it. `scale` is the copy's size against the trigger's: the lift's
  /// grow times any shrink the screen needs.
  public static func place(
    window: HoldMenuSize,
    safe: HoldMenuInsets,
    copy trigger: HoldMenuRect,
    bar barSize: HoldMenuSize?,
    actions actionsSize: HoldMenuSize?,
    alignRight: Bool,
    options: HoldMenuLayoutOptions = .default
  ) -> HoldMenuPlacement {
    let gap = options.gap
    let leastShown = options.leastShown
    let area = area(window: window, safe: safe, margin: options.margin)
    let clip = HoldMenuRect(
      x: 0.0,
      y: area.y,
      width: max(0.0, window.width),
      height: max(0.0, window.height - area.y)
    )

    let lift = liftScale(trigger, area: area, options: options)
    let copy = lift > 1.0 ? lifted(trigger, by: lift, area: area) : trigger
    // Against the lifted copy, so a trigger is never shown smaller than `options.minScale` of itself.
    let minScale = options.minScale / lift

    let activeBar = barSize.flatMap { ($0.width > 0 && $0.height > 0) ? $0 : nil }
    let activeActions = actionsSize.flatMap { ($0.width > 0 && $0.height > 0) ? $0 : nil }

    let barWidth = activeBar.map { min($0.width, area.width) } ?? 0.0
    let barHeight = activeBar?.height ?? 0.0
    let actionsWidth = activeActions.map { min($0.width, area.width) } ?? 0.0
    let actionsHeight = activeActions?.height ?? 0.0

    let above = activeBar != nil ? barHeight + options.barGap : 0.0
    let below = activeActions != nil ? gap + actionsHeight : 0.0

    let widthCapScale: Double
    if copy.width > 0 && area.width > 0 && copy.width > area.width {
      widthCapScale = area.width / copy.width
    } else {
      widthCapScale = 1.0
    }

    // The scale that shows the copy whole below the bar, shrinking it only as far as the area makes it.
    let wholeFit = copy.height > 0
      ? max(0.0, min(1.0, min(widthCapScale, (area.height - above) / copy.height)))
      : min(1.0, widthCapScale)

    func clampX(_ x: Double, width: Double) -> Double { clamp(x, width: width, area: area) }

    func edgeX(_ width: Double, copyX: Double, copyWidth: Double) -> Double {
      let wanted = alignRight ? (copyX + copyWidth - width) : copyX
      return clampX(wanted, width: width)
    }

    func shrunk(_ scale: Double, y: Double) -> HoldMenuRect {
      let width = copy.width * scale
      let height = copy.height * scale
      let rawX = alignRight ? (copy.maxX - width) : copy.x
      return HoldMenuRect(x: clampX(rawX, width: width), y: y, width: width, height: height)
    }

    func finalize(_ placement: HoldMenuPlacement) -> HoldMenuPlacement {
      var placement = placement
      placement.scale *= lift
      guard options.pixelScale > 0 else { return placement }
      let ps = options.pixelScale
      return HoldMenuPlacement(
        arrangement: placement.arrangement,
        copy: holdMenuSnapRect(placement.copy, scale: ps),
        scale: placement.scale,
        bar: placement.bar.map { holdMenuSnapRect($0, scale: ps) },
        actions: placement.actions.map { holdMenuSnapRect($0, scale: ps) },
        viewport: holdMenuSnapRect(placement.viewport, scale: ps),
        clip: holdMenuSnapRect(placement.clip, scale: ps)
      )
    }

    func stacked(
      _ arrangement: HoldMenuArrangement,
      scale: Double,
      shown: Double? = nil,
      placedActionsHeight: Double = actionsHeight
    ) -> HoldMenuPlacement {
      let drawn = shrunk(scale, y: 0.0)
      let height = shown ?? drawn.height
      let actH = activeActions != nil ? placedActionsHeight : 0.0
      let belowSpace = activeActions != nil ? gap + actH : 0.0
      let lowest = area.maxY - belowSpace - height
      let placedY = max(min(copy.y, lowest), area.y + above)
      let placedCopy = HoldMenuRect(x: drawn.x, y: placedY, width: drawn.width, height: height)

      let placedBar = activeBar.map { _ in
        HoldMenuRect(
          x: edgeX(barWidth, copyX: placedCopy.x, copyWidth: placedCopy.width),
          y: placedCopy.y - above,
          width: barWidth,
          height: barHeight
        )
      }
      let placedActions = activeActions.map { _ in
        HoldMenuRect(
          x: edgeX(actionsWidth, copyX: placedCopy.x, copyWidth: placedCopy.width),
          y: placedCopy.maxY + gap,
          width: actionsWidth,
          height: actH
        )
      }

      return finalize(
        HoldMenuPlacement(
          arrangement: arrangement,
          copy: placedCopy,
          scale: scale,
          bar: placedBar,
          actions: placedActions,
          viewport: area,
          clip: clip
        )
      )
    }

    if widthCapScale >= 1.0
      && copy.x >= area.x
      && copy.maxX <= area.maxX
      && copy.y - above >= area.y
      && copy.maxY + below <= area.maxY
    {
      return stacked(.keep, scale: 1.0)
    }

    if widthCapScale >= 1.0 && above + copy.height + below <= area.height {
      return stacked(.shift, scale: 1.0)
    }

    // Landscape: the actions go beside the copy, and scroll when they're taller than the room there, so a
    // message that fits isn't shrunk and cut to make room for a long action list. With `overlap` there's no
    // `minScale`: beside wins wherever it shows the copy as large as `overlap` would, since it covers none of it.
    if activeActions != nil
      && window.width > window.height
      && copy.width > 0
      && copy.height > 0
    {
      let availableW = area.width - gap - actionsWidth
      let availableH = area.height - above
      if availableW > 0 && availableH > 0 {
        let scale = min(1.0, min(availableH / copy.height, availableW / copy.width))
        if scale >= minScale || (options.overlap && scale >= wholeFit - 1e-9) {
          let width = copy.width * scale
          let height = copy.height * scale
          let besideActionsHeight = min(actionsHeight, availableH)
          let besideWidth = width + gap + actionsWidth
          let besideHeight = max(height, besideActionsHeight)
          let pairX = alignRight ? (copy.maxX - besideWidth) : copy.x
          let left = clampX(pairX, width: besideWidth)
          let copyX = alignRight ? (left + actionsWidth + gap) : left
          let copyY = max(min(copy.y, area.maxY - besideHeight), area.y + above)
          let placedCopy = HoldMenuRect(x: copyX, y: copyY, width: width, height: height)
          let placedBar = activeBar.map { _ in
            HoldMenuRect(
              x: edgeX(barWidth, copyX: copyX, copyWidth: width),
              y: copyY - above,
              width: barWidth,
              height: barHeight
            )
          }
          let placedActions = HoldMenuRect(
            x: alignRight ? left : (copyX + width + gap),
            y: copyY,
            width: actionsWidth,
            height: besideActionsHeight
          )
          return finalize(
            HoldMenuPlacement(
              arrangement: .beside,
              copy: placedCopy,
              scale: scale,
              bar: placedBar,
              actions: placedActions,
              viewport: area,
              clip: clip
            )
          )
        }
      }
    }

    if options.overlap {
      let drawnHeight = copy.height * wholeFit
      let room = max(0.0, area.height - above - drawnHeight - gap)
      // However tall the actions, at least `leastShown` of the copy stays in sight, as in a cut.
      let most = area.height - above - min(drawnHeight, leastShown)
      let shownActions = max(0.0, min(actionsHeight, min(most, max(room, options.leastActions * area.height))))
      if shownActions <= room {
        return stacked(wholeFit < 1.0 ? .shrink : .shift, scale: wholeFit, placedActionsHeight: shownActions)
      }
      let drawn = shrunk(wholeFit, y: 0.0)
      let placedCopy = HoldMenuRect(x: drawn.x, y: area.y + above, width: drawn.width, height: drawn.height)
      return finalize(
        HoldMenuPlacement(
          arrangement: .overlap,
          copy: placedCopy,
          scale: wholeFit,
          bar: activeBar.map { _ in
            HoldMenuRect(
              x: edgeX(barWidth, copyX: placedCopy.x, copyWidth: placedCopy.width),
              y: placedCopy.y - above,
              width: barWidth,
              height: barHeight
            )
          },
          actions: HoldMenuRect(
            x: edgeX(actionsWidth, copyX: placedCopy.x, copyWidth: placedCopy.width),
            y: area.maxY - shownActions,
            width: actionsWidth,
            height: shownActions
          ),
          viewport: area,
          clip: clip
        )
      )
    }

    let room = area.height - above - below
    if copy.height > 0 {
      let candidateScale = min(widthCapScale, room / copy.height)
      if candidateScale >= minScale && candidateScale <= 1.0 {
        return stacked(.shrink, scale: candidateScale)
      }
    } else {
      return stacked(.shift, scale: min(1.0, widthCapScale))
    }

    let effectiveScale = min(widthCapScale, 1.0)
    let drawnHeight = copy.height * effectiveScale
    let actionsGap = activeActions != nil ? gap : 0.0
    let maxForCopyAndActions = max(0.0, area.height - above - actionsGap)
    let minCopyShown = min(drawnHeight, min(leastShown, maxForCopyAndActions))
    let shown = max(0.0, min(drawnHeight, max(room, minCopyShown)))
    let remainingForActions = max(0.0, area.height - above - shown - actionsGap)
    let cutActionsHeight = activeActions != nil ? min(actionsHeight, remainingForActions) : 0.0

    return stacked(.cut, scale: effectiveScale, shown: shown, placedActionsHeight: cutActionsHeight)
  }

  private static func liftScale(_ copy: HoldMenuRect, area: HoldMenuRect, options: HoldMenuLayoutOptions) -> Double {
    let longest = max(copy.width, copy.height)
    guard options.lift > 0, longest > 0, copy.width > 0 else { return 1.0 }
    return max(1.0, min(options.maxLift, min(1.0 + options.lift / longest, area.width / copy.width)))
  }

  /// `x` for something `width` wide, moved into the area; as wide as the area or wider, it starts at its left edge.
  private static func clamp(_ x: Double, width: Double, area: HoldMenuRect) -> Double {
    if width >= area.width { return area.x }
    return min(max(x, area.x), area.maxX - width)
  }

  /// `copy` grown about its middle, moved sideways into the area where the grow takes it past an edge.
  private static func lifted(_ copy: HoldMenuRect, by scale: Double, area: HoldMenuRect) -> HoldMenuRect {
    let width = min(copy.width * scale, area.width)
    let height = copy.height * scale
    return HoldMenuRect(
      x: clamp(copy.x + (copy.width - width) / 2.0, width: width, area: area),
      y: copy.y + (copy.height - height) / 2.0,
      width: width,
      height: height
    )
  }
}

/// Continuous hold-to-slide state machine.
public struct HoldMenuSlide: Equatable, Sendable {
  public static let defaultStartDistance = 10.0

  public enum Ending: Equatable, Sendable {
    case pick(String)
    case stayOpen
  }

  public let start: HoldMenuPoint
  public let startDistance: Double
  public private(set) var sliding = false
  public private(set) var over: String?

  public init(start: HoldMenuPoint, startDistance: Double = HoldMenuSlide.defaultStartDistance) {
    self.start = start
    self.startDistance = startDistance
  }

  public mutating func move(to point: HoldMenuPoint, itemAt: (HoldMenuPoint) -> String?) -> Bool {
    if !sliding {
      guard hypot(point.x - start.x, point.y - start.y) >= startDistance else { return false }
      sliding = true
    }
    let now = itemAt(point)
    guard now != over else { return false }
    over = now
    return true
  }

  public mutating func end(at point: HoldMenuPoint, itemAt: (HoldMenuPoint) -> String?) -> Ending {
    defer { reset() }
    guard sliding, let picked = itemAt(point) else { return .stayOpen }
    return .pick(picked)
  }

  public mutating func cancel() -> Ending {
    reset()
    return .stayOpen
  }

  private mutating func reset() {
    sliding = false
    over = nil
  }
}
