import ExpoModulesCore
import UIKit

// MARK: - Serializable Records

struct HoldMenuActionItemRecord: Record {
  @Field var title: String = ""
  @Field var iosIcon: String?
  @Field var destructive: Bool = false
  @Field var disabled: Bool = false
  @Field var testID: String?
}

struct HoldMenuGroupRecord: Record {
  @Field var items: [HoldMenuActionItemRecord] = []
}

struct HoldMenuReactionItemRecord: Record {
  @Field var emoji: String = ""
  @Field var selected: Bool = false
  @Field var accessibilityLabel: String?
  @Field var testID: String?
}

struct HoldMenuReactionsRecord: Record {
  @Field var items: [HoldMenuReactionItemRecord] = []
  @Field var accessibilityLabel: String?
  /// "native" | "callback" | "none"
  @Field var moreMode: String = "none"
  @Field var hasMoreFallback: Bool = false
  @Field var moreAccessibilityLabel: String?
  @Field var moreTestID: String?
}

struct HoldMenuPayloadRecord: Record {
  @Field var token: Double = 0
  @Field var align: String = "start"
  @Field var testID: String?
  @Field var actionsAccessibilityLabel: String?
  @Field var groups: [HoldMenuGroupRecord] = []
  @Field var reactions: HoldMenuReactionsRecord?
}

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

  static func from(payload: HoldMenuPayloadRecord, rtl: Bool) -> HoldMenuOffer {
    var actionIndex = 0
    let groups: [Group] = payload.groups.compactMap { group in
      let items: [Action] = group.items.map { item in
        let idx = actionIndex
        actionIndex += 1
        return Action(
          index: idx,
          title: item.title,
          iosIcon: item.iosIcon,
          destructive: item.destructive,
          disabled: item.disabled,
          testID: item.testID
        )
      }
      return items.isEmpty ? nil : Group(items: items)
    }

    let reactions: Reactions? = payload.reactions.map { r in
      let items = r.items.enumerated().map { idx, item in
        Reaction(
          index: idx,
          emoji: item.emoji,
          selected: item.selected,
          accessibilityLabel: item.accessibilityLabel?.isEmpty == false ? (item.accessibilityLabel ?? item.emoji) : item.emoji,
          testID: item.testID
        )
      }
      return Reactions(
        items: items,
        accessibilityLabel: r.accessibilityLabel,
        moreMode: Reactions.MoreMode(rawValue: r.moreMode) ?? .none,
        hasMoreFallback: r.hasMoreFallback,
        moreAccessibilityLabel: r.moreAccessibilityLabel,
        moreTestID: r.moreTestID
      )
    }

    let alignRight = (payload.align == "end") != rtl
    return HoldMenuOffer(
      alignRight: alignRight,
      rtl: rtl,
      testID: payload.testID,
      actionsAccessibilityLabel: payload.actionsAccessibilityLabel,
      groups: groups,
      reactions: reactions
    )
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
