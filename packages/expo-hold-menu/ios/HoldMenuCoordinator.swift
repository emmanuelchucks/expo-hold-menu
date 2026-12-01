import UIKit

/// Process-wide single-active-menu coordinator for iOS.
/// Ensures at most one HoldMenuView can be pressing, waiting, or open across all windows.
@MainActor
final class HoldMenuCoordinator {
  static let shared = HoldMenuCoordinator()

  private weak var activeOwner: HoldMenuView?
  private var activeToken: UInt64 = 0
  private var nextToken: UInt64 = 1

  private init() {}

  /// Acquires exclusive ownership if no live attached owner currently holds the lock.
  func tryAcquire(owner: HoldMenuView) -> UInt64? {
    if let current = activeOwner, current !== owner, current.window != nil {
      return nil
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

  /// Closes whichever menu is currently open or pending.
  func dismissActive() -> Bool {
    guard let owner = activeOwner else { return false }
    return owner.closeProgrammatically()
  }
}
