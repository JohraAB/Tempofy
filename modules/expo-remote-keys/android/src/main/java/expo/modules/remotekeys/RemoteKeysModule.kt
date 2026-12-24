package expo.modules.remotekeys

import android.view.KeyEvent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RemoteKeysModule : Module() {
  private val send: (String, Boolean) -> Unit = { key, down ->
    sendEvent("onKey", mapOf("key" to key, "down" to down))
  }

  override fun definition() = ModuleDefinition {
    Name("RemoteKeys")

    Events("onKey")

    OnCreate {
      RemoteKeys.onKey = send
    }

    OnDestroy {
      // After a reload the new module can be there already.
      if (RemoteKeys.onKey === send) {
        RemoteKeys.onKey = null
        RemoteKeys.keys = emptySet()
        RemoteKeys.learning = false
      }
    }

    Function("setKeys") { keys: List<String> ->
      RemoteKeys.keys = keys.toSet()
    }

    Function("setLearning") { learning: Boolean ->
      RemoteKeys.learning = learning
    }

    View(RemoteKeysView::class) {}
  }
}

/** What is taken, and where it goes. Set from JavaScript, read on the main thread. */
internal object RemoteKeys {
  @Volatile var keys: Set<String> = emptySet()

  @Volatile var learning = false

  @Volatile var onKey: ((String, Boolean) -> Unit)? = null

  /** Down keys that were taken: their up is ours too, whatever changed in between. */
  private val held = mutableSetOf<Int>()

  /** True when the key was taken. Nobody else may see it then. */
  fun handle(event: KeyEvent, names: Map<Int, String>, others: Boolean): Boolean {
    val code = event.keyCode
    val name = names[code] ?: if (others) nameOf(code) else null
    if (name == null) return false
    if (event.action == KeyEvent.ACTION_UP) {
      if (!held.remove(code)) return false
      onKey?.invoke(name, false)
      return true
    }
    if (event.action != KeyEvent.ACTION_DOWN) return false
    // The repeats of a held button. JavaScript makes its own.
    if (event.repeatCount > 0) return code in held
    val listener = onKey ?: return false
    val shortcut = event.isCtrlPressed || event.isAltPressed || event.isMetaPressed || event.isShiftPressed
    if (shortcut || !(learning || name in keys)) return false
    held.add(code)
    listener(name, true)
    return true
  }

  /** Letters, digits, and any other key by its number. Null for the keys that are never taken. */
  private fun nameOf(code: Int): String? = when (code) {
    in NEVER -> null
    in KeyEvent.KEYCODE_A..KeyEvent.KEYCODE_Z -> ('a' + (code - KeyEvent.KEYCODE_A)).toString()
    in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_9 -> ('0' + (code - KeyEvent.KEYCODE_0)).toString()
    else -> "code:$code"
  }

  val MEDIA = mapOf(
    KeyEvent.KEYCODE_MEDIA_NEXT to "next",
    KeyEvent.KEYCODE_MEDIA_PREVIOUS to "previous",
    KeyEvent.KEYCODE_MEDIA_FAST_FORWARD to "fastForward",
    KeyEvent.KEYCODE_MEDIA_REWIND to "rewind",
    KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE to "playPause",
    KeyEvent.KEYCODE_HEADSETHOOK to "playPause",
    KeyEvent.KEYCODE_MEDIA_PLAY to "play",
    KeyEvent.KEYCODE_MEDIA_PAUSE to "pause",
    KeyEvent.KEYCODE_MEDIA_STOP to "stop",
  )

  val KEYBOARD = mapOf(
    KeyEvent.KEYCODE_DPAD_UP to "up",
    KeyEvent.KEYCODE_DPAD_DOWN to "down",
    KeyEvent.KEYCODE_DPAD_LEFT to "left",
    KeyEvent.KEYCODE_DPAD_RIGHT to "right",
    KeyEvent.KEYCODE_PAGE_UP to "pageUp",
    KeyEvent.KEYCODE_PAGE_DOWN to "pageDown",
    KeyEvent.KEYCODE_SPACE to "space",
    KeyEvent.KEYCODE_ENTER to "enter",
    KeyEvent.KEYCODE_NUMPAD_ENTER to "enter",
    KeyEvent.KEYCODE_DPAD_CENTER to "enter",
    KeyEvent.KEYCODE_ESCAPE to "escape",
    KeyEvent.KEYCODE_MOVE_HOME to "home",
    KeyEvent.KEYCODE_MOVE_END to "end",
  )

  private val NEVER = MEDIA.keys + setOf(
    KeyEvent.KEYCODE_UNKNOWN,
    KeyEvent.KEYCODE_BACK,
    KeyEvent.KEYCODE_HOME,
    KeyEvent.KEYCODE_MENU,
    KeyEvent.KEYCODE_APP_SWITCH,
    KeyEvent.KEYCODE_POWER,
    KeyEvent.KEYCODE_VOLUME_UP,
    KeyEvent.KEYCODE_VOLUME_DOWN,
    KeyEvent.KEYCODE_VOLUME_MUTE,
    KeyEvent.KEYCODE_MUTE,
    KeyEvent.KEYCODE_SHIFT_LEFT,
    KeyEvent.KEYCODE_SHIFT_RIGHT,
    KeyEvent.KEYCODE_ALT_LEFT,
    KeyEvent.KEYCODE_ALT_RIGHT,
    KeyEvent.KEYCODE_CTRL_LEFT,
    KeyEvent.KEYCODE_CTRL_RIGHT,
    KeyEvent.KEYCODE_META_LEFT,
    KeyEvent.KEYCODE_META_RIGHT,
    KeyEvent.KEYCODE_CAPS_LOCK,
    KeyEvent.KEYCODE_TAB,
  )
}
