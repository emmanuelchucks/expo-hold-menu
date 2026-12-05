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
/// Owns long-press & secondary-click recognition, size-clamped press shrink, touch/gesture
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
      guard oldValue != menuId else { return }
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
    content.bounds = bounds
    content.center = CGPoint(x: bounds.midX, y: bounds.midY)
    inner.frame = content.bounds
  }

  override func willMove(toWindow newWindow: UIWindow?) {
    super.willMove(toWindow: newWindow)
    guard newWindow == nil else { return }
    teardownImmediately()
  }

  private func clearKeyboardObserver() {
    if let observer = keyboardHideObserver {
      NotificationCenter.default.removeObserver(observer)
      keyboardHideObserver = nil
    }
  }

  /// Named through the app's own `Localizable.strings` (key "Show Menu"), so apps translate it the iOS way.
  override var accessibilityCustomActions: [UIAccessibilityCustomAction]? {
    get {
      guard !disabled else { return super.accessibilityCustomActions }
      let openAction = UIAccessibilityCustomAction(
        name: NSLocalizedString("Show Menu", comment: "VoiceOver action to open the hold menu")
      ) { [weak self] _ in
        self?.openProgrammatically() ?? false
      }
      return [openAction] + (super.accessibilityCustomActions ?? [])
    }
    set {
      super.accessibilityCustomActions = newValue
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
      content.layer.removeAllAnimations()
      content.transform = .identity
      content.isHidden = false
    case .waiting(_, _, _, _, let keyboardCap, let hardTimeout):
      cancelActiveRecognizers()
      keyboardCap?.cancel()
      hardTimeout.cancel()
      clearKeyboardObserver()
      resetToResting(emitClose: true)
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
    clearKeyboardObserver()
    switch stage {
    case .resting:
      releaseCoordinator()
      return
    case .waiting(_, _, _, _, let keyboardCap, let hardTimeout):
      keyboardCap?.cancel()
      hardTimeout.cancel()
    case .open(_, let overlay, _):
      overlay.removeNow()
    }
    resetToResting(emitClose: true)
  }

  private func resetToResting(emitClose: Bool) {
    clearKeyboardObserver()
    content.layer.removeAllAnimations()
    content.transform = .identity
    content.isHidden = false
    stage = .resting
    releaseCoordinator()
    if emitClose {
      onClose([:])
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

  private func squeezeTransform() -> CGAffineTransform {
    guard bounds.width > 0, bounds.height > 0, let window else {
      return CGAffineTransform(scaleX: 0.96, y: 0.96)
    }
    let hostView = resolveHostView(in: window)
    let clipInSelf = convert(computeSourceClipRect(in: hostView), from: hostView)
    let visible = bounds.intersection(clipInSelf)
    let visibleSize = visible.isNull || visible.isEmpty ? bounds.size : visible.size
    let longestVisibleSide = max(1, max(visibleSize.width, visibleSize.height))
    let scale = 1 - min(0.04, 12 / longestVisibleSide)
    let pivotY = visible.isNull || visible.isEmpty ? bounds.midY : visible.midY
    let dy = pivotY - bounds.midY
    return CGAffineTransform(translationX: 0, y: dy)
      .scaledBy(x: scale, y: scale)
      .translatedBy(x: 0, y: -dy)
  }

  private func animatePress(_ down: Bool) {
    guard case .resting = stage, !disabled else { return }
    UIView.animate(
      withDuration: hold.minimumPressDuration - HoldRecognizer.restBeforeShrink,
      delay: 0,
      usingSpringWithDamping: 1,
      initialSpringVelocity: 0,
      options: [.allowUserInteraction, .beginFromCurrentState]
    ) {
      self.content.transform = down ? self.squeezeTransform() : .identity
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

  func closeProgrammatically() -> Bool {
    switch stage {
    case .resting:
      return false
    case .waiting(_, _, _, _, let cap, let timeout):
      cap?.cancel()
      timeout.cancel()
      resetToResting(emitClose: true)
      return true
    case .open(_, let overlay, _):
      overlay.close(picked: nil)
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
    guard !disabled, case .resting = stage, let window else { return false }
    guard let token = HoldMenuCoordinator.shared.tryAcquire(owner: self) else { return false }
    coordinatorToken = token

    let hostView = resolveHostView(in: window)
    cancelCompetingRecognizers(touchRecognizers: touchRecognizers, stopAt: hostView)

    let hardTimeout = DispatchWorkItem { [weak self] in
      guard let self, case .waiting(let activeToken, _, _, _, _, _) = self.stage, activeToken == token else {
        return
      }
      self.resetToResting(emitClose: true)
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
      resetToResting(emitClose: true)
      return
    }
    let hostView = resolveHostView(in: window)
    let rtl = UIView.userInterfaceLayoutDirection(for: semanticContentAttribute) == .rightToLeft
    let (offer, sources) = HoldMenuOffer.from(content: menuContent, rtl: rtl)
    if offer.isEmpty {
      resetToResting(emitClose: true)
      return
    }

    if finger != nil {
      UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    }

    let previousFocus = UIAccessibility.focusedElement(using: nil)

    let shownTransform = content.layer.presentation()?.affineTransform() ?? .identity
    content.layer.removeAllAnimations()
    content.transform = shownTransform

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
      resetToResting(emitClose: true)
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

/// Long-press recognizer with a 150 ms rest-before-shrink delay so taps and scroll starts never shrink,
/// capturing all sibling recognizers attached to the active touches for clean cancellation.
private final class HoldRecognizer: UILongPressGestureRecognizer {
  var pressed: ((Bool) -> Void)?
  static let restBeforeShrink: TimeInterval = 0.15
  private(set) var activeTouchRecognizers: [UIGestureRecognizer] = []
  private var shrink: DispatchWorkItem?

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    activeTouchRecognizers = touches.flatMap { $0.gestureRecognizers ?? [] }
    super.touchesBegan(touches, with: event)
    guard state == .possible else { return }
    let work = DispatchWorkItem { [weak self] in
      guard let self, self.state == .possible || self.state == .began else { return }
      self.pressed?(true)
    }
    shrink = work
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.restBeforeShrink, execute: work)
  }

  override func reset() {
    super.reset()
    shrink?.cancel()
    shrink = nil
    activeTouchRecognizers = []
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
