import UIKit

private enum OverlayItem: Equatable {
  case reaction(Int, String)
  case anyEmoji
  case action(Int)

  var id: String {
    switch self {
    case .reaction(let index, _): return "reaction:\(index)"
    case .anyEmoji: return "any-emoji"
    case .action(let index): return "action:\(index)"
    }
  }
}

/// Native UIKit overlay for expo-hold-menu on iOS.
/// Runs platform backdrop (scrim on iOS 26+ Liquid Glass, systemUltraThinMaterial blur pre-26),
/// lift shadow, copy flight, bar/panel springs, magnetic emoji bounce, interactive stretch,
/// root-snapshot emoji keyboard shield, and native VoiceOver focus restore. UIKit springs move the copy and the
/// menu; one display link steps what they can't (the finger's stretch, the 26+ bar glass, a row that moves meanwhile).
final class HoldMenuOverlay: UIView {
  var onRevealSource: (() -> Void)?
  var onClosed: ((HoldMenuPick?) -> Void)?
  var restingFrame: (() -> CGRect?)?
  var restingClip: (() -> CGRect?)?

  private let offer: HoldMenuOffer
  private let isDark: Bool
  private let picture: UIView
  /// The copy in the list. UIKit returns its preview inside the source's superview (and on 26+ lifts it from there
  /// too), so whatever clips the source clips it, and the rows and bars the app draws over the source cover it, while
  /// a copy above everything shows what they hide, fading as UIKit's does. This is that copy in the list, a second
  /// snapshot in the trigger's own view (the trigger's content stays hidden and still), or, while the root shield
  /// stands in for the screen, over the shield in the list's frozen window. `listShade` casts its second shadow.
  private let listCopy = UIView()
  private let listShade = UIView()
  /// How the list copy's home maps onto the overlay, without its offset.
  private var listHomeLinear: CGAffineTransform
  private weak var listHome: UIView?
  private let from: CGRect
  private let sourceClip: CGRect
  /// The press grow the copy starts from, read as the overlay takes over (`open`).
  private var pressGrow = CGAffineTransform.identity
  private let sourceTransform: CGAffineTransform
  private let openedSize: CGSize
  private weak var hostView: UIView?
  private weak var hostWindow: UIWindow?
  private weak var previousAccessibilityElement: AnyObject?
  private weak var sourceAccessibilityElement: UIView?

  /// From the `+` until the emoji keyboard is down again, the app's screen as it was then stands in for the app,
  /// whose layout moves under the keyboard (KeyboardAvoidingView, react-native-keyboard-controller), along with where
  /// the copy rested in it. The screen and the place are taken together, so they always agree.
  private struct FrozenScreen {
    let shield: UIView?
    let list: UIView
    let restingFrame: CGRect?
    let restingClip: CGRect?
  }
  private var frozen: FrozenScreen?
  /// A keyboard is on screen or leaving, to its hide's end: the app's, which the open puts away, or the `+`'s, however
  /// its typing ended. A pick waits for it.
  private var keyboardUp = false
  private var keyboardHideFallback: DispatchWorkItem?

  private let blur = UIVisualEffectView(effect: nil)
  private let scrim = UIView()
  private let dismiss = UIControl()
  private let clip = PassThroughView()
  /// The copy and its menu, laid out for where the row was as they opened.
  private let stage = PassThroughView()
  private let bar = ShownView()
  private let barMaterial = UIVisualEffectView(effect: nil)
  private let barGlyphs = PassThroughView()
  /// The emoji, at rest in the bar's coordinates; on 26+ they ride down with the glass as it folds on close.
  private let glyphRow = PassThroughView()
  /// The tap targets, kept at rest in the bar's coordinates inside the glass, wherever the glass is.
  private let cellRow = UIView()
  private let barWindow = UIView()
  private let barShape = UIView()
  private let panel = ShownView()
  private let panelMaterial = UIVisualEffectView(effect: nil)
  private let rowList = UIScrollView()
  private let copyClipHost = PassThroughView()
  /// With `follows`, casts the copy's shadow (iOS 18's second layer).
  private let copyShade = PassThroughView()
  private let anyEmoji = EmojiField(frame: .zero)

  private var cells: [
    (item: OverlayItem, view: ReactionTarget, glyphHolder: UIView, glyph: UIView, room: UIView, selected: Bool)
  ] = [] {
    didSet { cellRow.accessibilityElements = cells.map { $0.view } }
  }
  private var rows: [(item: OverlayItem, view: UIControl, disabled: Bool)] = [] {
    didSet { rowList.accessibilityElements = rows.map { $0.view } }
  }
  private var barSize: CGSize?
  private var panelSize: CGSize?
  private var placement = HoldMenuPlacement.unplaced
  private var slide: HoldMenuSlide?

  private let follows = PassThroughView()
  private let rides = ShownView()
  private let lifted = ShownView()
  private let stays = PassThroughView()
  private let fingerStart: CGPoint?
  private var stretchOrigin: CGPoint?
  private var enteredSurface = false
  private var stretchX = HoldMenuSpring(value: 0)
  private var stretchY = HoldMenuSpring(value: 0)
  private var stretchScale = HoldMenuSpring(value: 1)
  private var stretchAim = (move: CGVector.zero, scale: CGFloat(1))
  private var stretchReleaseAt: CFTimeInterval?
  private var stretching = false
  /// Where the sliding finger last was, in the overlay's coordinates.
  private var finger: CGPoint?
  /// The menu opens on the message wherever it is, until it has landed: the lift has played, the row is still and the
  /// keyboard the open put away has gone. A row that moves meanwhile moves its whole menu by one distance
  /// (`HoldMenuLayout.place`), or, once closing, moves its home. This spring carries the stage that distance, so it's
  /// the one motion whether the row glides, jumps or turns back. Landed, the menu stays where it is, as UIKit's does.
  private var carry = HoldMenuSpring(value: 0)
  private var carryAim: CGFloat = 0
  private var row: CGRect?
  private var rowMovedAt: CFTimeInterval?
  private var openedAt: CFTimeInterval = 0
  private var landed = false
  /// The row is on the move under the menu, or about to be.
  private var settling: Bool { !landed && (keyboardUp || rowMovedAt != nil) }
  /// The `+` was chosen while the row was still moving: it freezes the app's screen, so it waits for the landing.
  private var emojiWanted = false
  private var frameLink: CADisplayLink?
  private var steppedTo: CFTimeInterval?
  /// iOS 26+: the bar's glass, and the aims it moves to over time.
  private var barGlass: RectSpring?
  private var glassAim: (rect: CGRect, omega: CGFloat)?
  private var glassPlan: [(at: CFTimeInterval, rect: CGRect, omega: CGFloat)] = []
  private var highlightedOnce = false

  private enum Phase {
    case open
    case typingEmoji
    case closing(picked: HoldMenuPick?, animationDone: Bool)
    case closed

    var isClosingOrClosed: Bool {
      switch self {
      case .closing, .closed: return true
      case .open, .typingEmoji: return false
      }
    }

    var isTypingEmoji: Bool {
      if case .typingEmoji = self { return true }
      return false
    }
  }

  private var phase: Phase = .open
  private let tick = UISelectionFeedbackGenerator()

  private var still: Bool { UIAccessibility.isReduceMotionEnabled }

  private var highlightColor: UIColor { UIColor.label.withAlphaComponent(0.11) }
  private var reactionSelectedColor: UIColor { UIColor.label.withAlphaComponent(0.14) }
  private var scrimColor: UIColor { UIColor.black.withAlphaComponent(isDark ? 0.42 : 0.18) }

