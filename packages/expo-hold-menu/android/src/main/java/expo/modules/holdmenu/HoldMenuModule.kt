package expo.modules.holdmenu

import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class HoldMenuModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HoldMenu")

    View(HoldMenuView::class) {
      Events("onHoldStart", "onOpen", "onPick", "onClose", "onFingerMove", "onFingerRelease")

      Prop("itemKey") { view: HoldMenuView, key: String -> view.itemKey = key }
      Prop("alignRight") { view: HoldMenuView, alignRight: Boolean -> view.alignRight = alignRight }
      Prop("rtl") { view: HoldMenuView, rtl: Boolean -> view.rtl = rtl }
      Prop("disabled") { view: HoldMenuView, disabled: Boolean -> view.disabled = disabled }
      Prop("headless") { view: HoldMenuView, headless: Boolean -> view.headless = headless }
      Prop("hideSourceWhileHeld") { view: HoldMenuView, hide: Boolean -> view.hideSourceWhileHeld = hide }
      Prop("trackFinger") { view: HoldMenuView, track: Boolean -> view.trackFinger = track }
      Prop("atRest") { view: HoldMenuView, atRest: Boolean -> view.setAtRest(atRest) }

      AsyncFunction("open") { view: HoldMenuView -> view.openProgrammatically() }.runOnQueue(Queues.MAIN)
      AsyncFunction("close") { view: HoldMenuView -> view.closeProgrammatically() }.runOnQueue(Queues.MAIN)
      AsyncFunction("cancelHold") { view: HoldMenuView -> view.cancelHold() }.runOnQueue(Queues.MAIN)
    }
  }
}
