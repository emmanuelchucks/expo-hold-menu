import ExpoModulesCore
import UIKit

// MARK: - Serializable Records

struct HoldMenuColorSetRecord: Record {
  @Field var surface: UIColor?
  @Field var surfaceBorder: UIColor?
  @Field var text: UIColor?
  @Field var secondaryText: UIColor?
  @Field var destructive: UIColor?
  @Field var highlight: UIColor?
  @Field var reactionSelected: UIColor?
  @Field var separator: UIColor?
  @Field var scrim: UIColor?
}

struct HoldMenuThemeRecord: Record {
  @Field var colorScheme: String = "system"
  @Field var lightColors: HoldMenuColorSetRecord?
  @Field var darkColors: HoldMenuColorSetRecord?
  @Field var backdropKind: String = "platform"
  @Field var iosBlurStyle: String = "systemUltraThinMaterial"
  @Field var panelRadius: Double?
  @Field var barRadius: Double?
  @Field var fontFamily: String?
  @Field var titleSize: Double = 17
  @Field var subtitleSize: Double = 13
  @Field var emojiSize: Double = 32
  @Field var maxFontSizeMultiplier: Double = 2.0
  @Field var hapticsEnabled: Bool = true
  @Field var openMs: Double = 300
  @Field var closeMs: Double = 200
  @Field var touchMs: Double = 120
}

struct HoldMenuActionItemRecord: Record {
  @Field var id: String = ""
  @Field var title: String = ""
  @Field var subtitle: String?
  @Field var iosIcon: String?
  @Field var destructive: Bool = false
  @Field var disabled: Bool = false
  @Field var checked: Bool = false
}

struct HoldMenuSectionRecord: Record {
  @Field var id: String = ""
  @Field var title: String?
  @Field var items: [HoldMenuActionItemRecord] = []
}

struct HoldMenuReactionsRecord: Record {
  @Field var emojis: [String] = []
  @Field var selected: [String] = []
  /// "native" | "callback" | "none"
  @Field var moreButton: String = "none"
  @Field var hasMoreCallback: Bool = false
}

struct HoldMenuLabelsRecord: Record {
  @Field var closeMenu: String = "Close menu"
  @Field var moreEmoji: String = "More emoji"
  @Field var reactWithPrefix: String = "React with"
  @Field var reactionLabels: [String] = []
}

struct HoldMenuPayloadRecord: Record {
  @Field var token: Double = 0
  @Field var sections: [HoldMenuSectionRecord] = []
  @Field var reactions: HoldMenuReactionsRecord?
  @Field var theme: HoldMenuThemeRecord?
  @Field var labels: HoldMenuLabelsRecord?
}

// MARK: - Resolved Runtime Models

struct HoldMenuResolvedColors {
  let surface: UIColor?
  let surfaceBorder: UIColor?
  let text: UIColor
  let secondaryText: UIColor
  let destructive: UIColor
  let highlight: UIColor
  let reactionSelected: UIColor
  let separator: UIColor
  let scrim: UIColor

  static func resolve(record: HoldMenuThemeRecord?, traitCollection: UITraitCollection) -> HoldMenuResolvedColors {
    let isDark: Bool
    switch record?.colorScheme {
    case "dark": isDark = true
    case "light": isDark = false
    default: isDark = traitCollection.userInterfaceStyle == .dark
    }
    let set = isDark ? record?.darkColors : record?.lightColors
    return HoldMenuResolvedColors(
      surface: set?.surface,
      surfaceBorder: set?.surfaceBorder,
      text: set?.text ?? .label,
      secondaryText: set?.secondaryText ?? .secondaryLabel,
      destructive: set?.destructive ?? .systemRed,
      highlight: set?.highlight ?? UIColor.label.withAlphaComponent(0.11),
      reactionSelected: set?.reactionSelected ?? UIColor.label.withAlphaComponent(0.14),
      separator: set?.separator ?? .separator,
      scrim: set?.scrim ?? UIColor.black.withAlphaComponent(isDark ? 0.42 : 0.22)
    )
  }
}

struct HoldMenuResolvedTheme {
  let interfaceStyle: UIUserInterfaceStyle
  let backdropKind: String
  let blurStyle: UIBlurEffect.Style
  let panelRadiusOverride: CGFloat?
  let barRadiusOverride: CGFloat?
  let fontFamily: String?
  let titleSize: CGFloat
  let subtitleSize: CGFloat
  let emojiSize: CGFloat
  let maxFontSizeMultiplier: CGFloat
  let hapticsEnabled: Bool
  let openDuration: TimeInterval
  let closeDuration: TimeInterval
  let touchDuration: TimeInterval
  let rawRecord: HoldMenuThemeRecord?

  static let `default` = HoldMenuResolvedTheme(record: nil)