  init(
    hostView: UIView,
    window: UIWindow,
    sourceTraitCollection: UITraitCollection,
    picture: UIView,
    listPicture: UIView,
    listHome: UIView,
    from: CGRect,
    sourceClip: CGRect,
    sourceTransform: CGAffineTransform = .identity,
    offer: HoldMenuOffer,
    finger: CGPoint?,
    previousAccessibilityElement: Any?,
    sourceAccessibilityElement: UIView
  ) {
    self.hostView = hostView
    self.hostWindow = window
    self.picture = picture
    self.listHomeLinear = sourceTransform
    self.listHome = listHome
    self.from = from
    self.sourceClip = sourceClip
    self.sourceTransform = sourceTransform
    self.offer = offer
    self.isDark = sourceTraitCollection.userInterfaceStyle == .dark
    self.openedSize = hostView.bounds.size
    self.slide = finger.map { HoldMenuSlide(start: menuPoint($0)) }
    self.fingerStart = finger
    self.previousAccessibilityElement = previousAccessibilityElement as AnyObject?
    self.sourceAccessibilityElement = sourceAccessibilityElement

    super.init(frame: hostView.bounds)
    autoresizingMask = [.flexibleWidth, .flexibleHeight]
    overrideUserInterfaceStyle = sourceTraitCollection.userInterfaceStyle
    semanticContentAttribute = offer.rtl ? .forceRightToLeft : .forceLeftToRight
    accessibilityViewIsModal = true
    accessibilityIdentifier = offer.testID
    // The bar and the list are each a group, named by the app's `accessibilityLabel`, which VoiceOver reads as it
    // enters them.
    for (group, label) in [(cellRow, offer.reactions?.accessibilityLabel), (rowList, offer.actionsAccessibilityLabel)] {
      group.accessibilityContainerType = .semanticGroup
      group.accessibilityLabel = label
    }

    blur.frame = bounds
    blur.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(blur)

    scrim.frame = bounds
    scrim.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    scrim.backgroundColor = scrimColor
    scrim.alpha = 0
    scrim.isUserInteractionEnabled = false
    addSubview(scrim)

    dismiss.frame = bounds
    dismiss.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    dismiss.isAccessibilityElement = false
    dismiss.addAction(UIAction { [weak self] _ in self?.close(picked: nil) }, for: .touchUpInside)
    addSubview(dismiss)

    let area = HoldMenuLayout.area(
      window: menuSize(hostView.bounds.size),
      safe: menuInsets(hostView.safeAreaInsets)
    )
    barSize = offer.hasReactions ? buildBar(width: CGFloat(area.width)) : nil
    panelSize = offer.hasActions ? buildPanel(width: CGFloat(area.width)) : nil
    placement = place(on: from)

    let clipFrame = cgRect(placement.clip)
    clip.frame = clipFrame
    clip.bounds.origin = clipFrame.origin
    clip.clipsToBounds = true
    addSubview(clip)
    stage.frame = clip.bounds
    stage.bounds = stage.frame
    stage.unbounded = true
    clip.addSubview(stage)

    // `lifted` owns the keyboard lift of the copy and the bar; `follows` (the copy) and `rides` (the bar) own the
    // stretch, and `rides` carries the bar with the copy as it lifts and goes home; `stays` (the panel) owns the iOS 18
    // panel shrink. `follows` also casts the copy's shadow.
    // Short of room the actions overlap the copy, so they're drawn over it; otherwise the panel grows from under it
    // (an overlap that takes only the gap leaves the copy on top, so the panel's shadow doesn't fall on it).
    let coversCopy = placement.arrangement == .overlap
      && (placement.actions.map { $0.y < placement.copy.y + placement.copy.height - 0.5 } ?? false)
    for holder in coversCopy ? [lifted, stays] : [stays, lifted] {
      holder.frame = stage.bounds
      holder.bounds = holder.frame
      stage.addSubview(holder)
    }
    lifted.addSubview(follows)
    rides.frame = stage.bounds
    rides.bounds = rides.frame
    lifted.addSubview(rides)

    if let placedActions = placement.actions, let naturalPanel = panelSize {
      panel.frame = cgRect(placedActions)
      panelMaterial.frame = panel.bounds
      panelMaterial.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      panel.insertSubview(panelMaterial, at: 0)
      rowList.frame = panel.bounds
      rowList.contentSize = naturalPanel
      rowList.isScrollEnabled = naturalPanel.height > panel.bounds.height + 0.5
      rowList.alwaysBounceVertical = false
      rowList.showsHorizontalScrollIndicator = false
      stays.addSubview(panel)
    }

    follows.addSubview(copyShade)
    copyShade.addSubview(copyClipHost)
    for (layer, shadow) in shadowCasters { shadow.cast(on: layer) }

    picture.isUserInteractionEnabled = false
    picture.bounds = CGRect(origin: .zero, size: picture.bounds.size)
    copyClipHost.addSubview(picture)

    listCopy.bounds = picture.bounds
    listShade.frame = listCopy.bounds
    listPicture.frame = listShade.bounds
    listShade.addSubview(listPicture)
    listCopy.addSubview(listShade)
    listCopy.isUserInteractionEnabled = false
    listCopy.accessibilityElementsHidden = true
    listCopy.alpha = 0
    listHome.addSubview(listCopy)

    if let placedBar = placement.bar {
      let barSpace = cgRect(placedBar)
      bar.frame = CGRect(
        x: barSpace.minX,
        y: barSpace.minY + Self.barLook.focusReach,
        width: barSpace.width,
        height: max(0, barSpace.height - Self.barLook.focusReach)
      )
      bar.insertSubview(barMaterial, at: 0)
      barGlyphs.frame = bar.bounds
      barGlyphs.isUserInteractionEnabled = false
      barGlyphs.accessibilityElementsHidden = true
      glyphRow.frame = bar.bounds
      barGlyphs.addSubview(glyphRow)
      cellRow.frame = bar.bounds
      barMaterial.contentView.addSubview(cellRow)
      barShape.backgroundColor = .black
      barWindow.insertSubview(barShape, at: 0)
      barWindow.frame = bar.bounds
      barGlyphs.mask = barWindow
      bar.addSubview(barGlyphs)
      rides.addSubview(bar)
      layOutBar(bar.bounds)
    }

    roundSurfaces()

    anyEmoji.tintColor = .clear
    anyEmoji.isAccessibilityElement = false
    anyEmoji.addAction(
      UIAction { [weak self] _ in
        guard let self, let text = self.anyEmoji.text, !text.isEmpty else { return }
        self.anyEmoji.text = ""
        if let emoji = text.lastSingleEmoji {
          self.close(picked: .emoji(emoji))
        }
      },
      for: .editingChanged
    )
    anyEmoji.addAction(UIAction { [weak self] _ in self?.stopTypingEmoji() }, for: .editingDidEnd)
    addSubview(anyEmoji)

    NotificationCenter.default.addObserver(
      self, selector: #selector(keyboardMoves(_:)),
      name: UIResponder.keyboardWillChangeFrameNotification, object: nil
    )
    NotificationCenter.default.addObserver(
      self, selector: #selector(keyboardShows(_:)),
      name: UIResponder.keyboardWillShowNotification, object: nil
    )
    NotificationCenter.default.addObserver(
      self, selector: #selector(keyboardHid(_:)),
      name: UIResponder.keyboardDidHideNotification, object: nil
    )

    addGestureRecognizer(UIHoverGestureRecognizer(target: self, action: #selector(hovered(_:))))
  }

  required init?(coder: NSCoder) { nil }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  /// Where the copy, the bar and the actions go for a trigger at `frame`.
  private func place(on frame: CGRect) -> HoldMenuPlacement {
    let options = HoldMenuLayoutOptions(
      barGap: Double(Self.barLook.gap),
      pixelScale: Double(hostWindow?.screen.scale ?? 2),
      lift: Self.liftGrow,
      maxLift: Self.liftMaxScale,
      overlap: true
    )
    return HoldMenuLayout.place(
      window: menuSize(bounds.size),
      safe: menuInsets(hostView?.safeAreaInsets ?? .zero),
      trigger: menuRect(frame),
      bar: barSize.map(menuSize),
      actions: panelSize.map { menuSize(CGSize(width: $0.width, height: min($0.height, Self.panelMost))) },
      alignRight: offer.alignRight,
      options: options
    )
  }

  // MARK: - Surface Style & Constants

  private static let titleSize: CGFloat = 17
  private static let openDuration: TimeInterval = 0.30
  private static let closeDuration: TimeInterval = 0.20
  /// The lift's spring, bounce 0.2: UIKit's lifted preview.
  private static let liftDuration: TimeInterval = 0.33
  private static let touchDuration: TimeInterval = 0.12
  private static let focusScale: CGFloat = 1.45
  private static let focusRise: CGFloat = 16
  private static let neighborNudge: CGFloat = 5
  private static let rowHeight: CGFloat = 44
  private static let panelWidth: CGFloat = 250
  /// UIKit's lifted preview on iOS 18.5, 26.5 and 27.2 (`measure-press`): 26 pt more on its longest side than the
  /// view, at most 1.15×, and no wider than the screen allows. The press grow carries straight on into it.
  private static let liftGrow = 26.0
  private static let liftMaxScale = 1.15
  /// iOS 26+, from Messages on 27.2 at 60 fps: the panel grows from about half size, tucked under the bubble, and
  /// is full by ~180 ms. The tapback bar appears at ~110 ms as a glass bead on the bubble's top corner nearest the
  /// screen's middle (16 pt, 32 pt by ~220 ms), then widens into the pill by ~450 ms; on close it folds back there
  /// while its glass fades over ~230 ms.
  private static let barBead: CGFloat = 32
  private static let barSeed: CGFloat = 16
  private static let glassPanelSeed: CGFloat = 0.5
  private static let roomShut = CGAffineTransform(scaleX: 1, y: 0.001)

  /// Apple's least touch target; a bar short of room narrows its cells to this before it leaves an emoji out.
  private static let leastTarget: CGFloat = 44

  private struct BarLook {
    let height: CGFloat
    let cell: CGFloat
    let padding: CGFloat
    let emojiSize: CGFloat
    /// The emoji button's smiley.
    let moreIconSize: CGFloat
    /// Space between the bar and the copy below it.
    let gap: CGFloat
    /// Room above the bar for a lifted emoji.
    var focusReach: CGFloat { ceil(HoldMenuOverlay.focusRise + (cell * HoldMenuOverlay.focusScale - height) / 2) }
  }

  /// Messages' own tapback row, the same on iOS 18.7 (an iPhone XR) and 27.2: a 64 pt capsule of 49 pt cells, each
  /// button the capsule's full height, 8 pt in from each end, its emoji set at 27 pt, 5 pt above the bubble. Only
  /// the material differs by version.
  private static let barLook = BarLook(height: 64, cell: 49, padding: 8, emojiSize: 27, moreIconSize: 22, gap: 5)

  private struct PanelLook {
    let radius: CGFloat
    let sideMargin: CGFloat
    let icon: CGFloat
    let iconLeading: Bool
    let highlightInset: CGFloat
  }

  /// Cached once per process; honors Info.plist `UIDesignRequiresCompatibility`.
  private static let hasGlass: Bool = {
    let optedOut = Bundle.main.object(forInfoDictionaryKey: "UIDesignRequiresCompatibility") as? Bool ?? false
    guard !optedOut else { return false }
    #if compiler(>=6.2)
    if #available(iOS 26.0, *) { return true }
    #endif
    return false
  }()

  private static let drag: HoldMenuDrag = hasGlass ? .liquidGlass : .ios18

  /// UIKit's context menu on iOS 26+ stops at 520 pt however much room it has, and scrolls (27.2 at 375×667 and
  /// 402×874, 26.5 at 393×852); on iOS 18 it takes all the room.
  private static let panelMost: CGFloat = hasGlass ? 520 : .greatestFiniteMagnitude

  private var panelLook: PanelLook {
    if Self.hasGlass {
      return PanelLook(
        radius: 33,
        sideMargin: 24,
        icon: 22,
        iconLeading: true,
        highlightInset: 10
      )
    }
    return PanelLook(
      radius: 14,
      sideMargin: 16,
      icon: 20,
      iconLeading: false,
      highlightInset: 0
    )
  }

  /// The system material for both the reaction bar and the action panel: Liquid Glass on iOS 26+,
  /// which keeps its own legibility over any content, and the thick blur material before it.
  private var surfaceEffect: UIVisualEffect {
    #if compiler(>=6.2)
    if Self.hasGlass, #available(iOS 26.0, *) {
      let glass = UIGlassEffect(style: .regular)
      glass.isInteractive = true
      return glass
    }
    #endif
    return UIBlurEffect(style: .systemThickMaterial)
  }

  // MARK: - Building Bar & Panel

  private func buildBar(width: CGFloat) -> CGSize? {
    guard let reactions = offer.reactions else { return nil }
    let emojiButton = reactions.moreEmoji?.button
    let hasMore = emojiButton != nil
    let look = Self.barLook
    let buttonSlot = hasMore ? 1 : 0
    let row = HoldMenuLayout.row(
      count: reactions.items.count + buttonSlot,
      room: Double(width),
      cell: Double(look.cell),
      minCell: Double(Self.leastTarget),
      inset: Double(look.padding),
      minInset: Double(look.height - look.cell) / 2
    )
    let pitch = CGFloat(row.pitch)
    let inset = CGFloat(row.inset)
    let circle = min(look.cell, pitch)
    let emojiRoom = max(0, row.count - buttonSlot)

    var kept = reactions.items
    while kept.count > emojiRoom {
      if let dropIndex = kept.lastIndex(where: { !$0.selected }) {
        kept.remove(at: dropIndex)
      } else {
        kept.removeLast()
      }
    }

    enum Slot {
      case reaction(HoldMenuOffer.Reaction)
      case more
    }
    var slots: [Slot] = kept.map { .reaction($0) }
    if hasMore { slots.append(.more) }
    guard !slots.isEmpty else { return nil }

    // `cells` keeps the reading order, which VoiceOver follows; right to left, the first sits on the right.
    for (index, slot) in slots.enumerated() {
      let column = offer.rtl ? slots.count - 1 - index : index
      let slotFrame = CGRect(x: inset + CGFloat(column) * pitch, y: 0, width: pitch, height: look.height)
      let circleFrame = CGRect(
        x: slotFrame.midX - circle / 2,
        y: slotFrame.midY - circle / 2,
        width: circle,
        height: circle
      )
      // The tap target is the capsule's full height, as Messages' buttons are, and sits in the glass's content
      // (`cellRow`) so iOS 26+ interactive glass responds to it. What's drawn (a circle in the middle) sits in
      // `barGlyphs`, which shows only what's inside the glass, plus each glyph's lift room.
      let glyphHolder = UIView(frame: circleFrame)
      glyphHolder.isUserInteractionEnabled = false
      glyphHolder.layer.cornerRadius = circle / 2

      let control = ReactionTarget(frame: slotFrame, glyph: glyphHolder)
      control.isAccessibilityElement = true
      control.accessibilityTraits = .button

      // Shut, it shows nothing; open, it shows the lifted glyph above the glass. It opens on the glyph's own
      // spring, from the bar's middle, and is tall enough that its top stays above the rising glyph's.
      let room = UIView()
      room.backgroundColor = .black
      room.layer.anchorPoint = CGPoint(x: 0.5, y: 1)
      room.bounds = CGRect(x: 0, y: 0, width: look.cell * Self.focusScale, height: look.height + 2 * look.focusReach)
      room.center = CGPoint(x: slotFrame.midX, y: look.height / 2)
      room.transform = Self.roomShut
      barWindow.addSubview(room)

      let item: OverlayItem
      let glyph: UIView
      let isSelected: Bool

      switch slot {
      case .reaction(let reaction):
        item = .reaction(reaction.index, reaction.emoji)
        isSelected = reaction.selected
        let label = UILabel(frame: glyphHolder.bounds)
        label.text = reaction.emoji
        label.font = .systemFont(ofSize: look.emojiSize)
        label.textAlignment = .center
        glyphHolder.addSubview(label)
        glyph = label
        control.accessibilityLabel = reaction.accessibilityLabel
        control.accessibilityIdentifier = reaction.testID
        if reaction.selected {
          glyphHolder.backgroundColor = reactionSelectedColor
          control.accessibilityTraits.insert(.selected)
        }
      case .more:
        item = .anyEmoji
        isSelected = false
        // Messages ends its tapbacks with a grey smiley that opens the emoji keyboard.
        let more = UIImageView(image: UIImage(systemName: "face.smiling"))
        more.tintColor = .secondaryLabel
        more.contentMode = .center
        more.preferredSymbolConfiguration = UIImage.SymbolConfiguration(pointSize: look.moreIconSize, weight: .regular)
        more.frame = glyphHolder.bounds
        glyphHolder.addSubview(more)
        glyph = more
        control.accessibilityLabel = emojiButton?.accessibilityLabel
        control.accessibilityIdentifier = emojiButton?.testID
      }

      control.addAction(UIAction { [weak self] _ in self?.choose(item) }, for: .touchUpInside)
      cellRow.addSubview(control)
      glyphRow.addSubview(glyphHolder)
      cells.append((item, control, glyphHolder, glyph, room, isSelected))
    }

    return CGSize(
      width: CGFloat(cells.count) * pitch + 2 * inset,
      height: look.height + look.focusReach
    )
  }

  private func buildPanel(width: CGFloat) -> CGSize? {
    guard offer.hasActions else { return nil }
    let look = panelLook
    let titleFont = HoldMenuOffer.scaledFont(baseSize: Self.titleSize, weight: .regular)
    let chrome = 2 * look.sideMargin + look.icon + look.sideMargin / 2

    var widest = Self.panelWidth
    for group in offer.groups {
      for action in group.items {
        let tWidth = (action.title as NSString).size(withAttributes: [.font: titleFont]).width
        widest = max(widest, ceil(tWidth) + chrome)
      }
    }
    let panelWidth = min(widest, width)
    panelMaterial.contentView.addSubview(rowList)

    let textWidth = max(40, panelWidth - chrome)
    let inset = look.highlightInset
    var y = inset

    for (groupIndex, group) in offer.groups.enumerated() {
      if groupIndex > 0 {
        let sepHeight: CGFloat = 1.0 / max(1.0, hostWindow?.screen.scale ?? 2.0)
        let sep = UIView(
          frame: CGRect(x: look.sideMargin, y: y + 4, width: panelWidth - 2 * look.sideMargin, height: sepHeight)
        )
        sep.backgroundColor = .separator
        rowList.addSubview(sep)
        y += 9
      }

      for action in group.items {
        let control = UIControl()
        let tint: UIColor
        if action.disabled {
          tint = UIColor.secondaryLabel.withAlphaComponent(0.72)
        } else if action.destructive {
          tint = .systemRed
        } else {
          tint = .label
        }

        let title = UILabel()
        title.text = action.title
        title.font = titleFont
        title.numberOfLines = 0
        title.textColor = tint
        title.textAlignment = offer.rtl ? .right : .left
        let titleH = ceil(title.sizeThatFits(CGSize(width: textWidth, height: .greatestFiniteMagnitude)).height)

        let height = max(Self.rowHeight, titleH + 20)
        control.frame = CGRect(x: inset, y: y, width: panelWidth - 2 * inset, height: height)

        let iconOnLeft = look.iconLeading != offer.rtl
        let iconX = iconOnLeft
          ? look.sideMargin - inset
          : panelWidth - look.sideMargin - look.icon - inset
        let titleX = iconOnLeft
          ? iconX + look.icon + look.sideMargin / 2
          : look.sideMargin - inset

        title.frame = CGRect(x: titleX, y: (height - titleH) / 2, width: textWidth, height: titleH)
        control.addSubview(title)

        if let symbolName = action.icon, !symbolName.isEmpty, let image = UIImage(systemName: symbolName) {
          let icon = UIImageView(image: image)
          icon.tintColor = tint
          icon.contentMode = .scaleAspectFit
          icon.preferredSymbolConfiguration = UIImage.SymbolConfiguration(pointSize: look.icon * 0.8)
          icon.frame = CGRect(x: iconX, y: (height - look.icon) / 2, width: look.icon, height: look.icon)
          control.addSubview(icon)
        }

        control.isAccessibilityElement = true
        control.accessibilityLabel = action.title
        control.accessibilityIdentifier = action.testID
        var traits: UIAccessibilityTraits = .button
        if action.disabled { traits.insert(.notEnabled) }
        control.accessibilityTraits = traits
        control.isEnabled = !action.disabled
        control.layer.cornerRadius = inset > 0 ? Self.rowHeight / 2 : 0

        let item = OverlayItem.action(action.index)
        if !action.disabled {
          control.addAction(UIAction { [weak self] _ in self?.choose(item) }, for: .touchUpInside)
        }
        rowList.addSubview(control)
        rows.append((item, control, action.disabled))
        y += height
      }
    }

    return CGSize(width: panelWidth, height: y + inset)
  }

  private func roundSurfaces() {
    let look = panelLook
    let barRadius = bar.bounds.height / 2

    #if compiler(>=6.2)
    if Self.hasGlass, #available(iOS 26.0, *) {
      if offer.hasActions {
        let panelRadius = min(look.radius, panel.bounds.height / 2)
        panelMaterial.cornerConfiguration = .uniformCorners(
          radius: UICornerRadius(floatLiteral: Double(panelRadius))
        )
        panelMaterial.contentView.layer.cornerRadius = panelRadius
        panelMaterial.contentView.layer.cornerCurve = .continuous
        panelMaterial.contentView.clipsToBounds = true
      }
      return
    }
    #endif

    if offer.hasReactions {
      barMaterial.layer.cornerRadius = barRadius
      barMaterial.clipsToBounds = true
      applyDarkHairlineIfNeeded(barMaterial)
      shade(bar, radius: barRadius)
    }
    if offer.hasActions {
      panelMaterial.layer.cornerRadius = look.radius
      panelMaterial.clipsToBounds = true
      applyDarkHairlineIfNeeded(panelMaterial)
      shade(panel, radius: look.radius)
    }
  }

