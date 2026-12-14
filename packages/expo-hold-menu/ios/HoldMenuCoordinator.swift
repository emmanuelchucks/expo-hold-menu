import UIKit

/// Keeps one menu pressing, waiting or open at a time, across all windows, as Web does. A new open
/// ends the one before it at once, so a menu the user can no longer see (in a hidden window) never
/// blocks the next, and the old menu's pick and close are reported before the new one starts.
@MainActor
final class HoldMenuCoordinator {
  static let shared = HoldMenuCoordinator()

  private weak var activeOwner: HoldMenuView?
  private var activeToken: UInt64 = 0
  private var nextToken: UInt64 = 1

  private init() {}

  func acquire(owner: HoldMenuView) -> UInt64 {
    if let current = activeOwner, current !== owner {
      _ = current.closeProgrammatically(animated: false)
    }
    let token = nextToken
    nextToken &+= 1
    if nextToken == 0 { nextToken = 1 }
    activeOwner = owner
    activeToken = token
    return token
  }

  /// Releases ownership only if `token` still matches the active session.
  func release(token: UInt64) {
    guard activeToken == token else { return }
    activeOwner = nil
    activeToken = 0
  }

  /// Closes whichever menu is currently open or pending; the token of a menu it closes, else 0.
  func dismissActive() -> Double {
    guard let owner = activeOwner else { return 0 }
    return owner.closeProgrammatically()
  }
}
