import GameController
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

  enum Plus {
    /// `<HoldMenu.EmojiPicker>`, where the device has the emoji keyboard.
    case emojiKeyboard(PlusButton)
    /// `<HoldMenu.MoreReactions>`: the app's own picker.
    case moreReactions(PlusButton)

    var button: PlusButton {
      switch self {
      case .emojiKeyboard(let button), .moreReactions(let button): return button
      }
    }

    /// The emoji keyboard when the app offers it and the device has one, else the app's own picker.
    /// Decided once per menu, so the `+` drawn is the `+` that runs.
    static func resolve(emojiPicker: PlusButton?, moreReactions: PlusButton?) -> Plus? {
      if let emojiPicker, hasEmojiKeyboard { return .emojiKeyboard(emojiPicker) }
      return moreReactions.map(Plus.moreReactions)
    }

    private static var hasEmojiKeyboard: Bool {
      guard GCKeyboard.coalesced == nil else { return false }
      return UITextInputMode.activeInputModes.contains { $0.primaryLanguage == "emoji" }
    }
  }

  struct Reactions {
    let items: [Reaction]
    let accessibilityLabel: String?
    let plus: Plus?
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
    return !reactions.items.isEmpty || reactions.plus != nil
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