  private func applyDarkHairlineIfNeeded(_ view: UIView) {
    guard !Self.hasGlass && isDark else { return }
    view.layer.borderColor = UIColor.white.withAlphaComponent(0.12).cgColor
    view.layer.borderWidth = 1.0 / max(1.0, hostWindow?.screen.scale ?? 2.0)
  }

  private func shade(_ view: UIView, radius: CGFloat) {
    let shape = UIBezierPath(roundedRect: view.bounds, cornerRadius: radius)
    let shadow = CALayer()
    shadow.frame = view.bounds
    shadow.shadowColor = UIColor.black.cgColor
    shadow.shadowOpacity = isDark ? 0.28 : 0.13
    shadow.shadowRadius = 18
    shadow.shadowOffset = CGSize(width: 0, height: 6)
    shadow.shadowPath = shape.cgPath
    let outside = UIBezierPath(rect: view.bounds.insetBy(dx: -64, dy: -64))
    outside.append(shape)
    let mask = CAShapeLayer()
    mask.path = outside.cgPath
    mask.fillRule = .evenOdd
    shadow.mask = mask
    view.layer.insertSublayer(shadow, at: 0)
  }

  // MARK: - Motion

  private var target: CGRect { cgRect(placement.copy) }
  private var restScale: CGFloat { CGFloat(placement.scale) }
  private var startTransform: CGAffineTransform {
    pressGrow.concatenating(sourceTransform)
  }
  private var restTransform: CGAffineTransform {
    sourceTransform.concatenating(CGAffineTransform(scaleX: restScale, y: restScale))
  }
  /// `rect`, in the overlay's coordinates, where the stage has it once the carry has arrived.
  private func onStage(_ rect: CGRect) -> CGRect { rect.offsetBy(dx: 0, dy: -carryAim) }

