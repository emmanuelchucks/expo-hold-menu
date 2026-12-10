package expo.modules.holdmenu

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.LruCache
import android.view.View
import android.view.ViewGroup
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.lang.ref.WeakReference

/**
 * Base for the menu's part views (`<HoldMenu.Content>`, `<HoldMenu.Item>`, …).
 * They carry props and events only: never drawn or focusable, and read by the trigger when it presents.
 */
open class HoldMenuPartView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  init {
    visibility = View.GONE
    setWillNotDraw(true)
    isFocusable = false
    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
  }

  /** Direct children in order, looking through any plain views an app wraps them in. */
  val childParts: List<HoldMenuPartView>
    get() = collectParts(this)

  /** The nearest parts of a type below this one, not looking into other parts. */
  inline fun <reified T : HoldMenuPartView> parts(): List<T> = childParts.filterIsInstance<T>()

  private fun collectParts(group: ViewGroup): List<HoldMenuPartView> =
    (0 until group.childCount).flatMap { i ->
      when (val child = group.getChildAt(i)) {
        is HoldMenuPartView -> listOf(child)
        is ViewGroup -> collectParts(child)
        else -> emptyList()
      }
    }
}

class HoldMenuContentView(context: Context, appContext: AppContext) : HoldMenuPartView(context, appContext) {
  var menuId = ""
  var token = 0.0
  var align = "start"
  var rowTestID: String? = null

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    // Fabric mounts a new subtree bottom-up, so every part is already inside this view.
    // Posting lets the rest of the mount transaction finish before the trigger reads it.
    post {
      if (isAttachedToWindow) HoldMenuRegistry.trigger(menuId)?.contentArrived(this)
    }
  }

  /** Any `md` icon below still being drawn. */
  val drawingIcons: Boolean get() = hasPendingIcon(this)

  fun iconDrawn() {
    if (isAttachedToWindow && !drawingIcons) HoldMenuRegistry.trigger(menuId)?.contentArrived(this)
  }

  private fun hasPendingIcon(group: ViewGroup): Boolean {
    for (i in 0 until group.childCount) {
      val child = group.getChildAt(i)
      if (child is HoldMenuItemIconView && child.mdPending) return true
      if (child is ViewGroup && hasPendingIcon(child)) return true
    }
    return false
  }
}

class HoldMenuReactionsView(context: Context, appContext: AppContext) : HoldMenuPartView(context, appContext) {
  var label: String? = null
}

class HoldMenuReactionView(context: Context, appContext: AppContext) : HoldMenuPartView(context, appContext) {
  val onSelect by EventDispatcher()
  var emoji = ""
  // Not `selected`: that would override android.view.View.setSelected.
  var isPicked = false
  var label: String? = null
  var rowTestID: String? = null
}

class HoldMenuEmojiPickerView(context: Context, appContext: AppContext) : HoldMenuPartView(context, appContext) {
  val onSelect by EventDispatcher()
  var label = ""
  var rowTestID: String? = null
}

class HoldMenuMoreReactionsView(context: Context, appContext: AppContext) : HoldMenuPartView(context, appContext) {
  val onSelect by EventDispatcher()
  var label = ""
  var rowTestID: String? = null
}

class HoldMenuActionsView(context: Context, appContext: AppContext) : HoldMenuPartView(context, appContext) {
  var label: String? = null
}

class HoldMenuGroupView(context: Context, appContext: AppContext) : HoldMenuPartView(context, appContext)

class HoldMenuItemView(context: Context, appContext: AppContext) : HoldMenuPartView(context, appContext) {
  val onSelect by EventDispatcher()
  var destructive = false
  var itemDisabled = false
  var rowTestID: String? = null
}

class HoldMenuItemTitleView(context: Context, appContext: AppContext) : HoldMenuPartView(context, appContext) {
  var text = ""
}

class HoldMenuItemIconView(context: Context, appContext: AppContext) : HoldMenuPartView(context, appContext) {
  var md: String? = null

  /** The symbol is still being drawn: the trigger waits for it before presenting. */
  var mdPending = false
    private set

  fun setPending(pending: Boolean) {
    val wasPending = mdPending
    mdPending = pending
    if (wasPending && !pending) post { content()?.iconDrawn() }
  }

  private fun content(): HoldMenuContentView? {
    var view = parent
    while (view != null && view !is HoldMenuContentView) view = view.parent
    return view as? HoldMenuContentView
  }

  /** The symbol drawn white by expo-symbols, tinted when the menu draws it. */
  var mdImage: Bitmap? = null
    private set

  fun setMdSource(uri: String?) {
    mdImage = uri?.let { Uri.parse(it).path }?.let(::decoded)
  }

  private companion object {
    /** Each symbol is decoded once per process, not on every menu (24 dp PNGs, a few KB each). */
    val images = LruCache<String, Bitmap>(64)

    fun decoded(path: String): Bitmap? =
      images.get(path) ?: BitmapFactory.decodeFile(path)?.also { images.put(path, it) }
  }
}

