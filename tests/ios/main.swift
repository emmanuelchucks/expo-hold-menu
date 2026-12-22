// Overlay touch test: opens a real HoldMenuOverlay on a simulator and, at moments through the open, hit-tests a
// grid over the screen. Every touch must land on something that acts (an emoji, a row, the dismiss behind) or on a
// drawn surface (the glass or the panel's material), never on a view that swallows it and leaves the menu open.
// An emoji or a row must be where the touch is on screen (mid-spring, not where it will rest), and an emoji only
// once it's drawn. Then menus are followed frame by frame from the open through the close: the reaction bar is the
// message's, so it must move with the copy (its corner on the copy's aligned top corner, shrinking about it on iOS 18)
// and nothing of it may be drawn over the copy, whether the list clips the copy's top, the copy rests at the top of the
// screen, the actions sit beside it (landscape), its row is recycled mid-close, or the close comes mid-lift. Then
// menus opened with the keyboard up, whose row moves as it leaves (gliding, in one jump, or frame by frame): the copy
// must move as one spring does, come to rest where a menu opened on the row's last place rests, and, however early the
// close, be handed back over the row once the keyboard is down. Then the
// `+` emoji keyboard is put away without a pick and Reply picked while it goes down: the pick must be handed back only
// once the keyboard is down. Prints one line per check and "PASS" or "FAIL", then exits 0 or 1. Built and run by
// `run.sh`.
import UIKit

@main
enum Main {
  static func main() {
    UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(App.self))
  }
}

final class App: UIResponder, UIApplicationDelegate {
  func application(
    _ application: UIApplication, configurationForConnecting session: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    let config = UISceneConfiguration(name: nil, sessionRole: session.role)
    config.delegateClass = Scene.self
    return config
  }
}

final class Scene: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
    guard let windowScene = scene as? UIWindowScene else { return }
    let window = UIWindow(windowScene: windowScene)
    window.rootViewController = UIViewController()
    window.makeKeyAndVisible()
    self.window = window
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { OverlayTouchTest(window: window).run() }
  }
}

/// Prints a line and keeps it in the app's tmp/overlay-touch-test.log, for simulators whose launcher shows no output.
func say(_ line: String) {
  print(line)
  fflush(stdout)
  let url = FileManager.default.temporaryDirectory.appendingPathComponent("overlay-touch-test.log")
  let old = (try? String(contentsOf: url, encoding: .utf8)) ?? ""
  try? (old + line + "\n").write(to: url, atomically: true, encoding: .utf8)
}

final class OverlayTouchTest {
  private let window: UIWindow
  private var host: UIView { window.rootViewController!.view }
  private var overlay: HoldMenuOverlay?
  private var failed = false

  init(window: UIWindow) { self.window = window }

  private let emojis = ["👍", "❤️", "😂", "😮", "😢", "🙏"]

  /// A sent bubble near the bottom (right-aligned), and a received one near the top; a short sent bubble with a
  /// menu taller than the screen (its rows scroll below it), and a received bubble taller than the screen (shown
  /// whole, the rows over its end).
  private let cases: [(name: String, frame: CGRect, alignRight: Bool, rows: Int)] = [
    ("sent", CGRect(x: 0, y: 0, width: 139, height: 84), true, 4),
    ("received", CGRect(x: 0, y: 0, width: 300, height: 120), false, 4),
    ("long menu", CGRect(x: 0, y: 0, width: 139, height: 44), true, 16),
    ("tall", CGRect(x: 0, y: 0, width: 300, height: 1400), false, 4),
  ]
  /// Each check takes ~30 ms, so they're spaced for the frame clock to keep running between them; the last is at rest.
  private let moments: [TimeInterval] = [0.03, 0.1, 0.17, 0.25, 0.35, 0.5, 1.0]

  func run() {
    try? FileManager.default.removeItem(at: FileManager.default.temporaryDirectory.appendingPathComponent("overlay-touch-test.log"))
    say("iOS \(UIDevice.current.systemVersion), \(Int(host.bounds.width))×\(Int(host.bounds.height)) pt")
    runCase(0)
  }