  /// The trigger as the press left it on frame 0: grown about its own middle.
  private var startFrame: CGRect {
    let middle = CGPoint(x: from.midX, y: from.midY)
    return from.applying(
      CGAffineTransform(translationX: -middle.x, y: -middle.y)
        .concatenating(pressGrow)
        .concatenating(CGAffineTransform(translationX: middle.x, y: middle.y))
    )
  }

  /// The band of the stage the list shows of `frame` through `clipRect`, or nil where it shows none of it.
  private func listWindow(frame: CGRect, clip clipRect: CGRect) -> CGRect? {
    let visible = frame.intersection(clipRect)
    guard !visible.isNull, !visible.isEmpty else { return nil }
    let top = frame.minY < clipRect.minY ? clipRect.minY : frame.minY - 2
    let bottom = frame.maxY > clipRect.maxY ? clipRect.maxY : frame.maxY + 2
    return CGRect(x: clipRect.minX, y: top, width: clipRect.width, height: max(0, bottom - top))
  }

  /// Fits the copy's holders, which cast its shadow, to `copy` (stage coordinates), so the shadow's offscreen passes
  /// cover the copy rather than the screen. Each holder keeps the stage's coordinates inside it.
  private func fit(to copy: CGRect) {
    let span = copy.insetBy(dx: -2, dy: -2)
    for holder in [follows, copyShade, copyClipHost] {
      holder.bounds = span
      holder.center = CGPoint(x: span.midX, y: span.midY)
    }
  }

  /// Draws the list's copy where the copy above everything is drawn centred on `center` (the overlay's coordinates) with
  /// `transform`, so inverted or scaled lists need nothing more.
  private func placeListCopy(center: CGPoint, transform: CGAffineTransform) {
    guard let home = listCopy.superview else { return }
    listCopy.center = home.convert(center, from: self)
    listCopy.transform = transform.concatenating(listHomeLinear.inverted())
  }

  /// Where the copy above everything is drawn now, mid-animation, stretched or lifted over the keyboard: its centre in
  /// the overlay's coordinates and its transform.
  private var copyShown: (center: CGPoint, transform: CGAffineTransform) {
    let shown = picture.layer.presentation() ?? picture.layer
    let center = shown.convert(CGPoint(x: shown.bounds.midX, y: shown.bounds.midY), to: layer.presentation() ?? layer)
    return (center, shown.affineTransform())
  }

  /// Stops `layer` moving and fading where it's drawn now, so a new animation starts from there alone.
  private static func stopWhereShown(_ layer: CALayer) {
    guard let shown = layer.presentation() else { return }
    layer.position = shown.position
    layer.bounds = shown.bounds
    layer.transform = shown.transform
    layer.opacity = min(1, max(0, shown.opacity))
    for key in layer.animationKeys() ?? [] {
      guard let path = (layer.animation(forKey: key) as? CAPropertyAnimation)?.keyPath else { continue }
      if path.hasPrefix("position") || path.hasPrefix("bounds") || path.hasPrefix("transform") || path == "opacity" {
        layer.removeAnimation(forKey: key)
      }
    }
  }

  private func visibleEdgeRect(of copy: CGRect, clip clipRect: CGRect) -> CGRect {
    let clipped = copy.intersection(clipRect)
    return clipped.isNull || clipped.isEmpty ? copy : clipped
  }

  /// The panel's corner on the copy: below it on the aligned side, or beside it, the copy's side the panel is on.
  private func panelCorner(on copy: CGRect) -> CGPoint {
    let beside = placement.arrangement == .beside
    let x = offer.alignRight != beside ? copy.maxX : copy.minX
    let y = resting(panel).midY < target.midY ? copy.minY : copy.maxY
    return CGPoint(x: x, y: y)
  }

  /// The panel scaled about the visible copy's corner beside it (iOS 18), or about its own middle along the copy's
  /// edge it faces (iOS 26+), and carried with the copy.
  private func panelShrunk(_ scale: CGFloat, copy: CGRect, clip clipRect: CGRect) -> CGAffineTransform {
    let visible = visibleEdgeRect(of: copy, clip: clipRect)
    var corner = panelCorner(on: target)
    var moved = panelCorner(on: visible)
    if Self.hasGlass {
      if placement.arrangement == .beside {
        corner.y = panel.center.y
        moved.y = panel.center.y + visible.midY - target.midY
      } else {
        corner.x = panel.center.x
        moved.x = panel.center.x + visible.midX - target.midX
      }
    }
    return Self.scaled(scale, about: corner, of: panel)
      .concatenating(CGAffineTransform(translationX: moved.x - corner.x, y: moved.y - corner.y))
  }

  /// `view`'s transform that scales it about `point`, in its holder's coordinates.
  private static func scaled(_ scale: CGFloat, about point: CGPoint, of view: UIView) -> CGAffineTransform {
    let dx = point.x - view.center.x
    let dy = point.y - view.center.y
    return CGAffineTransform(translationX: dx, y: dy).scaledBy(x: scale, y: scale).translatedBy(x: -dx, y: -dy)
  }

  /// The copy's top corner on its aligned side, which placement sets the bar on in every arrangement.
  private func barCorner(on copy: CGRect) -> CGPoint {
    CGPoint(x: offer.alignRight ? copy.maxX : copy.minX, y: copy.minY)
  }

  /// The bar is the message's: wherever the copy goes, the bar goes as the copy's corner under it does, from where
  /// the copy rests open to `copy`, the whole copy, however much of it the list shows. On the copy's own spring it
  /// keeps its gap.
  private func barCarried(with copy: CGRect) -> CGAffineTransform {
    let rest = barCorner(on: target)
    let moved = barCorner(on: copy)
    return CGAffineTransform(translationX: moved.x - rest.x, y: moved.y - rest.y)
  }

  /// iOS 18: the bar at `scale` about its corner on the copy.
  private func barShrunk(_ scale: CGFloat) -> CGAffineTransform {
    Self.scaled(scale, about: barCorner(on: target), of: bar)
  }

  /// iOS 26+: the bar's glass as a bead on `copy`'s top corner nearest the screen's middle, within the bar's span, in
  /// the bar's coordinates. `copy` is in the coordinates of the bar's holder, which carries the bar with the copy.
  private func barBead(on copy: CGRect, size beadSize: CGFloat = barBead) -> CGRect {
    let rest = resting(bar)
    let size = min(beadSize, rest.width, rest.height)
    let span = rest.insetBy(dx: size / 2, dy: 0)
    let inner = offer.alignRight ? copy.minX + 4 : copy.maxX - 4
    let midX = min(max(inner, span.minX), span.maxX)
    return CGRect(x: midX - size / 2 - rest.minX, y: copy.minY + 2 - size - rest.minY, width: size, height: size)
  }

  /// iOS 26+, on a close: the glass folds to its bead on the copy, which ends at `copy` in the coordinates of the
  /// bar's holder.
  private func foldGlass(onto copy: CGRect) {
    guard barGlass != nil, !still else { return }
    glassPlan = []
    glassAim = (barBead(on: copy), Self.springOmega(duration: 0.25))
    runFrames()
  }