/**
 * Links each `<HoldMenu.Content>` to its `<HoldMenu.Trigger>` by the id `<HoldMenu.Root>` gives both,
 * since the two are siblings in the React tree rather than parent and child. Main thread only.
 */
object HoldMenuRegistry {
  private val triggers = HashMap<String, WeakReference<HoldMenuView>>()

  fun register(trigger: HoldMenuView, id: String) {
    if (id.isEmpty()) return
    triggers.entries.removeAll { it.value.get() == null }
    triggers[id] = WeakReference(trigger)
  }

  fun unregister(trigger: HoldMenuView, id: String) {
    if (triggers[id]?.get() === trigger) triggers.remove(id)
  }

  fun trigger(id: String): HoldMenuView? = if (id.isEmpty()) null else triggers[id]?.get()
}

/** The part views behind a presented offer, so a pick reaches the part that was chosen. */
class HoldMenuSources(
  val actions: List<HoldMenuItemView>,
  val reactions: List<HoldMenuReactionView>,
  val emojiPicker: HoldMenuEmojiPickerView?,
  val moreReactions: HoldMenuMoreReactionsView?,
) {
  fun deliver(pick: HoldMenuPick) {
    when (pick) {
      is HoldMenuPick.Action -> actions.getOrNull(pick.index)?.onSelect?.invoke(emptyMap<String, Any>())
      is HoldMenuPick.Reaction -> reactions.getOrNull(pick.index)?.onSelect?.invoke(emptyMap<String, Any>())
      is HoldMenuPick.Emoji -> emojiPicker?.onSelect?.invoke(mapOf("emoji" to pick.emoji))
      HoldMenuPick.More -> moreReactions?.onSelect?.invoke(emptyMap<String, Any>())
    }
  }

  companion object {
    fun read(content: HoldMenuContentView, rtl: Boolean): Pair<HoldMenuOffer, HoldMenuSources> {
      val actionViews = ArrayList<HoldMenuItemView>()
      fun action(item: HoldMenuItemView): HoldMenuOffer.Action {
        val icon = item.parts<HoldMenuItemIconView>().firstOrNull()
        return HoldMenuOffer.Action(
          index = actionViews.size.also { actionViews.add(item) },
          title = item.parts<HoldMenuItemTitleView>().firstOrNull()?.text ?: "",
          icon = icon?.mdImage,
          mirrorIconInRtl = icon?.md in mirroredMaterialSymbols,
          destructive = item.destructive,
          disabled = item.itemDisabled,
          testID = item.rowTestID,
        )
      }

      val actionsView = content.parts<HoldMenuActionsView>().firstOrNull()
      val groups = ArrayList<HoldMenuOffer.Group>()
      var loose = ArrayList<HoldMenuOffer.Action>()
      actionsView?.let { list ->
        for (child in list.childParts) {
          when (child) {
            is HoldMenuItemView -> loose.add(action(child))
            is HoldMenuGroupView -> {
              if (loose.isNotEmpty()) {
                groups.add(HoldMenuOffer.Group(loose))
                loose = ArrayList()
              }
              val items = child.parts<HoldMenuItemView>().map(::action)
              if (items.isNotEmpty()) groups.add(HoldMenuOffer.Group(items))
            }
          }
        }
      }
      if (loose.isNotEmpty()) groups.add(HoldMenuOffer.Group(loose))

      val bar = content.parts<HoldMenuReactionsView>().firstOrNull()
      val reactionViews = bar?.parts<HoldMenuReactionView>() ?: emptyList()
      val emojiPicker = bar?.parts<HoldMenuEmojiPickerView>()?.firstOrNull()
      val moreReactions = bar?.parts<HoldMenuMoreReactionsView>()?.firstOrNull()
      val reactions = bar?.let {
        val items = reactionViews.mapIndexed { index, view ->
          HoldMenuOffer.Reaction(
            index = index,
            emoji = view.emoji,
            selected = view.isPicked,
            accessibilityLabel = view.label?.takeIf { label -> label.isNotEmpty() } ?: view.emoji,
            testID = view.rowTestID,
          )
        }
        if (items.isEmpty() && emojiPicker == null && moreReactions == null) {
          null
        } else {
          HoldMenuOffer.Reactions(
            items = items,
            accessibilityLabel = it.label,
            emojiPicker = emojiPicker?.let { view -> HoldMenuOffer.PlusButton(view.label, view.rowTestID) },
            moreReactions = moreReactions?.let { view -> HoldMenuOffer.PlusButton(view.label, view.rowTestID) },
          )
        }
      }

      val offer = HoldMenuOffer(
        alignRight = (content.align == "end") != rtl,
        rtl = rtl,
        testID = content.rowTestID,
        actionsAccessibilityLabel = actionsView?.label,
        groups = groups,
        reactions = reactions,
      )
      return offer to HoldMenuSources(actionViews, reactionViews, emojiPicker, moreReactions)
    }
  }
}

