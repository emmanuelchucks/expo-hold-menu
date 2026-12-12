#if canImport(CoreGraphics)
import CoreGraphics
#else
import Foundation

public struct CGVector: Equatable, Sendable {
  public var dx: CGFloat
  public var dy: CGFloat
  public static let zero = CGVector(dx: 0, dy: 0)
  public init(dx: CGFloat, dy: CGFloat) {
    self.dx = dx
    self.dy = dy
  }
}
#endif
import Foundation

/// What the menu does under a dragging finger on each iOS design, measured from UIKit's own context menu and
/// Messages on iOS 18.5, 26.5 and 27.2. The preview's pull (`HoldMenuStretch.pull`) is the same on every version.
public struct HoldMenuDrag: Equatable, Sendable {
  /// iOS 18 shrinks the action panel toward 0.8 as the finger leaves it; on iOS 26+ the panel stays planted.
  public let panelShrinks: Bool
  /// iOS 18's reaction bar rides with the preview on both axes; Messages' on iOS 26+ follows it vertically only.
  public let barFollowsSideways: Bool
  /// The spring that follows the finger and settles back after it lifts away from an item.
  public let omega: CGFloat
  public let damping: CGFloat
  /// How long the pose holds after the lift before springing back (seconds).
  public let releaseDelay: Double

  public static let ios18 = HoldMenuDrag(
    panelShrinks: true, barFollowsSideways: true, omega: 12, damping: 0.82, releaseDelay: 0.04
  )
  /// Fitted to UIKit's targeted preview on iOS 27.2 at 60 fps: ω 11.35–11.63, ζ 0.857–0.858, moving 40–46 ms
  /// after the lift.
  public static let liquidGlass = HoldMenuDrag(
    panelShrinks: false, barFollowsSideways: false, omega: 11.5, damping: 0.86, releaseDelay: 0.048
  )
}

/// Interactive finger-follow stretch and damped spring math for iOS hold menus,
/// tuned to match iOS context menu feel using public geometry only.
public struct HoldMenuStretch: Equatable, Sendable {
  /// Preview rubber-band asymptotic reach and half-saturation distance (points).
  public static let reach: CGFloat = 15
  public static let half: CGFloat = 75
  /// Maximum action panel scale reduction when dragging away from the scrub corridor (iOS 18 only).
  public static let shrink: CGFloat = 0.2
  public static let shrinkSpan: CGFloat = 60
  /// Anchor inset from the action panel's aligned edge along its copy-facing side.
  public static let anchorInset: CGFloat = 25

  public enum Side: String, Equatable, Sendable {
    case below
    case besideRight
    case besideLeft

    /// Where placement put the actions: beside the copy on the trigger's own side, otherwise below it, also when
    /// they overlap its end.
    public init(_ arrangement: HoldMenuArrangement, alignRight: Bool) {
      if arrangement == .beside {
        self = alignRight ? .besideLeft : .besideRight
      } else {
        self = .below
      }
    }
  }

  public let origin: CGPoint
  public let copy: CGRect
  public let actions: CGRect?
  public let bar: CGRect?
  public let side: Side

  public init(origin: CGPoint, copy: CGRect, actions: CGRect?, bar: CGRect?, side: Side) {
    self.origin = origin
    self.copy = copy
    self.actions = actions
    self.bar = bar
    self.side = side
  }

  /// Point where stretch drag measurement begins once the finger clears the handoff distance.
  public static func origin(down: CGPoint, finger: CGPoint, distance: CGFloat) -> CGPoint? {
    let length = hypot(finger.x - down.x, finger.y - down.y)
    guard length >= distance else { return nil }
    return CGPoint(
      x: down.x + (finger.x - down.x) / length * distance,
      y: down.y + (finger.y - down.y) / length * distance
    )
  }

  public static func rubberBand(_ translation: CGVector) -> CGVector {
    let length = hypot(translation.dx, translation.dy)
    guard length > 0 else { return .zero }
    let band = reach * length / (length + half)
    return CGVector(dx: translation.dx / length * band, dy: translation.dy / length * band)
  }

  /// Preview displacement along the drag, suppressing movement toward the action panel.
  public func pull(_ translation: CGVector) -> CGVector {
    var move = Self.rubberBand(translation)
    guard actions != nil else { return move }
    switch side {
    case .below: move.dy = min(move.dy, 0)
    case .besideRight: move.dx = min(move.dx, 0)
    case .besideLeft: move.dx = max(move.dx, 0)
    }
    return move
  }

  /// Clamps upward pull so the reaction bar's focus headroom stays below `clipTop`.
  public func kept(_ move: CGVector, clipTop: CGFloat) -> CGVector {
    let topEdge = bar?.minY ?? copy.minY
    return CGVector(dx: move.dx, dy: max(move.dy, clipTop - topEdge))
  }

  /// Holds the copy steady while the finger scrubs directly over the reaction bar or actions.
  public func holds(_ finger: CGPoint) -> Bool {
    if let actions, actions.contains(finger) { return true }
    if let bar, bar.contains(finger) { return true }
    return false
  }

