import GameController
import UIKit

private enum HoldMenuItem: Equatable {
  case emoji(String)
  case anyEmoji
  case action(String)

  var id: String {
    switch self {
    case .emoji(let emoji): return "emoji:\(emoji)"
    case .anyEmoji: return "any-emoji"
    case .action(let id): return "action:\(id)"
    }
  }
}

/// Native UIKit overlay for expo-hold-menu on iOS.
/// Runs blur/glass, lift shadow, copy flight, bar/panel springs, magnetic emoji bounce,
/// interactive stretch, and dismiss on a single main-thread UIKit clock.
final class HoldMenuOverlay: UIView {
  var onLanded: (() -> Void)?
  var onClosed: ((HoldMenuPick?) -> Void)?
  var onFading: (() -> Void)?
  var restingFrame: (() -> CGRect?)?
  var restingClip: (() -> CGRect?)?
  var onWantsEmojiKeyboard: (() -> Void)?

  private let offer: HoldMenuOffer
  private let theme: HoldMenuResolvedTheme
  private let colors: HoldMenuResolvedColors
  private let picture: UIView
  private let from: CGRect
  private let sourceClip: CGRect
  private let shownTransform: CGAffineTransform
  private let openedSize: CGSize
  private weak var hostWindow: UIWindow?

  private let blur = UIVisualEffectView(effect: nil)
  private let scrim = UIView()
  private let dismiss = UIControl()
  private let clip = ClipView()
  private let bar = UIView()
  private let barMaterial = UIVisualEffectView(effect: nil)
  private let panel = UIView()
  private let panelMaterial = UIVisualEffectView(effect: nil)
  private let rowList = UIScrollView()
  private let copyClipHost = PassThroughView()
  private let copyLiftShadow = UIView()
  private var windowMask: WindowMask?
  private let anyEmoji = EmojiField(frame: .zero)

  private var cells: [(item: HoldMenuItem, view: UIControl, glyph: UIView)] = []
  private var rows: [(item: HoldMenuItem, view: UIControl, disabled: Bool)] = []
  private var placement = HoldMenuPlacement.unplaced
  private var slide: HoldMenuSlide?

  private let follows = PassThroughView()
  private let lifted = PassThroughView()
  private let stays = PassThroughView()
  private let fingerStart: CGPoint?
  private var stretchOrigin: CGPoint?
  private var enteredSurface = false
  private var stretchX = HoldMenuSpring(value: 0)
  private var stretchY = HoldMenuSpring(value: 0)
  private var stretchScale = HoldMenuSpring(value: 1)
  private var stretchAim = (move: CGVector.zero, scale: CGFloat(1))
  private var stretchReleaseAt: CFTimeInterval?
  private var stretchLink: CADisplayLink?
  private var stretchSteppedTo: CFTimeInterval?
  private var highlightedOnce = false

  private enum Phase {
    case open
    case typingEmoji(keyboardShown: Bool)
    case closing(picked: HoldMenuPick?, keyboardShown: Bool, animationDone: Bool)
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

  private var stage: UIView { clip }
  private var still: Bool { UIAccessibility.isReduceMotionEnabled }

