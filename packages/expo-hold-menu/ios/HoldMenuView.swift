import ExpoModulesCore
import UIKit

/// M0 native view skeleton for expo-hold-menu on iOS.
/// M2 fills in gesture recognition, coordinator locking, strip snapshots, and HoldMenuOverlay.
@MainActor
final class HoldMenuView: ExpoView {
  let onHoldStart = EventDispatcher()
  let onOpen = EventDispatcher()
  let onPick = EventDispatcher()
  let onClose = EventDispatcher()
  let onFingerMove = EventDispatcher()
  let onFingerRelease = EventDispatcher()

  var itemKey: String = ""
  var alignRight: Bool = false
  var rtl: Bool = false
  var disabled: Bool = false
  var headless: Bool = false
  var hideSourceWhileHeld: Bool = false
  var trackFinger: Bool = false

  private let content = UIView()
  private let inner = UIView()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addSubview(content)
    content.addSubview(inner)
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    inner.insertSubview(childComponentView, at: index)
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    childComponentView.removeFromSuperview()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    content.bounds = bounds
    content.center = CGPoint(x: bounds.midX, y: bounds.midY)
    inner.frame = content.bounds
  }

  func setAtRest(_ atRest: Bool) {
    _ = atRest
  }

  func openProgrammatically() -> Bool {
    guard !disabled, window != nil else { return false }
    return false
  }

  func closeProgrammatically() -> Bool {
    false
  }

  func cancelHold() {}
}
