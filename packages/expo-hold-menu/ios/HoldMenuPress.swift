import UIKit

/// UIKit's context-menu press feedback on iPhone, measured at real time with a plain
/// `UIContextMenuInteraction` (`measure-press`): from 0.16 s after the touch reaches the app the
/// view grows by a set number of points on its longest side, whatever its size. iOS 18 and 26
/// share one curve and spring back when the finger lets go before the menu opens; iOS 27 grows
/// sooner and faster and snaps back at once.
struct HoldMenuPressGrow {
  /// UIKit's press begins 152–189 ms after the touch reaches the app, median 159 ms (35 runs on
  /// iOS 18.5, 18.7, 26.5 and 27.2); timed from the touch's own timestamp it varies twice as much.
  static let restBeforePress: TimeInterval = 0.16
  /// UIKit keeps growing until the menu lifts; past this the grow holds still.
  static let duration: TimeInterval = 0.6

  /// points = a · (1 − e^(−((t − delay) / tau)^k)), t in seconds since the press began.
  private let a: CGFloat
  private let delay: TimeInterval
  private let tau: TimeInterval
  private let k: Double
  /// The spring back after an early release (ω rad/s, ζ), or nil for UIKit's instant snap back.
  let release: (omega: CGFloat, zeta: CGFloat)?

  static let current: HoldMenuPressGrow = {
    if #available(iOS 27, *) {
      // iOS 27.2 simulator on a Mac: 166 frames from 5 views of 80×40 to 240×600 pt, rms 0.18 pt.
      return HoldMenuPressGrow(a: 20.21, delay: 0.0021, tau: 0.4898, k: 1.104, release: nil)
    }
    // iOS 18.5, 26.5 (simulators) and 18.7 (iPhone XR): 340 frames from 11 runs, rms 0.21 pt;
    // the spring back fits ω 13.5, ζ 0.54 on all three.
    return HoldMenuPressGrow(a: 13.31, delay: 0.0613, tau: 0.3206, k: 1.828, release: (13.5, 0.54))
  }()

  /// Points added to the longest side `t` seconds after the press began.
  func points(at t: TimeInterval) -> CGFloat {
    let x = max(0, min(t, Self.duration) - delay) / tau
    return a * CGFloat(1 - exp(-pow(x, k)))
  }

  /// How fast `points` grows at `t`, in points per second.
  func rate(at t: TimeInterval) -> CGFloat {
    guard t > delay, t < Self.duration else { return 0 }
    let x = (t - delay) / tau
    return a * CGFloat(exp(-pow(x, k)) * k * pow(x, k - 1) / tau)
  }

  /// The time at which the grow reaches `grown` points (0 for none), so a new press continues from there.
  func elapsed(forPoints grown: CGFloat) -> TimeInterval {
    guard grown > 0 else { return 0 }
    let f = min(Double(grown / a), 0.999_999)
    return min(Self.duration, delay + tau * pow(-log(1 - f), 1 / k))
  }
}

/// UIKit's soft shadow under the pressed and lifted preview, measured with the press probe (`measure-press`): it
/// fades in with the grow while pressed and stays on the lifted preview. iOS 18 draws two layers, 26 and 27 one.
struct HoldMenuShadow {
  let radius: CGFloat
  let offsetY: CGFloat
  /// Opacity per point of grow while pressed, up to `pressed`.
  let perPoint: Float
  let pressed: Float
  /// Opacity under the lifted preview.
  let lifted: Float

  func opacity(grown points: CGFloat) -> Float { min(pressed, perPoint * Float(max(0, points))) }

  func cast(on layer: CALayer) {
    layer.shadowColor = UIColor.black.cgColor
    layer.shadowRadius = radius
    layer.shadowOffset = CGSize(width: 0, height: offsetY)
    layer.shadowOpacity = 0
  }

  /// `layers`, outermost first, each paired with the shadow it casts on this iOS version; a layer past the version's
  /// shadows gets none, so nothing turns on a shadow that was never set up.
  static func casters(_ layers: [CALayer]) -> [(layer: CALayer, shadow: HoldMenuShadow)] {
    zip(layers, current).map { (layer: $0, shadow: $1) }
  }

  static let current: [HoldMenuShadow] = {
    if #available(iOS 27, *) {
      return [HoldMenuShadow(radius: 20, offsetY: 0, perPoint: 0.021, pressed: 0.32, lifted: 0.30)]
    }
    if #available(iOS 26, *) {
      return [HoldMenuShadow(radius: 20, offsetY: 0, perPoint: 0.0375, pressed: 0.32, lifted: 0.30)]
    }
    // Both 0.2 × min(1, 0.126 × points).
    return [
      HoldMenuShadow(radius: 20, offsetY: 0, perPoint: 0.0252, pressed: 0.2, lifted: 0.2),
      HoldMenuShadow(radius: 3, offsetY: 1, perPoint: 0.0252, pressed: 0.2, lifted: 0.2),
    ]
  }()
}