  private func runCase(_ index: Int) {
    guard index < cases.count else {
      runCloseCase(0)
      return
    }
    let test = cases[index]
    let (overlay, source) = present(test, moreEmoji: .moreReactions(.init(accessibilityLabel: "More", testID: nil)))
    overlay.onClosed = { _ in source.removeFromSuperview() }
    self.overlay = overlay
    let opened = CACurrentMediaTime()
    overlay.open(pressed: .identity, shadow: 0)
    for moment in moments {
      DispatchQueue.main.asyncAfter(deadline: .now() + moment) { [self] in
        check(test.name, at: CACurrentMediaTime() - opened, atRest: moment == moments.last)
      }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + (moments.last ?? 0) + 0.2) { [self] in
      overlay.removeNow()
      source.removeFromSuperview()
      runCase(index + 1)
    }
  }

  private enum Ending { case pick, outside, recycled, recycledLate }

  /// Closes `after` the open (from rest, or mid-lift), each by a pick, a tap outside, or a tap outside whose row is
  /// recycled 60 ms into the return. "shifted" moves up for its menu, "top-clipped" rests with its top 50 pt under the
  /// list's edge, "top row" within 30 pt of the screen's top (both move down for their bar and back up), and "beside"
  /// is a landscape screen whose actions go beside the copy.
  private lazy var closes: [(
    name: String, test: Int, ending: Ending, landscape: Bool, y: CGFloat?, clipTop: CGFloat?, after: TimeInterval
  )] = {
    let top = host.safeAreaInsets.top
    let clipped = (y: top + 80, clipTop: top + 130), topRow = top + 10
    return [
      ("shifted, picked", 0, .pick, false, nil, nil, 1),
      ("shifted, outside", 0, .outside, false, nil, nil, 1),
      ("shifted, outside 120 ms in", 0, .outside, false, nil, nil, 0.12),
      ("top-clipped", 1, .outside, false, clipped.y, clipped.clipTop, 1),
      ("top-clipped, 60 ms in", 1, .outside, false, clipped.y, clipped.clipTop, 0.06),
      ("top-clipped, 120 ms in", 1, .outside, false, clipped.y, clipped.clipTop, 0.12),
      ("top-clipped, 200 ms in", 1, .outside, false, clipped.y, clipped.clipTop, 0.2),
      ("top row", 1, .outside, false, topRow, nil, 1),
      ("top row, 60 ms in", 1, .outside, false, topRow, nil, 0.06),
      ("top row, picked 120 ms in", 1, .pick, false, topRow, nil, 0.12),
      ("top row, 200 ms in", 1, .outside, false, topRow, nil, 0.2),
      ("beside", 0, .pick, true, nil, nil, 1),
      ("recycled mid-close", 0, .recycled, false, nil, nil, 1),
    ]
  }()

  private func runCloseCase(_ index: Int) {
    guard index < closes.count else {
      runMovingCase(0)
      return
    }
    let close = closes[index]
    let landscape = close.landscape ? LandscapeHost(frame: CGRect(x: 0, y: 0, width: 874, height: 402)) : nil
    if let landscape { host.addSubview(landscape) }
    let (overlay, source) = present(
      cases[close.test], moreEmoji: .moreReactions(.init(accessibilityLabel: "More", testID: nil)),
      in: landscape, y: close.y, clipTop: close.clipTop
    )
    let picture = find("copy", in: overlay)
    let bar = emojiGlyphs(in: overlay)[emojis[0]]?.superview?.superview?.superview?.superview
    let glass = bar?.subviews.first { $0 is UIVisualEffectView }
    var follower: CloseFollower?
    overlay.onClosed = { [self] _ in
      follower?.stop()
      if let follower { report(close.name, follower) }
      source.removeFromSuperview()
      landscape?.removeFromSuperview()
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { self.runCloseCase(index + 1) }
    }
    guard let picture, let bar, let glass else {
      failed = true
      say("close \(close.name): the copy or the bar wasn't found")
      overlay.removeNow()
      return
    }
    overlay.open(pressed: .identity, shadow: 0)
    follower = CloseFollower(
      overlay: overlay, copy: picture, bar: bar, glass: glass, alignRight: cases[close.test].alignRight,
      shown: { [self] in shown($0, in: overlay) }, laidOut: { [self] in laidOut($0, in: overlay) },
      opacity: { [self] in opacity($0, in: overlay) }
    )
    DispatchQueue.main.asyncAfter(deadline: .now() + close.after) { [self] in
      if close.landscape, let reply = control("Reply", in: overlay) {
        let rows = shown(reply, in: overlay), copy = shown(picture, in: overlay)
        if rows.maxX > copy.minX && rows.minX < copy.maxX {
          failed = true
          say("close beside: the actions aren't beside the copy (\(NSCoder.string(for: rows)))")
        }
      }
      follower?.closing()
      switch close.ending {
      case .pick: control("Reply", in: overlay)?.sendActions(for: .touchUpInside)
      case .outside: overlay.close(picked: nil)
      case .recycled, .recycledLate:
        overlay.close(picked: nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.06) {
          follower?.recycled = true
          overlay.sourceGone()
        }
      }
    }
  }

