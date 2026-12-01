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
  private let copyClipMask = UIView()
  private let copyLiftShadow = UIView()
  private var cutMask: CutMask?
  private let anyEmoji = EmojiField(frame: .zero)

  private var cells: [(item: HoldMenuItem, view: UIControl)] = []
  private var rows: [(item: HoldMenuItem, view: UIControl, disabled: Bool)] = []
  private var placement = HoldMenuPlacement.unplaced
  private var slide: HoldMenuSlide?

  private let follows = PassThroughView()
  private let stays = PassThroughView()
  private let fingerStart: CGPoint?
  private var stretchOrigin: CGPoint?
  private var enteredActions = false
  private var stretchX = HoldMenuSpring(value: 0)
  private var stretchY = HoldMenuSpring(value: 0)
  private var stretchScale = HoldMenuSpring(value: 1)
  private var stretchAim = (move: CGVector.zero, scale: CGFloat(1))
  private var stretchReleaseAt: CFTimeInterval?
  private var stretchLink: CADisplayLink?
  private var stretchSteppedTo: CFTimeInterval?
  private var highlightedOnce = false

  private var typingEmoji = false
  private var emojiKeyboardShown = false
  private var closedWith: HoldMenuPick??
  private var closing = false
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
      follows.addSubview(bar)
    }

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

    roundSurfaces()

    copyClipHost.frame = clip.bounds
    copyClipHost.bounds = copyClipHost.frame
    follows.addSubview(copyClipHost)
    copyClipMask.backgroundColor = .black

    // Soft tactile lift shadow behind the lifted copy.
    copyLiftShadow.isUserInteractionEnabled = false
    copyLiftShadow.bounds = CGRect(origin: .zero, size: from.size)
    copyLiftShadow.center = convert(CGPoint(x: from.midX, y: from.midY), to: stage)
    copyLiftShadow.layer.shadowColor = UIColor.black.cgColor
    copyLiftShadow.layer.shadowOpacity = 0.0
    copyLiftShadow.layer.shadowRadius = 20
    copyLiftShadow.layer.shadowOffset = CGSize(width: 0, height: 10)
    copyLiftShadow.layer.shadowPath = UIBezierPath(
      roundedRect: copyLiftShadow.bounds,
      cornerRadius: min(18, min(from.width, from.height) / 4)
    ).cgPath
    copyClipHost.addSubview(copyLiftShadow)

    picture.isUserInteractionEnabled = false
    picture.bounds = CGRect(origin: .zero, size: picture.bounds.size)
    picture.center = convert(
      CGPoint(x: from.midX, y: from.minY + picture.bounds.height / 2),
      to: stage
    )
    if placement.arrangement == .cut {
      let fade = Self.cutFade / restScale
      let initialClip = convert(sourceClip, to: stage)
      let visibleBottom = max(fade, initialClip.maxY - fromInStage.minY)
      // Start solid all the way to the scroll container's visible bottom so the bubble matches
      // its resting frame pixel-for-pixel without painting past the composer, then animate down
      // to target.height / restScale alongside the flight.
      let initialShown = still
        ? (target.height / restScale)
        : min(picture.bounds.height + fade, visibleBottom + fade)
      let mask = CutMask(
        width: picture.bounds.width,
        shown: initialShown,
        fade: fade
      )
      picture.mask = mask
      cutMask = mask
    }
    copyClipHost.addSubview(picture)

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

      switch item {
      case .emoji(let emoji):
        let label = UILabel(frame: control.bounds)
        label.text = emoji
        label.font = .systemFont(ofSize: theme.emojiSize)
        label.textAlignment = .center
        control.addSubview(label)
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
        control.accessibilityLabel = offer.labels.moreEmoji
        control.accessibilityIdentifier = "holdmenu.more"
      case .action:
        break
      }

      control.addAction(UIAction { [weak self] _ in self?.choose(item) }, for: .touchUpInside)
      bar.addSubview(control)
      cells.append((item, control))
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
          tint = colors.secondaryText.withAlphaComponent(0.5)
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
    guard let border = colors.surfaceBorder else { return }
    view.layer.borderColor = border.cgColor
    view.layer.borderWidth = 1.0 / max(1.0, hostWindow?.screen.scale ?? 2.0)
  }

  private func shade(_ view: UIView, radius: CGFloat) {
    let shape = UIBezierPath(roundedRect: view.bounds, cornerRadius: radius)
    let shadow = CALayer()
    shadow.frame = view.bounds
    shadow.shadowColor = UIColor.black.cgColor
    shadow.shadowOpacity = 0.13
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
  private var restTransform: CGAffineTransform {
    CGAffineTransform(scaleX: restScale, y: restScale)
  }
  private var restCenter: CGPoint {
    CGPoint(x: target.midX, y: target.minY + picture.bounds.height * restScale / 2)
  }
  private var fromInStage: CGRect { convert(from, to: stage) }

  private func maskRect(for stageRect: CGRect) -> CGRect {
    stageRect.offsetBy(dx: -copyClipHost.bounds.origin.x, dy: -copyClipHost.bounds.origin.y)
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

  private func shrunk(_ view: UIView, scale: CGFloat, copy: CGRect, clip clipRect: CGRect) -> CGAffineTransform {
    let corner = anchor(of: resting(view), on: target)
    let moved = anchor(of: resting(view), on: visibleEdgeRect(of: copy, clip: clipRect))
    let dx = corner.x - view.center.x
    let dy = corner.y - view.center.y
    let grow = CGAffineTransform(translationX: dx, y: dy)
      .scaledBy(x: scale, y: scale)
      .translatedBy(x: -dx, y: -dy)
    return grow.concatenating(
      CGAffineTransform(translationX: moved.x - corner.x, y: moved.y - corner.y)
    )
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

  private func overflowsClip(_ frame: CGRect, clip clipRect: CGRect) -> Bool {
    frame.minY < clipRect.minY - 0.5 || frame.maxY > clipRect.maxY + 0.5
  }

  func open() {
    let start = fromInStage
    let initialClip = convert(sourceClip, to: stage)
    let clipOnOpen = !still && overflowsClip(start, clip: initialClip)
    picture.transform = shownTransform
    copyLiftShadow.transform = shownTransform

    if still {
      bar.alpha = 0
      panel.alpha = 0
      picture.center = restCenter
      picture.transform = restTransform
      copyLiftShadow.center = CGPoint(x: target.midX, y: target.midY)
      copyLiftShadow.transform = restTransform
    } else {
      if clipOnOpen {
        copyClipMask.frame = maskRect(for: initialClip)
        copyClipHost.mask = copyClipMask
      }
      if offer.hasReactions {
        bar.transform = shrunk(bar, scale: 0.2, copy: start, clip: initialClip)
      }
      if offer.hasActions {
        panel.transform = shrunk(panel, scale: 0.2, copy: start, clip: initialClip)
      }
    }

    let step = theme.openDuration / 22
    for (index, cell) in cells.enumerated() {
      cell.view.alpha = 0
      if !still {
        cell.view.transform = CGAffineTransform(translationX: 0, y: 12).scaledBy(x: 0.65, y: 0.65)
      }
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

    rows.forEach { $0.view.alpha = 0 }
    if theme.hapticsEnabled { tick.prepare() }

    spring(theme.openDuration, damping: 1) {
      self.picture.transform = self.restTransform
      self.picture.center = self.restCenter
      self.copyLiftShadow.transform = self.restTransform
      self.copyLiftShadow.center = CGPoint(x: self.target.midX, y: self.target.midY)
      self.copyLiftShadow.layer.shadowOpacity = self.placement.arrangement == .cut ? 0 : 0.16
      if clipOnOpen {
        self.copyClipMask.frame = self.maskRect(for: self.stage.bounds)
      }
      if self.placement.arrangement == .cut, !self.still {
        self.cutMask?.cover(self.target.height / self.restScale)
      }
    } completion: { _ in
      guard !self.closing else { return }
      self.copyClipHost.mask = nil
    }

    let usesBlur = theme.backdropKind == "platform" || theme.backdropKind == "blur"
    spring(theme.openDuration, damping: 0.82) {
      if usesBlur {
        self.blur.effect = UIBlurEffect(style: self.theme.blurStyle)
      }
      if self.theme.backdropKind == "scrim" {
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
    } completion: { _ in
      guard !self.closing else { return }
      if self.rowList.isScrollEnabled { self.rowList.flashScrollIndicators() }
      if let first = self.cells.first?.view ?? self.rows.first(where: { !$0.disabled })?.view {
        UIAccessibility.post(notification: .screenChanged, argument: first)
      }
    }
  }

  func close(picked: HoldMenuPick?, fade: Bool = false) {
    guard !closing else { return }
    closing = true
    if anyEmoji.isFirstResponder { anyEmoji.resignFirstResponder() }

    resetStretchState()

    let back = (fade || still) ? nil : restingFrame?().map { convert($0, to: stage) }
    let closeClip = restingClip?().map { convert($0, to: stage) } ?? convert(sourceClip, to: stage)
    let copyEnd = back ?? target
    let clipOnClose = back.map { !still && overflowsClip($0, clip: closeClip) } ?? false
    if back == nil { onFading?() }

    if clipOnClose {
      if copyClipHost.mask == nil {
        let currentVisible = closeClip.union(
          CGRect(x: stage.bounds.minX, y: target.minY, width: stage.bounds.width, height: target.height)
        )
        copyClipMask.frame = maskRect(for: currentVisible)
        copyClipHost.mask = copyClipMask
      }
      // Tuck back behind header/tabs and composer right as the blur clears so the returning
      // tall bubble never paints over unblurred chrome.
      spring(theme.closeDuration * 0.45, damping: 1) {
        self.copyClipMask.frame = self.maskRect(for: closeClip)
      }
    }

    spring(theme.closeDuration, damping: 1) {
      self.follows.transform = .identity
      self.stays.transform = .identity
      if !self.still {
        if self.offer.hasActions {
          self.panel.transform = self.shrunk(self.panel, scale: 0.2, copy: copyEnd, clip: closeClip)
        }
        if self.offer.hasReactions {
          self.bar.transform = self.shrunk(self.bar, scale: 0.2, copy: copyEnd, clip: closeClip)
        }
      }
      self.panelMaterial.effect = nil
      self.panel.alpha = 0
      self.barMaterial.effect = nil
      self.bar.alpha = 0
      self.blur.effect = nil
      self.scrim.alpha = 0
      self.copyLiftShadow.layer.shadowOpacity = 0

      if let back, !self.still {
        self.picture.transform = .identity
        self.picture.center = CGPoint(x: back.midX, y: back.minY + self.picture.bounds.height / 2)
        self.copyLiftShadow.transform = .identity
        self.copyLiftShadow.center = CGPoint(x: back.midX, y: back.midY)
        let fadeHeight = Self.cutFade / self.restScale
        let visibleBottom = max(fadeHeight, closeClip.maxY - back.minY)
        let closeShown = min(self.picture.bounds.height + fadeHeight, visibleBottom + fadeHeight)
        self.cutMask?.cover(closeShown)
      } else {
        self.picture.transform = self.restTransform
        self.picture.alpha = 0
      }
    } completion: { _ in
      self.removeFromSuperview()
      self.onLanded?()
      self.closedWith = .some(picked)
      self.handBack()
    }
  }

  private func handBack() {
    guard case .some(let picked) = closedWith, !emojiKeyboardShown else { return }
    closedWith = nil
    onClosed?(picked)
  }

  func removeNow() {
    stopStretch()
    closing = true
    if anyEmoji.isFirstResponder { anyEmoji.resignFirstResponder() }
    layer.removeAllAnimations()
    removeFromSuperview()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if bounds.size != openedSize, !closing { close(picked: nil, fade: true) }
  }

  // MARK: - Picking, Slide & Stretch

  private func choose(_ item: HoldMenuItem) {
    guard !closing else { return }
    switch item {
    case .anyEmoji:
      guard let reactions = offer.reactions else { return }
      if effectiveMoreMode(for: reactions) == .native {
        startTypingEmoji()
      } else {
        close(picked: .more)
      }
    case .emoji(let emoji):
      close(picked: .emoji(emoji))
    case .action(let id):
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
    guard offer.hasActions, !typingEmoji else { return nil }
    let onPanel = inSurface(panel)
    guard panel.bounds.contains(onPanel) else { return nil }
    let inList = CGPoint(x: onPanel.x + rowList.contentOffset.x, y: onPanel.y + rowList.contentOffset.y)
    return rows.first(where: { !$0.disabled && resting($0.view).contains(inList) })?.item
  }

  private func itemAt(_ point: HoldMenuPoint) -> String? {
    item(at: CGPoint(x: point.x, y: point.y))?.id
  }

  func track(_ at: CGPoint) {
    guard !closing, var slide else { return }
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
    if let actionsRect, actionsRect.contains(point) { enteredActions = true }
    var move = stretchAim.move
    if !shape.holds(point) {
      move = shape.kept(
        shape.pull(CGVector(dx: point.x - origin.x, dy: point.y - origin.y)),
        clipTop: clip.frame.minY
      )
    }
    aimStretch(move: move, scale: shape.scale(at: point, enteredActions: enteredActions))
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
    stretchX.step(toward: stretchAim.move.dx, by: time)
    stretchY.step(toward: stretchAim.move.dy, by: time)
    stretchScale.step(toward: stretchAim.scale, by: time)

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
    guard offer.hasActions else { return }
    let corner = HoldMenuStretch.anchor(copy: target, actions: resting(panel), alignRight: offer.alignRight)
    let dx = corner.x - stays.bounds.midX
    let dy = corner.y - stays.bounds.midY
    let scale = stretchScale.value
    stays.transform = CGAffineTransform(translationX: dx, y: dy)
      .scaledBy(x: scale, y: scale)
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

  private func springBack() {
    guard stretchLink != nil || stretchAim.move != .zero || stretchAim.scale != 1 else { return }
    stretchReleaseAt = CACurrentMediaTime() + 0.04
    aimStretch(move: stretchAim.move, scale: stretchAim.scale)
  }

  func letGo(at: CGPoint?) {
    guard !closing, var slide else { return }
    let ending = at.map { slide.end(at: menuPoint($0)) { itemAt($0) } } ?? slide.cancel()
    self.slide = nil
    highlight(nil)
    if case .pick(let id) = ending {
      if let picked = cells.first(where: { $0.item.id == id })?.item {
        choose(picked)
        return
      } else if let picked = rows.first(where: { !$0.disabled && $0.item.id == id })?.item {
        choose(picked)
        return
      }
    }
    // Only spring stretch back via CADisplayLink when staying open without a pick; picked
    // transitions (close or "+" emoji keyboard) own settling follows/stays on their own spring.
    springBack()
  }

  @objc private func hovered(_ recognizer: UIHoverGestureRecognizer) {
    guard !closing, slide == nil else { return }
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
      var targetTransform: CGAffineTransform = .identity
      if lifts {
        targetTransform = CGAffineTransform(translationX: 0, y: -Self.focusRise)
          .scaledBy(x: Self.focusScale, y: Self.focusScale)
      } else if !still, let focusedIndex {
        let delta = index - focusedIndex
        if delta == -1 {
          targetTransform = CGAffineTransform(translationX: -Self.neighborNudge, y: 0)
        } else if delta == 1 {
          targetTransform = CGAffineTransform(translationX: Self.neighborNudge, y: 0)
        }
      }

      spring(theme.touchDuration, damping: lifts ? 0.72 : 0.92) {
        entry.view.transform = targetTransform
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
    guard !closing, !typingEmoji else { return }
    typingEmoji = true
    // Hand follows/stays over to one UIKit spring so CADisplayLink stretch never fights keyboardMoves.
    resetStretchState()
    spring(0.18, damping: 1) {
      self.follows.transform = .identity
      self.stays.transform = .identity
      self.panel.alpha = 0
    }
    panel.isUserInteractionEnabled = false
    guard let onWantsEmojiKeyboard else { return typeEmoji() }
    onWantsEmojiKeyboard()
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in self?.typeEmoji() }
  }

  func typeEmoji() {
    guard typingEmoji, !closing, !anyEmoji.isFirstResponder else { return }
    anyEmoji.becomeFirstResponder()
  }

  private func stopTypingEmoji() {
    guard typingEmoji, !closing else { return }
    typingEmoji = false
    panel.isUserInteractionEnabled = true
    spring(0.18, damping: 1) {
      self.panel.alpha = 1
      self.bar.transform = .identity
      self.picture.transform = self.restTransform
      self.copyLiftShadow.transform = self.restTransform
    }
  }

  @objc private func keyboardShows(_ note: Notification) {
    if anyEmoji.isFirstResponder { emojiKeyboardShown = true }
  }

  @objc private func keyboardHid(_ note: Notification) {
    guard emojiKeyboardShown else { return }
    emojiKeyboardShown = false
    handBack()
  }

  @objc private func keyboardMoves(_ note: Notification) {
    guard typingEmoji, !closing,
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
      self.bar.transform = CGAffineTransform(translationX: 0, y: lift)
      self.picture.transform = CGAffineTransform(translationX: 0, y: lift)
        .scaledBy(x: self.restScale, y: self.restScale)
      self.copyLiftShadow.transform = self.picture.transform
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

private final class CutMask: UIView {
  private let solid = UIView()
  private let gradient = GradientView()
  private let fade: CGFloat

  init(width: CGFloat, shown: CGFloat, fade: CGFloat) {
    self.fade = max(0, fade)
    super.init(frame: CGRect(x: 0, y: 0, width: width, height: shown))
    solid.backgroundColor = .black
    gradient.gradient?.colors = [UIColor.black.cgColor, UIColor.clear.cgColor]
    addSubview(solid)
    addSubview(gradient)
    place(shown)
  }

  required init?(coder: NSCoder) { nil }

  func cover(_ shown: CGFloat) {
    frame.size.height = shown
    place(shown)
  }

  private func place(_ shown: CGFloat) {
    let activeFade = min(fade, max(0, shown))
    solid.frame = CGRect(x: 0, y: 0, width: bounds.width, height: max(0, shown - activeFade))
    gradient.frame = CGRect(x: 0, y: max(0, shown - activeFade), width: bounds.width, height: activeFade)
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