  /// Shapes the bar's glass, and the window its glyphs show through, to `glass` in the bar's coordinates. The bar
  /// itself never moves, and `cellRow` is offset against the glass, so the glyphs and tap targets stay put while
  /// the glass grows over them. The glass is resized with an explicit radius, never scaled by a transform or given
  /// `.capsule()`, which draw a small bead as a diamond.
  private func layOutBar(_ glass: CGRect) {
    barMaterial.frame = glass
    cellRow.frame.origin = CGPoint(x: -glass.minX, y: -glass.minY)
    barShape.frame = glass
    barShape.layer.cornerRadius = glass.height / 2
    #if compiler(>=6.2)
    if Self.hasGlass, #available(iOS 26.0, *) {
      barMaterial.cornerConfiguration = .uniformCorners(radius: UICornerRadius(floatLiteral: Double(glass.height / 2)))
    }
    #endif
  }

  private func spring(
    _ duration: TimeInterval,
    damping: CGFloat,
    _ changes: @escaping () -> Void,
    completion: ((Bool) -> Void)? = nil
  ) {
    UIView.animate(
      withDuration: duration,
      delay: 0,
      usingSpringWithDamping: damping,
      initialSpringVelocity: 0,
      options: [.allowUserInteraction, .beginFromCurrentState],
      animations: changes,
      completion: completion
    )
  }

  /// The angular frequency of UIKit's `springDuration` spring.
  private static func springOmega(duration: TimeInterval) -> CGFloat { 2 * .pi / CGFloat(duration) }

  private func glassSpring(
    duration: TimeInterval,
    bounce: CGFloat,
    delay: TimeInterval = 0,
    _ changes: @escaping () -> Void,
    completion: ((Bool) -> Void)? = nil
  ) {
    if #available(iOS 17.0, *) {
      UIView.animate(
        springDuration: duration,
        bounce: bounce,
        initialSpringVelocity: 0,
        delay: delay,
        options: [.allowUserInteraction, .beginFromCurrentState],
        animations: changes,
        completion: completion
      )
    } else {
      let damping = max(0.5, 1 - bounce)
      UIView.animate(
        withDuration: duration,
        delay: delay,
        usingSpringWithDamping: damping,
        initialSpringVelocity: 0,
        options: [.allowUserInteraction, .beginFromCurrentState],
        animations: changes,
        completion: completion
      )
    }
  }

  private var shadowCasters: [(layer: CALayer, shadow: HoldMenuShadow)] {
    HoldMenuShadow.casters([follows.layer, copyShade.layer]) + HoldMenuShadow.casters([listCopy.layer, listShade.layer])
  }

  /// UIView animations don't carry layer shadows, so they take their own fade beside the copy's spring.
  private func shade(over duration: TimeInterval, to opacity: (HoldMenuShadow) -> Float) {
    for (layer, shadow) in shadowCasters {
      let fade = CABasicAnimation(keyPath: "shadowOpacity")
      fade.fromValue = layer.presentation()?.shadowOpacity ?? layer.shadowOpacity
      fade.toValue = opacity(shadow)
      fade.duration = duration
      fade.timingFunction = CAMediaTimingFunction(name: .easeOut)
      layer.shadowOpacity = opacity(shadow)
      layer.add(fade, forKey: "shadowOpacity")
    }
  }

  /// Lifts the copy from the trigger as the press left it, grown by `pressed` and casting `shadow`. A keyboard that's up
  /// (`typing`) leaves as the lift starts, as UIKit's menu has it (willHide 7-10 ms after `willDisplayMenu`, 18.5 and
  /// 26.5), and the row its leaving moves carries the menu along.
  func open(pressed: CGAffineTransform, shadow: Float, typing: Bool = false) {
    openedAt = CACurrentMediaTime()
    row = from
    keyboardUp = typing
    pressGrow = CGAffineTransform(a: pressed.a, b: pressed.b, c: pressed.c, d: pressed.d, tx: 0, ty: 0)
    let start = startFrame
    let initialClip = sourceClip
    // The press's shadow carries on under the copy.
    for (layer, _) in shadowCasters { layer.shadowOpacity = shadow }
    picture.transform = startTransform
    picture.center = CGPoint(x: start.midX, y: start.midY)
    fit(to: start)
    rides.transform = barCarried(with: start)

    // Reduce Motion doesn't change UIKit's lift (27.2: +13.7 → +25.7 pt over ~180 ms, as without it), only the menu
    // fades in rather than growing.
    let glass = Self.hasGlass
    // Where the list hides part of the source (its clip, or a row or bar drawn over it), UIKit 18.5 shows the whole
    // preview over it from the lift's first frame; 27.2 lifts a copy in the list with the one above everything and
    // cross-fades them over ~0.24 s (ω ≈ 27), so what the list hides fades in (ios-clip, 12-13). A row that leaves with
    // the keyboard takes the copy in it away from the one above, so there's only the one above.
    placeListCopy(center: CGPoint(x: start.midX, y: start.midY), transform: startTransform)
    if glass && !typing {
      listCopy.alpha = 1
      follows.alpha = 0
      glassSpring(duration: 0.24, bounce: 0) {
        self.follows.alpha = 1
        self.listCopy.alpha = 0
      }
    }
    if still {
      bar.alpha = 0
      panel.alpha = 0
    } else {
      if offer.hasReactions {
        if glass {
          // A 16 pt bead as it shows (~90-140 ms), 32 pt by ~220 ms, then the pill from ~200 ms, on the frame clock.
          let opened = CACurrentMediaTime()
          let seed = barBead(on: target, size: Self.barSeed)
          barGlass = RectSpring(seed)
          glassAim = nil
          glassPlan = [
            (opened + 0.11, barBead(on: target), 45),
            (opened + 0.2, bar.bounds, Self.springOmega(duration: 0.33)),
          ]
          layOutBar(seed)
          bar.alpha = 0
          barMaterial.effect = surfaceEffect
          runFrames()
        } else {
          bar.transform = barShrunk(0.2)
        }
      }
      if offer.hasActions {
        panel.transform = panelShrunk(glass ? Self.glassPanelSeed : 0.2, copy: start, clip: initialClip)
      }
    }

    // Only the glyphs reveal; the tap targets draw nothing.
    for (index, cell) in cells.enumerated() {
      cell.glyphHolder.alpha = 0
      if !still && !glass {
        cell.glyphHolder.transform = CGAffineTransform(translationX: 0, y: 12).scaledBy(x: 0.65, y: 0.65)
      }
      let reveal: () -> Void = {
        cell.glyphHolder.alpha = 1
        cell.glyphHolder.transform = .identity
      }
      if glass {
        // As Messages': they fade in where they rest, shown only once the widening glass reaches them.
        glassSpring(duration: 0.25, bounce: 0, delay: still ? 0 : 0.27, reveal)
      } else {
        UIView.animate(
          withDuration: Self.openDuration * 0.72,
          delay: Self.openDuration / 22 * Double(1 + index),
          usingSpringWithDamping: 0.78,
          initialSpringVelocity: 0.2,
          options: [.allowUserInteraction],
          animations: reveal
        )
      }
    }

    rows.forEach { $0.view.alpha = 0 }
    tick.prepare()

    let copyChanges: () -> Void = {
      self.picture.transform = self.restTransform
      self.picture.center = CGPoint(x: self.target.midX, y: self.target.midY)
      self.fit(to: self.target)
      self.placeListCopy(center: CGPoint(x: self.target.midX, y: self.target.midY), transform: self.restTransform)
      self.rides.transform = .identity
    }
    // UIKit's lifted preview at real time (press probe): 18.5 ω 18.2 ζ 0.79, 26.5 ω 19.5 ζ 0.78, 27.2 ω 18.3–19.1
    // ζ 0.76–0.83.
    glassSpring(duration: Self.liftDuration, bounce: 0.2, copyChanges)
    shade(over: Self.openDuration) { $0.lifted }

    let barChanges: () -> Void = {
      guard self.offer.hasReactions else { return }
      self.barMaterial.effect = self.surfaceEffect
      self.bar.transform = .identity
      self.bar.alpha = 1
    }
    let menuChanges: () -> Void = {
      if !glass {
        self.blur.effect = UIBlurEffect(style: .systemUltraThinMaterial)
        self.scrim.alpha = 0.12
        barChanges()
      } else {
        self.scrim.alpha = 1
      }
      if self.offer.hasActions {
        self.panelMaterial.effect = self.surfaceEffect
        self.panel.transform = .identity
        self.panel.alpha = 1
      }
      self.rows.forEach { $0.view.alpha = 1 }
    }
    let menuCompletion: (Bool) -> Void = { _ in
      guard !self.phase.isClosingOrClosed else { return }
      if self.rowList.isScrollEnabled { self.rowList.flashScrollIndicators() }
      if let first = self.cells.first?.view ?? self.rows.first(where: { !$0.disabled })?.view {
        UIAccessibility.post(notification: .layoutChanged, argument: first)
      }
    }
    if glass {
      glassSpring(duration: 0.25, bounce: 0.1, menuChanges, completion: menuCompletion)
      if still {
        glassSpring(duration: 0.25, bounce: 0, barChanges)
      } else if offer.hasReactions {
        UIView.animate(withDuration: 0.05, delay: 0.09, options: [.allowUserInteraction]) { self.bar.alpha = 1 }
      }
    } else {
      spring(Self.openDuration, damping: 0.82, menuChanges, completion: menuCompletion)
    }
    runFrames()
    if typing {
      hostWindow?.endEditing(true)
      expectKeyboardGone()
    }
  }

  /// Should the keyboard's hide never be reported, nothing waits for it longer than this.
  private func expectKeyboardGone() {
    keyboardHideFallback?.cancel()
    let fallback = DispatchWorkItem { [weak self] in
      guard let self, self.keyboardUp else { return }
      self.keyboardUp = false
      self.handBackIfReady()
    }
    keyboardHideFallback = fallback
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.8, execute: fallback)
  }

  func close(picked: HoldMenuPick?, fade: Bool = false) {
    guard !phase.isClosingOrClosed else { return }
    phase = .closing(picked: picked, animationDone: false)
    if anyEmoji.isFirstResponder { anyEmoji.resignFirstResponder() }
    if keyboardUp { expectKeyboardGone() }

    resetStretchState()
    // However the menu closes (a pick, `close()` from the app, a recycle, a rotation), the slide ends with it.
    slide = nil
    finger = nil

    // While the emoji keyboard's frozen screen stands in for the app, home is where the copy rested in it.
    let rawResting = frozen?.restingFrame ?? restingFrame?()
    let rawClip = frozen?.restingClip ?? restingClip?()
    // Reduce Motion or not, UIKit flies its preview back home (26.5 probe, `a-rm-*`); only the menu fades.
    let home = fade ? nil : rawResting
    let back = home.map(onStage)
    let closeClip = onStage(rawClip ?? sourceClip)
    let backWindow = back.flatMap { listWindow(frame: $0, clip: closeClip) }
    let canFlyBack = back != nil && backWindow != nil
    let copyEnd = canFlyBack ? (back ?? target) : target
    // A copy that fades where it rests (recycled row, rotation) isn't under the list's clip.
    let endClip = canFlyBack ? closeClip : stage.bounds
    if canFlyBack {
      row = home
    } else {
      stopCarrying()
      if frozen == nil { onRevealSource?() }
    }

    let glass = Self.hasGlass
    // UIKit returns its preview inside the source's superview, so what clips the source clips it from the first frame
    // and the rows and bars drawn over the source cover it, while a copy above everything shows what they hide: on
    // 18.5 whole until the return is halfway (opacity 2 × what's left of it), on 27.2 cross-faded with the one in
    // the list along the return (ios-clip, 12-13). A close can come before the lift's springs settle, so both copies
    // start from where the copy is drawn and run the close's spring alone. While the row is still moving there's only
    // the copy above, whole until it's handed back over the row.
    let inList = canFlyBack && !settling
    let shown = copyShown
    for view in [lifted, follows, copyShade, copyClipHost, picture, rides, bar] { Self.stopWhereShown(view.layer) }
    listCopy.layer.removeAllAnimations()
    if inList {
      placeListCopy(center: shown.center, transform: shown.transform)
      listCopy.alpha = glass ? 1 - follows.alpha : 1
    } else {
      listCopy.alpha = 0
    }
    // The bar goes on from where it's drawn as far as the copy goes, on the copy's spring below, so it keeps its place
    // on the copy however early the close comes; on 26+ its glass folds around it on the frame clock.
    let copyFrom = barCorner(on: picture.convert(picture.bounds, to: lifted)), copyTo = barCorner(on: copyEnd)
    let barEnd = rides.transform.translatedBy(x: copyTo.x - copyFrom.x, y: copyTo.y - copyFrom.y)
    let closeChanges: () -> Void = {
      self.follows.transform = .identity
      self.rides.transform = barEnd
      self.lifted.transform = .identity
      self.stays.transform = .identity
      if !self.still {
        if self.offer.hasActions {
          let scale = glass ? Self.glassPanelSeed : 0.2
          self.panel.transform = self.panelShrunk(scale, copy: copyEnd, clip: endClip)
        }
        if self.offer.hasReactions && !glass {
          self.bar.transform = self.barShrunk(0.2)
        }
      }
      self.panelMaterial.effect = nil
      if !glass {
        self.barMaterial.effect = nil
        self.bar.alpha = 0
      }
      self.scrim.alpha = 0

      if let home, let back, canFlyBack {
        self.picture.transform = self.sourceTransform
        self.picture.center = CGPoint(x: back.midX, y: back.midY)
        self.fit(to: back)
        if inList {
          self.placeListCopy(center: CGPoint(x: home.midX, y: home.midY), transform: self.sourceTransform)
          self.listCopy.alpha = 1
        }
        if glass { self.follows.alpha = inList ? 0 : 1 }
      } else {
        self.picture.transform = self.restTransform
        self.picture.alpha = 0
      }
    }
    let closeCompletion: (Bool) -> Void = { _ in
      if case .closing(let picked, _) = self.phase {
        self.phase = .closing(picked: picked, animationDone: true)
      }
      self.handBackIfReady()
    }
    shade(over: glass ? 0.25 : Self.closeDuration) { _ in 0 }
    if glass {
      // Messages 27.2: the panel and the emoji are gone within ~100 ms of the close, while the bubble takes ~200 ms
      // to fold home and the bar's glass ~230 ms to fade as it folds to the bead.
      // Fading each glyph, not their layer, also stops a reveal still waiting to start.
      UIView.animate(withDuration: 0.08, delay: 0, options: [.beginFromCurrentState, .curveEaseOut]) {
        self.panel.alpha = 0
        self.cells.forEach { $0.glyphHolder.alpha = 0 }
      }
      UIView.animate(withDuration: 0.23, delay: 0, options: [.beginFromCurrentState, .curveEaseOut]) {
        self.bar.alpha = 0
      }
      foldGlass(onto: copyEnd.offsetBy(dx: -barEnd.tx, dy: -barEnd.ty))
      glassSpring(duration: 0.25, bounce: 0, closeChanges, completion: closeCompletion)
    } else {
      spring(Self.closeDuration, damping: 1, {
        closeChanges()
        self.panel.alpha = 0
      }, completion: closeCompletion)
      // 18.5's blur is gone by the time its preview is halfway home, before the copy above everything fades, so the
      // copy in the list never shows through it blurred (ios-clip, 12-13).
      // The close's spring, on whatever the return moves: the copy's position, or only its transform when its centre
      // is already home (every earlier animation was stopped above, so any spring here is the close's).
      let motion = [picture, listCopy, lifted, follows].lazy
        .flatMap { view in (view.layer.animationKeys() ?? []).compactMap { view.layer.animation(forKey: $0) as? CASpringAnimation } }
        .first
      UIView.animate(
        withDuration: motion.map(Self.halfway) ?? Self.closeDuration / 2,
        delay: 0,
        options: [.beginFromCurrentState, .curveEaseOut]
      ) { self.blur.effect = nil }
      if inList { holdGhostToHalfway(along: motion) }
    }
  }

  /// When `spring`, run from 0 to 1, first reaches one half.
  private static func halfway(_ spring: CASpringAnimation) -> TimeInterval {
    var x = 0.0, v = Double(spring.initialVelocity), t = 0.0
    let k = Double(spring.stiffness), c = Double(spring.damping), m = Double(max(spring.mass, 0.001))
    while x < 0.5 && t < 1 {
      v += (-k * (x - 1) - c * v) / m * 0.0005
      x += v * 0.0005
      t += 0.0005
    }
    return t / Double(spring.speed > 0 ? spring.speed : 1)
  }

  /// iOS 18: the copy above everything stays whole until the return is halfway home, then fades by its landing
  /// (opacity 2 × what's left of the return, as 18.5's measured). Core Animation clamps opacity only as it draws, so
  /// the copy's own spring run from 2 to 0 gives exactly that.
  private func holdGhostToHalfway(along motion: CASpringAnimation?) {
    let fade = (motion?.copy() as? CABasicAnimation) ?? CABasicAnimation()
    fade.keyPath = "opacity"
    fade.fromValue = 2
    fade.toValue = 0
    fade.byValue = nil
    fade.isAdditive = false
    fade.delegate = nil
    if motion == nil { fade.duration = Self.closeDuration }
    follows.layer.opacity = 0
    follows.layer.add(fade, forKey: "opacity")
  }

  private func handBackIfReady() {
    guard case .closing(let picked, true) = phase, !keyboardUp, !settling, carry.value == carryAim else { return }
    keyboardHideFallback?.cancel()
    keyboardHideFallback = nil
    phase = .closed
    stopFrames()
    // Reveal the live source and remove the overlay (along with any frozen screen) in the same commit.
    onRevealSource?()
    listCopy.removeFromSuperview()
    frozen = nil
    removeFromSuperview()
    if let restoreTarget = previousAccessibilityElement ?? sourceAccessibilityElement {
      UIAccessibility.post(notification: .layoutChanged, argument: restoreTarget)
    }
    onClosed?(picked)
  }

  func removeNow() {
    keyboardHideFallback?.cancel()
    keyboardHideFallback = nil
    stopFrames()
    phase = .closed
    if anyEmoji.isFirstResponder { anyEmoji.resignFirstResponder() }
    frozen = nil
    layer.removeAllAnimations()
    listCopy.removeFromSuperview()
    removeFromSuperview()
  }

  /// The trigger now shows another item (a recycled row), so nothing goes back to it: an open menu closes where it
  /// is, and a copy already on its way home leaves the list and fades out above it where it is.
  func sourceGone() {
    guard phase.isClosingOrClosed else {
      close(picked: nil, fade: true)
      return
    }
    listCopy.removeFromSuperview()
    stopCarrying()
    // Everything the return moves stops where it's drawn, the bar with the copy, so nothing flies on onto the item
    // the row now shows.
    for view in [lifted, follows, copyShade, copyClipHost, picture, rides] { Self.stopWhereShown(view.layer) }
    foldGlass(onto: picture.convert(picture.bounds, to: rides))
    UIView.animate(withDuration: 0.15, delay: 0, options: [.beginFromCurrentState, .curveEaseOut]) {
      self.follows.alpha = 0
    } completion: { _ in
      // The return may have ended before this, waiting only for the row that's gone.
      self.handBackIfReady()
    }
  }

  /// Ends at once, skipping what's left of the close: the source shows again and a pick already
  /// made is handed back, as at the end of a normal close.
  func finish() {
    let picked: HoldMenuPick?
    switch phase {
    case .closed: return
    case .closing(let chosen, _): picked = chosen
    case .open, .typingEmoji: picked = nil
    }
    removeNow()
    onRevealSource?()
    onClosed?(picked)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if bounds.size != openedSize, !phase.isClosingOrClosed { close(picked: nil, fade: true) }
  }

  // MARK: - Picking, Slide & Stretch

  private func choose(_ item: OverlayItem) {
    guard !phase.isClosingOrClosed else { return }
    let directTap = slide == nil
    switch item {
    case .anyEmoji:
      guard let moreEmoji = offer.reactions?.moreEmoji else { return }
      switch moreEmoji {
      case .emojiKeyboard:
        if settling { emojiWanted = true } else { startTypingEmoji() }
      case .moreReactions:
        if directTap { tick.selectionChanged() }
        close(picked: .more)
      }
    case .reaction(let index, _):
      if directTap { tick.selectionChanged() }
      close(picked: .reaction(index))
    case .action(let index):
      if directTap { tick.selectionChanged() }
      close(picked: .action(index))
    }
  }

  private func resting(_ view: UIView) -> CGRect {
    CGRect(
      x: view.center.x - view.bounds.width / 2,
      y: view.center.y - view.bounds.height / 2,
      width: view.bounds.width,
      height: view.bounds.height
    )
  }

  /// What a tap at `point` would choose. A slide asks the same hit test a tap gets, so both reach only what's drawn.
  private func item(at point: CGPoint) -> OverlayItem? {
    guard let hit = hitTest(point, with: nil) else { return nil }
    if let cell = cells.first(where: { hit.isDescendant(of: $0.view) }) { return cell.item }
    return rows.first(where: { !$0.disabled && hit.isDescendant(of: $0.view) })?.item
  }

  private func itemAt(_ point: HoldMenuPoint) -> String? {
    item(at: CGPoint(x: point.x, y: point.y))?.id
  }

  func track(_ at: CGPoint) {
    guard !phase.isClosingOrClosed, slide != nil else { return }
    finger = at
    stretch(toward: at)
    hover()
  }

  /// What's under the finger depends on where the finger is and where the stretch has carried the bar and panel,
  /// so it's looked up again whenever either moves.
  private func hover() {
    guard !phase.isClosingOrClosed, var slide, let finger else { return }
    let changed = slide.move(to: menuPoint(finger)) { itemAt($0) }
    self.slide = slide
    guard changed else { return }
    highlight(slide.over)
    guard slide.over != nil else { return }
    if highlightedOnce { tick.selectionChanged() }
    highlightedOnce = true
  }

  private func stretch(toward point: CGPoint) {
    guard !still, !offer.rtl, let down = fingerStart else { return }
    if stretchOrigin == nil {
      stretchOrigin = HoldMenuStretch.origin(
        down: down,
        finger: point,
        distance: CGFloat(HoldMenuSlide.defaultStartDistance)
      )
    }
    guard let origin = stretchOrigin else { return }

    let reach: CGRect? = offer.hasReactions ? {
      let barRect = stage.convert(resting(bar), to: self)
      return CGRect(
        x: barRect.minX,
        y: barRect.minY - Self.barLook.focusReach,
        width: barRect.width,
        height: barRect.height + Self.barLook.focusReach
      )
    }() : nil

    let actionsRect: CGRect? = offer.hasActions ? stage.convert(resting(panel), to: self) : nil
    let shape = HoldMenuStretch(
      origin: origin,
      copy: stage.convert(target, to: self),
      actions: actionsRect,
      bar: reach,
      side: stretchSide
    )
    if shape.holds(point) { enteredSurface = true }
    let move: CGVector = shape.holds(point)
      ? .zero
      : shape.kept(
          shape.pull(CGVector(dx: point.x - origin.x, dy: point.y - origin.y)),
          clipTop: clip.frame.minY
        )
    let scale = Self.drag.panelShrinks ? shape.scale(at: point, enteredSurface: enteredSurface) : 1
    aimStretch(move: move, scale: scale)
  }

  private var stretchSide: HoldMenuStretch.Side { HoldMenuStretch.Side(placement.arrangement, alignRight: offer.alignRight) }

  private func aimStretch(move: CGVector, scale: CGFloat) {
    stretchAim = (move, scale)
    stretching = true
    runFrames()
  }

  // MARK: - Frame clock

  /// One display link steps what UIKit springs can't: the finger's stretch, the carry after a row that moves and, on 26+,
  /// the bar's glass, whose size changes from a bead to the pill and back and must take touches only where it's drawn.
  private func runFrames() {
    guard frameLink == nil else { return }
    let link = CADisplayLink(target: WeakDisplayTarget(self), selector: #selector(WeakDisplayTarget.step(_:)))
    link.add(to: .main, forMode: .common)
    frameLink = link
  }

  private func stopFrames() {
    frameLink?.invalidate()
    frameLink = nil
    steppedTo = nil
  }

  fileprivate func step(_ link: CADisplayLink) {
    // A frame late after the app was suspended steps on as one long frame, not as all the time it missed.
    let time = min(CGFloat(link.targetTimestamp - (steppedTo ?? link.timestamp)), 0.1)
    steppedTo = link.targetTimestamp
    let carryMoves = stepCarry(at: link.timestamp, by: time)
    let stretchMoves = stepStretch(at: link.timestamp, by: time)
    let glassMoves = stepGlass(at: link.timestamp, by: time)
    hover()
    if !carryMoves && !stretchMoves && !glassMoves && !(slide != nil && menuMoves) { stopFrames() }
  }

  /// UIKit is still springing the bar, the panel or an emoji into view, so what's under a resting finger can change.
  private var menuMoves: Bool {
    ([bar, panel] + cells.map(\.glyphHolder)).contains { !($0.layer.animationKeys() ?? []).isEmpty }
  }

  /// Returns whether the menu has yet to land, or to be carried where it's going.
  private func stepCarry(at now: CFTimeInterval, by time: CGFloat) -> Bool {
    if !landed {
      if let row, let current = restingFrame?(), current != row {
        carryAim = phase.isClosingOrClosed
          ? carryAim + current.minY - row.minY
          : CGFloat(place(on: current).copy.y - placement.copy.y)
        self.row = current
        rowMovedAt = now
        dropListCopy()
      }
      // Lists settle a frame or two after the keyboard has gone; one that never does isn't waited for.
      let still = rowMovedAt.map { now - $0 > 0.1 } ?? true
      let elapsed = now - openedAt
      if elapsed > Self.liftDuration, !keyboardUp, still || elapsed > 1 { land() }
    }
    guard carry.value != carryAim || carry.velocity != 0 else { return !landed }
    carry.step(toward: carryAim, by: time, omega: Self.springOmega(duration: Self.liftDuration), damping: 0.8)
    let arrived = carry.settled(at: carryAim, within: 0.05)
    if arrived { carry = HoldMenuSpring(value: carryAim) }
    stage.transform = CGAffineTransform(translationX: 0, y: carry.value)
    if arrived { handBackIfReady() }
    return !landed || !arrived
  }

  /// Leaves only the copy above everything, whole: the one in the list goes where the row does.
  private func dropListCopy() {
    follows.layer.removeAnimation(forKey: "opacity")
    follows.alpha = 1
    listCopy.layer.removeAllAnimations()
    listCopy.alpha = 0
  }

  private func land() {
    landed = true
    if emojiWanted, case .open = phase { startTypingEmoji() }
    emojiWanted = false
    handBackIfReady()
  }

  /// The menu stays where it's drawn, whatever the row does.
  private func stopCarrying() {
    landed = true
    carry = HoldMenuSpring(value: carry.value)
    carryAim = carry.value
  }

  /// Returns whether the glass is still on its way.
  private func stepGlass(at now: CFTimeInterval, by time: CGFloat) -> Bool {
    guard var shape = barGlass else { return false }
    while let next = glassPlan.first, now >= next.at {
      glassAim = (next.rect, next.omega)
      glassPlan.removeFirst()
    }
    guard let aim = glassAim else { return !glassPlan.isEmpty }
    shape.step(toward: aim.rect, by: time, omega: aim.omega)
    let settled = glassPlan.isEmpty && shape.settled(at: aim.rect)
    if settled {
      shape = RectSpring(aim.rect)
      glassAim = nil
    }
    barGlass = shape
    layOutBar(shape.rect)
    if phase.isClosingOrClosed {
      glyphRow.transform = CGAffineTransform(translationX: 0, y: shape.rect.midY - bar.bounds.midY)
    }
    return !settled
  }

  /// Returns whether the stretch is still on its way.
  private func stepStretch(at now: CFTimeInterval, by time: CGFloat) -> Bool {
    guard stretching else { return false }
    if let releaseAt = stretchReleaseAt, now >= releaseAt {
      stretchReleaseAt = nil
      stretchAim = (.zero, 1)
    }
    let drag = Self.drag
    stretchX.step(toward: stretchAim.move.dx, by: time, omega: drag.omega, damping: drag.damping)
    stretchY.step(toward: stretchAim.move.dy, by: time, omega: drag.omega, damping: drag.damping)
    stretchScale.step(toward: stretchAim.scale, by: time, omega: drag.omega, damping: drag.damping)

    let settled = stretchReleaseAt == nil
      && stretchX.settled(at: stretchAim.move.dx, within: 0.02)
      && stretchY.settled(at: stretchAim.move.dy, within: 0.02)
      && stretchScale.settled(at: stretchAim.scale, within: 0.0002)
    if settled {
      stretchX = HoldMenuSpring(value: stretchAim.move.dx)
      stretchY = HoldMenuSpring(value: stretchAim.move.dy)
      stretchScale = HoldMenuSpring(value: stretchAim.scale)
    }
    drawStretch()
    if settled { stretching = false }
    return !settled
  }

  private func drawStretch() {
    let move = CGAffineTransform(translationX: stretchX.value, y: stretchY.value)
    follows.transform = move
    if !phase.isClosingOrClosed {
      placeListCopy(
        center: CGPoint(x: target.midX + stretchX.value, y: target.midY + carry.value + stretchY.value),
        transform: restTransform
      )
    }
    rides.transform = Self.drag.barFollowsSideways ? move : CGAffineTransform(translationX: 0, y: stretchY.value)
    guard Self.drag.panelShrinks, offer.hasActions else { return }
    let corner = HoldMenuStretch.anchor(actions: resting(panel), side: stretchSide, alignRight: offer.alignRight)
    let dx = corner.x - stays.bounds.midX
    let dy = corner.y - stays.bounds.midY
    let scale = stretchScale.value
    stays.transform = CGAffineTransform(translationX: dx, y: dy)
      .scaledBy(x: scale, y: scale)
      .translatedBy(x: -dx, y: -dy)
  }

  private func resetStretchState() {
    stretching = false
    stretchReleaseAt = nil
    stretchAim = (.zero, 1)
    stretchX = HoldMenuSpring(value: 0)
    stretchY = HoldMenuSpring(value: 0)
    stretchScale = HoldMenuSpring(value: 1)
  }

  private func springBack(immediate: Bool = false) {
    guard stretching || stretchAim.move != .zero || stretchAim.scale != 1 else { return }
    if immediate {
      stretchReleaseAt = nil
      aimStretch(move: .zero, scale: 1)
    } else {
      stretchReleaseAt = CACurrentMediaTime() + Self.drag.releaseDelay
      aimStretch(move: stretchAim.move, scale: stretchAim.scale)
    }
  }

  func letGo(at: CGPoint?) {
    guard !phase.isClosingOrClosed, var slide else { return }
    let ending = at.map { slide.end(at: menuPoint($0)) { itemAt($0) } } ?? slide.cancel()
    self.slide = nil
    finger = nil
    highlight(nil)
    if case .pick(let id) = ending {
      if let picked = cells.first(where: { $0.item.id == id })?.item {
        if picked == .anyEmoji { springBack(immediate: true) }
        choose(picked)
        return
      } else if let picked = rows.first(where: { !$0.disabled && $0.item.id == id })?.item {
        choose(picked)
        return
      }
    }
    springBack()
  }

  @objc private func hovered(_ recognizer: UIHoverGestureRecognizer) {
    guard !phase.isClosingOrClosed, slide == nil else { return }
    switch recognizer.state {
    case .began, .changed: highlight(item(at: recognizer.location(in: self))?.id)
    default: highlight(nil)
    }
  }

  private func highlight(_ id: String?) {
    let focusedIndex = cells.firstIndex { $0.item.id == id && $0.item != .anyEmoji }

    for (index, entry) in cells.enumerated() {
      let focused = entry.item.id == id
      let lifts = focused && entry.item != .anyEmoji && !still
      var slotTransform: CGAffineTransform = .identity
      var glyphTransform: CGAffineTransform = .identity
      if lifts {
        glyphTransform = CGAffineTransform(translationX: 0, y: -Self.focusRise)
          .scaledBy(x: Self.focusScale, y: Self.focusScale)
      } else if !still, let focusedIndex {
        // Neighbours move apart on screen, which right to left is the reverse of reading order.
        let delta = offer.rtl ? focusedIndex - index : index - focusedIndex
        if delta == -1 {
          slotTransform = CGAffineTransform(translationX: -Self.neighborNudge, y: 0)
        } else if delta == 1 {
          slotTransform = CGAffineTransform(translationX: Self.neighborNudge, y: 0)
        }
      }

      spring(Self.touchDuration, damping: lifts ? 0.72 : 0.92) {
        // Only the drawn emoji moves apart; the tap targets stay put so the bar has no gaps between them.
        entry.glyphHolder.transform = slotTransform
        entry.glyph.transform = glyphTransform
        entry.room.transform = lifts ? .identity : Self.roomShut
      }
      entry.glyphHolder.backgroundColor = entry.selected
        ? reactionSelectedColor
        : (focused && !lifts ? highlightColor : .clear)
    }

    for entry in rows where !entry.disabled {
      entry.view.backgroundColor = entry.item.id == id ? highlightColor : .clear
    }
  }

  override func accessibilityPerformEscape() -> Bool {
    close(picked: nil)
    return true
  }

  override var accessibilityElements: [Any]? {
    get {
      var elements: [Any] = offer.hasReactions ? [cellRow] : []
      if offer.hasActions, !phase.isTypingEmoji {
        elements.append(rowList)
      }
      return elements
    }
    set {}
  }

  // MARK: - Native Emoji Keyboard with Root-Snapshot Shield

  private func freeze() {
    guard let hostView else { return }
    // Freeze the app's screen behind the overlay before the keyboard rises, so KeyboardAvoidingView or
    // react-native-keyboard-controller shifts stay hidden (also over a React Native <Modal>). The screen
    // is the host's subview that holds the trigger.
    var appScreen = sourceAccessibilityElement
    while let view = appScreen, view.superview !== hostView { appScreen = view.superview }
    let resting = (frame: restingFrame?(), clip: restingClip?())
    // The copy in the list moves over the shield, into the list's window there, before the screen is frozen. Still
    // fading out of the lift (an early `+` on 26+), it's done fading at once, and the screen is frozen as it is
    // once it's gone, so the shield never holds it.
    let listCopyDrawn = (listCopy.layer.presentation()?.opacity ?? Float(listCopy.alpha)) > 0
    dropListCopy()
    let frozenList = UIView(frame: resting.clip ?? sourceClip)
    frozenList.bounds.origin = frozenList.frame.origin
    frozenList.clipsToBounds = true
    frozenList.isUserInteractionEnabled = false
    frozenList.addSubview(listCopy)
    listHomeLinear = .identity
    var shield: UIView?
    if let appScreen, let snap = appScreen.snapshotView(afterScreenUpdates: listCopyDrawn) {
      snap.frame = convert(appScreen.bounds, from: appScreen)
      snap.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      snap.isUserInteractionEnabled = false
      insertSubview(snap, at: 0)
      shield = snap
    }
    insertSubview(frozenList, at: shield == nil ? 0 : 1)
    frozen = FrozenScreen(shield: shield, list: frozenList, restingFrame: resting.frame, restingClip: resting.clip)
  }

  /// The emoji keyboard is down with the menu still open: the live screen shows again, and the copy in the list goes
  /// back to the trigger's view, so a later `+` freezes the screen as it is then.
  private func thaw() {
    guard let frozen else { return }
    self.frozen = nil
    frozen.shield?.removeFromSuperview()
    frozen.list.removeFromSuperview()
    listHome?.addSubview(listCopy)
    listHomeLinear = sourceTransform
  }

  private func startTypingEmoji() {
    guard case .open = phase else { return }
    phase = .typingEmoji
    // The list moves under the emoji keyboard too, behind the frozen screen.
    landed = true
    // `+` again while the keyboard is still going down: the screen frozen for it still stands in for the app.
    if frozen == nil { freeze() }
    spring(0.18, damping: 1) { self.panel.alpha = 0 }
    panel.isUserInteractionEnabled = false
    anyEmoji.becomeFirstResponder()
  }

  /// Typing ended without a pick (the iPad's keyboard key, a hardware keyboard, the responder taken): the menu is
  /// open again, and the frozen screen stays until the keyboard is down.
  private func stopTypingEmoji() {
    guard phase.isTypingEmoji else { return }
    phase = .open
    if !keyboardUp { thaw() }
    panel.isUserInteractionEnabled = true
    spring(0.18, damping: 1) {
      self.panel.alpha = 1
      self.lifted.transform = .identity
    }
  }

  @objc private func keyboardShows(_ note: Notification) {
    guard anyEmoji.isFirstResponder else { return }
    keyboardUp = true
  }

  @objc private func keyboardHid(_ note: Notification) {
    keyboardHideFallback?.cancel()
    keyboardUp = false
    switch phase {
    case .open: thaw()
    case .closing: handBackIfReady()
    case .typingEmoji, .closed: break
    }
  }

  @objc private func keyboardMoves(_ note: Notification) {
    guard phase.isTypingEmoji,
      let end = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue
    else { return }
    let top = convert(end, from: nil).minY
    let copy = stage.convert(target, to: self)
    let topBound = offer.hasReactions
      ? stage.convert(resting(bar), to: self).minY - Self.barLook.focusReach
      : copy.minY
    let wanted = min(0, top - CGFloat(HoldMenuLayoutOptions.default.gap) - copy.maxY)
    let lift = max(wanted, CGFloat(placement.viewport.y) - topBound)
    let duration = (note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double) ?? 0.25
    let curve = (note.userInfo?[UIResponder.keyboardAnimationCurveUserInfoKey] as? UInt) ?? 7
    UIView.animate(
      withDuration: duration,
      delay: 0,
      options: [UIView.AnimationOptions(rawValue: curve << 16), .beginFromCurrentState]
    ) {
      self.lifted.transform = CGAffineTransform(translationX: 0, y: lift)
    }
  }
}

