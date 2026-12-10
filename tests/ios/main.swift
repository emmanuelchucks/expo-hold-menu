// Overlay touch test: opens a real HoldMenuOverlay on a simulator and, at moments through the open, hit-tests a
// grid over the screen. Every touch must land on something that acts (an emoji, a row, the dismiss behind) or on a
// drawn surface (the glass or the panel's material), never on a view that swallows it and leaves the menu open.
// Prints one line per moment and "PASS" or "FAIL", then exits 0 or 1. Built and run by `run.sh`.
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

  /// A sent bubble near the bottom (right-aligned), and a received one near the top.
  private let cases: [(name: String, frame: CGRect, alignRight: Bool)] = [
    ("sent", CGRect(x: 0, y: 0, width: 139, height: 84), true),
    ("received", CGRect(x: 0, y: 0, width: 300, height: 120), false),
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
      say(failed ? "FAIL" : "PASS")
      exit(failed ? 1 : 0)
    }
    let test = cases[index]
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
        .init(items: ["Reply", "Copy", "Pin", "Edit"].enumerated().map {
          .init(index: $0.offset, title: $0.element, iosIcon: nil, destructive: false, disabled: false, testID: nil)
        }),
        .init(items: [.init(index: 4, title: "Delete", iosIcon: nil, destructive: true, disabled: false, testID: nil)]),
      ],
      reactions: .init(
        items: ["👍", "❤️", "😂", "😮", "😢", "🙏"].enumerated().map {
          .init(index: $0.offset, emoji: $0.element, selected: false, accessibilityLabel: $0.element, testID: nil)
        },
        accessibilityLabel: nil,
        moreEmoji: .moreReactions(.init(accessibilityLabel: "More", testID: nil))
      )
    )
    let source = UIView(frame: frame)
    host.addSubview(source)
    let overlay = HoldMenuOverlay(
      hostView: host,
      window: window,
      sourceTraitCollection: host.traitCollection,
      picture: picture,
      from: frame,
      sourceClip: bounds,
      shownTransform: .identity,
      shownShadow: 0,
      offer: offer,
      finger: nil,
      previousAccessibilityElement: nil,
      sourceAccessibilityElement: source
    )
    overlay.restingFrame = { frame }
    overlay.restingClip = { bounds }
    overlay.onClosed = { _ in source.removeFromSuperview() }
    host.addSubview(overlay)
    self.overlay = overlay
    let opened = CACurrentMediaTime()
    overlay.open()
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

  /// Hit-tests every 10 pt; a point fails when what it lands on neither acts nor is drawn. At rest, the emoji and
  /// rows must take taps too, so nothing passes by letting every tap through to the dismiss.
  private func check(_ name: String, at elapsed: CFTimeInterval, atRest: Bool) {
    guard let overlay else { return }
    var swallowed: [CGPoint] = []
    var points = 0
    var onSurfaces = 0
    for y in stride(from: 0, to: overlay.bounds.height, by: 10) {
      for x in stride(from: 0, to: overlay.bounds.width, by: 10) {
        let point = CGPoint(x: x, y: y)
        points += 1
        guard let hit = overlay.hitTest(point, with: nil) else { continue }
        if !acts(hit, in: overlay) { swallowed.append(point) }
        if hit is UIControl, hit.bounds.size != overlay.bounds.size { onSurfaces += 1 }
      }
    }
    let at = String(format: "%3.0f ms", elapsed * 1000)
    if atRest && onSurfaces == 0 {
      failed = true
      say("\(name) \(at): at rest, no point reaches an emoji or a row")
    } else if swallowed.isEmpty {
      say("\(name) \(at): \(points) points, none swallowed, \(onSurfaces) on emoji or rows")
    } else {
      failed = true
      let box = swallowed.reduce(CGRect.null) { $0.union(CGRect(origin: $1, size: .zero)) }
      say("\(name) \(at): \(swallowed.count) of \(points) points swallowed, within \(NSCoder.string(for: box))")
    }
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
