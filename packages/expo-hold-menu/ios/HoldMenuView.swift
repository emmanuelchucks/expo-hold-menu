import ExpoModulesCore
import UIKit
import UIKit.UIGestureRecognizerSubclass

/// Process-wide tracker for iOS software keyboard visibility so holds can dismiss an open
/// keyboard and wait for its settle before capturing the bubble snapshot.
/// Follows the keyboard's frame rather than show/hide pairs, so a missed hide can't leave it stuck.
@MainActor
final class HoldMenuKeyboardTracker {
  static let shared = HoldMenuKeyboardTracker()

  private(set) var isVisible = false

  private init() {
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(keyboardFrameWillChange(_:)),
      name: UIResponder.keyboardWillChangeFrameNotification,
      object: nil
    )
  }

  @objc private func keyboardFrameWillChange(_ note: Notification) {
    guard let end = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect,
      let screen = note.object as? UIScreen
    else { return }
    isVisible = !end.isEmpty && end.minY < screen.bounds.maxY
  }
}

/// Native iOS wrapper around the trigger element.
/// Owns long-press & secondary-click recognition, the press grow, touch/gesture
/// cancellation (without private APIs or class-name lookups), keyboard dismissal before lift,
/// bounded strip snapshots, native VoiceOver focus restore, and overlay lifecycle.
final class HoldMenuView: ExpoView {
  private static let keyboardDismissCap: TimeInterval = 0.6
  private static let presentTimeout: TimeInterval = 1.0

  let onHoldStart = EventDispatcher()
  let onOpen = EventDispatcher()
  let onClose = EventDispatcher()

  var menuId = "" {
    didSet {
      guard oldValue != menuId, window != nil else { return }
      HoldMenuRegistry.shared.unregister(self, id: oldValue)
      HoldMenuRegistry.shared.register(self, id: menuId)
    }
  }

  var recyclingKey: String = "" {
    didSet {
      guard oldValue != recyclingKey else { return }
      handleRecycle()
    }
  }
  var disabled: Bool = false {
    didSet {
      hold.isEnabled = !disabled
      secondaryClick.isEnabled = !disabled
    }
  }

  private let content = UIView()
  private let inner = UIView()
  private let hold = HoldRecognizer()
  private let secondaryClick = SecondaryClickRecognizer()
  private var stage: Stage = .resting
  private var coordinatorToken: UInt64?
  private var keyboardHideObserver: NSObjectProtocol?
  /// When the running press grow would have started from zero, so a release knows its speed.
  private var pressStarted: CFTimeInterval?
  /// The press shadow's layers, outermost first: each casts from the bubble's pixels inside it. Neither is part of
  /// the capture, which snapshots `inner`'s children with the shadows cleared.
  private var shadowCasters: [CALayer] { [content.layer, inner.layer] }

  private enum Stage {
    case resting
    case waiting(
      holdToken: UInt64,
      finger: CGPoint?,
      content: HoldMenuContentView?,
      keyboardReady: Bool,
      keyboardCap: DispatchWorkItem?,
      hardTimeout: DispatchWorkItem
    )
    case open(holdToken: UInt64, overlay: HoldMenuOverlay, sources: HoldMenuSources)
  }

  /// Set when the row is recycled to another item while its menu is closing, so a pick made for
  /// the previous item is not delivered to the new one.
  private var dropPendingPick = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    _ = HoldMenuKeyboardTracker.shared
    addSubview(content)
    content.addSubview(inner)
    for (layer, shadow) in zip(shadowCasters, HoldMenuShadow.current) { shadow.cast(on: layer) }