// MARK: - Helpers

private final class EmojiField: UITextField {
  override var textInputMode: UITextInputMode? {
    UITextInputMode.activeInputModes.first { $0.primaryLanguage == "emoji" } ?? super.textInputMode
  }
}

private extension String {
  var lastSingleEmoji: String? {
    guard let ch = last else { return nil }
    let scalars = ch.unicodeScalars
    let hasEmoji = scalars.contains {
      $0.properties.isEmojiPresentation || ($0.properties.isEmoji && scalars.count > 1)
    }
    return hasEmoji ? String(ch) : nil
  }
}

extension HoldMenuPlacement {
  static let unplaced = HoldMenuPlacement(
    arrangement: .keep,
    copy: menuRect(.zero),
    scale: 1,
    bar: nil,
    actions: nil,
    viewport: menuRect(.zero),
    clip: menuRect(.zero)
  )
}

/// A rect whose edges each follow a critically damped spring, stepped by the overlay's frame clock.
private struct RectSpring {
  private var x: HoldMenuSpring
  private var y: HoldMenuSpring
  private var width: HoldMenuSpring
  private var height: HoldMenuSpring

  init(_ rect: CGRect) {
    x = HoldMenuSpring(value: rect.minX)
    y = HoldMenuSpring(value: rect.minY)
    width = HoldMenuSpring(value: rect.width)
    height = HoldMenuSpring(value: rect.height)
  }

