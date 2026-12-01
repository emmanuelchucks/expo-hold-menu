package expo.modules.holdmenu

import java.lang.ref.WeakReference

/**
 * Process-wide single-active-menu coordinator for Android.
 * Guarantees at most one HoldMenuView is pressing, waiting, or open across all windows.
 */
object HoldMenuCoordinator {
  private var activeOwner: WeakReference<HoldMenuView>? = null
  private var activeToken: Long = 0L
  private var nextToken: Long = 1L

  fun tryAcquire(owner: HoldMenuView): Long? {
    val current = activeOwner?.get()
    if (current != null && current !== owner && current.isAttachedToWindow) {
      return null
    }
    val token = nextToken
    nextToken += 1L
    if (nextToken <= 0L) nextToken = 1L
    activeOwner = WeakReference(owner)
    activeToken = token
    return token
  }

  fun release(token: Long) {
    if (activeToken != token) return
    activeOwner = null
    activeToken = 0L
  }

  fun dismissActive(): Boolean {
    val owner = activeOwner?.get() ?: return false
    return owner.closeProgrammatically()
  }
}
