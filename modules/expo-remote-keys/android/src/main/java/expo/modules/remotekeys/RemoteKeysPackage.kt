package expo.modules.remotekeys

import android.content.Context
import android.view.KeyEvent
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityHandler

/**
 * The media buttons. The app in front gets them before the app that plays, and
 * what it takes does not go on to that app. No text field uses them, so where
 * the focus is does not matter.
 */
class RemoteKeysPackage : Package {
  override fun createReactActivityHandlers(activityContext: Context): List<ReactActivityHandler> = listOf(
    object : ReactActivityHandler {
      override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean = take(event)

      override fun onKeyUp(keyCode: Int, event: KeyEvent?): Boolean = take(event)

      private fun take(event: KeyEvent?): Boolean =
        event != null && RemoteKeys.handle(event, RemoteKeys.MEDIA, others = false)
    },
  )
}