  var rect: CGRect { CGRect(x: x.value, y: y.value, width: max(0, width.value), height: max(0, height.value)) }

  mutating func step(toward aim: CGRect, by time: CGFloat, omega: CGFloat) {
    x.step(toward: aim.minX, by: time, omega: omega, damping: 1)
    y.step(toward: aim.minY, by: time, omega: omega, damping: 1)
    width.step(toward: aim.width, by: time, omega: omega, damping: 1)
    height.step(toward: aim.height, by: time, omega: omega, damping: 1)
  }

  func settled(at aim: CGRect) -> Bool {
    x.settled(at: aim.minX, within: 0.05) && y.settled(at: aim.minY, within: 0.05)
      && width.settled(at: aim.width, within: 0.05) && height.settled(at: aim.height, within: 0.05)
  }
}

private final class WeakDisplayTarget: NSObject {
  private weak var overlay: HoldMenuOverlay?
  init(_ overlay: HoldMenuOverlay) { self.overlay = overlay }
  @objc func step(_ link: CADisplayLink) {
    guard let overlay else {
      link.invalidate()
      return
    }
    overlay.step(link)
  }
}

private final class PassThroughView: UIView {
  /// Its views take touches wherever it has carried them; what it's in bounds them.
  var unbounded = false

  override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
    unbounded || super.point(inside: point, with: event)
  }

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    let hit = super.hitTest(point, with: event)
    return hit === self ? nil : hit
  }
}

