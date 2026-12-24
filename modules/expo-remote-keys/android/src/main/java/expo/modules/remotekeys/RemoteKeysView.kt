package expo.modules.remotekeys

import android.content.Context
import android.os.Build
import android.view.KeyEvent
import android.view.View
import android.view.ViewTreeObserver
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/**
 * Gets the keyboard keys by holding the focus, whenever nothing else has it.
 * Without a focused view Android would spend the first arrow after a touch on
 * giving a button the focus.
 */
class RemoteKeysView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onFocusChange = ViewTreeObserver.OnGlobalFocusChangeListener { _, focused ->
    if (focused == null) listenSoon()
  }

  private val onTouchModeChange = ViewTreeObserver.OnTouchModeChangeListener { listenSoon() }

  init {
    isFocusable = true
    isFocusableInTouchMode = true
    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) defaultFocusHighlightEnabled = false
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnGlobalFocusChangeListener(onFocusChange)
    viewTreeObserver.addOnTouchModeChangeListener(onTouchModeChange)
    listenSoon()
  }

  override fun onDetachedFromWindow() {
    viewTreeObserver.removeOnGlobalFocusChangeListener(onFocusChange)
    viewTreeObserver.removeOnTouchModeChangeListener(onTouchModeChange)
    super.onDetachedFromWindow()
  }

  private fun listenSoon() {
    post {
      if (isAttachedToWindow && rootView.findFocus() == null) requestFocus()
    }
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean =
    (isFocused && RemoteKeys.handle(event, RemoteKeys.KEYBOARD, others = true)) || super.dispatchKeyEvent(event)
}