  init(record: HoldMenuThemeRecord?) {
    self.rawRecord = record
    switch record?.colorScheme {
    case "light": interfaceStyle = .light
    case "dark": interfaceStyle = .dark
    default: interfaceStyle = .unspecified
    }
    backdropKind = record?.backdropKind ?? "platform"
    blurStyle = Self.blurStyles[record?.iosBlurStyle ?? ""] ?? .systemUltraThinMaterial
    panelRadiusOverride = record?.panelRadius.map { CGFloat($0) }
    barRadiusOverride = record?.barRadius.map { CGFloat($0) }
    fontFamily = record?.fontFamily
    titleSize = CGFloat(record?.titleSize ?? 17)
    subtitleSize = CGFloat(record?.subtitleSize ?? 13)
    emojiSize = CGFloat(record?.emojiSize ?? 28)
    maxFontSizeMultiplier = CGFloat(max(1.0, record?.maxFontSizeMultiplier ?? 2.0))
    hapticsEnabled = record?.hapticsEnabled ?? true
    openDuration = max(0.05, (record?.openMs ?? 300) / 1000.0)
    closeDuration = max(0.05, (record?.closeMs ?? 200) / 1000.0)
    touchDuration = max(0.04, (record?.touchMs ?? 120) / 1000.0)
  }

  func scaledFont(baseSize: CGFloat, weight: UIFont.Weight) -> UIFont {
    let rawScaled = UIFontMetrics(forTextStyle: .body).scaledValue(for: baseSize)
    let capped = min(rawScaled, baseSize * maxFontSizeMultiplier)
    if let family = fontFamily, !family.isEmpty, let custom = UIFont(name: family, size: capped) {
      return custom
    }
    return .systemFont(ofSize: capped, weight: weight)
  }

  private static let blurStyles: [String: UIBlurEffect.Style] = [
    "systemUltraThinMaterial": .systemUltraThinMaterial,
    "systemThinMaterial": .systemThinMaterial,
    "systemMaterial": .systemMaterial,
    "systemThickMaterial": .systemThickMaterial,
  ]
}

struct HoldMenuOffer {
  struct Action {
    let id: String
    let title: String
    let subtitle: String?
    let iosIcon: String?
    let destructive: Bool
    let disabled: Bool
    let checked: Bool
  }

  struct Section {
    let id: String
    let title: String?
    let items: [Action]
  }

  struct Reactions {
    enum MoreMode: String {
      case native
      case callback
      case none
    }
    let emojis: [String]
    let selected: Set<String>
    let moreButton: MoreMode
    let hasMoreCallback: Bool
  }

  struct Labels {
    let closeMenu: String
    let moreEmoji: String
    let reactWithPrefix: String
    let reactionLabels: [String]

    func reactLabel(for emoji: String, at index: Int) -> String {
      if index >= 0 && index < reactionLabels.count, !reactionLabels[index].isEmpty {
        return reactionLabels[index]
      }
      return "\(reactWithPrefix) \(emoji)"
    }

    static let `default` = Labels(
      closeMenu: "Close menu",
      moreEmoji: "More emoji",
      reactWithPrefix: "React with",
      reactionLabels: []
    )
  }

  let alignRight: Bool
  let rtl: Bool
  let sections: [Section]
  let reactions: Reactions?
  let theme: HoldMenuResolvedTheme
  let labels: Labels

  var hasActions: Bool {
    sections.contains { !$0.items.isEmpty }
  }

  var hasReactions: Bool {
    guard let reactions else { return false }
    return !reactions.emojis.isEmpty || reactions.moreButton != .none
  }

  var isEmpty: Bool {
    !hasActions && !hasReactions
  }

  static func from(payload: HoldMenuPayloadRecord, alignRight: Bool, rtl: Bool) -> HoldMenuOffer {
    let sections = payload.sections.compactMap { section -> Section? in
      let items = section.items.map { item in
        Action(
          id: item.id,
          title: item.title,
          subtitle: item.subtitle,
          iosIcon: item.iosIcon,
          destructive: item.destructive,
          disabled: item.disabled,
          checked: item.checked
        )
      }
      return items.isEmpty ? nil : Section(id: section.id, title: section.title, items: items)
    }
    let reactions = payload.reactions.map { r in
      Reactions(
        emojis: r.emojis,
        selected: Set(r.selected),
        moreButton: Reactions.MoreMode(rawValue: r.moreButton) ?? .none,
        hasMoreCallback: r.hasMoreCallback
      )
    }
    let labels = payload.labels.map {
      Labels(
        closeMenu: $0.closeMenu,
        moreEmoji: $0.moreEmoji,
        reactWithPrefix: $0.reactWithPrefix,
        reactionLabels: $0.reactionLabels
      )
    } ?? .default
    return HoldMenuOffer(
      alignRight: alignRight,
      rtl: rtl,
      sections: sections,
      reactions: reactions,
      theme: HoldMenuResolvedTheme(record: payload.theme),
      labels: labels
    )
  }
}

enum HoldMenuPick: Equatable {
  case emoji(String)
  case action(String)
  case more
}

/// Dev-only test hooks for timing mid-open dismissals.
@MainActor
enum HoldMenuDebugHooks {
  static var closeNextAfter: TimeInterval?
}