/// Holds what UIKit springs into place (the bar, its holder riding with the copy, the panel, or everything lifted as
/// the emoji keyboard moves it), and hit-tests it where it's drawn. UIKit hit-tests the end frame and alpha an
/// animation committed at its start, so mid-open a tap would land on the row or emoji that will be there rather than
/// the one shown. A touch is mapped through the holder's presentation layer instead, so it lands on what's under it on
/// screen. The holder itself draws nothing: on 26+ the bar's glass grows inside it, and a tap the glass hasn't reached
/// goes on to the dismiss behind.
private final class ShownView: UIView {
  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    var onScreen = point
    if let shown = layer.presentation(), let holder = superview,
      let holderShown = holder.layer.presentation()
    {
      guard shown.opacity > 0.01 else { return nil }
      onScreen = shown.convert(convert(point, to: holder), from: holderShown)
    }
    let hit = super.hitTest(onScreen, with: event)
    return hit === self ? nil : hit
  }
}

/// An emoji's tap target, the bar's full height. Its emoji is drawn apart from it (`glyph`, revealed after the
/// glass has grown), so it takes touches only while that emoji is on screen.
private final class ReactionTarget: UIControl {
  private weak var glyph: UIView?

  init(frame: CGRect, glyph: UIView) {
    self.glyph = glyph
    super.init(frame: frame)
  }

  required init?(coder: NSCoder) { nil }

  override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
    guard super.point(inside: point, with: event), let glyph else { return false }
    return (glyph.layer.presentation()?.opacity ?? Float(glyph.alpha)) > 0.01
  }
}

private func menuPoint(_ point: CGPoint) -> HoldMenuPoint {
  HoldMenuPoint(x: Double(point.x), y: Double(point.y))
}

private func menuSize(_ size: CGSize) -> HoldMenuSize {
  HoldMenuSize(width: Double(size.width), height: Double(size.height))
}

private func menuRect(_ rect: CGRect) -> HoldMenuRect {
  HoldMenuRect(
    x: Double(rect.minX), y: Double(rect.minY),
    width: Double(rect.width), height: Double(rect.height)
  )
}

private func menuInsets(_ insets: UIEdgeInsets) -> HoldMenuInsets {
  HoldMenuInsets(
    top: Double(insets.top), left: Double(insets.left),
    bottom: Double(insets.bottom), right: Double(insets.right)
  )
}

private func cgRect(_ rect: HoldMenuRect) -> CGRect {
  CGRect(x: rect.x, y: rect.y, width: rect.width, height: rect.height)
}
