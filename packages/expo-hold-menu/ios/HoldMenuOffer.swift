import UIKit

// MARK: - Resolved Runtime Models

struct HoldMenuOffer {
  struct Action {
    let index: Int
    let title: String
    let iosIcon: String?
    let destructive: Bool
    let disabled: Bool
    let testID: String?
  }

  struct Group {
    let items: [Action]
  }

  struct Reaction {
    let index: Int
    let emoji: String
    let selected: Bool
    let accessibilityLabel: String
    let testID: String?
  }

  struct Reactions {
    enum MoreMode: String {
      case native
      case callback
      case none
    }
    let items: [Reaction]
    let accessibilityLabel: String?
    let moreMode: MoreMode
    let hasMoreFallback: Bool
    let moreAccessibilityLabel: String?
    let moreTestID: String?
  }

  let alignRight: Bool
  let rtl: Bool
  let testID: String?
  let actionsAccessibilityLabel: String?
  let groups: [Group]
  let reactions: Reactions?

  var hasActions: Bool {
    groups.contains { !$0.items.isEmpty }
  }

  var hasReactions: Bool {
    guard let reactions else { return false }
    return !reactions.items.isEmpty || reactions.moreMode != .none
  }

  var isEmpty: Bool {
    !hasActions && !hasReactions
  }


  static func scaledFont(baseSize: CGFloat, weight: UIFont.Weight) -> UIFont {
    let rawScaled = UIFontMetrics(forTextStyle: .body).scaledValue(for: baseSize)
    let capped = min(rawScaled, baseSize * 2.0)
    return .systemFont(ofSize: capped, weight: weight)
  }
}

enum HoldMenuPick: Equatable {
  case reaction(Int)
  case emoji(String)
  case action(Int)
  case more
}
