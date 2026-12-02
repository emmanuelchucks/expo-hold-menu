import ExpoModulesCore
import UIKit
import UIKit.UIGestureRecognizerSubclass

/// Native iOS wrapper around the wrapped item (powers both <HoldMenu> and <HoldSurface>).
/// Owns long-press & secondary-click recognition, press-shrink, full ancestor gesture cancellation,
/// React Native touch cancellation, two-gate readiness, bounded strip snapshots, and overlay lifecycle.
final class HoldMenuView: ExpoView {
  private static let atRestCap: TimeInterval = 0.15
  private static let lazyMenuTimeout: TimeInterval = 1.0
  private static let pressedScale: CGFloat = 0.96
  private static var warnedMissingTouchHandler = false

  let onHoldStart = EventDispatcher()
  let onOpen = EventDispatcher()
  let onPick = EventDispatcher()
  let onClose = EventDispatcher()
  let onEmojiKeyboard = EventDispatcher()
  let onFingerMove = EventDispatcher()
  let onFingerRelease = EventDispatcher()

  var itemKey: String = "" {
    didSet {
      guard oldValue != itemKey else { return }
      handleRecycle()
    }
  }
  var alignRight: Bool = false
  var rtl: Bool = false
  var disabled: Bool = false {
    didSet {
      hold.isEnabled = !disabled
      secondaryClick.isEnabled = !disabled
    }
  }
  var lazyMenu: Bool = false
  var headless: Bool = false
  var hideSourceWhileHeld: Bool = false
  var trackFinger: Bool = false
  var hapticsEnabled: Bool = true
  var canPauseKeyboard: Bool = false
  var declarativePayload: HoldMenuPayloadRecord?

  private let content = UIView()
  private let inner = UIView()
  private let hold = HoldRecognizer()
  private let secondaryClick = UITapGestureRecognizer()
  private var stage: Stage = .resting
  private var coordinatorToken: UInt64?
  private var activeItemKey: String = ""

  private enum Stage {
    case resting
    case waiting(
      holdToken: UInt64,
      finger: CGPoint?,
      payload: HoldMenuPayloadRecord?,
      atRestReady: Bool,
      atRestCap: DispatchWorkItem?,
      hardTimeout: DispatchWorkItem
    )
    case headlessActive(holdToken: UInt64, finger: CGPoint?)
    case open(holdToken: UInt64, overlay: HoldMenuOverlay)
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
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
    addGestureRecognizer(secondaryClick)
  }

  deinit {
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
    teardownImmediately(reason: "cancelled")
  }

  private func handleRecycle() {
    switch stage {
    case .resting:
      content.layer.removeAllAnimations()
      content.transform = .identity
      content.isHidden = false
    case .waiting(_, _, _, _, let atRestCap, let hardTimeout):
      atRestCap?.cancel()
      hardTimeout.cancel()
      resetToResting(reason: "cancelled")
    case .headlessActive:
      resetToResting(reason: "cancelled")
    case .open(_, let overlay):
      overlay.close(picked: nil, fade: true)
    }
  }

  private func teardownImmediately(reason: String) {
    switch stage {
    case .resting:
      releaseCoordinator()
      return
    case .waiting(_, _, _, _, let atRestCap, let hardTimeout):
      atRestCap?.cancel()
      hardTimeout.cancel()
    case .headlessActive:
      break
    case .open(_, let overlay):
      overlay.removeNow()
    }
    resetToResting(reason: reason)
  }

