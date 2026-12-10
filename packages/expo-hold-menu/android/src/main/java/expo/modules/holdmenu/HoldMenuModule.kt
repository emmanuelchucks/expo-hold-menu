package expo.modules.holdmenu

import android.view.View
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class HoldMenuModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HoldMenu")

    AsyncFunction("dismiss") {
      HoldMenuCoordinator.dismissActive()
    }.runOnQueue(Queues.MAIN)

    View(HoldMenuView::class) {
      Name("HoldMenuView")
      GroupView<HoldMenuView> {
        AddChildView { parent, child: View, index -> parent.addContentChild(child, index) }
        GetChildCount { parent -> parent.contentChildCount }
        GetChildViewAt { parent, index -> parent.getContentChildAt(index) }
        RemoveChildViewAt { parent, index -> parent.removeContentChildAt(index) }
        RemoveChildView { parent, child: View -> parent.removeContentChild(child) }
      }

      Events("onHoldStart", "onOpen", "onClose")

      Prop("menuId") { view: HoldMenuView, id: String ->
        view.menuId = id
      }
      Prop("recyclingKey") { view: HoldMenuView, key: String? ->
        view.recyclingKey = key ?: ""
      }
      Prop("disabled") { view: HoldMenuView, disabled: Boolean ->
        view.disabled = disabled
      }
      // React Native handles `accessible` in its own View manager only, not the base one this
      // view's manager extends, so it's applied here as RN's View does.
      Prop("accessible") { view: HoldMenuView, accessible: Boolean? ->
        view.isFocusable = accessible ?: false
      }

      AsyncFunction("open") { view: HoldMenuView ->
        view.openProgrammatically()
      }.runOnQueue(Queues.MAIN)

      AsyncFunction("close") { view: HoldMenuView ->
        view.closeProgrammatically()
      }.runOnQueue(Queues.MAIN)
    }

    View(HoldMenuContentView::class) {
      Name("HoldMenuContentView")
      Prop("menuId") { view: HoldMenuContentView, id: String -> view.menuId = id }
      Prop("token") { view: HoldMenuContentView, token: Double -> view.token = token }
      Prop("align") { view: HoldMenuContentView, align: String? -> view.align = align ?: "start" }
      Prop("rowTestID") { view: HoldMenuContentView, id: String? -> view.rowTestID = id }
    }

    View(HoldMenuReactionsView::class) {
      Name("HoldMenuReactionsView")
      Prop("label") { view: HoldMenuReactionsView, label: String? -> view.label = label }
    }

    View(HoldMenuReactionView::class) {
      Name("HoldMenuReactionView")
      Events("onSelect")
      Prop("emoji") { view: HoldMenuReactionView, emoji: String? -> view.emoji = emoji ?: "" }
      Prop("selected") { view: HoldMenuReactionView, selected: Boolean? -> view.isPicked = selected ?: false }
      Prop("label") { view: HoldMenuReactionView, label: String? -> view.label = label }
      Prop("rowTestID") { view: HoldMenuReactionView, id: String? -> view.rowTestID = id }
    }

    View(HoldMenuEmojiPickerView::class) {
      Name("HoldMenuEmojiPickerView")
      Events("onSelect")
      Prop("label") { view: HoldMenuEmojiPickerView, label: String? -> view.label = label ?: "" }
      Prop("rowTestID") { view: HoldMenuEmojiPickerView, id: String? -> view.rowTestID = id }
    }

    View(HoldMenuMoreReactionsView::class) {
      Name("HoldMenuMoreReactionsView")
      Events("onSelect")
      Prop("label") { view: HoldMenuMoreReactionsView, label: String? -> view.label = label ?: "" }
      Prop("rowTestID") { view: HoldMenuMoreReactionsView, id: String? -> view.rowTestID = id }
    }

    View(HoldMenuActionsView::class) {
      Name("HoldMenuActionsView")
      Prop("label") { view: HoldMenuActionsView, label: String? -> view.label = label }
    }

    View(HoldMenuGroupView::class) {
      Name("HoldMenuGroupView")
    }

    View(HoldMenuItemView::class) {
      Name("HoldMenuItemView")
      Events("onSelect")
      Prop("destructive") { view: HoldMenuItemView, on: Boolean? -> view.destructive = on ?: false }
      Prop("itemDisabled") { view: HoldMenuItemView, on: Boolean? -> view.itemDisabled = on ?: false }
      Prop("rowTestID") { view: HoldMenuItemView, id: String? -> view.rowTestID = id }
    }

    View(HoldMenuItemTitleView::class) {
      Name("HoldMenuItemTitleView")
      Prop("text") { view: HoldMenuItemTitleView, text: String? -> view.text = text ?: "" }
    }

    View(HoldMenuItemIconView::class) {
      Name("HoldMenuItemIconView")
      Prop("md") { view: HoldMenuItemIconView, name: String? -> view.md = name }
      Prop("mdSource") { view: HoldMenuItemIconView, uri: String? -> view.setMdSource(uri) }
      Prop("mdPending") { view: HoldMenuItemIconView, pending: Boolean? -> view.setPending(pending ?: false) }
    }
  }
}