    hold.addTarget(self, action: #selector(held(_:)))
    hold.minimumPressDuration = 0.4
    hold.allowableMovement = 10
    hold.pressed = { [weak self] down in self?.animatePress(down) }
    addGestureRecognizer(hold)

    secondaryClick.addTarget(self, action: #selector(clicked))
    secondaryClick.buttonMaskRequired = .secondary
    secondaryClick.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.indirectPointer.rawValue)]
    secondaryClick.onSecondaryTouchDown = { [weak self] recognizers in
      guard let self, let window = self.window else { return }
      self.cancelCompetingRecognizers(
        touchRecognizers: recognizers,
        stopAt: self.resolveHostView(in: window)
      )
    }
    addGestureRecognizer(secondaryClick)
  }

  deinit {
    if let observer = keyboardHideObserver {
      NotificationCenter.default.removeObserver(observer)
    }
    let token = coordinatorToken
    if let token {
      Task { @MainActor in
        HoldMenuCoordinator.shared.release(token: token)
      }
    }
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    inner.insertSubview(childComponentView, at: index)
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    childComponentView.removeFromSuperview()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    // A press grow is sized for the old bounds (a "Read more" tapped mid-press), so it ends at once.
    if content.bounds.size != bounds.size {
      dropPress()
    }
    content.bounds = bounds
    content.center = CGPoint(x: bounds.midX, y: bounds.midY)
    inner.frame = content.bounds
  }

  /// Only a trigger in a window is registered, so the registry never holds a stale view.
  override func willMove(toWindow newWindow: UIWindow?) {
    super.willMove(toWindow: newWindow)
    guard newWindow !== window else { return }
    if window != nil {
      HoldMenuRegistry.shared.unregister(self, id: menuId)
      teardownImmediately()
    }
    if newWindow != nil {
      HoldMenuRegistry.shared.register(self, id: menuId)
    }
  }

  private func clearKeyboardObserver() {
    if let observer = keyboardHideObserver {
      NotificationCenter.default.removeObserver(observer)
      keyboardHideObserver = nil
    }
  }

  private func cancelActiveRecognizers() {
    let wasHoldEnabled = hold.isEnabled
    let wasSecondaryEnabled = secondaryClick.isEnabled
    hold.isEnabled = false
    secondaryClick.isEnabled = false
    hold.isEnabled = wasHoldEnabled && !disabled
    secondaryClick.isEnabled = wasSecondaryEnabled && !disabled
  }

  private func handleRecycle() {
    switch stage {
    case .resting:
      cancelActiveRecognizers()
      dropPress()
      content.isHidden = false
    case .waiting(_, _, _, _, let keyboardCap, let hardTimeout):
      cancelActiveRecognizers()
      keyboardCap?.cancel()
      hardTimeout.cancel()
      resetToResting()
      dropPress()
    case .open(_, let overlay, _):
      cancelActiveRecognizers()
      dropPendingPick = true
      // The row now shows another item: show it at once rather than when the old item's
      // menu finishes closing (which may already be flying back and ignore the fade).
      content.isHidden = false
      overlay.close(picked: nil, fade: true)
    }
  }

  private func teardownImmediately() {
    switch stage {
    case .resting:
      cancelActiveRecognizers()
      clearKeyboardObserver()
      releaseCoordinator()
    case .waiting(_, _, _, _, let keyboardCap, let hardTimeout):
      keyboardCap?.cancel()
      hardTimeout.cancel()
      resetToResting()
    case .open(_, let overlay, _):
      overlay.removeNow()
      resetToResting()
    }
    dropPress()
  }

  /// Ends a hold whose menu never opened (or isn't open yet) and reports the close.
  private func resetToResting() {
    clearKeyboardObserver()
    content.isHidden = false
    stage = .resting
    releaseCoordinator()
    onClose([:])
  }

  /// A hold that ended before its menu opened: a grown trigger goes back as it does when the
  /// finger lets go early.
  private func abandonHold() {
    resetToResting()
    animatePress(false)
  }

  /// Back to size at once, for a trigger that left the window, shows another item or changed size.
  private func dropPress() {
    content.layer.removeAllAnimations()
    content.transform = .identity
    clearPressShadow()
    pressStarted = nil
  }

  private func clearPressShadow() {
    for layer in shadowCasters {
      layer.removeAnimation(forKey: "pressShadow")
      layer.shadowOpacity = 0
    }
  }

  private func releaseCoordinator() {
    if let token = coordinatorToken {
      HoldMenuCoordinator.shared.release(token: token)
      coordinatorToken = nil
    }
  }

  private func computeSourceClipRect(in hostView: UIView) -> CGRect {
    var clip = hostView.bounds
    var cursor = superview
    while let view = cursor, view !== hostView {
      if view.clipsToBounds {
        let rect = view.convert(view.bounds, to: hostView)
        clip = clip.intersection(rect)
      }
      cursor = view.superview
    }
    return clip.isNull || clip.isEmpty ? hostView.bounds : clip
  }

  /// Press feedback as UIKit's context menu gives it on this iOS version: the trigger grows about
  /// its middle by `HoldMenuPressGrow`'s points on its longest side, all of it even where a list
  /// clips it, so a tall bubble barely moves and a small one grows a lot, and its shadow fades in
  /// with the grow. Reduce Motion doesn't change it, as it doesn't change UIKit's.
  /// A grow that starts while an earlier press is still springing back carries on from where it is.
  private func animatePress(_ down: Bool) {
    guard case .resting = stage, bounds.width > 0, bounds.height > 0 else { return }
    let curve = HoldMenuPressGrow.current
    let shades = zip(shadowCasters, curve.shadows).map { layer, shadow in
      let shown = layer.presentation()?.shadowOpacity ?? layer.shadowOpacity
      layer.removeAnimation(forKey: "pressShadow")
      layer.shadowOpacity = shown
      return (layer: layer, shadow: shadow, shown: shown)
    }
    let layer = content.layer
    let shown = layer.presentation()?.transform ?? layer.transform
    layer.removeAnimation(forKey: "press")
    layer.transform = shown
    let side = max(bounds.width, bounds.height)
    let grownBy = { (points: CGFloat) in CATransform3DMakeScale(1 + points / side, 1 + points / side, 1) }
    let grown = max(0, (shown.m11 - 1) * side)
    let now = CACurrentMediaTime()

    if down {
      let from = curve.elapsed(forPoints: grown)
      let to = HoldMenuPressGrow.duration
      guard to > from else { return }
      let steps = max(1, Int(((to - from) * 60).rounded(.up)))
      let grow = CAKeyframeAnimation(keyPath: "transform")
      grow.values = (0...steps).map { step in
        let t = from + (to - from) * Double(step) / Double(steps)
        return NSValue(caTransform3D: grownBy(curve.points(at: t)))
      }
      grow.duration = to - from
      layer.transform = grownBy(curve.points(at: to))
      layer.add(grow, forKey: "press")
      for shade in shades {
        let fade = CAKeyframeAnimation(keyPath: "shadowOpacity")
        fade.values = (0...steps).map { step in
          shade.shadow.opacity(grown: curve.points(at: from + (to - from) * Double(step) / Double(steps)))
        }
        fade.duration = grow.duration
        shade.layer.shadowOpacity = shade.shadow.opacity(grown: curve.points(at: to))
        shade.layer.add(fade, forKey: "pressShadow")
      }
      pressStarted = now - from
      return
    }

    // Let go before the menu: back to size as UIKit goes back, carrying the grow's speed into
    // the spring where there is one.
    let rate = pressStarted.map { curve.rate(at: now - $0) } ?? 0
    pressStarted = nil
    layer.transform = CATransform3DIdentity
    for shade in shades { shade.layer.shadowOpacity = 0 }
    guard grown > 0.01 else { return }
    guard let spring = curve.release else {
      // iOS 27 snaps the view back; only its shadow fades, over ~150 ms.
      for shade in shades {
        let fade = CABasicAnimation(keyPath: "shadowOpacity")
        fade.fromValue = shade.shown
        fade.toValue = 0
        fade.duration = 0.15
        shade.layer.add(fade, forKey: "pressShadow")
      }
      return
    }
    func springBack(_ keyPath: String, from: Any, to: Any) -> CASpringAnimation {
      let back = CASpringAnimation(keyPath: keyPath)
      back.mass = 1
      back.stiffness = spring.omega * spring.omega
      back.damping = 2 * spring.zeta * spring.omega
      back.initialVelocity = -rate / grown
      back.fromValue = from
      back.toValue = to
      back.duration = back.settlingDuration
      return back
    }
    layer.add(
      springBack("transform", from: NSValue(caTransform3D: shown), to: NSValue(caTransform3D: CATransform3DIdentity)),
      forKey: "press"
    )
    for shade in shades {
      shade.layer.add(springBack("shadowOpacity", from: shade.shown, to: Float(0)), forKey: "pressShadow")
    }
  }

  @objc private func held(_ recognizer: UILongPressGestureRecognizer) {
    let point = recognizer.location(in: nil)
    switch (recognizer.state, stage) {
    case (.began, _):
      _ = begin(finger: point, touchRecognizers: hold.activeTouchRecognizers)
    case (.changed, .waiting(let token, .some(_), let menuContent, let keyboardReady, let cap, let timeout)):
      stage = .waiting(
        holdToken: token, finger: point, content: menuContent,
        keyboardReady: keyboardReady, keyboardCap: cap, hardTimeout: timeout
      )
    case (.changed, .open(_, let overlay, _)):
      overlay.track(recognizer.location(in: overlay))
    case (.ended, .waiting(let token, _, let menuContent, let keyboardReady, let cap, let timeout)),
      (.cancelled, .waiting(let token, _, let menuContent, let keyboardReady, let cap, let timeout)):
      stage = .waiting(
        holdToken: token, finger: nil, content: menuContent,
        keyboardReady: keyboardReady, keyboardCap: cap, hardTimeout: timeout
      )
    case (.ended, .open(_, let overlay, _)):
      overlay.letGo(at: recognizer.location(in: overlay))
    case (.cancelled, .open(_, let overlay, _)), (.failed, .open(_, let overlay, _)):
      overlay.letGo(at: nil)
    default:
      break
    }
  }

  @objc private func clicked() {
    _ = begin(finger: nil, touchRecognizers: secondaryClick.activeTouchRecognizers)
  }

  // MARK: - Public Imperative Entrypoints

  func openProgrammatically() -> Bool {
    begin(finger: nil, touchRecognizers: [])
  }

  /// Not animated, the menu is gone and its close reported (after a pick already made) on return.
  func closeProgrammatically(animated: Bool = true) -> Bool {
    switch stage {
    case .resting:
      guard hold.isHolding else { return false }
      cancelActiveRecognizers()
      return true
    case .waiting(_, _, _, _, let cap, let timeout):
      cap?.cancel()
      timeout.cancel()
      abandonHold()
      return true
    case .open(_, let overlay, _):
      if animated {
        overlay.close(picked: nil)
      } else {
        overlay.finishNow()
      }
      return true
    }
  }

  /// Called when the `<HoldMenu.Content>` mounted for this hold reaches the window.
  func contentArrived(_ view: HoldMenuContentView) {
    guard case .waiting(let token, let finger, _, let keyboardReady, let cap, let timeout) = stage,
      view.token == Double(token)
    else { return }
    stage = .waiting(
      holdToken: token, finger: finger, content: view,
      keyboardReady: keyboardReady, keyboardCap: cap, hardTimeout: timeout
    )
    if keyboardReady {
      presentIfReady(expectedToken: token)
    }
  }

  // MARK: - Hold Lifecycle

  private func begin(finger: CGPoint?, touchRecognizers: [UIGestureRecognizer]) -> Bool {
    guard case .resting = stage, let window else { return false }
    let token = HoldMenuCoordinator.shared.acquire(owner: self)
    coordinatorToken = token

    let hostView = resolveHostView(in: window)
    cancelCompetingRecognizers(touchRecognizers: touchRecognizers, stopAt: hostView)

    let hardTimeout = DispatchWorkItem { [weak self] in
      guard let self, case .waiting(let activeToken, _, _, _, _, _) = self.stage, activeToken == token else {
        return
      }
      self.abandonHold()
    }

    var keyboardReady = true
    var keyboardCap: DispatchWorkItem?
    if HoldMenuKeyboardTracker.shared.isVisible {
      keyboardReady = false
      window.endEditing(true)
      let cap = DispatchWorkItem { [weak self] in
        self?.markKeyboardReady(expectedToken: token)
      }
      keyboardCap = cap
      keyboardHideObserver = NotificationCenter.default.addObserver(
        forName: UIResponder.keyboardDidHideNotification,
        object: nil,
        queue: .main
      ) { [weak self] _ in
        MainActor.assumeIsolated {
          self?.markKeyboardReady(expectedToken: token)
        }
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + Self.keyboardDismissCap, execute: cap)
    }

    stage = .waiting(
      holdToken: token,
      finger: finger,
      content: nil,
      keyboardReady: keyboardReady,
      keyboardCap: keyboardCap,
      hardTimeout: hardTimeout
    )
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.presentTimeout, execute: hardTimeout)
    if finger == nil, hold.isHolding {
      // A finger already resting on the trigger doesn't drive this menu; its grow carries on into the lift.
      cancelActiveRecognizers()
    }
    // Emit onHoldStart on the next main-queue turn when a touch hold just cancelled competing
    // recognizers so React Native delivers touchCancel (clearing inner Pressable highlights)
    // before the JS present() commit snapshots the bubble.
    if finger != nil {
      DispatchQueue.main.async { [weak self] in
        guard let self, case .waiting(let activeToken, _, _, _, _, _) = self.stage, activeToken == token else {
          return
        }
        self.onHoldStart(["token": Double(token)])
      }
    } else {
      onHoldStart(["token": Double(token)])
    }
    return true
  }

  private func markKeyboardReady(expectedToken: UInt64) {
    guard case .waiting(let token, let finger, let menuContent, false, let cap, let timeout) = stage,
      token == expectedToken
    else { return }
    cap?.cancel()
    clearKeyboardObserver()
    stage = .waiting(
      holdToken: token, finger: finger, content: menuContent,
      keyboardReady: true, keyboardCap: nil, hardTimeout: timeout
    )
    if menuContent != nil {
      DispatchQueue.main.async { [weak self] in self?.presentIfReady(expectedToken: token) }
    }
  }

  private func resolveHostView(in window: UIWindow) -> UIView {
    var responder: UIResponder? = next
    while let current = responder {
      if let vc = current as? UIViewController,
        vc.presentingViewController != nil,
        vc.parent == nil,
        let view = vc.view
      {
        return view
      }
      responder = current.next
    }
    return window
  }

  private func presentIfReady(expectedToken: UInt64) {
    guard case .waiting(let token, let finger, let menuContent?, true, let cap, let timeout) = stage,
      token == expectedToken
    else { return }
    cap?.cancel()
    timeout.cancel()
    clearKeyboardObserver()

    guard let window else {
      resetToResting()
      dropPress()
      return
    }
    let hostView = resolveHostView(in: window)
    let rtl = effectiveUserInterfaceLayoutDirection == .rightToLeft
    let (offer, sources) = HoldMenuOffer.from(content: menuContent, rtl: rtl)
    if offer.isEmpty {
      abandonHold()
      return
    }

    if finger != nil {
      UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    }

    let previousFocus = UIAccessibility.focusedElement(using: nil)

    let shownTransform = content.layer.presentation()?.affineTransform() ?? .identity
    let shownShadow = content.layer.presentation()?.shadowOpacity ?? 0
    content.layer.removeAllAnimations()
    content.transform = shownTransform
    clearPressShadow()
    pressStarted = nil

    let frame = convert(bounds, to: hostView)
    let sourceTransform = sourceLinearTransform(to: hostView)
    let sourceClip = computeSourceClipRect(in: hostView)
    let fingerInHost = finger.map { window.convert($0, to: hostView) }
    let stripLimit = floor(4096 / max(1, window.screen.scale))
    let neededHeight = max(
      ceil(hostView.bounds.height / CGFloat(HoldMenuLayoutOptions.default.minScale)),
      max(0, -frame.minY) + hostView.bounds.height
    )
    let hardCap = stripLimit * 4
    let maxCaptureHeight: CGFloat? = frame.height > hardCap ? min(hardCap, max(neededHeight, stripLimit)) : nil

    guard let picture = Self.capturePicture(
      of: inner,
      scale: window.screen.scale,
      maxHeight: maxCaptureHeight
    ) else {
      abandonHold()
      return
    }

    let overlay = HoldMenuOverlay(
      hostView: hostView,
      window: window,
      sourceTraitCollection: traitCollection,
      picture: picture,
      from: frame,
      sourceClip: sourceClip,
      shownTransform: shownTransform,
      shownShadow: shownShadow,
      sourceTransform: sourceTransform,
      offer: offer,
      finger: fingerInHost,
      previousAccessibilityElement: previousFocus,
      sourceAccessibilityElement: self
    )
    overlay.restingFrame = { [weak self, weak hostView] in
      guard let self, let hostView else { return nil }
      return self.convert(self.bounds, to: hostView)
    }
    overlay.restingClip = { [weak self, weak hostView] in
      guard let self, let hostView else { return nil }
      return self.computeSourceClipRect(in: hostView)
    }
    overlay.onRevealSource = { [weak self] in self?.content.isHidden = false }
    overlay.onClosed = { [weak self] picked in self?.overlayClosed(picked) }

    hostView.addSubview(overlay)
    content.isHidden = true
    content.transform = .identity
    dropPendingPick = false
    stage = .open(holdToken: token, overlay: overlay, sources: sources)
    overlay.open()
    onOpen([:])
  }

  private func overlayClosed(_ picked: HoldMenuPick?) {
    let sources: HoldMenuSources? = if case .open(_, _, let sources) = stage { sources } else { nil }
    let deliver = !dropPendingPick
    dropPendingPick = false
    content.isHidden = false
    stage = .resting
    releaseCoordinator()
    if deliver, let picked {
      sources?.deliver(picked)
    }
    onClose([:])
  }

  private func sourceLinearTransform(to hostView: UIView) -> CGAffineTransform {
    let o = convert(CGPoint.zero, to: hostView)
    let px = convert(CGPoint(x: 100, y: 0), to: hostView)
    let py = convert(CGPoint(x: 0, y: 100), to: hostView)
    let t = CGAffineTransform(
      a: (px.x - o.x) / 100,
      b: (px.y - o.y) / 100,
      c: (py.x - o.x) / 100,
      d: (py.y - o.y) / 100,
      tx: 0,
      ty: 0
    )
    guard t.a.isFinite, t.b.isFinite, t.c.isFinite, t.d.isFinite else { return .identity }
    return t
  }

  // MARK: - Bounded Strip Snapshot

  private static func capturePicture(
    of view: UIView,
    scale: CGFloat,
    maxHeight: CGFloat?
  ) -> UIView? {
    let fullSize = view.bounds.size
    guard fullSize.width > 0, fullSize.height > 0 else { return nil }
    let captureHeight = maxHeight.map { min(fullSize.height, $0) } ?? fullSize.height
    let captureSize = CGSize(width: fullSize.width, height: captureHeight)
    let stripLimit = floor(4096 / max(1, scale))

    let result: UIView
    if captureSize.height <= stripLimit, captureSize.width <= stripLimit, captureHeight == fullSize.height {
      guard let snap = view.snapshotView(afterScreenUpdates: true) else { return nil }
      result = snap
    } else {
      let container = UIView(frame: CGRect(origin: .zero, size: captureSize))
      var top: CGFloat = 0
      while top < captureHeight {
        let part = CGRect(
          x: 0,
          y: top,
          width: captureSize.width,
          height: min(stripLimit, captureHeight - top)
        )
        guard let strip = view.resizableSnapshotView(
          from: part,
          afterScreenUpdates: top == 0,
          withCapInsets: .zero
        ) else {
          return nil
        }
        strip.frame = part
        container.addSubview(strip)
        top = part.maxY
      }
      result = container
    }
    return result
  }

  // MARK: - Competing Gesture & Touch Cancellation (zero class-name lookups)

  /// Cancels every enabled recognizer attached to the active touches (covering React Native's
  /// surface touch handler AND inner RNGH taps inside the bubble) plus ancestor recognizers
  /// (scroll pans, swipeables, interactive pop), restoring only the exact ones we disabled.
  private func cancelCompetingRecognizers(touchRecognizers: [UIGestureRecognizer], stopAt hostView: UIView) {
    var seen = Set<ObjectIdentifier>()
    var disabledByUs: [UIGestureRecognizer] = []

    func cancelIfNeeded(_ recognizer: UIGestureRecognizer) {
      guard recognizer !== hold, recognizer !== secondaryClick, recognizer.isEnabled else { return }
      if recognizer.view is UIWindow { return }
      let oid = ObjectIdentifier(recognizer)
      guard seen.insert(oid).inserted else { return }
      recognizer.isEnabled = false
      disabledByUs.append(recognizer)
    }

    for recognizer in touchRecognizers {
      cancelIfNeeded(recognizer)
    }

    var current = superview
    while let view = current, view !== hostView, !(view is UIWindow) {
      if let recognizers = view.gestureRecognizers {
        for recognizer in recognizers {
          cancelIfNeeded(recognizer)
        }
      }
      current = view.superview
    }

    for recognizer in disabledByUs {
      recognizer.isEnabled = true
    }
  }
}

