import ExpoModulesCore

public class HoldMenuModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HoldMenu")

    View(HoldMenuView.self) {
      Events("onHoldStart", "onOpen", "onPick", "onClose", "onFingerMove", "onFingerRelease")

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
      Prop("headless") { (view, headless: Bool) in
        view.headless = headless
      }
      Prop("hideSourceWhileHeld") { (view, hide: Bool) in
        view.hideSourceWhileHeld = hide
      }
      Prop("trackFinger") { (view, track: Bool) in
        view.trackFinger = track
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
    }
  }
}
