package expo.modules.holdmenu

import java.lang.ref.WeakReference

/**
 * Keeps one menu pressing, waiting or open at a time, across all windows, as Web does. A new open
 * ends the one before it at once, so a menu the user can no longer see (in a hidden window) never
 * blocks the next, and the old menu's pick and close are reported before the new one starts.
 */
object HoldMenuCoordinator {
  private var activeOwner: WeakReference<HoldMenuView>? = null
  private var activeToken: Long = 0L
  private var unsettled: (() -> Unit)? = null
  private var nextToken: Long = 1L

  fun acquire(owner: HoldMenuView): Long {
    settleAny()
    val current = activeOwner?.get()
    if (current != null && current !== owner) current.closeProgrammatically(animated = false)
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

  /**
   * Keeps a closed menu's last steps (focus back, its pick, its close) until its trigger [settle]s them, so they're
   * still reported before a newer menu starts, which settles them first.
   */
  fun settleLater(steps: () -> Unit) {
    settleAny()
    unsettled = steps
  }

  fun settle(steps: () -> Unit) {
    if (unsettled === steps) settleAny()
  }

  private fun settleAny() {
    val steps = unsettled ?: return
    unsettled = null
    steps()
  }

  fun dismissActive(): Boolean {
    val owner = activeOwner?.get() ?: return false
    return owner.closeProgrammatically()
  }
}