  /// Action panel scale factor based on finger distance from the scrub corridor.
  public func scale(at finger: CGPoint, enteredSurface: Bool) -> CGFloat {
    guard actions != nil else { return 1 }
    if let bar, bar.contains(finger) { return 1 }
    let distance = region(enteredSurface: enteredSurface)
      .map { Self.distance(from: finger, to: $0) }
      .min() ?? 0
    return 1 - Self.shrink * min(distance / Self.shrinkSpan, 1)
  }

  public static func anchor(actions: CGRect, side: Side, alignRight: Bool) -> CGPoint {
    switch side {
    case .below:
      let x = alignRight ? actions.maxX - anchorInset : actions.minX + anchorInset
      return CGPoint(x: x, y: actions.minY)
    case .besideRight:
      return CGPoint(x: actions.minX, y: actions.minY + anchorInset)
    case .besideLeft:
      return CGPoint(x: actions.maxX, y: actions.minY + anchorInset)
    }
  }

  /// Scrub corridor polygons: funnel from drag origin toward the action panel before entering any
  /// menu surface, then the action panel plus a copy-width corridor once a surface has been entered.
  public func region(enteredSurface: Bool) -> [[CGPoint]] {
    guard let actions else { return [Self.corners(copy)] }
    guard side == .below else { return [Self.corners(copy), Self.corners(actions)] }
    let near = actions.minY
    let far = actions.maxY + 47.5
    let menu = [
      CGPoint(x: actions.minX, y: near),
      CGPoint(x: actions.maxX, y: near),
      CGPoint(x: actions.maxX, y: far),
      CGPoint(x: actions.minX, y: far),
    ]
    if enteredSurface {
      let top = copy.minY
      let band = [
        CGPoint(x: copy.minX, y: top),
        CGPoint(x: copy.maxX, y: top),
        CGPoint(x: copy.maxX, y: near),
        CGPoint(x: copy.minX, y: near),
      ]
      return [menu, band]
    }
    let top = origin.y - 7.5
    let left = origin.x - 7.5
    let right = origin.x + 7.5
    let cornerY = top + 0.75 * (near - top)
    let funnel = [
      CGPoint(x: left, y: top),
      CGPoint(x: right, y: top),
      CGPoint(x: right + 0.25 * (actions.maxX - right), y: cornerY),
      CGPoint(x: actions.maxX, y: near),
      CGPoint(x: actions.maxX, y: far),
      CGPoint(x: actions.minX, y: far),
      CGPoint(x: actions.minX, y: near),
      CGPoint(x: left + 0.2 * (actions.minX - left), y: cornerY),
    ]
    return [funnel]
  }

  private static func corners(_ rect: CGRect) -> [CGPoint] {
    [
      CGPoint(x: rect.minX, y: rect.minY),
      CGPoint(x: rect.maxX, y: rect.minY),
      CGPoint(x: rect.maxX, y: rect.maxY),
      CGPoint(x: rect.minX, y: rect.maxY),
    ]
  }

  public static func distance(from point: CGPoint, to polygon: [CGPoint]) -> CGFloat {
    var inside = false
    var nearest = CGFloat.greatestFiniteMagnitude
    for index in polygon.indices {
      let a = polygon[index]
      let b = polygon[(index + 1) % polygon.count]
      if (a.y > point.y) != (b.y > point.y),
        point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x
      {
        inside.toggle()
      }
      let edge = CGVector(dx: b.x - a.x, dy: b.y - a.y)
      let lengthSquared = edge.dx * edge.dx + edge.dy * edge.dy
      let share = lengthSquared > 0
        ? min(max(((point.x - a.x) * edge.dx + (point.y - a.y) * edge.dy) / lengthSquared, 0), 1)
        : 0
      nearest = min(
        nearest,
        hypot(point.x - (a.x + share * edge.dx), point.y - (a.y + share * edge.dy))
      )
    }
    return inside ? 0 : nearest
  }
}

/// Damped harmonic spring stepped per display frame with sub-millisecond substepping.
public struct HoldMenuSpring: Equatable, Sendable {
  public var value: CGFloat
  public var velocity: CGFloat

  public init(value: CGFloat, velocity: CGFloat = 0) {
    self.value = value
    self.velocity = velocity
  }

  public mutating func step(
    toward aim: CGFloat,
    by time: CGFloat,
    omega: CGFloat,
    damping: CGFloat
  ) {
    guard time > 0 else { return }
    let steps = max(1, Int((time / 0.001).rounded(.up)))
    let dt = time / CGFloat(steps)
    for _ in 0..<steps {
      let acceleration = -2 * damping * omega * velocity
        - omega * omega * (value - aim)
      velocity += acceleration * dt
      value += velocity * dt
    }
  }

  public func settled(at aim: CGFloat, within: CGFloat) -> Bool {
    abs(value - aim) < within && abs(velocity) < within * 10
  }
}
