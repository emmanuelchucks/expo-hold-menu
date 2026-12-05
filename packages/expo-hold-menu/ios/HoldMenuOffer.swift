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

  /// A `+` at the end of the reaction bar.
  struct PlusButton {
    let accessibilityLabel: String
    let testID: String?
  }

  struct Reactions {
    let items: [Reaction]
    let accessibilityLabel: String?
    /// `<HoldMenu.EmojiPicker>`: opens the system emoji keyboard, where the device has one.
    let emojiPicker: PlusButton?
    /// `<HoldMenu.MoreReactions>`: the app's own picker, and the `+` wherever the emoji keyboard isn't there.
    let moreReactions: PlusButton?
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
    return !reactions.items.isEmpty || reactions.emojiPicker != nil || reactions.moreReactions != nil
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