  private func resetToResting(reason: String?) {
    content.layer.removeAllAnimations()
    content.transform = .identity
    content.isHidden = false
    stage = .resting
    releaseCoordinator()
    let closingKey = activeItemKey.isEmpty ? itemKey : activeItemKey
    activeItemKey = ""
    if let reason {
      onClose(["itemKey": closingKey, "reason": reason])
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

  private func squeezeTransform(scale: CGFloat) -> CGAffineTransform {
    guard bounds.height > 0, let window else {
      return CGAffineTransform(scaleX: scale, y: scale)
    }
    let hostView = resolveHostView(in: window)
    let clipInSelf = convert(computeSourceClipRect(in: hostView), from: hostView)
    let visible = bounds.intersection(clipInSelf)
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
      self.content.transform = down ? self.squeezeTransform(scale: Self.pressedScale) : .identity
    }
  }

  @objc private func held(_ recognizer: UILongPressGestureRecognizer) {
    let point = recognizer.location(in: nil)
    switch (recognizer.state, stage) {
    case (.began, _):
      _ = begin(finger: point)
    case (.changed, .waiting(let token, .some(_), let payload, let atRestReady, let cap, let timeout)):
      stage = .waiting(
        holdToken: token, finger: point, payload: payload,
        atRestReady: atRestReady, atRestCap: cap, hardTimeout: timeout
      )
    case (.changed, .headlessActive(let token, _)):
      stage = .headlessActive(holdToken: token, finger: point)
      if trackFinger { onFingerMove(["x": point.x, "y": point.y]) }
    case (.changed, .open(_, let overlay)):
      overlay.track(recognizer.location(in: overlay))
    case (.ended, .waiting(let token, _, let payload, let atRestReady, let cap, let timeout)),
      (.cancelled, .waiting(let token, _, let payload, let atRestReady, let cap, let timeout)):
      stage = .waiting(
        holdToken: token, finger: nil, payload: payload,
        atRestReady: atRestReady, atRestCap: cap, hardTimeout: timeout
      )
    case (.ended, .headlessActive):
      onFingerRelease(["x": point.x, "y": point.y])
      resetToResting(reason: "dismissed")
    case (.cancelled, .headlessActive), (.failed, .headlessActive):
      onFingerRelease(["x": NSNull(), "y": NSNull()])
      resetToResting(reason: "cancelled")
    case (.ended, .open(_, let overlay)):
      overlay.letGo(at: recognizer.location(in: overlay))
    case (.cancelled, .open(_, let overlay)), (.failed, .open(_, let overlay)):
      overlay.letGo(at: nil)
    default:
      break
    }
  }

  @objc private func clicked() {
    _ = begin(finger: nil)
  }

  // MARK: - Public Imperative & Prop Entrypoints

  func openProgrammatically() -> Bool {
    begin(finger: nil)
  }

  func closeProgrammatically() -> Bool {
    switch stage {
    case .resting:
      return false
    case .waiting(_, _, _, _, let cap, let timeout):
      cap?.cancel()
      timeout.cancel()
      resetToResting(reason: "dismissed")
      return true
    case .headlessActive:
      resetToResting(reason: "dismissed")
      return true
    case .open(_, let overlay):
      overlay.close(picked: nil)
      return true
    }
  }

  func cancelHold() {
    switch stage {
    case .waiting(_, _, _, _, let cap, let timeout):
      cap?.cancel()
      timeout.cancel()
      resetToResting(reason: "cancelled")
    case .headlessActive:
      resetToResting(reason: "cancelled")
    case .resting, .open:
      break
    }
  }

  func typeEmoji() {
    if case .open(_, let overlay) = stage {
      overlay.typeEmoji()
    }
  }

  func setAtRest(_ atRest: Bool) {
    guard atRest,
      case .waiting(let token, let finger, let payload, false, let cap, let timeout) = stage
    else { return }
    cap?.cancel()
    stage = .waiting(
      holdToken: token, finger: finger, payload: payload,
      atRestReady: true, atRestCap: nil, hardTimeout: timeout
    )
    if payload != nil {
      DispatchQueue.main.async { [weak self] in self?.presentIfReady(expectedToken: token) }
    }
  }

  func setMenuPayload(_ payload: HoldMenuPayloadRecord) {
    guard case .waiting(let token, let finger, _, let atRestReady, let existingCap, let timeout) = stage
    else { return }
    // Verify payload belongs to this hold (or accepts declarative payload with token == 0).
    if payload.token != 0 && UInt64(payload.token) != token { return }
    if atRestReady {
      existingCap?.cancel()
      stage = .waiting(
        holdToken: token, finger: finger, payload: payload,
        atRestReady: true, atRestCap: nil, hardTimeout: timeout
      )
      DispatchQueue.main.async { [weak self] in self?.presentIfReady(expectedToken: token) }
    } else {
      let cap = existingCap ?? DispatchWorkItem { [weak self] in
        self?.presentIfReady(expectedToken: token)
      }
      stage = .waiting(
        holdToken: token, finger: finger, payload: payload,
        atRestReady: false, atRestCap: cap, hardTimeout: timeout
      )
      if existingCap == nil {
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.atRestCap, execute: cap)
      }
    }
  }

  // MARK: - Hold Lifecycle

