import ExpoModulesCore

public class HoldMenuModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HoldMenu")

    AsyncFunction("dismissAll") { () -> Bool in
      MainActor.assumeIsolated { HoldMenuCoordinator.shared.dismissActive() }
    }.runOnQueue(.main)

    // Development/stress-test hook: closes the next opened menu after `milliseconds`.
    Function("closeNextAfter") { (milliseconds: Double) in
      #if DEBUG
      Task { @MainActor in
        HoldMenuDebugHooks.closeNextAfter = milliseconds > 0 ? (milliseconds / 1000.0) : nil
      }
      #endif
    }

    View(HoldMenuView.self) {
      Events("onHoldStart", "onOpen", "onPick", "onClose", "onEmojiKeyboard", "onFingerMove", "onFingerRelease")

      Prop("itemKey") { (view, key: String) in
        view.itemKey = key
      }
      Prop("alignRight") { (view, alignRight: Bool) in
        view.alignRight = alignRight
      }
      Prop("rtl") { (view, rtl: Bool) in
        view.rtl = rtl
      }
      Prop("disabled") { (view, disabled: Bool) in
        view.disabled = disabled
      }
      Prop("lazyMenu") { (view, lazy: Bool) in
        view.lazyMenu = lazy
      }
      Prop("headless") { (view, headless: Bool) in
        view.headless = headless
      }
      Prop("hideSourceWhileHeld") { (view, hide: Bool) in
        view.hideSourceWhileHeld = hide
      }
      Prop("trackFinger") { (view, track: Bool) in
        view.trackFinger = track
      }
      Prop("hapticsEnabled") { (view, enabled: Bool) in
        view.hapticsEnabled = enabled
      }
      Prop("canPauseKeyboard") { (view, canPause: Bool) in
        view.canPauseKeyboard = canPause
      }
      Prop("declarativePayload") { (view, payload: HoldMenuPayloadRecord?) in
        view.declarativePayload = payload
      }
      Prop("menuPayload") { (view, payload: HoldMenuPayloadRecord?) in
        if let payload { view.setMenuPayload(payload) }
      }
      Prop("atRest") { (view, atRest: Bool) in
        view.setAtRest(atRest)
      }

      AsyncFunction("open") { (view: HoldMenuView) -> Bool in
        MainActor.assumeIsolated { view.openProgrammatically() }
      }.runOnQueue(.main)

      AsyncFunction("close") { (view: HoldMenuView) -> Bool in
        MainActor.assumeIsolated { view.closeProgrammatically() }
      }.runOnQueue(.main)

      AsyncFunction("cancelHold") { (view: HoldMenuView) in
        MainActor.assumeIsolated { view.cancelHold() }
      }.runOnQueue(.main)

      AsyncFunction("typeEmoji") { (view: HoldMenuView) in
        MainActor.assumeIsolated { view.typeEmoji() }
      }.runOnQueue(.main)
    }
  }
}