  private func report(_ name: String, _ follower: CloseFollower) {
    let wrong = follower.wrong.filter { !$0.closing }.map(\.line).prefix(2)
      + follower.wrong.filter(\.closing).map(\.line).prefix(2)
    if wrong.isEmpty {
      say(String(
        format: "close %@: %d frames open, %d closing, the bar rode with the copy (off by at most %.2f pt), never over it",
        name, follower.frames - follower.closingFrames, follower.closingFrames, follower.worstDrift
      ))
    } else {
      failed = true
      say("close \(name): " + wrong.joined(separator: "; ")
        + (follower.wrong.count > wrong.count ? "; and \(follower.wrong.count - wrong.count) more frames" : ""))
    }
  }

  // MARK: - A row the leaving keyboard moves

  /// How a list follows the keyboard: its end state set inside the keyboard's animation (`keyboardLayoutGuide`,
  /// react-native-keyboard-controller's chat list), in one jump some frames later (React Native's
  /// `KeyboardAvoidingView`, which hides without its layout animation), or by a value of its own each frame.
  private enum Riding: String, CaseIterable { case glide, jump, framed }

  private struct Moving {
    let name: String, riding: Riding, test: Int, from: CGFloat, by: CGFloat, clipTop: CGFloat?
    /// When it closes, and how; nil once at rest.
    let after: TimeInterval, ending: Ending
  }

  /// The newest message (its menu needs the room below, so it rests far above its row), one near the top (it moves all
  /// the way with its row), one that comes out from under the list's top edge, and a tall one, each at rest and closed
  /// early.
  private lazy var movings: [Moving] = {
    let height = host.bounds.height, top = host.safeAreaInsets.top
    let places: [(name: String, test: Int, from: CGFloat, by: CGFloat, clipTop: CGFloat?)] = [
      ("newest", 2, height * 0.46, height * 0.35, nil),
      ("near the top", 1, top + 90, height * 0.35, nil),
      ("from under the edge", 1, top + 20, height * 0.35, top + 60),
      ("tall", 3, -500, height * 0.35, nil),
    ]
    let closes: [(TimeInterval, Ending)] = [(1.2, .outside), (0.03, .outside), (0.12, .pick), (0.25, .outside), (0.45, .pick), (0.12, .recycled), (0.03, .recycledLate)]
    return places.flatMap { place in
      Riding.allCases.flatMap { riding in
        // Every moment for the newest message, the case a chat meets most; at rest and mid-lift for the others.
        (place.test == 2 ? closes : [closes[0], closes[2]]).map {
          Moving(
            name: "\(place.name), \(riding.rawValue), \($0.1) at \(Int($0.0 * 1000)) ms", riding: riding, test: place.test,
            from: place.from, by: place.by, clipTop: place.clipTop, after: $0.0, ending: $0.1
          )
        }
      }
    }
  }()

  private static let keyboardTime: TimeInterval = 0.45