  private func begin(finger: CGPoint?) -> Bool {
    guard !disabled, case .resting = stage, let window else { return false }
    guard let token = HoldMenuCoordinator.shared.tryAcquire(owner: self) else { return false }
    coordinatorToken = token
    activeItemKey = itemKey

    cancelReactNativeTouch()
    cancelAncestorRecognizers()
    if finger != nil && hapticsEnabled {
      UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    }

    let frame = convert(bounds, to: window)
    if headless {
      stage = .headlessActive(holdToken: token, finger: finger)
      if hideSourceWhileHeld { content.isHidden = true }
      onHoldStart([
        "itemKey": itemKey,
        "token": Double(token),
        "frame": [
          "x": Double(frame.minX),
          "y": Double(frame.minY),
          "width": Double(frame.width),
          "height": Double(frame.height),
        ],
      ])
      return true
    }

    let initialPayload = lazyMenu ? nil : declarativePayload
    let hardTimeout = DispatchWorkItem { [weak self] in
      guard let self, case .waiting(let activeToken, _, _, _, _, _) = self.stage, activeToken == token else {
        return
      }
      #if DEBUG
      NSLog("[expo-hold-menu] getMenu() did not resolve within 1.0s for itemKey='\(self.itemKey)'; aborting hold.")
      #endif
      self.resetToResting(reason: "cancelled")
    }

    var atRestCap: DispatchWorkItem?
    if initialPayload != nil {
      let cap = DispatchWorkItem { [weak self] in self?.presentIfReady(expectedToken: token) }
      atRestCap = cap
      DispatchQueue.main.asyncAfter(deadline: .now() + Self.atRestCap, execute: cap)
    }

    stage = .waiting(
      holdToken: token,
      finger: finger,
      payload: initialPayload,
      atRestReady: false,
      atRestCap: atRestCap,
      hardTimeout: hardTimeout
    )
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.lazyMenuTimeout, execute: hardTimeout)

