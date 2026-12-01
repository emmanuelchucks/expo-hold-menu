package expo.modules.holdmenu

import android.content.pm.ApplicationInfo
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class HoldMenuModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HoldMenu")

    AsyncFunction("dismissAll") {
      HoldMenuCoordinator.dismissActive()
    }.runOnQueue(Queues.MAIN)

    Function("closeNextAfter") { milliseconds: Double ->
      val debuggable = ((appContext.reactContext?.applicationInfo?.flags ?: 0) and
        ApplicationInfo.FLAG_DEBUGGABLE) != 0
      if (debuggable) {
        HoldMenuDebugHooks.closeNextAfterMs = if (milliseconds > 0) milliseconds.toLong() else null
      }
    }

    View(HoldMenuView::class) {
      Events("onHoldStart", "onOpen", "onPick", "onClose", "onFingerMove", "onFingerRelease")

      Prop("itemKey") { view: HoldMenuView, key: String -> view.itemKey = key }
      Prop("alignRight") { view: HoldMenuView, alignRight: Boolean -> view.alignRight = alignRight }
      Prop("rtl") { view: HoldMenuView, rtl: Boolean -> view.rtl = rtl }
      Prop("disabled") { view: HoldMenuView, disabled: Boolean -> view.disabled = disabled }
      Prop("lazyMenu") { view: HoldMenuView, lazy: Boolean -> view.lazyMenu = lazy }
      Prop("headless") { view: HoldMenuView, headless: Boolean -> view.headless = headless }
      Prop("hideSourceWhileHeld") { view: HoldMenuView, hide: Boolean -> view.hideSourceWhileHeld = hide }
      Prop("trackFinger") { view: HoldMenuView, track: Boolean -> view.trackFinger = track }
      Prop("hapticsEnabled") { view: HoldMenuView, enabled: Boolean -> view.hapticsEnabled = enabled }
      Prop("canPauseKeyboard") { _: HoldMenuView, _: Boolean -> Unit }
      Prop("declarativePayload") { view: HoldMenuView, payload: Map<String, Any?>? ->
        view.declarativePayload = payload?.let(HoldMenuPayloadRecord::fromMap)
      }
      Prop("menuPayload") { view: HoldMenuView, payload: Map<String, Any?>? ->
        if (payload != null) view.setMenuPayload(HoldMenuPayloadRecord.fromMap(payload))
      }
      Prop("atRest") { view: HoldMenuView, atRest: Boolean -> view.setAtRest(atRest) }

      AsyncFunction("open") { view: HoldMenuView -> view.openProgrammatically() }.runOnQueue(Queues.MAIN)
      AsyncFunction("close") { view: HoldMenuView -> view.closeProgrammatically() }.runOnQueue(Queues.MAIN)
      AsyncFunction("back") { view: HoldMenuView -> view.back() }.runOnQueue(Queues.MAIN)
      AsyncFunction("cancelHold") { view: HoldMenuView -> view.cancelHold() }.runOnQueue(Queues.MAIN)
    }
  }
}