  private func runMovingCase(_ index: Int) {
    guard index < movings.count else {
      runKeyboardCase()
      return
    }
    let moving = movings[index]
    let test = (cases[moving.test].name, cases[moving.test].frame, cases[moving.test].alignRight, min(4, cases[moving.test].rows))
    // Where a menu opened on the row's last place rests.
    let (still, stillSource) = present(
      test, moreEmoji: .moreReactions(.init(accessibilityLabel: "More", testID: nil)), y: moving.from + moving.by, clipTop: moving.clipTop
    )
    UIView.performWithoutAnimation { still.open(pressed: .identity, shadow: 0) }
    let restingCopy = find("copy", in: still).map { $0.superview!.convert(CGPoint(x: $0.center.x, y: $0.center.y), to: still) } ?? .zero
    still.removeNow()
    stillSource.removeFromSuperview()

    let (overlay, source) = present(
      test, moreEmoji: .moreReactions(.init(accessibilityLabel: "More", testID: nil)), y: moving.from, clipTop: moving.clipTop
    )
    overlay.restingFrame = { source.frame }
    guard let copy = find("copy", in: overlay) else { return }
    var keyboardDown = false
    let follower = MoveFollower(copy: copy) { [self] in shown($0, in: overlay) }
    var wrong: [String] = []
    var picked: HoldMenuPick?
    var recycledAt: CGRect?
    overlay.onClosed = { [self] in
      picked = $0
      follower.stop()
      let last = follower.last
      let gone = moving.ending == .recycled || moving.ending == .recycledLate
      if !gone {
        let off = hypot(last.midX - source.frame.midX, last.midY - source.frame.midY)
        if off > 1.5 { wrong.append(String(format: "handed back %.1f pt off its row", off)) }
        if !keyboardDown { wrong.append("handed back before the keyboard was down") }
        if moving.ending == .pick && picked != .action(0) { wrong.append("lost its pick") }
      } else if let recycledAt, hypot(last.midX - recycledAt.midX, last.midY - recycledAt.midY) > 1 {
        wrong.append("still moved after its row was recycled")
      }
      wrong += follower.jumps
      // The lift's own spring goes a few points past, as UIKit's does; more is another motion.
      let past = follower.past(from: moving.from, to: restingCopy.y), way = abs(moving.by)
      if !gone && past > 6 + way * 0.05 { wrong.append(String(format: "went %.0f pt out of its way", past)) }
      if follower.judged < 8 { wrong.append("only \(follower.judged) frames came on time, too few to judge") }
      if wrong.isEmpty {
        say(String(format: "moving %@: %d frames judged, one motion (at most %.0f pt a frame, %.0f pt past its way)", moving.name, follower.judged, follower.furthest, past))
      } else {
        failed = true
        say("moving \(moving.name): " + wrong.prefix(4).joined(separator: "; "))
      }
      source.removeFromSuperview()
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.runMovingCase(index + 1) }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [self] in
      guard overlay.superview != nil else { return }
      say("moving \(moving.name): never handed back\nFAIL")
      exit(1)
    }
    overlay.open(pressed: .identity, shadow: 0, typing: true)
    ride(source, by: moving.by, moving.riding)
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.keyboardTime) {
      keyboardDown = true
      NotificationCenter.default.post(name: UIResponder.keyboardDidHideNotification, object: nil)
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + moving.after) { [self] in
      if moving.after > 1 {
        let at = shown(copy, in: overlay)
        let off = hypot(at.midX - restingCopy.x, at.midY - restingCopy.y)
        if off > 1 { wrong.append(String(format: "rests %.1f pt from where a menu opened there does", off)) }
        // Carried this far, it still takes touches where it's drawn, and only there.
        self.overlay = overlay
        check("moving \(moving.name)", at: moving.after, atRest: true)
      }
      switch moving.ending {
      case .pick: control("Reply", in: overlay)?.sendActions(for: .touchUpInside)
      case .outside: overlay.close(picked: nil)
      case .recycled, .recycledLate:
        overlay.close(picked: nil)
        // Late: once the return has ended and only the row, or its keyboard, is waited for.
        DispatchQueue.main.asyncAfter(deadline: .now() + (moving.ending == .recycled ? 0.06 : 0.3)) {
          overlay.sourceGone()
          DispatchQueue.main.asyncAfter(deadline: .now() + 0.034) { recycledAt = follower.last }
        }
      }
    }
  }

  private func ride(_ source: UIView, by distance: CGFloat, _ riding: Riding) {
    let end = source.frame.offsetBy(dx: 0, dy: distance), start = source.frame
    switch riding {
    case .glide: UIView.animate(withDuration: Self.keyboardTime, delay: 0, options: .curveEaseOut) { source.frame = end }
    case .jump: DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { source.frame = end }
    case .framed:
      let began = CACurrentMediaTime()
      Timer.scheduledTimer(withTimeInterval: 1.0 / 60, repeats: true) { timer in
        let t = min(1, (CACurrentMediaTime() - began) / Self.keyboardTime)
        source.frame = start.offsetBy(dx: 0, dy: distance * CGFloat(1 - pow(1 - t, 3)))
        if t == 1 { timer.invalidate() }
      }
    }
  }

  private func find(_ identifier: String, in view: UIView) -> UIView? {
    if view.accessibilityIdentifier == identifier { return view }
    return view.subviews.lazy.compactMap { self.find(identifier, in: $0) }.first
  }

  /// The `+` emoji keyboard put away without a pick (the iPad's keyboard key, a hardware keyboard, the responder taken
  /// by the app), then Reply picked at once, while the keyboard is still going down.
  private func runKeyboardCase() {
    // Observed before the overlay is, so it hears that the keyboard is down before the overlay does.
    var keyboardDown = false
    let hid = NotificationCenter.default.addObserver(
      forName: UIResponder.keyboardDidHideNotification, object: nil, queue: .main
    ) { _ in keyboardDown = true }
    let (overlay, source) = present(cases[0], moreEmoji: .emojiKeyboard(.init(accessibilityLabel: "More", testID: nil)))
    let shown = NotificationCenter.default.addObserver(
      forName: UIResponder.keyboardDidShowNotification, object: nil, queue: .main
    ) { [self] _ in
      window.endEditing(true)
      control("Reply", in: overlay)?.sendActions(for: .touchUpInside)
    }
    func end(_ line: String, failing: Bool) {
      NotificationCenter.default.removeObserver(shown)
      NotificationCenter.default.removeObserver(hid)
      if failing { failed = true }
      say(line)
      say(failed ? "FAIL" : "PASS")
      exit(failed ? 1 : 0)
    }
    overlay.onClosed = { picked in
      source.removeFromSuperview()
      let right = picked == .action(0) && keyboardDown
      end("emoji keyboard put away, then Reply: \(String(describing: picked)) handed back "
        + (keyboardDown ? "once the keyboard was down" : "before the keyboard was down"), failing: !right)
    }
    overlay.open(pressed: .identity, shadow: 0)
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { [self] in
      control("More", in: overlay)?.sendActions(for: .touchUpInside)
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 5) {
      end("emoji keyboard: no software keyboard showed (a hardware keyboard is connected?), not run", failing: false)
    }
  }

  /// Presents the overlay over `test`'s bubble in `host` (the window's view by default), at `y` if given, in a list
  /// that shows only from `clipTop` down if given.
  private func present(
    _ test: (name: String, frame: CGRect, alignRight: Bool, rows: Int), moreEmoji: HoldMenuOffer.MoreEmoji,
    in host: UIView? = nil, y: CGFloat? = nil, clipTop: CGFloat? = nil
  ) -> (HoldMenuOverlay, UIView) {
    let host = host ?? self.host
    var bounds = host.bounds
    let safe = host.safeAreaInsets
    var frame = test.frame
    frame.origin.x = test.alignRight ? bounds.width - safe.right - frame.width - 12 : safe.left + 12
    frame.origin.y = y ?? (test.alignRight ? bounds.height - safe.bottom - frame.height - 120 : safe.top + 80)
    if let clipTop { bounds = bounds.divided(atDistance: clipTop, from: .minYEdge).remainder }

    let picture = UIView(frame: CGRect(origin: .zero, size: frame.size))
    picture.backgroundColor = .systemBlue
    picture.layer.cornerRadius = 18
    picture.accessibilityIdentifier = "copy"
    let offer = HoldMenuOffer(
      alignRight: test.alignRight,
      rtl: false,
      testID: nil,
      actionsAccessibilityLabel: nil,
      groups: [
        .init(items: (["Reply", "Copy", "Pin", "Edit"] + (4..<test.rows).map { "Action \($0 + 1)" }).enumerated().map {
          .init(index: $0.offset, title: $0.element, icon: nil, destructive: false, disabled: false, testID: nil)
        }),
        .init(items: [
          .init(index: test.rows, title: "Delete", icon: nil, destructive: true, disabled: false, testID: nil),
        ]),
      ],
      reactions: .init(
        items: emojis.enumerated().map {
          .init(index: $0.offset, emoji: $0.element, selected: false, accessibilityLabel: $0.element, testID: nil)
        },
        accessibilityLabel: nil,
        moreEmoji: moreEmoji
      )
    )
    let source = UIView(frame: frame)
    host.addSubview(source)
    let overlay = HoldMenuOverlay(
      hostView: host,
      window: window,
      sourceTraitCollection: host.traitCollection,
      picture: picture,
      listPicture: UIView(frame: picture.bounds),
      listHome: source,
      from: frame,
      sourceClip: bounds,
      offer: offer,
      finger: nil,
      previousAccessibilityElement: nil,
      sourceAccessibilityElement: source
    )
    overlay.restingFrame = { frame }
    overlay.restingClip = { bounds }
    host.addSubview(overlay)
    return (overlay, source)
  }

  private func control(_ label: String, in view: UIView) -> UIControl? {
    if let control = view as? UIControl, control.accessibilityLabel == label { return control }
    return view.subviews.lazy.compactMap { self.control(label, in: $0) }.first
  }

  /// Hit-tests every 10 pt; a point fails when what it lands on neither acts nor is drawn. At rest, the emoji and
  /// rows must take taps too, so nothing passes by letting every tap through to the dismiss.
  private func check(_ name: String, at elapsed: CFTimeInterval, atRest: Bool) {
    guard let overlay else { return }
    var swallowed: [CGPoint] = []
    var offTarget: [CGPoint] = []
    var unseen: [CGPoint] = []
    var furthest: CGFloat = 0, onEdge: CGFloat = 0
    var points = 0
    var onEmoji = 0
    var onRows = 0
    let glyphs = emojiGlyphs(in: overlay)
    var drawnAt: [ObjectIdentifier: CGRect] = [:]
    for y in stride(from: 0, to: overlay.bounds.height, by: 10) {
      for x in stride(from: 0, to: overlay.bounds.width, by: 10) {
        let point = CGPoint(x: x, y: y)
        points += 1
        guard let hit = overlay.hitTest(point, with: nil) else { continue }
        if !acts(hit, in: overlay) { swallowed.append(point) }
        guard hit is UIControl, hit.bounds.size != overlay.bounds.size else { continue }
        let drawn = drawnAt[ObjectIdentifier(hit)] ?? shown(hit, in: overlay)
        drawnAt[ObjectIdentifier(hit)] = drawn
        // By more than a rounded edge: a row's bottom edge on a point is drawn a hair above it.
        if !drawn.insetBy(dx: -0.25, dy: -0.25).contains(point) {
          offTarget.append(point)
          furthest = max(furthest, drawn.minX - point.x, point.x - drawn.maxX, drawn.minY - point.y, point.y - drawn.maxY)
        } else if !drawn.contains(point) {
          onEdge = max(onEdge, drawn.minX - point.x, point.x - drawn.maxX, drawn.minY - point.y, point.y - drawn.maxY)
        }
        if let emoji = hit.accessibilityLabel.flatMap({ glyphs[$0] }) {
          onEmoji += 1
          if opacity(emoji, in: overlay) <= 0.01 { unseen.append(point) }
        } else {
          onRows += 1
        }
      }
    }
    let at = String(format: "%3.0f ms", elapsed * 1000)
    func box(_ points: [CGPoint]) -> String {
      NSCoder.string(for: points.reduce(CGRect.null) { $0.union(CGRect(origin: $1, size: .zero)) })
    }
    var wrong: [String] = []
    if atRest && (onEmoji == 0 || onRows == 0) { wrong.append("at rest, \(onEmoji) points reach an emoji, \(onRows) a row") }
    if !swallowed.isEmpty { wrong.append("\(swallowed.count) swallowed within \(box(swallowed))") }
    if !offTarget.isEmpty { wrong.append("\(offTarget.count) land on an emoji or row drawn elsewhere, up to \(furthest) pt away, within \(box(offTarget))") }
    if !unseen.isEmpty { wrong.append("\(unseen.count) reach an emoji not yet drawn, within \(box(unseen))") }
    if wrong.isEmpty {
      say("\(name) \(at): \(points) points, none swallowed, \(onEmoji) on drawn emoji, \(onRows) on rows\(onEdge > 0 ? ", an edge out by \(onEdge) pt" : "")")
    } else {
      failed = true
      say("\(name) \(at): " + wrong.joined(separator: "; "))
    }
  }

  /// Where `view` is drawn on screen this frame, in the overlay's coordinates.
  private func shown(_ view: UIView, in overlay: UIView) -> CGRect {
    let root = overlay.layer.presentation() ?? overlay.layer
    return (view.layer.presentation() ?? view.layer).convert(view.bounds, to: root)
  }

  /// Where the next frame draws `view`, which the overlay's frame clock lays out (it has no animation of its own), in
  /// the overlay's coordinates: its frame as just set, in its holder's place this frame. Its presentation still has
  /// the last frame's position, which with the new size puts a growing view lower than it's ever drawn.
  private func laidOut(_ view: UIView, in overlay: UIView) -> CGRect {
    guard let holder = view.superview else { return shown(view, in: overlay) }
    let root = overlay.layer.presentation() ?? overlay.layer
    return (holder.layer.presentation() ?? holder.layer).convert(view.frame, to: root)
  }

  /// What the bar draws for each button, by the button's label: each emoji's label, and the emoji button's smiley.
  private func emojiGlyphs(in overlay: UIView) -> [String: UIView] {
    var glyphs: [String: UIView] = [:]
    func walk(_ view: UIView) {
      if let text = view as? UILabel, let emoji = text.text, emojis.contains(emoji) { glyphs[emoji] = text }
      if let image = view as? UIImageView, image.image?.isSymbolImage == true { glyphs["More"] = image }
      view.subviews.forEach(walk)
    }
    walk(overlay)
    return glyphs
  }

  /// How opaque `view` is on screen this frame, through every view above it.
  private func opacity(_ view: UIView, in overlay: UIView) -> Float {
    var alpha: Float = 1
    var current: UIView? = view
    while let layer = current?.layer, current !== overlay {
      alpha *= (layer.presentation() ?? layer).opacity
      current = current?.superview
    }
    return alpha
  }

  /// A control acts; a view inside a material surface (glass or blur) smaller than the screen is drawn.
  private func acts(_ hit: UIView, in overlay: UIView) -> Bool {
    if hit is UIControl { return true }
    var view: UIView? = hit
    while let current = view, current !== overlay {
      if current is UIVisualEffectView, current.bounds.size != overlay.bounds.size { return true }
      view = current.superview
    }
    return false
  }
}

