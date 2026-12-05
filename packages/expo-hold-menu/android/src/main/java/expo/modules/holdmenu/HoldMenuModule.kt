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
      GroupView<HoldMenuView> {
        AddChildView { parent, child: View, index -> parent.addContentChild(child, index) }
        GetChildCount { parent -> parent.contentChildCount }
        GetChildViewAt { parent, index -> parent.getContentChildAt(index) }
        RemoveChildViewAt { parent, index -> parent.removeContentChildAt(index) }
        RemoveChildView { parent, child: View -> parent.removeContentChild(child) }
      }

      Events("onHoldStart", "onOpen", "onPick", "onClose")

      Prop("recyclingKey") { view: HoldMenuView, key: String? ->
        view.recyclingKey = key ?: ""
      }
      Prop("disabled") { view: HoldMenuView, disabled: Boolean ->
        view.disabled = disabled
      }

      AsyncFunction("open") { view: HoldMenuView ->
        view.openProgrammatically()
      }.runOnQueue(Queues.MAIN)

      AsyncFunction("close") { view: HoldMenuView ->
        view.closeProgrammatically()
      }.runOnQueue(Queues.MAIN)

      AsyncFunction("present") { view: HoldMenuView, payload: Map<String, Any?> ->
        view.present(HoldMenuPayloadRecord.fromMap(payload))
      }.runOnQueue(Queues.MAIN)

      AsyncFunction("cancelHold") { view: HoldMenuView, token: Double ->
        if (token.isFinite() && token > 0.0) {
          view.cancelHold(token.toLong())
        }
      }.runOnQueue(Queues.MAIN)
    }
  }
}
