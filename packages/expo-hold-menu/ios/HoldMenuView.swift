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

  var recyclingKey: String? {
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
  /// Casts iOS 18's second press shadow, so `inner`, which the lift captures, casts none.
  private let shade = UIView()
  private let inner = UIView()
  private let hold = HoldRecognizer()
  private let secondaryClick = SecondaryClickRecognizer()
  private var stage: Stage = .resting {
    didSet {
      if case .waiting = stage { return }
      shield?.removeFromSuperview()
      shield = nil
    }
  }
  /// Covers the screen while a hold waits for its menu (its content mounting, the keyboard going down). UIKit's menu
  /// takes the screen the moment its lift begins, and a touch then dismisses it; here a touch ends the hold before
  /// the menu shows, rather than reaching the app and leaving a menu to open after it.
  private var shield: UIControl?
  private var coordinatorToken: UInt64?
  private var keyboardHideObserver: NSObjectProtocol?
  /// When the running press grow would have started from zero, so a release knows its speed.
  private var pressStarted: CFTimeInterval?
  /// The press shadow's layers, outermost first: each casts from the bubble's pixels inside it. Both are outside
  /// `inner`, which the lift captures while the press runs on.
  private var shadowCasters: [(layer: CALayer, shadow: HoldMenuShadow)] {
    HoldMenuShadow.casters([content.layer, shade.layer])
  }

  /// A hold between its start and its menu: its content mounting, the keyboard going down.
  private struct Wait {
    let token: UInt64
    /// The holding finger, in the window, while it's down.
    var finger: CGPoint?
    var content: HoldMenuContentView?
    var keyboardReady: Bool
    var keyboardCap: DispatchWorkItem?
    let hardTimeout: DispatchWorkItem
    /// The window was the key window as the hold began, so another window taking that (an alert) ends it.
    let keyWindow: Bool
    /// `open()`'s answer: the hold's token once its menu is on screen, 0 when the hold ends without one.
    let opened: ((Double) -> Void)?
  }

  private enum Stage {
    case resting
    case waiting(Wait)
    case open(overlay: HoldMenuOverlay, sources: HoldMenuSources)
  }

  /// Set when the row is recycled to another item while its menu is closing, so a pick made for
  /// the previous item is not delivered to the new one.
  private var dropPendingPick = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    _ = HoldMenuKeyboardTracker.shared
    addSubview(content)
    content.addSubview(shade)
    shade.addSubview(inner)
    for (layer, shadow) in shadowCasters { shadow.cast(on: layer) }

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
    shade.frame = content.bounds
    inner.frame = shade.bounds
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
    case .waiting:
      cancelActiveRecognizers()
      resetToResting()
      dropPress()
    case .open(let overlay, _):
      cancelActiveRecognizers()
      dropPendingPick = true
      // The row now shows another item: show it at once, and the old item's copy no longer lands on it.
      content.isHidden = false
      overlay.sourceGone()
    }
  }

  private func teardownImmediately() {
    switch stage {
    case .resting:
      cancelActiveRecognizers()
      clearKeyboardObserver()
      releaseCoordinator()
    case .waiting:
      resetToResting()
    case .open(let overlay, _):
      overlay.removeNow()
      resetToResting()
    }
    dropPress()
  }

  /// Ends a hold whose menu never opened (or isn't open yet) and reports the close.
  private func resetToResting() {
    let wait: Wait? = if case .waiting(let wait) = stage { wait } else { nil }
    wait?.keyboardCap?.cancel()
    wait?.hardTimeout.cancel()
    clearKeyboardObserver()
    content.isHidden = false
    stage = .resting
    releaseCoordinator()
    onClose([:])
    wait?.opened?(0)
  }

  /// A hold that ended before its menu opened: a grown trigger goes back as it does when the
  /// finger lets go early.
  private func abandonHold() {
    resetToResting()
    animatePress(false)
  }

  /// Back to size at once, for a trigger that left the window, shows another item or changed size, or whose press the
  /// lifted copy has taken over.
  private func dropPress() {
    content.layer.removeAllAnimations()
    content.transform = .identity
    for (layer, _) in shadowCasters {
      layer.removeAnimation(forKey: "pressShadow")
      layer.shadowOpacity = 0
    }
    pressStarted = nil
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
    let shades = shadowCasters.map { layer, shadow in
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
      _ = begin(finger: point, touched: true, touchRecognizers: hold.activeTouchRecognizers)
    case (.changed, .waiting(var wait)) where wait.finger != nil:
      wait.finger = point
      stage = .waiting(wait)
    case (.changed, .open(let overlay, _)):
      overlay.track(recognizer.location(in: overlay))
    case (.ended, .waiting(var wait)), (.cancelled, .waiting(var wait)):
      wait.finger = nil
      stage = .waiting(wait)
    case (.ended, .open(let overlay, _)):
      overlay.letGo(at: recognizer.location(in: overlay))
    case (.cancelled, .open(let overlay, _)), (.failed, .open(let overlay, _)):
      overlay.letGo(at: nil)
    default:
      break
    }
  }

  @objc private func clicked() {
    _ = begin(finger: nil, touched: true, touchRecognizers: secondaryClick.activeTouchRecognizers)
  }

  // MARK: - Public Imperative Entrypoints

  /// `opened` is called once: with the hold's token as the menu shows (after `onOpen`), 0 if no menu opens.
  func openProgrammatically(_ opened: @escaping (Double) -> Void) {
    if !begin(finger: nil, touched: false, touchRecognizers: [], opened: opened) {
      opened(0)
    }
  }

  /// Ends a press or a hold, or closes the menu. Returns the token of the menu it closes, or of one already closing,
  /// whose `onClose` then ends it (JS waits for that); 0 when no menu was on screen. Not animated, the menu is gone and
  /// its close reported (after a pick already made) on return.
  func closeProgrammatically(animated: Bool = true) -> Double {
    switch stage {
    case .resting:
      if hold.isHolding { cancelActiveRecognizers() }
      return 0
    case .waiting:
      abandonHold()
      return 0
    case .open(let overlay, _):
      let token = Double(coordinatorToken ?? 0)
      if animated {
        overlay.close(picked: nil)
      } else {
        overlay.finish()
      }
      return token
    }
  }

  /// Called when the `<HoldMenu.Content>` mounted for this hold reaches the window.
  func contentArrived(_ view: HoldMenuContentView) {
    guard case .waiting(var wait) = stage, view.token == Double(wait.token) else { return }
    wait.content = view
    stage = .waiting(wait)
    if wait.keyboardReady {
      presentIfReady(expectedToken: wait.token)
    }
  }

  // MARK: - Hold Lifecycle

  /// A hold starts only where its menu would be seen (`showsToUser(in:)`), and, unless a touch on the trigger started it,
  /// in the key window: an `open()` or a screen reader's action once an alert, which has a window of its own, is up
  /// would otherwise open a menu under it.
  private func begin(
    finger: CGPoint?,
    touched: Bool,
    touchRecognizers: [UIGestureRecognizer],
    opened: ((Double) -> Void)? = nil
  ) -> Bool {
    guard case .resting = stage, let window, showsToUser(in: window), touched || window.isKeyWindow else { return false }
    let token = HoldMenuCoordinator.shared.acquire(owner: self)
    coordinatorToken = token

    let hostView = resolveHostView(in: window)
    cancelCompetingRecognizers(touchRecognizers: touchRecognizers, stopAt: hostView)

    let hardTimeout = DispatchWorkItem { [weak self] in
      guard let self, case .waiting(let wait) = self.stage, wait.token == token else { return }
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
      Wait(
        token: token,
        finger: finger,
        content: nil,
        keyboardReady: keyboardReady,
        keyboardCap: keyboardCap,
        hardTimeout: hardTimeout,
        keyWindow: window.isKeyWindow,
        opened: opened
      )
    )
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.presentTimeout, execute: hardTimeout)
    let shield = UIControl(frame: hostView.bounds)
    shield.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    shield.isAccessibilityElement = false
    shield.addAction(UIAction { [weak self] _ in _ = self?.closeProgrammatically() }, for: .touchDown)
    hostView.addSubview(shield)
    self.shield = shield
    if finger == nil, hold.isHolding {
      // A finger already resting on the trigger doesn't drive this menu; its grow carries on into the lift.
      cancelActiveRecognizers()
    }
    // Emit onHoldStart on the next main-queue turn when a touch hold just cancelled competing
    // recognizers so React Native delivers touchCancel (clearing inner Pressable highlights)
    // before the JS present() commit snapshots the bubble.
    if finger != nil {
      DispatchQueue.main.async { [weak self] in
        guard let self, case .waiting(let wait) = self.stage, wait.token == token else { return }
        self.onHoldStart(["token": Double(token)])
      }
    } else {
      onHoldStart(["token": Double(token)])
    }
    return true
  }

  private func markKeyboardReady(expectedToken: UInt64) {
    guard case .waiting(var wait) = stage, wait.token == expectedToken, !wait.keyboardReady else { return }
    wait.keyboardCap?.cancel()
    clearKeyboardObserver()
    wait.keyboardReady = true
    wait.keyboardCap = nil
    stage = .waiting(wait)
    if wait.content != nil {
      DispatchQueue.main.async { [weak self] in self?.presentIfReady(expectedToken: expectedToken) }
    }
  }

  /// The trigger is on the screen the user sees, as Android's hold asks of its window: its scene in the foreground and
  /// active, the trigger and every view it's in shown (by UIKit's hit-testing rule), and no view controller presented
  /// over it (a `<Modal>`). Otherwise the menu would draw over what covers it, or open unseen in the background to be
  /// found open when the app comes back.
  private func showsToUser(in window: UIWindow) -> Bool {
    guard window.windowScene?.activationState == .foregroundActive else { return false }
    var view: UIView? = self
    while let shown = view {
      if shown.isHidden || shown.alpha < 0.01 { return false }
      view = shown.superview
    }
    var top = window.rootViewController
    while let presented = top?.presentedViewController { top = presented }
    guard let top, top !== window.rootViewController else { return true }
    return top.viewIfLoaded.map { isDescendant(of: $0) } ?? false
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
    guard case .waiting(let wait) = stage, wait.token == expectedToken, wait.keyboardReady,
      let menuContent = wait.content
    else { return }
    let finger = wait.finger
    wait.keyboardCap?.cancel()
    wait.hardTimeout.cancel()
    clearKeyboardObserver()

    // What took the screen while the hold waited (the app went to the background, a `<Modal>` or an alert came up).
    guard let window, showsToUser(in: window), !wait.keyWindow || window.isKeyWindow else {
      resetToResting()
      dropPress()
      return
    }
    let hostView = resolveHostView(in: window)
    let rtl = effectiveUserInterfaceLayoutDirection == .rightToLeft
    let (offer, sources) = HoldMenuSources.read(content: menuContent, rtl: rtl)
    if offer.isEmpty {
      abandonHold()
      return
    }

    if finger != nil {
      UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    }

    let previousFocus = UIAccessibility.focusedElement(using: nil)

    let frame = convert(bounds, to: hostView)
    let sourceTransform = sourceLinearTransform(to: hostView)
    let sourceClip = computeSourceClipRect(in: hostView)
    let fingerInHost = finger.map { window.convert($0, to: hostView) }
    guard let (picture, listPicture) = Self.capturePictures(of: inner, scale: window.screen.scale) else {
      abandonHold()
      return
    }

    let overlay = HoldMenuOverlay(
      hostView: hostView,
      window: window,
      sourceTraitCollection: traitCollection,
      picture: picture,
      listPicture: listPicture,
      listHome: self,
      from: frame,
      sourceClip: sourceClip,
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

    // The press grows on while the capture and the overlay are made (the render server runs it), so it's read
    // only now, as the overlay takes over in this same commit, and the lift carries on from it.
    let pressed = content.layer.presentation()?.affineTransform() ?? content.transform
    let pressShadow = content.layer.presentation()?.shadowOpacity ?? content.layer.shadowOpacity
    dropPress()
    hostView.addSubview(overlay)
    content.isHidden = true
    dropPendingPick = false
    stage = .open(overlay: overlay, sources: sources)
    overlay.open(pressed: pressed, shadow: pressShadow)
    onOpen([:])
    wait.opened?(Double(wait.token))
  }

  private func overlayClosed(_ picked: HoldMenuPick?) {
    let sources: HoldMenuSources? = if case .open(_, let sources) = stage { sources } else { nil }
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

  /// Two copies of `view`: the overlay's, and the one that returns inside the list. The second is taken from what the
  /// first one's capture put on screen (no second render), or shares its images.
  private static func capturePictures(of view: UIView, scale: CGFloat) -> (UIView, UIView)? {
    let size = view.bounds.size
    guard size.width > 0, size.height > 0 else { return nil }
    let pixels: CGFloat = 4096
    if max(size.width, size.height) * scale <= pixels {
      guard let picture = view.snapshotView(afterScreenUpdates: true),
        let again = view.snapshotView(afterScreenUpdates: false)
      else { return nil }
      return (picture, again)
    }
    // At most four strips of at most 4096 px: a trigger too tall for that at full resolution is drawn at the
    // resolution that fits, since it's shown whole and so that much smaller.
    let count = Int(min(4, ceil(size.height * scale / pixels)))
    let stripHeight = ceil(size.height / CGFloat(count))
    let drawScale = min(scale, pixels / stripHeight, pixels / size.width)
    let container = UIView(frame: CGRect(origin: .zero, size: size))
    let again = UIView(frame: container.frame)
    for index in 0..<count {
      let top = CGFloat(index) * stripHeight
      let part = CGRect(x: 0, y: top, width: size.width, height: min(stripHeight, size.height - top))
      let strip: UIView
      let stripAgain: UIView
      if drawScale < scale {
        let format = UIGraphicsImageRendererFormat.preferred()
        format.scale = drawScale
        let drawn = CGRect(origin: CGPoint(x: 0, y: -part.minY), size: size)
        let image = UIGraphicsImageRenderer(size: part.size, format: format).image { _ in
          _ = view.drawHierarchy(in: drawn, afterScreenUpdates: index == 0)
        }
        strip = UIImageView(image: image)
        stripAgain = UIImageView(image: image)
      } else {
        guard let snap = view.resizableSnapshotView(from: part, afterScreenUpdates: index == 0, withCapInsets: .zero),
          let snapAgain = view.resizableSnapshotView(from: part, afterScreenUpdates: false, withCapInsets: .zero)
        else { return nil }
        strip = snap
        stripAgain = snapAgain
      }
      strip.frame = part
      stripAgain.frame = part
      container.addSubview(strip)
      again.addSubview(stripAgain)
    }
    return (container, again)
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