/// Follows a copy from its open to its hand-back, frame by frame: it must never leave where it was in one jump. However
/// fast it goes (a carry and a close can add up), a spring's steps are like the ones beside them; a jump is a step with
/// next to nothing on either side.
private final class MoveFollower {
  private(set) var last = CGRect.zero
  private var frames: [(at: CFTimeInterval, y: CGFloat)] = []
  private let copy: UIView
  private let shown: (UIView) -> CGRect
  private var link: CADisplayLink?

  init(copy: UIView, shown: @escaping (UIView) -> CGRect) {
    self.copy = copy
    self.shown = shown
    last = shown(copy)
    let link = CADisplayLink(target: self, selector: #selector(step))
    link.add(to: .main, forMode: .common)
    self.link = link
  }

  func stop() {
    link?.invalidate()
    link = nil
  }

  /// Each step between frames that came on time, one after another: what's drawn after a slow frame covers more than its
  /// own time, so it's not judged, nor is the one after it.
  private var steps: [(index: Int, by: CGFloat)?] {
    frames.indices.dropFirst().map { index in
      func time(_ i: Int) -> CFTimeInterval { i > 0 ? frames[i].at - frames[i - 1].at : 0 }
      return time(index) > 0.025 || time(index - 1) > 0.025 ? nil : (index, abs(frames[index].y - frames[index - 1].y))
    }
  }

  var judged: Int { steps.compactMap { $0 }.count }
  var furthest: CGFloat { steps.compactMap { $0?.by }.max() ?? 0 }

  var jumps: [String] {
    let steps = steps
    return steps.indices.compactMap { i in
      guard i > 0, i + 1 < steps.count, let before = steps[i - 1], let here = steps[i], let after = steps[i + 1] else { return nil }
      guard here.by > 24, here.by > 2.5 * max(before.by, after.by) else { return nil }
      return String(
        format: "+%.0f ms: jumped %.0f pt in a frame, between steps of %.0f and %.0f",
        (frames[here.index].at - frames[0].at) * 1000, here.by, before.by, after.by
      )
    }
  }

  /// How far the copy went outside the way from its row's first place to its rest, or its row's last.
  func past(from: CGFloat, to: CGFloat) -> CGFloat {
    let ys = frames.map(\.y)
    guard let high = ys.min(), let low = ys.max() else { return 0 }
    return max(0, min(from, to) - high, low - max(from, to, ys.last ?? to))
  }

  @objc private func step() {
    last = shown(copy)
    // Where it's drawn is read for this moment, not the link's: after a slow frame they're apart.
    frames.append((CACurrentMediaTime(), last.midY))
  }
}

/// A landscape phone's screen, inside the portrait test window.
private final class LandscapeHost: UIView {
  override var safeAreaInsets: UIEdgeInsets { UIEdgeInsets(top: 0, left: 62, bottom: 21, right: 62) }
}

/// Follows a menu frame by frame from its open's first drawn frame through its close. The bar's bottom corner on the
/// copy's aligned side must keep its place against the copy's aligned top corner, scaled by the bar's own shrink (iOS
/// 18), and the bar's glass must never come lower than 2 pt into the copy's top (the iOS 26+ bead sits on its corner)
/// while it shows.
private final class CloseFollower {
  var frames = 0
  var closingFrames = 0
  var worstDrift: CGFloat = 0
  var wrong: [(line: String, closing: Bool)] = []
  /// The row was recycled: from the next frame the copy must stay where it is, and so the bar.
  var recycled = false