  init(
    hostView: UIView,
    window: UIWindow,
    picture: UIView,
    from: CGRect,
    sourceClip: CGRect,
    shownTransform: CGAffineTransform,
    offer: HoldMenuOffer,
    finger: CGPoint?
  ) {
    self.hostWindow = window
    self.picture = picture
    self.from = from
    self.sourceClip = sourceClip
    self.shownTransform = shownTransform
    self.offer = offer
    self.theme = offer.theme
    self.colors = HoldMenuResolvedColors.resolve(
      record: offer.theme.rawRecord,
      traitCollection: hostView.traitCollection
    )
    self.openedSize = hostView.bounds.size
    self.slide = finger.map { HoldMenuSlide(start: menuPoint($0)) }
    self.fingerStart = finger

    super.init(frame: hostView.bounds)
    autoresizingMask = [.flexibleWidth, .flexibleHeight]
    overrideUserInterfaceStyle = theme.interfaceStyle
    semanticContentAttribute = offer.rtl ? .forceRightToLeft : .forceLeftToRight
    accessibilityViewIsModal = true

    blur.frame = bounds
    blur.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(blur)

    scrim.frame = bounds
    scrim.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    scrim.backgroundColor = colors.scrim
    scrim.alpha = 0
    scrim.isUserInteractionEnabled = false
    addSubview(scrim)

    dismiss.frame = bounds
    dismiss.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    dismiss.isAccessibilityElement = true
    dismiss.accessibilityLabel = offer.labels.closeMenu
    dismiss.accessibilityIdentifier = "holdmenu.backdrop"
    dismiss.accessibilityTraits = .button
    dismiss.addAction(UIAction { [weak self] _ in self?.close(picked: nil) }, for: .touchUpInside)
    addSubview(dismiss)

    let area = HoldMenuLayout.area(
      window: menuSize(hostView.bounds.size),
      safe: menuInsets(hostView.safeAreaInsets)
    )
    let barSize = offer.hasReactions ? buildBar(width: CGFloat(area.width)) : nil
    let panelSize = offer.hasActions ? buildPanel(width: CGFloat(area.width)) : nil
    let options = HoldMenuLayoutOptions(pixelScale: Double(window.screen.scale))
    placement = HoldMenuLayout.place(
      window: menuSize(hostView.bounds.size),
      safe: menuInsets(hostView.safeAreaInsets),
      copy: menuRect(from),
      bar: barSize.map(menuSize),
      actions: panelSize.map(menuSize),
      alignRight: offer.alignRight,
      options: options
    )

    let clipFrame = cgRect(placement.clip)
    clip.frame = clipFrame
    clip.bounds.origin = clipFrame.origin
    clip.clipsToBounds = true
    addSubview(clip)

    for holder in [stays, follows] {
      holder.frame = clip.bounds
      holder.bounds = holder.frame
      stage.addSubview(holder)
    }

    // `follows` owns stretch only; `lifted` owns keyboard lift only.
    lifted.frame = clip.bounds
    lifted.bounds = lifted.frame
    follows.addSubview(lifted)

    if let placedActions = placement.actions, let naturalPanel = panelSize {
      panel.frame = cgRect(placedActions)
      panelMaterial.frame = panel.bounds
      panelMaterial.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      if let customSurface = colors.surface {
        panelMaterial.backgroundColor = customSurface
      }
      panel.insertSubview(panelMaterial, at: 0)
      rowList.frame = panel.bounds
      rowList.contentSize = naturalPanel
      rowList.isScrollEnabled = naturalPanel.height > panel.bounds.height + 0.5
      rowList.alwaysBounceVertical = false
      rowList.showsHorizontalScrollIndicator = false
      stays.addSubview(panel)
    }

    // Soft lift shadow behind `copyClipHost` so the visible window mask never clips its blur.
    // On iOS 26+ Liquid Glass, keep it whisper-light so it never muddies the refracting glass below.
    copyLiftShadow.isUserInteractionEnabled = false
    copyLiftShadow.bounds = CGRect(origin: .zero, size: from.size)
    copyLiftShadow.center = convert(CGPoint(x: from.midX, y: from.midY), to: stage)
    copyLiftShadow.layer.shadowColor = UIColor.black.cgColor
    copyLiftShadow.layer.shadowOpacity = 0.0
    copyLiftShadow.layer.shadowRadius = Self.hasGlass ? 14 : 16
    copyLiftShadow.layer.shadowOffset = CGSize(width: 0, height: Self.hasGlass ? 4 : 6)
    copyLiftShadow.layer.shadowPath = UIBezierPath(
      roundedRect: copyLiftShadow.bounds,
      cornerRadius: min(18, min(from.width, from.height) / 4)
    ).cgPath
    lifted.addSubview(copyLiftShadow)

    copyClipHost.frame = clip.bounds
    copyClipHost.bounds = copyClipHost.frame
    lifted.addSubview(copyClipHost)

    picture.isUserInteractionEnabled = false
    picture.bounds = CGRect(origin: .zero, size: picture.bounds.size)
    picture.center = convert(
      CGPoint(x: from.midX, y: from.minY + picture.bounds.height / 2),
      to: stage
    )
    copyClipHost.addSubview(picture)

    let initialClip = convert(sourceClip, to: stage)
    let initialWindow = still ? restWindow : (listWindow(frame: fromInStage, clip: initialClip) ?? fromInStage)
    let mask = WindowMask(hasCutFade: placement.arrangement == .cut, fade: Self.cutFade)
    mask.apply(initialWindow, cutFadeActive: still)
    copyClipHost.mask = mask
    windowMask = mask

    if let placedBar = placement.bar {
      let barSpace = cgRect(placedBar)
      bar.frame = CGRect(
        x: barSpace.minX,
        y: barSpace.minY + Self.focusReach,
        width: barSpace.width,
        height: max(0, barSpace.height - Self.focusReach)
      )
      barMaterial.frame = bar.bounds
      barMaterial.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      if let customSurface = colors.surface {
        barMaterial.backgroundColor = customSurface
      }
      bar.insertSubview(barMaterial, at: 0)
      lifted.addSubview(bar)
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

  // MARK: - Surface Style & Constants

  private static let barHeight: CGFloat = 52
  private static let cell: CGFloat = 44
  private static let barPadding: CGFloat = 6
  private static let focusScale: CGFloat = 1.45
  private static let focusRise: CGFloat = 16
  private static let neighborNudge: CGFloat = 5
  private static let focusReach = ceil(focusRise + (cell * focusScale - barHeight) / 2)
  private static let rowHeight: CGFloat = 44
  private static let panelWidth: CGFloat = 250
  private static let cutFade: CGFloat = 32

  private struct PanelLook {
    let radius: CGFloat
    let sideMargin: CGFloat
    let icon: CGFloat
    let iconLeading: Bool
    let highlightInset: CGFloat
  }

  /// Honors Info.plist `UIDesignRequiresCompatibility` so apps opting out of Liquid Glass get pre-26 material.
  private static var hasGlass: Bool {
    let optedOut = Bundle.main.object(forInfoDictionaryKey: "UIDesignRequiresCompatibility") as? Bool ?? false
    guard !optedOut else { return false }
    #if compiler(>=6.2)
    if #available(iOS 26.0, *) { return true }
    #endif
    return false
  }

  private var panelLook: PanelLook {
    if Self.hasGlass {
      return PanelLook(
        radius: theme.panelRadiusOverride ?? 33,
        sideMargin: 24,
        icon: 22,
        iconLeading: true,
        highlightInset: 10
      )
    }
    return PanelLook(
      radius: theme.panelRadiusOverride ?? 14,
      sideMargin: 16,
      icon: 20,
      iconLeading: false,
      highlightInset: 0
    )
  }

  private var surfaceEffect: UIVisualEffect? {
    if colors.surface != nil { return nil }
    #if compiler(>=6.2)
    if Self.hasGlass, #available(iOS 26.0, *) {
      let glass = UIGlassEffect(style: .regular)
      glass.isInteractive = true
      return glass
    }
    #endif
    return UIBlurEffect(style: .systemThickMaterial)
  }

  /// True if the system has an emoji software keyboard enabled and no hardware keyboard is attached.
  private static var canUseNativeEmojiKeyboard: Bool {
    guard GCKeyboard.coalesced == nil else { return false }
    return UITextInputMode.activeInputModes.contains { $0.primaryLanguage == "emoji" }
  }

  private func effectiveMoreMode(for reactions: HoldMenuOffer.Reactions) -> HoldMenuOffer.Reactions.MoreMode {
    switch reactions.moreButton {
    case .none:
      return .none
    case .callback:
      return .callback
    case .native:
      if Self.canUseNativeEmojiKeyboard { return .native }
      return reactions.hasMoreCallback ? .callback : .none
    }
  }

  // MARK: - Building Bar & Panel

  private func buildBar(width: CGFloat) -> CGSize? {
    guard let reactions = offer.reactions else { return nil }
    let moreMode = effectiveMoreMode(for: reactions)
    let hasMore = moreMode != .none
    let totalSlots = max(1, Int((width - 2 * Self.barPadding) / Self.cell))
    let emojiRoom = hasMore ? max(0, totalSlots - 1) : totalSlots

    var kept = reactions.emojis
    while kept.count > emojiRoom {
      if let dropIndex = kept.lastIndex(where: { !reactions.selected.contains($0) }) {
        kept.remove(at: dropIndex)
      } else {
        kept.removeLast()
      }
    }

    var items = kept.map(HoldMenuItem.emoji)
    if hasMore { items.append(.anyEmoji) }
    guard !items.isEmpty else { return nil }

    // Reading order mirrors in RTL.
    let ordered = offer.rtl ? Array(items.reversed()) : items

    for (index, item) in ordered.enumerated() {
      let control = UIControl(
        frame: CGRect(
          x: Self.barPadding + CGFloat(index) * Self.cell,
          y: (Self.barHeight - Self.cell) / 2,
          width: Self.cell,
          height: Self.cell
        )
      )
      control.layer.cornerRadius = Self.cell / 2
      control.isAccessibilityElement = true
      control.accessibilityTraits = .button

      let glyph: UIView
      switch item {
      case .emoji(let emoji):
        let label = UILabel(frame: control.bounds)
        label.text = emoji
        label.font = .systemFont(ofSize: theme.emojiSize)
        label.textAlignment = .center
        control.addSubview(label)
        glyph = label
        let origIdx = reactions.emojis.firstIndex(of: emoji) ?? -1
        control.accessibilityLabel = offer.labels.reactLabel(for: emoji, at: origIdx)
        control.accessibilityIdentifier = "holdmenu.reaction.\(emoji)"
        if reactions.selected.contains(emoji) {
          control.backgroundColor = colors.reactionSelected
          control.accessibilityTraits.insert(.selected)
        }
      case .anyEmoji:
        let plus = UIImageView(image: UIImage(systemName: "plus"))
        plus.tintColor = colors.secondaryText
        plus.contentMode = .center
        plus.preferredSymbolConfiguration = UIImage.SymbolConfiguration(pointSize: 18, weight: .semibold)
        plus.frame = control.bounds
        control.addSubview(plus)
        glyph = plus
        control.accessibilityLabel = offer.labels.moreEmoji
        control.accessibilityIdentifier = "holdmenu.more"
      case .action:
        continue
      }

      control.addAction(UIAction { [weak self] _ in self?.choose(item) }, for: .touchUpInside)
      if Self.hasGlass {
        control.addAction(UIAction { [weak self] _ in self?.pulseGlassBar(pressed: true) }, for: .touchDown)
        control.addAction(
          UIAction { [weak self] _ in self?.pulseGlassBar(pressed: false) },
          for: [.touchUpInside, .touchUpOutside, .touchCancel, .touchDragExit]
        )
      }
      bar.addSubview(control)
      cells.append((item, control, glyph))
    }

    return CGSize(
      width: CGFloat(cells.count) * Self.cell + 2 * Self.barPadding,
      height: Self.barHeight + Self.focusReach
    )
  }

  private func buildPanel(width: CGFloat) -> CGSize? {
    guard offer.hasActions else { return nil }
    let look = panelLook
    let titleFont = theme.scaledFont(baseSize: theme.titleSize, weight: .regular)
    let subtitleFont = theme.scaledFont(baseSize: theme.subtitleSize, weight: .regular)
    let sectionFont = theme.scaledFont(baseSize: min(13, theme.subtitleSize), weight: .semibold)
    let chrome = 2 * look.sideMargin + look.icon + look.sideMargin / 2

    var widest = Self.panelWidth
    for section in offer.sections {
      for action in section.items {
        let tWidth = (action.title as NSString).size(withAttributes: [.font: titleFont]).width
        let sWidth = action.subtitle.map {
          ($0 as NSString).size(withAttributes: [.font: subtitleFont]).width
        } ?? 0
        widest = max(widest, ceil(max(tWidth, sWidth)) + chrome)
      }
    }
    let panelWidth = min(widest, width)
    panelMaterial.contentView.addSubview(rowList)

    let textWidth = max(40, panelWidth - chrome)
    let inset = look.highlightInset
    var y = inset

    for (sectionIndex, section) in offer.sections.enumerated() {
      if sectionIndex > 0 {
        let sepHeight: CGFloat = 1.0 / max(1.0, hostWindow?.screen.scale ?? 2.0)
        let sep = UIView(
          frame: CGRect(x: look.sideMargin, y: y + 4, width: panelWidth - 2 * look.sideMargin, height: sepHeight)
        )
        sep.backgroundColor = colors.separator
        rowList.addSubview(sep)
        y += 9
      }

      if let heading = section.title, !heading.isEmpty {
        let header = UILabel()
        header.text = heading
        header.font = sectionFont
        header.textColor = colors.secondaryText
        header.textAlignment = offer.rtl ? .right : .left
        header.accessibilityTraits.insert(.header)
        header.numberOfLines = 0
        let h = ceil(header.sizeThatFits(CGSize(width: panelWidth - 2 * look.sideMargin, height: .greatestFiniteMagnitude)).height)
        header.frame = CGRect(x: look.sideMargin, y: y + 4, width: panelWidth - 2 * look.sideMargin, height: h)
        rowList.addSubview(header)
        y += h + 8
      }

      for action in section.items {
        let control = UIControl()
        let tint: UIColor
        if action.disabled {
          tint = colors.secondaryText.withAlphaComponent(0.72)
        } else if action.destructive {
          tint = colors.destructive
        } else {
          tint = colors.text
        }

        let title = UILabel()
        title.text = action.title
        title.font = titleFont
        title.numberOfLines = 0
        title.textColor = tint
        title.textAlignment = offer.rtl ? .right : .left
        let titleH = ceil(title.sizeThatFits(CGSize(width: textWidth, height: .greatestFiniteMagnitude)).height)

        var subtitleLabel: UILabel?
        var subtitleH: CGFloat = 0
        if let sub = action.subtitle, !sub.isEmpty {
          let label = UILabel()
          label.text = sub
          label.font = subtitleFont
          label.numberOfLines = 0
          label.textColor = action.disabled ? tint : colors.secondaryText
          label.textAlignment = offer.rtl ? .right : .left
          subtitleH = ceil(label.sizeThatFits(CGSize(width: textWidth, height: .greatestFiniteMagnitude)).height)
          subtitleLabel = label
        }

        let contentH = titleH + (subtitleH > 0 ? subtitleH + 2 : 0)
        let height = max(Self.rowHeight, contentH + 20)
        control.frame = CGRect(x: inset, y: y, width: panelWidth - 2 * inset, height: height)

        let iconOnLeft = look.iconLeading != offer.rtl
        let iconX = iconOnLeft
          ? look.sideMargin - inset
          : panelWidth - look.sideMargin - look.icon - inset
        let titleX = iconOnLeft
          ? iconX + look.icon + look.sideMargin / 2
          : look.sideMargin - inset

        let textTop = (height - contentH) / 2
        title.frame = CGRect(x: titleX, y: textTop, width: textWidth, height: titleH)
        control.addSubview(title)

        if let subtitleLabel {
          subtitleLabel.frame = CGRect(x: titleX, y: textTop + titleH + 2, width: textWidth, height: subtitleH)
          control.addSubview(subtitleLabel)
        }

        let symbolName = action.checked ? "checkmark" : action.iosIcon
        if let symbolName, !symbolName.isEmpty, let image = UIImage(systemName: symbolName) {
          let icon = UIImageView(image: image)
          icon.tintColor = tint
          icon.contentMode = .scaleAspectFit
          icon.preferredSymbolConfiguration = UIImage.SymbolConfiguration(pointSize: look.icon * 0.8)
          icon.frame = CGRect(x: iconX, y: (height - look.icon) / 2, width: look.icon, height: look.icon)
          control.addSubview(icon)
        }

        control.isAccessibilityElement = true
        control.accessibilityLabel = action.subtitle.map { "\(action.title), \($0)" } ?? action.title
        control.accessibilityIdentifier = "holdmenu.action.\(action.id)"
        var traits: UIAccessibilityTraits = .button
        if action.disabled { traits.insert(.notEnabled) }
        if action.checked { traits.insert(.selected) }
        control.accessibilityTraits = traits
        control.isEnabled = !action.disabled
        control.layer.cornerRadius = inset > 0 ? Self.rowHeight / 2 : 0

        let item = HoldMenuItem.action(action.id)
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
    let barRadius = theme.barRadiusOverride ?? (bar.bounds.height / 2)

    #if compiler(>=6.2)
    if Self.hasGlass, #available(iOS 26.0, *), colors.surface == nil {
      if offer.hasReactions {
        barMaterial.cornerConfiguration = theme.barRadiusOverride.map {
          .uniformCorners(radius: UICornerRadius(floatLiteral: Double($0)))
        } ?? .capsule()
      }
      if offer.hasActions {
        panelMaterial.cornerConfiguration = .uniformCorners(
          radius: UICornerRadius(floatLiteral: Double(look.radius))
        )
      }
      return
    }
    #endif

    if offer.hasReactions {
      barMaterial.layer.cornerRadius = barRadius
      barMaterial.clipsToBounds = true
      applyBorderIfNeeded(barMaterial)
      shade(bar, radius: barRadius)
    }
    if offer.hasActions {
      panelMaterial.layer.cornerRadius = look.radius
      panelMaterial.clipsToBounds = true
      applyBorderIfNeeded(panelMaterial)
      shade(panel, radius: look.radius)
    }
  }

  private func applyBorderIfNeeded(_ view: UIView) {
    let border: UIColor?
    if let custom = colors.surfaceBorder {
      border = custom
    } else if !Self.hasGlass && colors.isDark {
      border = UIColor.white.withAlphaComponent(0.12)
    } else {
      border = nil
    }
    guard let border else { return }
    view.layer.borderColor = border.cgColor
    view.layer.borderWidth = 1.0 / max(1.0, hostWindow?.screen.scale ?? 2.0)
  }

  private func shade(_ view: UIView, radius: CGFloat) {
    let shape = UIBezierPath(roundedRect: view.bounds, cornerRadius: radius)
    let shadow = CALayer()
    shadow.frame = view.bounds
    shadow.shadowColor = UIColor.black.cgColor
    shadow.shadowOpacity = colors.isDark ? 0.28 : 0.13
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

  /// Elastic glass swell when tapping the reaction pill directly on iOS 26+ Liquid Glass
  /// (cells sit outside `barMaterial.contentView` so focused emoji can lift 16 pt unclipped).
  private func pulseGlassBar(pressed: Bool) {
    guard Self.hasGlass, !still, !phase.isClosingOrClosed else { return }
    let target = pressed
      ? CGAffineTransform(scaleX: 1.022, y: 1.04)
      : .identity
    glassSpring(duration: pressed ? 0.22 : 0.36, bounce: pressed ? 0.12 : 0.36) {
      self.barMaterial.transform = target
    }
  }

  // MARK: - Motion

  private var target: CGRect { cgRect(placement.copy) }
  private var restScale: CGFloat { CGFloat(placement.scale) }
  private var restTransform: CGAffineTransform {
    CGAffineTransform(scaleX: restScale, y: restScale)
  }
  private var restCenter: CGPoint {
    CGPoint(x: target.midX, y: target.minY + picture.bounds.height * restScale / 2)
  }
  private var fromInStage: CGRect { convert(from, to: stage) }

  private func listWindow(frame: CGRect, clip clipRect: CGRect) -> CGRect? {
    let visible = frame.intersection(clipRect)
    guard !visible.isNull, !visible.isEmpty else { return nil }
    if placement.arrangement == .cut {
      return CGRect(x: clipRect.minX, y: visible.minY, width: clipRect.width, height: visible.height)
    }
    // Keep clipped edges pixel-exact while giving unclipped rounded edges 2 pt of AA breathing room.
    let top = frame.minY < clipRect.minY ? clipRect.minY : frame.minY - 2
    let bottom = frame.maxY > clipRect.maxY ? clipRect.maxY : frame.maxY + 2
    return CGRect(x: clipRect.minX, y: top, width: clipRect.width, height: max(0, bottom - top))
  }

  private var restWindow: CGRect {
    if placement.arrangement == .cut {
      return CGRect(x: stage.bounds.minX, y: target.minY, width: stage.bounds.width, height: target.height)
    }
    return CGRect(
      x: stage.bounds.minX,
      y: target.minY - 2,
      width: stage.bounds.width,
      height: target.height + 4
    )
  }

  private func visibleEdgeRect(of copy: CGRect, clip clipRect: CGRect) -> CGRect {
    let clipped = copy.intersection(clipRect)
    return clipped.isNull || clipped.isEmpty ? copy : clipped
  }

  private func anchor(of panelFrame: CGRect, on copy: CGRect) -> CGPoint {
    let beside = placement.arrangement == .beside
    let x = offer.alignRight != beside ? copy.maxX : copy.minX
    let y = panelFrame.midY < target.midY ? copy.minY : copy.maxY
    return CGPoint(x: x, y: y)
  }

  private func shrunk(
    _ view: UIView,
    scaleX: CGFloat,
    scaleY: CGFloat,
    copy: CGRect,
    clip clipRect: CGRect
  ) -> CGAffineTransform {
    let corner = anchor(of: resting(view), on: target)
    let moved = anchor(of: resting(view), on: visibleEdgeRect(of: copy, clip: clipRect))
    let dx = corner.x - view.center.x
    let dy = corner.y - view.center.y
    let grow = CGAffineTransform(translationX: dx, y: dy)
      .scaledBy(x: scaleX, y: scaleY)
      .translatedBy(x: -dx, y: -dy)
    return grow.concatenating(
      CGAffineTransform(translationX: moved.x - corner.x, y: moved.y - corner.y)
    )
  }

  private func shrunk(_ view: UIView, scale: CGFloat, copy: CGRect, clip clipRect: CGRect) -> CGAffineTransform {
    shrunk(view, scaleX: scale, scaleY: scale, copy: copy, clip: clipRect)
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

  private var liftShadowOpacity: Float {
    guard placement.arrangement != .cut else { return 0 }
    if Self.hasGlass {
      return colors.isDark ? 0.16 : 0.06
    }
    return colors.isDark ? 0.22 : 0.10
  }

  func open() {
    let start = fromInStage
    let initialClip = convert(sourceClip, to: stage)
    picture.transform = shownTransform
    copyLiftShadow.transform = shownTransform

    let glass = Self.hasGlass
    if still {
      bar.alpha = 0
      panel.alpha = 0
      picture.center = restCenter
      picture.transform = restTransform
      copyLiftShadow.center = CGPoint(x: target.midX, y: target.midY)
      copyLiftShadow.transform = restTransform
    } else {
      if offer.hasReactions {
        bar.transform = glass
          ? shrunk(bar, scaleX: 0.22, scaleY: 0.14, copy: start, clip: initialClip)
          : shrunk(bar, scale: 0.2, copy: start, clip: initialClip)
      }
      if offer.hasActions {
        panel.transform = glass
          ? shrunk(panel, scaleX: 0.22, scaleY: 0.14, copy: start, clip: initialClip)
          : shrunk(panel, scale: 0.2, copy: start, clip: initialClip)
      }
    }

    let step = glass ? 0.014 : theme.openDuration / 22
    for (index, cell) in cells.enumerated() {
      cell.view.alpha = 0
      if !still {
        cell.view.transform = CGAffineTransform(translationX: 0, y: glass ? 10 : 12).scaledBy(x: 0.65, y: 0.65)
      }
      if glass {
        glassSpring(duration: 0.36, bounce: 0.32, delay: step * Double(index)) {
          cell.view.alpha = 1
          cell.view.transform = .identity
        }
      } else {
        UIView.animate(
          withDuration: theme.openDuration * 0.72,
          delay: step * Double(1 + index),
          usingSpringWithDamping: 0.78,
          initialSpringVelocity: 0.2,
          options: [.allowUserInteraction]
        ) {
          cell.view.alpha = 1
          cell.view.transform = .identity
        }
      }
    }

    rows.forEach { $0.view.alpha = 0 }
    if theme.hapticsEnabled { tick.prepare() }

    let copyChanges: () -> Void = {
      self.picture.transform = self.restTransform
      self.picture.center = self.restCenter
      self.copyLiftShadow.transform = self.restTransform
      self.copyLiftShadow.center = CGPoint(x: self.target.midX, y: self.target.midY)
      self.copyLiftShadow.layer.shadowOpacity = self.liftShadowOpacity
      if !self.still {
        self.windowMask?.apply(self.restWindow, cutFadeActive: true)
      }
    }
    if glass {
      glassSpring(duration: 0.38, bounce: 0.10, copyChanges)
    } else {
      spring(theme.openDuration, damping: 1, copyChanges)
    }

    // On iOS 26+ Liquid Glass, "platform" uses a clean translucent dim scrim (matching Apple Messages
    // and Photos context menus) so UIGlassEffect refracts sharp underlying content. Pre-26 uses blur.
    let usesBlur = theme.backdropKind == "blur" || (theme.backdropKind == "platform" && !glass)
    let usesScrim = theme.backdropKind == "scrim" || (theme.backdropKind == "platform" && glass)
    let menuChanges: () -> Void = {
      if usesBlur {
        self.blur.effect = UIBlurEffect(style: self.theme.blurStyle)
      }
      if usesScrim {
        self.scrim.alpha = 1
      } else if usesBlur {
        self.scrim.alpha = 0.12
      }
      if self.offer.hasReactions {
        self.barMaterial.effect = self.surfaceEffect
        self.bar.transform = .identity
        self.bar.alpha = 1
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
        UIAccessibility.post(notification: .screenChanged, argument: first)
      }
    }
    if glass {
      glassSpring(duration: 0.44, bounce: 0.26, menuChanges, completion: menuCompletion)
    } else {
      spring(theme.openDuration, damping: 0.82, menuChanges, completion: menuCompletion)
    }
  }

  func close(picked: HoldMenuPick?, fade: Bool = false) {
    guard !phase.isClosingOrClosed else { return }
    let keyboardShown: Bool
    if case .typingEmoji(let shown) = phase {
      keyboardShown = shown
    } else {
      keyboardShown = false
    }
    phase = .closing(picked: picked, keyboardShown: keyboardShown, animationDone: false)
    if anyEmoji.isFirstResponder { anyEmoji.resignFirstResponder() }

    resetStretchState()

    let back = (fade || still) ? nil : restingFrame?().map { convert($0, to: stage) }
    let closeClip = restingClip?().map { convert($0, to: stage) } ?? convert(sourceClip, to: stage)
    let backWindow = back.flatMap { listWindow(frame: $0, clip: closeClip) }
    let canFlyBack = back != nil && backWindow != nil && !still
    let copyEnd = canFlyBack ? (back ?? target) : target
    if !canFlyBack { onFading?() }

    let glass = Self.hasGlass
    let closeChanges: () -> Void = {
      self.follows.transform = .identity
      self.lifted.transform = .identity
      self.stays.transform = .identity
      self.barMaterial.transform = .identity
      if !self.still {
        if self.offer.hasActions {
          self.panel.transform = glass
            ? self.shrunk(self.panel, scaleX: 0.22, scaleY: 0.14, copy: copyEnd, clip: closeClip)
            : self.shrunk(self.panel, scale: 0.2, copy: copyEnd, clip: closeClip)
        }
        if self.offer.hasReactions {
          self.bar.transform = glass
            ? self.shrunk(self.bar, scaleX: 0.22, scaleY: 0.14, copy: copyEnd, clip: closeClip)
            : self.shrunk(self.bar, scale: 0.2, copy: copyEnd, clip: closeClip)
        }
      }
      self.panelMaterial.effect = nil
      self.panel.alpha = 0
      self.barMaterial.effect = nil
      self.bar.alpha = 0
      self.blur.effect = nil
      self.scrim.alpha = 0
      self.copyLiftShadow.layer.shadowOpacity = 0

      if let back, let backWindow, canFlyBack {
        self.picture.transform = .identity
        self.picture.center = CGPoint(x: back.midX, y: back.minY + self.picture.bounds.height / 2)
        self.copyLiftShadow.transform = .identity
        self.copyLiftShadow.center = CGPoint(x: back.midX, y: back.midY)
        self.windowMask?.apply(backWindow, cutFadeActive: false)
      } else {
        self.picture.transform = self.restTransform
        self.picture.alpha = 0
      }
    }
    let closeCompletion: (Bool) -> Void = { _ in
      self.removeFromSuperview()
      self.onLanded?()
      if case .closing(let picked, let kbdShown, _) = self.phase {
        self.phase = .closing(picked: picked, keyboardShown: kbdShown, animationDone: true)
      }
      self.handBackIfReady()
    }
    if glass {
      glassSpring(duration: 0.28, bounce: 0, closeChanges, completion: closeCompletion)
    } else {
      spring(theme.closeDuration, damping: 1, closeChanges, completion: closeCompletion)
    }
  }

  private func handBackIfReady() {
    guard case .closing(let picked, false, true) = phase else { return }
    phase = .closed
    onClosed?(picked)
  }

  func removeNow() {
    stopStretch()
    phase = .closed
    if anyEmoji.isFirstResponder { anyEmoji.resignFirstResponder() }
    layer.removeAllAnimations()
    removeFromSuperview()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if bounds.size != openedSize, !phase.isClosingOrClosed { close(picked: nil, fade: true) }
  }

  // MARK: - Picking, Slide & Stretch

  private func choose(_ item: HoldMenuItem) {
    guard !phase.isClosingOrClosed else { return }
    let directTap = slide == nil
    switch item {
    case .anyEmoji:
      guard let reactions = offer.reactions else { return }
      if effectiveMoreMode(for: reactions) == .native {
        startTypingEmoji()
      } else {
        if directTap && theme.hapticsEnabled { tick.selectionChanged() }
        close(picked: .more)
      }
    case .emoji(let emoji):
      if directTap && theme.hapticsEnabled { tick.selectionChanged() }
      close(picked: .emoji(emoji))
    case .action(let id):
      if directTap && theme.hapticsEnabled { tick.selectionChanged() }
      close(picked: .action(id))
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

  private func item(at point: CGPoint) -> HoldMenuItem? {
    func inSurface(_ surface: UIView) -> CGPoint {
      let surfaceAt = resting(surface)
      let inHolder = convert(point, to: surface.superview ?? stage)
      return CGPoint(x: inHolder.x - surfaceAt.minX, y: inHolder.y - surfaceAt.minY)
    }
    if offer.hasReactions {
      let onBar = inSurface(bar)
      if let cell = cells.first(where: { resting($0.view).contains(onBar) }) { return cell.item }
    }
    guard offer.hasActions, !phase.isTypingEmoji else { return nil }
    let onPanel = inSurface(panel)
    guard panel.bounds.contains(onPanel) else { return nil }
    let inList = CGPoint(x: onPanel.x + rowList.contentOffset.x, y: onPanel.y + rowList.contentOffset.y)
    return rows.first(where: { !$0.disabled && resting($0.view).contains(inList) })?.item
  }

  private func itemAt(_ point: HoldMenuPoint) -> String? {
    item(at: CGPoint(x: point.x, y: point.y))?.id
  }

  func track(_ at: CGPoint) {
    guard !phase.isClosingOrClosed, var slide else { return }
    stretch(toward: at)
    let changed = slide.move(to: menuPoint(at)) { itemAt($0) }
    self.slide = slide
    guard changed else { return }
    highlight(slide.over)
    guard slide.over != nil else { return }
    if highlightedOnce && theme.hapticsEnabled { tick.selectionChanged() }
    highlightedOnce = true
  }

  private func stretch(toward point: CGPoint) {
    // Stretch is enabled in LTR; RTL stretch funnel deferred until empirically measured on RTL iOS.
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
        y: barRect.minY - Self.focusReach,
        width: barRect.width,
        height: barRect.height + Self.focusReach
      )
    }() : nil

    let actionsRect: CGRect? = offer.hasActions ? stage.convert(resting(panel), to: self) : nil
    let shape = HoldMenuStretch(
      origin: origin,
      copy: stage.convert(target, to: self),
      actions: actionsRect,
      bar: reach
    )
    if shape.holds(point) { enteredSurface = true }
    // Relax stretch back to rest while scrubbing over surfaces so no stale offset survives into "+".
    let move: CGVector = shape.holds(point)
      ? .zero
      : shape.kept(
          shape.pull(CGVector(dx: point.x - origin.x, dy: point.y - origin.y)),
          clipTop: clip.frame.minY
        )
    aimStretch(move: move, scale: shape.scale(at: point, enteredSurface: enteredSurface))
  }

  private func aimStretch(move: CGVector, scale: CGFloat) {
    stretchAim = (move, scale)
    guard stretchLink == nil else { return }
    let link = CADisplayLink(target: WeakDisplayTarget(self), selector: #selector(WeakDisplayTarget.step(_:)))
    link.add(to: .main, forMode: .common)
    stretchLink = link
  }

  fileprivate func stepStretch(_ link: CADisplayLink) {
    if let releaseAt = stretchReleaseAt, link.timestamp >= releaseAt {
      stretchReleaseAt = nil
      stretchAim = (.zero, 1)
    }
    let time = CGFloat(link.targetTimestamp - (stretchSteppedTo ?? link.timestamp))
    stretchSteppedTo = link.targetTimestamp
    let omega = Self.hasGlass ? HoldMenuSpring.liquidGlassOmega : HoldMenuSpring.omega
    let damping = Self.hasGlass ? HoldMenuSpring.liquidGlassDamping : HoldMenuSpring.damping
    stretchX.step(toward: stretchAim.move.dx, by: time, omega: omega, damping: damping)
    stretchY.step(toward: stretchAim.move.dy, by: time, omega: omega, damping: damping)
    stretchScale.step(toward: stretchAim.scale, by: time, omega: omega, damping: damping)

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
    if settled { stopStretch() }
  }

  private func drawStretch() {
    follows.transform = CGAffineTransform(translationX: stretchX.value, y: stretchY.value)
    let glass = Self.hasGlass
    let squash = glass
      ? HoldMenuStretch.glassSquash(for: CGVector(dx: stretchX.value, dy: stretchY.value))
      : CGSize(width: 1, height: 1)
    if glass && offer.hasReactions {
      barMaterial.transform = CGAffineTransform(scaleX: squash.width, y: squash.height)
    }
    guard offer.hasActions else { return }
    let corner = HoldMenuStretch.anchor(copy: target, actions: resting(panel), alignRight: offer.alignRight)
    let dx = corner.x - stays.bounds.midX
    let dy = corner.y - stays.bounds.midY
    let scale = stretchScale.value
    stays.transform = CGAffineTransform(translationX: dx, y: dy)
      .scaledBy(x: scale * squash.width, y: scale * squash.height)
      .translatedBy(x: -dx, y: -dy)
  }

  private func stopStretch() {
    stretchLink?.invalidate()
    stretchLink = nil
    stretchSteppedTo = nil
  }

  private func resetStretchState() {
    stopStretch()
    stretchReleaseAt = nil
    stretchAim = (.zero, 1)
    stretchX = HoldMenuSpring(value: 0)
    stretchY = HoldMenuSpring(value: 0)
    stretchScale = HoldMenuSpring(value: 1)
  }

  private func springBack(immediate: Bool = false) {
    guard stretchLink != nil || stretchAim.move != .zero || stretchAim.scale != 1 else { return }
    if immediate {
      stretchReleaseAt = nil
      aimStretch(move: .zero, scale: 1)
    } else {
      stretchReleaseAt = CACurrentMediaTime() + 0.04
      aimStretch(move: stretchAim.move, scale: stretchAim.scale)
    }
  }

  func letGo(at: CGPoint?) {
    guard !phase.isClosingOrClosed, var slide else { return }
    let ending = at.map { slide.end(at: menuPoint($0)) { itemAt($0) } } ?? slide.cancel()
    self.slide = nil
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

  /// Magnetic emoji bounce with subtle neighbor breathing room, plus action row highlight.
  private func highlight(_ id: String?) {
    let focusedIndex = cells.firstIndex { $0.item.id == id && $0.item != .anyEmoji }
    let selectedSet = offer.reactions?.selected ?? []

    for (index, entry) in cells.enumerated() {
      let focused = entry.item.id == id
      let lifts = focused && entry.item != .anyEmoji && !still
      var slotTransform: CGAffineTransform = .identity
      var glyphTransform: CGAffineTransform = .identity
      if lifts {
        // Lift and scale only the glyph so a selected reaction's pill stays seated in the bar.
        glyphTransform = CGAffineTransform(translationX: 0, y: -Self.focusRise)
          .scaledBy(x: Self.focusScale, y: Self.focusScale)
      } else if !still, let focusedIndex {
        let delta = index - focusedIndex
        if delta == -1 {
          slotTransform = CGAffineTransform(translationX: -Self.neighborNudge, y: 0)
        } else if delta == 1 {
          slotTransform = CGAffineTransform(translationX: Self.neighborNudge, y: 0)
        }
      }

      spring(theme.touchDuration, damping: lifts ? 0.72 : 0.92) {
        entry.view.transform = slotTransform
        entry.glyph.transform = glyphTransform
      }
      let marked: Bool
      if case .emoji(let emoji) = entry.item {
        marked = selectedSet.contains(emoji)
      } else {
        marked = false
      }
      entry.view.backgroundColor = marked
        ? colors.reactionSelected
        : (focused && !lifts ? colors.highlight : .clear)
    }

    for entry in rows where !entry.disabled {
      entry.view.backgroundColor = entry.item.id == id ? colors.highlight : .clear
    }
  }

  override func accessibilityPerformEscape() -> Bool {
    close(picked: nil)
    return true
  }

  // MARK: - Native "+" Emoji Keyboard

  private func startTypingEmoji() {
    guard case .open = phase else { return }
    phase = .typingEmoji(keyboardShown: false)
    spring(0.18, damping: 1) { self.panel.alpha = 0 }
    panel.isUserInteractionEnabled = false
    guard let onWantsEmojiKeyboard else { return typeEmoji() }
    onWantsEmojiKeyboard()
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in self?.typeEmoji() }
  }

  func typeEmoji() {
    guard phase.isTypingEmoji, !anyEmoji.isFirstResponder else { return }
    anyEmoji.becomeFirstResponder()
  }

  private func stopTypingEmoji() {
    guard phase.isTypingEmoji else { return }
    phase = .open
    panel.isUserInteractionEnabled = true
    spring(0.18, damping: 1) {
      self.panel.alpha = 1
      self.lifted.transform = .identity
    }
  }

  @objc private func keyboardShows(_ note: Notification) {
    guard anyEmoji.isFirstResponder else { return }
    switch phase {
    case .typingEmoji:
      phase = .typingEmoji(keyboardShown: true)
    case .closing(let picked, _, let animationDone):
      phase = .closing(picked: picked, keyboardShown: true, animationDone: animationDone)
    case .open, .closed:
      break
    }
  }

  @objc private func keyboardHid(_ note: Notification) {
    switch phase {
    case .typingEmoji(true):
      phase = .typingEmoji(keyboardShown: false)
    case .closing(let picked, true, let animationDone):
      phase = .closing(picked: picked, keyboardShown: false, animationDone: animationDone)
      handBackIfReady()
    default:
      break
    }
  }

  @objc private func keyboardMoves(_ note: Notification) {
    guard phase.isTypingEmoji,
      let end = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue
    else { return }
    let top = convert(end, from: nil).minY
    let copy = stage.convert(target, to: self)
    let topBound = offer.hasReactions
      ? stage.convert(resting(bar), to: self).minY - Self.focusReach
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

/// Requests the emoji software input mode when present in activeInputModes.
private final class EmojiField: UITextField {
  override var textInputMode: UITextInputMode? {
    UITextInputMode.activeInputModes.first { $0.primaryLanguage == "emoji" } ?? super.textInputMode
  }
}

private extension String {
  /// Returns the last character if it is an emoji grapheme cluster; rejects plain letters/digits.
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
    clip: menuRect(.zero),
    boundedCapture: false
  )
}

private final class WeakDisplayTarget: NSObject {
  private weak var overlay: HoldMenuOverlay?
  init(_ overlay: HoldMenuOverlay) { self.overlay = overlay }
  @objc func step(_ link: CADisplayLink) {
    guard let overlay else {
      link.invalidate()
      return
    }
    overlay.stepStretch(link)
  }
}

private final class PassThroughView: UIView {
  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    let hit = super.hitTest(point, with: event)
    return hit === self ? nil : hit
  }
}

private final class ClipView: UIView {
  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    let hit = super.hitTest(point, with: event)
    return hit === self ? nil : hit
  }
}

/// Single visible-window mask in `stage` coordinates: clips overflowing tall/scrolled copies to
/// `W_list = frame ∩ scrollClip` at rest in the list and animates linearly to `W_rest = placement.copy`
/// on the same single spring as the flight. For `.cut`, fades the bottom 32 pt band smoothly from
/// opaque (at the list edge) to transparent (at rest).
private final class WindowMask: UIView {
  private let solid = UIView()
  private let gradient = GradientView()
  private let fadeCover = UIView()
  private let fadeHeight: CGFloat

  init(hasCutFade: Bool, fade: CGFloat) {
    self.fadeHeight = hasCutFade ? max(0, fade) : 0
    super.init(frame: .zero)
    solid.backgroundColor = .black
    gradient.gradient?.colors = [UIColor.black.cgColor, UIColor.clear.cgColor]
    fadeCover.backgroundColor = .black
    addSubview(solid)
    if hasCutFade {
      addSubview(gradient)
      addSubview(fadeCover)
    }
  }

  required init?(coder: NSCoder) { nil }

  func apply(_ rect: CGRect, cutFadeActive: Bool) {
    frame = rect
    let activeFade = min(fadeHeight, max(0, rect.height))
    let solidHeight = max(0, rect.height - activeFade)
    solid.frame = CGRect(x: 0, y: 0, width: rect.width, height: solidHeight)
    if fadeHeight > 0 {
      let fadeFrame = CGRect(x: 0, y: solidHeight, width: rect.width, height: activeFade)
      gradient.frame = fadeFrame
      fadeCover.frame = fadeFrame
      fadeCover.alpha = cutFadeActive ? 0 : 1
    }
  }
}

private final class GradientView: UIView {
  override class var layerClass: AnyClass { CAGradientLayer.self }
  var gradient: CAGradientLayer? { layer as? CAGradientLayer }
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
