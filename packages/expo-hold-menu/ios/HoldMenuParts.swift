import ExpoModulesCore
import UIKit

/// Base for the menu's part views (`<HoldMenu.Content>`, `<HoldMenu.Item>`, …).
/// They carry props and events only: hidden, zero-sized, and read by the trigger when it presents.
class HoldMenuPartView: ExpoView {
  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isHidden = true
    isUserInteractionEnabled = false
    isAccessibilityElement = false
    accessibilityElementsHidden = true
  }

  /// Direct children in order, looking through plain wrapper views.
  var childParts: [HoldMenuPartView] {
    subviews.flatMap { child -> [HoldMenuPartView] in
      if let part = child as? HoldMenuPartView { return [part] }
      return HoldMenuPartView.childParts(in: child)
    }
  }

  private static func childParts(in view: UIView) -> [HoldMenuPartView] {
    view.subviews.flatMap { child -> [HoldMenuPartView] in
      if let part = child as? HoldMenuPartView { return [part] }
      return childParts(in: child)
    }
  }

  /// The nearest parts of a type below this one, not looking into other parts.
  func parts<T: HoldMenuPartView>(_ type: T.Type) -> [T] {
    childParts.compactMap { $0 as? T }
  }
}

final class HoldMenuContentView: HoldMenuPartView {
  var menuId = ""
  var token: Double = 0
  var align = "start"
  var rowTestID: String?

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard window != nil else { return }
    // Fabric mounts a new subtree bottom-up, so every part is already inside this view.
    // The hop lets the rest of the mount transaction finish before the trigger reads it.
    DispatchQueue.main.async { [weak self] in
      guard let self, self.window != nil else { return }
      HoldMenuRegistry.shared.trigger(for: self.menuId)?.contentArrived(self)
    }
  }
}

final class HoldMenuReactionsView: HoldMenuPartView {
  var label: String?
}

final class HoldMenuReactionView: HoldMenuPartView {
  let onSelect = EventDispatcher()
  var emoji = ""
  var selected = false
  var label: String?
  var rowTestID: String?
}

final class HoldMenuEmojiPickerView: HoldMenuPartView {
  let onSelect = EventDispatcher()
  var label = ""
  var rowTestID: String?
}

final class HoldMenuMoreReactionsView: HoldMenuPartView {
  let onSelect = EventDispatcher()
  var label = ""
  var rowTestID: String?
}

final class HoldMenuActionsView: HoldMenuPartView {
  var label: String?
}

final class HoldMenuGroupView: HoldMenuPartView {}

final class HoldMenuItemView: HoldMenuPartView {
  let onSelect = EventDispatcher()
  var destructive = false
  var itemDisabled = false
  var rowTestID: String?
}

final class HoldMenuItemTitleView: HoldMenuPartView {
  var text = ""
}

final class HoldMenuItemIconView: HoldMenuPartView {
  var sfSymbol: String?
}

/// Links each `<HoldMenu.Content>` to its `<HoldMenu.Trigger>` by the id `<HoldMenu.Root>` gives both,
/// since the two are siblings in the React tree rather than parent and child.
@MainActor
final class HoldMenuRegistry {
  static let shared = HoldMenuRegistry()

  /// Triggers that are in a window; each adds itself on entering one and removes itself on leaving.
  private var triggers: [String: HoldMenuView] = [:]

  func register(_ trigger: HoldMenuView, id: String) {
    guard !id.isEmpty else { return }
    triggers[id] = trigger
  }

  func unregister(_ trigger: HoldMenuView, id: String) {
    guard triggers[id] === trigger else { return }
    triggers[id] = nil
  }

  func trigger(for id: String) -> HoldMenuView? {
    triggers[id]
  }
}

/// The part views behind a presented offer, so a pick reaches the part that was chosen.
struct HoldMenuSources {
  var actions: [HoldMenuItemView] = []
  var reactions: [HoldMenuReactionView] = []
  var emojiPicker: HoldMenuEmojiPickerView?
  var moreReactions: HoldMenuMoreReactionsView?

  func deliver(_ pick: HoldMenuPick) {
    switch pick {
    case .action(let index):
      if actions.indices.contains(index) { actions[index].onSelect([:]) }
    case .reaction(let index):
      if reactions.indices.contains(index) { reactions[index].onSelect([:]) }
    case .emoji(let emoji):
      emojiPicker?.onSelect(["emoji": emoji])
    case .more:
      moreReactions?.onSelect([:])
    }
  }
}

extension HoldMenuSources {
  static func read(content: HoldMenuContentView, rtl: Bool) -> (HoldMenuOffer, HoldMenuSources) {
    var sources = HoldMenuSources()

    func action(_ item: HoldMenuItemView) -> HoldMenuOffer.Action {
      let index = sources.actions.count
      sources.actions.append(item)
      return HoldMenuOffer.Action(
        index: index,
        title: item.parts(HoldMenuItemTitleView.self).first?.text ?? "",
        icon: item.parts(HoldMenuItemIconView.self).first?.sfSymbol,
        destructive: item.destructive,
        disabled: item.itemDisabled,
        testID: item.rowTestID
      )
    }

    let actionsView = content.parts(HoldMenuActionsView.self).first
    var groups: [HoldMenuOffer.Group] = []
    var loose: [HoldMenuOffer.Action] = []
    for child in actionsView?.childParts ?? [] {
      if let item = child as? HoldMenuItemView {
        loose.append(action(item))
      } else if let group = child as? HoldMenuGroupView {
        if !loose.isEmpty {
          groups.append(HoldMenuOffer.Group(items: loose))
          loose = []
        }
        let items = group.parts(HoldMenuItemView.self).map(action)
        if !items.isEmpty { groups.append(HoldMenuOffer.Group(items: items)) }
      }
    }
    if !loose.isEmpty { groups.append(HoldMenuOffer.Group(items: loose)) }

    var reactions: HoldMenuOffer.Reactions?
    if let bar = content.parts(HoldMenuReactionsView.self).first {
      let items = bar.parts(HoldMenuReactionView.self).enumerated().map { index, view in
        sources.reactions.append(view)
        return HoldMenuOffer.Reaction(
          index: index,
          emoji: view.emoji,
          selected: view.selected,
          accessibilityLabel: view.label?.isEmpty == false ? (view.label ?? view.emoji) : view.emoji,
          testID: view.rowTestID
        )
      }
      sources.emojiPicker = bar.parts(HoldMenuEmojiPickerView.self).first
      sources.moreReactions = bar.parts(HoldMenuMoreReactionsView.self).first
      let moreEmoji = HoldMenuOffer.MoreEmoji.resolve(
        emojiPicker: sources.emojiPicker.map { HoldMenuOffer.EmojiButton(accessibilityLabel: $0.label, testID: $0.rowTestID) },
        moreReactions: sources.moreReactions.map { HoldMenuOffer.EmojiButton(accessibilityLabel: $0.label, testID: $0.rowTestID) }
      )
      if !items.isEmpty || moreEmoji != nil {
        reactions = HoldMenuOffer.Reactions(items: items, accessibilityLabel: bar.label, moreEmoji: moreEmoji)
      }
    }

    let offer = HoldMenuOffer(
      alignRight: (content.align == "end") != rtl,
      rtl: rtl,
      testID: content.rowTestID,
      actionsAccessibilityLabel: actionsView?.label,
      groups: groups,
      reactions: reactions
    )
    return (offer, sources)
  }
}
