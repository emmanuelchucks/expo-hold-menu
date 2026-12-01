package expo.modules.holdmenu

import android.content.Context
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/**
 * M0 native view skeleton for expo-hold-menu on Android.
 * M3 fills in gesture ownership, coordinator locking, bounded snapshots, and Compose overlay.
 */
class HoldMenuView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var itemKey: String = ""
  var alignRight: Boolean = false
  var rtl: Boolean = false
  var disabled: Boolean = false
  var headless: Boolean = false
  var hideSourceWhileHeld: Boolean = false
  var trackFinger: Boolean = false

  private val onHoldStart by EventDispatcher()
  private val onOpen by EventDispatcher()
  private val onPick by EventDispatcher()
  private val onClose by EventDispatcher()
  private val onFingerMove by EventDispatcher()
  private val onFingerRelease by EventDispatcher()

  init {
    clipChildren = false
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

  fun setAtRest(atRest: Boolean) {
    if (atRest) Unit
  }

  fun openProgrammatically(): Boolean {
    if (disabled || !isAttachedToWindow) return false
    return false
  }

  fun closeProgrammatically(): Boolean = false

  fun cancelHold() = Unit
}
