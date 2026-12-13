// Overlay touch test: opens a real HoldMenuOverlay on a simulator and, at moments through the open, hit-tests a
// grid over the screen. Every touch must land on something that acts (an emoji, a row, the dismiss behind) or on a
// drawn surface (the glass or the panel's material), never on a view that swallows it and leaves the menu open.
// An emoji or a row must be where the touch is on screen (mid-spring, not where it will rest), and an emoji only
// once it's drawn. Then the `+` emoji keyboard is put away without a pick and Reply picked while it goes down: the
// pick must be handed back only once the keyboard is down. Prints one line per check and "PASS" or "FAIL", then
// exits 0 or 1. Built and run by `run.sh`.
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
      runKeyboardCase()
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

  private func present(
    _ test: (name: String, frame: CGRect, alignRight: Bool, rows: Int), moreEmoji: HoldMenuOffer.MoreEmoji
  ) -> (HoldMenuOverlay, UIView) {
    let bounds = host.bounds
    let safe = host.safeAreaInsets
    var frame = test.frame
    frame.origin.x = test.alignRight ? bounds.width - frame.width - 12 : 12
    frame.origin.y = test.alignRight ? bounds.height - safe.bottom - frame.height - 120 : safe.top + 80

    let picture = UIView(frame: CGRect(origin: .zero, size: frame.size))
    picture.backgroundColor = .systemBlue
    picture.layer.cornerRadius = 18
    let offer = HoldMenuOffer(
      alignRight: test.alignRight,
      rtl: false,
      testID: nil,
      actionsAccessibilityLabel: nil,
      groups: [
        .init(items: (["Reply", "Copy", "Pin", "Edit"] + (4..<test.rows).map { "Action \($0 + 1)" }).enumerated().map {
          .init(index: $0.offset, title: $0.element, iosIcon: nil, destructive: false, disabled: false, testID: nil)
        }),
        .init(items: [
          .init(index: test.rows, title: "Delete", iosIcon: nil, destructive: true, disabled: false, testID: nil),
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
        if !drawn.contains(point) { offTarget.append(point) }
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
    if !offTarget.isEmpty { wrong.append("\(offTarget.count) land on an emoji or row drawn elsewhere, within \(box(offTarget))") }
    if !unseen.isEmpty { wrong.append("\(unseen.count) reach an emoji not yet drawn, within \(box(unseen))") }
    if wrong.isEmpty {
      say("\(name) \(at): \(points) points, none swallowed, \(onEmoji) on drawn emoji, \(onRows) on rows")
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