  private let copy: UIView, bar: UIView, glass: UIView, alignRight: Bool
  private let shown: (UIView) -> CGRect
  private let laidOut: (UIView) -> CGRect
  private let opacity: (UIView) -> Float
  private let started = CACurrentMediaTime()
  private var start: (offset: CGVector, width: CGFloat)?
  private var stopped: CGRect?
  private var link: CADisplayLink?
  private var closedAt: CFTimeInterval?

  init(
    overlay: UIView, copy: UIView, bar: UIView, glass: UIView, alignRight: Bool,
    shown: @escaping (UIView) -> CGRect, laidOut: @escaping (UIView) -> CGRect, opacity: @escaping (UIView) -> Float
  ) {
    self.copy = copy
    self.bar = bar
    self.glass = glass
    self.alignRight = alignRight
    self.shown = shown
    self.laidOut = laidOut
    self.opacity = opacity
    let link = CADisplayLink(target: self, selector: #selector(step))
    link.add(to: .main, forMode: .common)
    self.link = link
  }

  func closing() { closedAt = CACurrentMediaTime() }

  func stop() {
    link?.invalidate()
    link = nil
  }

  @objc private func step() {
    let copyRect = shown(copy), barRect = shown(bar), glassRect = laidOut(glass)
    let corner = CGPoint(x: alignRight ? copyRect.maxX : copyRect.minX, y: copyRect.minY)
    let barCorner = CGPoint(x: alignRight ? barRect.maxX : barRect.minX, y: barRect.maxY)
    let offset = CGVector(dx: barCorner.x - corner.x, dy: barCorner.y - corner.y)
    guard let start else {
      start = (offset, barRect.width)
      return
    }
    frames += 1
    if closedAt != nil { closingFrames += 1 }
    let now = CACurrentMediaTime()
    let at = String(format: "+%.0f ms", (now - started) * 1000)
      + (closedAt.map { String(format: " (closing +%.0f)", (now - $0) * 1000) } ?? "")
    let scale = barRect.width / start.width
    let drift = hypot(offset.dx - start.offset.dx * scale, offset.dy - start.offset.dy * scale)
    worstDrift = max(worstDrift, drift)
    if drift > 1 {
      let line = String(format: "%@ the bar is %.1f pt off its place on the copy", at, drift)
      wrong.append((line, closedAt != nil))
    }
    let showing = opacity(glass) > 0.02 && glassRect.width > 0.5
    let overlapsAcross = glassRect.maxX > copyRect.minX + 0.5 && glassRect.minX < copyRect.maxX - 0.5
    if showing && overlapsAcross && glassRect.maxY > copyRect.minY + 2.5 {
      let line = String(format: "%@ the bar's glass is %.1f pt into the copy", at, glassRect.maxY - copyRect.minY)
      wrong.append((line, closedAt != nil))
    }
    if recycled {
      if let stopped {
        let moved = hypot(copyRect.midX - stopped.midX, copyRect.midY - stopped.midY)
        if moved > 0.5 {
          wrong.append((String(format: "%@ recycled, but the copy still moves (%.1f pt)", at, moved), closedAt != nil))
        }
      } else {
        stopped = copyRect
      }
    }
  }
}