    onHoldStart([
      "itemKey": itemKey,
      "token": Double(token),
      "frame": [
        "x": Double(frame.minX),
        "y": Double(frame.minY),
        "width": Double(frame.width),
        "height": Double(frame.height),
      ],
    ])
    return true
  }

  private func resolveHostView(in window: UIWindow) -> UIView {
    var responder: UIResponder? = next
    while let current = responder {
      if let vc = current as? UIViewController,
        vc.presentingViewController != nil,
        let view = vc.view
      {
        return view
      }
      responder = current.next
    }
    return window
  }

  private func presentIfReady(expectedToken: UInt64) {
    guard case .waiting(let token, let finger, let payload, _, let cap, let timeout) = stage,
      token == expectedToken,
      let payload
    else { return }
    cap?.cancel()
    timeout.cancel()

    guard let window else {
      resetToResting(reason: "cancelled")
      return
    }
    let hostView = resolveHostView(in: window)

    let offer = HoldMenuOffer.from(payload: payload, alignRight: alignRight, rtl: rtl)
    if offer.isEmpty {
      resetToResting(reason: "cancelled")
      return
    }

    let shownTransform = content.layer.presentation()?.affineTransform() ?? .identity
    content.layer.removeAllAnimations()
    content.transform = shownTransform

    let frame = convert(bounds, to: hostView)
    let sourceClip = computeSourceClipRect(in: hostView)
    let fingerInHost = finger.map { window.convert($0, to: hostView) }
    let stripLimit = floor(4096 / max(1, window.screen.scale))
    // Cap capture only at truly extreme heights (> 4 strips, ~8,192 pt at 2x) while always covering
    // at least everything currently visible on screen plus the top slice needed by `cut`.
    let neededHeight = max(
      ceil(hostView.bounds.height / CGFloat(HoldMenuLayoutOptions.default.minScale)),
      max(0, -frame.minY) + hostView.bounds.height
    )
    let hardCap = stripLimit * 4
    let maxCaptureHeight: CGFloat? = frame.height > hardCap ? min(hardCap, max(neededHeight, stripLimit)) : nil

    guard let picture = Self.capturePicture(
      of: inner,
      scale: window.screen.scale,
      maxHeight: maxCaptureHeight,
      window: window
    ) else {
      resetToResting(reason: "cancelled")
      return
    }

    let overlay = HoldMenuOverlay(
      hostView: hostView,
      window: window,
      picture: picture,
      from: frame,
      sourceClip: sourceClip,
      shownTransform: shownTransform,
      offer: offer,
      finger: fingerInHost
    )
    overlay.restingFrame = { [weak self, weak hostView] in
      guard let self, let hostView else { return nil }
      return self.convert(self.bounds, to: hostView)
    }
    overlay.restingClip = { [weak self, weak hostView] in
      guard let self, let hostView else { return nil }
      return self.computeSourceClipRect(in: hostView)
    }
    overlay.onFading = { [weak self] in self?.content.isHidden = false }
    overlay.onLanded = { [weak self] in self?.content.isHidden = false }
    overlay.onCommitEmoji = { [weak self] emoji in
      guard let self else { return }
      let key = self.activeItemKey.isEmpty ? self.itemKey : self.activeItemKey
      self.onPick(["itemKey": key, "kind": "emoji", "emoji": emoji])
    }
    overlay.onClosed = { [weak self] picked in self?.overlayClosed(picked) }
    if canPauseKeyboard {
      overlay.onWantsEmojiKeyboard = { [weak self] in
        guard let self else { return }
        self.onEmojiKeyboard(["itemKey": self.itemKey])
      }
    }

    hostView.addSubview(overlay)
    content.isHidden = true
    content.transform = .identity
    stage = .open(holdToken: token, overlay: overlay)
    overlay.open()
    onOpen(["itemKey": itemKey])

    if let after = HoldMenuDebugHooks.closeNextAfter {
      HoldMenuDebugHooks.closeNextAfter = nil
      DispatchQueue.main.asyncAfter(deadline: .now() + after) { [weak overlay] in
        overlay?.close(picked: nil)
      }
    }
  }

  private func overlayClosed(_ picked: HoldMenuPick?) {
    content.isHidden = false
    stage = .resting
    releaseCoordinator()
    let closingKey = activeItemKey.isEmpty ? itemKey : activeItemKey
    activeItemKey = ""
    switch picked {
    case .emoji:
      // `onPick` for emoji already fired at close-start via `onCommitEmoji`.
      onClose(["itemKey": closingKey, "reason": "picked"])
    case .action(let id):
      onPick(["itemKey": closingKey, "kind": "action", "id": id])
      onClose(["itemKey": closingKey, "reason": "picked"])
    case .more:
      onPick(["itemKey": closingKey, "kind": "more"])
      onClose(["itemKey": closingKey, "reason": "picked"])
    case nil:
      onClose(["itemKey": closingKey, "reason": "dismissed"])
    }
  }

  // MARK: - Bounded Strip Snapshot

  /// Captures `view` in vertical strips of at most 4,096 px (safely under UIKit's 8,192 px blanking limit).
  /// For ultra-tall items (`maxHeight` set), captures only the top slice needed by `cut` to bound memory.
  /// Also accounts for single-flipped ancestor transforms (e.g. hand-inverted containers).
  private static func capturePicture(
    of view: UIView,
    scale: CGFloat,
    maxHeight: CGFloat?,
    window: UIWindow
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

    // Check if the net transform to the window flips vertically (odd number of scaleY: -1 ancestors).
    let p0 = view.convert(CGPoint(x: 0, y: 0), to: window)
    let p1 = view.convert(CGPoint(x: 0, y: 10), to: window)
    if p1.y < p0.y {
      result.transform = CGAffineTransform(scaleX: 1, y: -1)
    }
    return result
  }

  // MARK: - Ancestor Gesture & React Native Touch Cancellation

  /// Cancels all currently enabled ancestor gesture recognizers other than ours (covering scroll pans,
  /// RNGH Swipeable, bottom-sheet pans, and iOS 26 interactive pop gestures) and restores only the
  /// exact ones we disabled, so intentionally disabled app gestures stay disabled.
  private func cancelAncestorRecognizers() {
    var disabledByUs: [UIGestureRecognizer] = []
    var current = superview
    while let view = current {
      if let recognizers = view.gestureRecognizers {
        for recognizer in recognizers where recognizer !== hold && recognizer !== secondaryClick && recognizer.isEnabled {
          recognizer.isEnabled = false
          disabledByUs.append(recognizer)
        }
      }
      current = view.superview
    }
    for recognizer in disabledByUs {
      recognizer.isEnabled = true
    }
  }

  /// Cancels React Native's in-flight JS touch on the nearest surface so inner pressables never fire
  /// on finger lift. Uses React Native's own RCTSurfaceTouchHandler class (same documented pattern as
  /// expo-router's LinkPreviewNativeView and react-native-gesture-handler).
  private func cancelReactNativeTouch() {
    guard let handlerClass = NSClassFromString("RCTSurfaceTouchHandler") else {
      #if DEBUG
      if !Self.warnedMissingTouchHandler {
        Self.warnedMissingTouchHandler = true
        NSLog("[expo-hold-menu] RCTSurfaceTouchHandler not found; inner pressables may fire on release.")
      }
      #endif
      return
    }
    var view: UIView? = self
    while let current = view {
      if let handler = current.gestureRecognizers?.first(where: { $0.isKind(of: handlerClass) }) {
        if handler.isEnabled {
          handler.isEnabled = false
          handler.isEnabled = true
        }
        return
      }
      view = current.superview
    }
  }
}

/// Long-press recognizer with a 150 ms rest-before-shrink delay so taps and scroll starts never shrink.
private final class HoldRecognizer: UILongPressGestureRecognizer {
  var pressed: ((Bool) -> Void)?
  static let restBeforeShrink: TimeInterval = 0.15
  private var shrink: DispatchWorkItem?

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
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
    pressed?(false)
  }
}