/// Long-press recognizer that starts the press feedback once the finger has rested as long as
/// UIKit's context menu waits, and ends it the moment the hold can no longer open the menu (the
/// finger moved or lifted, another gesture won, or the trigger was disabled). From `.began` the
/// press belongs to the menu's lift. Also captures all sibling recognizers attached to the active
/// touches for clean cancellation.
private final class HoldRecognizer: UILongPressGestureRecognizer {
  /// `true` when the grow starts, `false` when a started grow ends without the menu.
  var pressed: ((Bool) -> Void)?
  private(set) var activeTouchRecognizers: [UIGestureRecognizer] = []
  private var pending: DispatchWorkItem?
  private var growing = false

  /// A finger is on the trigger and the menu hasn't taken the hold over yet.
  var isHolding: Bool { pending != nil || growing }

  override var state: UIGestureRecognizer.State {
    didSet {
      switch state {
      case .began:
        pending?.cancel()
        pending = nil
        growing = false
      case .failed, .cancelled:
        endPress()
      default:
        break
      }
    }
  }

  override var isEnabled: Bool {
    didSet {
      if !isEnabled { endPress() }
    }
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    activeTouchRecognizers = touches.flatMap { $0.gestureRecognizers ?? [] }
    super.touchesBegan(touches, with: event)
    guard state == .possible, !isHolding else { return }
    let work = DispatchWorkItem { [weak self] in
      guard let self, self.state == .possible else { return }
      self.pending = nil
      self.growing = true
      self.pressed?(true)
    }
    pending = work
    // Timed from when the touch reaches the app, as UIKit's own press is.
    DispatchQueue.main.asyncAfter(deadline: .now() + HoldMenuPressGrow.restBeforePress, execute: work)
  }

  override func reset() {
    super.reset()
    activeTouchRecognizers = []
    endPress()
  }

  private func endPress() {
    pending?.cancel()
    pending = nil
    guard growing else { return }
    growing = false
    pressed?(false)
  }
}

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

  /// UIKit's soft shadow, cast from the view's own pixels, outermost first.
  var shadows: [HoldMenuShadow] { HoldMenuShadow.current }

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

/// Secondary-click recognizer that cancels competing touch/press recognizers at touch-down so
/// inner Pressables never fire on trackpad or mouse right-click.
private final class SecondaryClickRecognizer: UITapGestureRecognizer {
  var onSecondaryTouchDown: (([UIGestureRecognizer]) -> Void)?
  private(set) var activeTouchRecognizers: [UIGestureRecognizer] = []

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    if event.buttonMask.contains(.secondary) {
      let recognizers = touches.flatMap { $0.gestureRecognizers ?? [] }
      activeTouchRecognizers = recognizers
      onSecondaryTouchDown?(recognizers)
    }
    super.touchesBegan(touches, with: event)
  }

  override func reset() {
    super.reset()
    activeTouchRecognizers = []
  }
}
