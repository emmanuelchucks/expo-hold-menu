import ExpoModulesCore

public class HoldMenuModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HoldMenu")

    OnCreate {
      Task { @MainActor in
        _ = HoldMenuKeyboardTracker.shared
      }
    }

    AsyncFunction("dismiss") { () -> Bool in
      MainActor.assumeIsolated { HoldMenuCoordinator.shared.dismissActive() }
    }.runOnQueue(.main)

    View(HoldMenuView.self) {
      Events("onHoldStart", "onOpen", "onPick", "onClose")

      Prop("recyclingKey") { (view, key: String?) in
        view.recyclingKey = key ?? ""
      }
      Prop("disabled") { (view, disabled: Bool) in
        view.disabled = disabled
      }

      AsyncFunction("open") { (view: HoldMenuView) -> Bool in
        MainActor.assumeIsolated { view.openProgrammatically() }
      }.runOnQueue(.main)

      AsyncFunction("close") { (view: HoldMenuView) -> Bool in
        MainActor.assumeIsolated { view.closeProgrammatically() }
      }.runOnQueue(.main)

      AsyncFunction("present") { (view: HoldMenuView, payload: HoldMenuPayloadRecord) in
        MainActor.assumeIsolated { view.present(payload: payload) }
      }.runOnQueue(.main)

      AsyncFunction("cancelHold") { (view: HoldMenuView, token: Double) in
        guard token.isFinite, token > 0, let safeToken = UInt64(exactly: token.rounded(.towardZero)) else {
          return
        }
        MainActor.assumeIsolated { view.cancelHold(token: safeToken) }
      }.runOnQueue(.main)
    }
  }
}
