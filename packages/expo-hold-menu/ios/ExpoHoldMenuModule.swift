import ExpoModulesCore

public class ExpoHoldMenuModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ExpoHoldMenu")

    OnCreate {
      Task { @MainActor in
        _ = HoldMenuKeyboardTracker.shared
      }
    }

    AsyncFunction("dismiss") { () -> Double in
      MainActor.assumeIsolated { HoldMenuCoordinator.shared.dismissActive() }
    }.runOnQueue(.main)

    View(HoldMenuView.self) {
      ViewName("HoldMenuView")
      Events("onHoldStart", "onOpen", "onClose")

      Prop("menuId") { (view, id: String) in
        view.menuId = id
      }
      Prop("recyclingKey") { (view, key: String?) in
        view.recyclingKey = key
      }
      Prop("disabled") { (view, disabled: Bool) in
        view.disabled = disabled
      }

      AsyncFunction("open") { (view: HoldMenuView, promise: Promise) in
        MainActor.assumeIsolated { view.openProgrammatically { promise.resolve($0) } }
      }.runOnQueue(.main)

      AsyncFunction("close") { (view: HoldMenuView) -> Double in
        MainActor.assumeIsolated { view.closeProgrammatically() }
      }.runOnQueue(.main)
    }

    View(HoldMenuContentView.self) {
      ViewName("HoldMenuContentView")
      Prop("menuId") { (view, id: String) in view.menuId = id }
      Prop("token") { (view, token: Double) in view.token = token }
      Prop("align") { (view, align: String?) in view.align = align ?? "start" }
      Prop("rowTestID") { (view, id: String?) in view.rowTestID = id }
    }

    View(HoldMenuReactionsView.self) {
      ViewName("HoldMenuReactionsView")
      Prop("label") { (view, label: String?) in view.label = label }
    }

    View(HoldMenuReactionView.self) {
      ViewName("HoldMenuReactionView")
      Events("onSelect")
      Prop("emoji") { (view, emoji: String?) in view.emoji = emoji ?? "" }
      Prop("selected") { (view, selected: Bool?) in view.selected = selected ?? false }
      Prop("label") { (view, label: String?) in view.label = label }
      Prop("rowTestID") { (view, id: String?) in view.rowTestID = id }
    }

    View(HoldMenuEmojiPickerView.self) {
      ViewName("HoldMenuEmojiPickerView")
      Events("onSelect")
      Prop("label") { (view, label: String?) in view.label = label ?? "" }
      Prop("rowTestID") { (view, id: String?) in view.rowTestID = id }
    }

    View(HoldMenuMoreReactionsView.self) {
      ViewName("HoldMenuMoreReactionsView")
      Events("onSelect")
      Prop("label") { (view, label: String?) in view.label = label ?? "" }
      Prop("rowTestID") { (view, id: String?) in view.rowTestID = id }
    }

    View(HoldMenuActionsView.self) {
      ViewName("HoldMenuActionsView")
      Prop("label") { (view, label: String?) in view.label = label }
    }

    View(HoldMenuGroupView.self) {
      ViewName("HoldMenuGroupView")
    }

    View(HoldMenuItemView.self) {
      ViewName("HoldMenuItemView")
      Events("onSelect")
      Prop("destructive") { (view, on: Bool?) in view.destructive = on ?? false }
      Prop("itemDisabled") { (view, on: Bool?) in view.itemDisabled = on ?? false }
      Prop("rowTestID") { (view, id: String?) in view.rowTestID = id }
    }

    View(HoldMenuItemTitleView.self) {
      ViewName("HoldMenuItemTitleView")
      Prop("text") { (view, text: String?) in view.text = text ?? "" }
    }

    View(HoldMenuItemIconView.self) {
      ViewName("HoldMenuItemIconView")
      Prop("sf") { (view, name: String?) in view.sfSymbol = name }
    }
  }
}
