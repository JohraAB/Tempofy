package expo.modules.audioactivity

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.annotation.RequiresApi
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class AudioDuckingModule : Module() {
  private var ducker: AudioDucker? = null

  override fun definition() = ModuleDefinition {
    Name("AudioDucking")

    OnCreate {
      // The system turns other apps down by itself from Android 8. Before that
      // it was left to each app, so nothing is done there.
      val context = appContext.reactContext?.applicationContext
      if (context != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        ducker = AudioDucker(context)
      }
    }

    Function("isSupported") { ducker != null }

    Function("duck") { maxMs: Double -> ducker?.duck(maxMs.toLong()) }

    Function("restore") { ducker?.restore() }

    Function("playSound") { uri: String -> ducker?.play(Uri.parse(uri)) }

    OnActivityEntersBackground { ducker?.releaseAll() }

    OnDestroy { ducker?.releaseAll() }
  }
}

/**
 * The app's one user of audio focus.
 *
 * While the app holds focus of the kind "may duck", Android plays the app that
 * had it before more quietly, and turns it up again when focus is given back.
 * Both are ramps of half a second made by the system on that app's own player.
 * The phone's volume is never touched, and if this app dies the system gives
 * the focus back, so the sound is always restored.
 *
 * Two things can need the focus: a fade ([duck]) and a sound of our own
 * ([play]). It is given back when neither does. Everything runs on the main
 * thread.
 */
@RequiresApi(Build.VERSION_CODES.O)
private class AudioDucker(private val context: Context) {
  private val handler = Handler(Looper.getMainLooper())
  private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  private var isDucking = false
  private var player: MediaPlayer? = null

  private val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
    .setAudioAttributes(
      AudioAttributes.Builder()
        // "Audio instructions". From Android 14 the music goes down by 35 dB
        // for this usage, close to silence, and by 14 dB for all others.
        .setUsage(AudioAttributes.USAGE_ASSISTANT)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()
    )
    // An app that asks for the focus when it starts to play is turned up by the
    // system right then. Whether Spotify asks each time is not known. Any loss
    // ends the fade, so that a focus lost for a while does not come back later
    // and turn the music down again. A sound of ours is short and plays on,
    // except over a phone call or the like, which takes the focus for a while.
    .setOnAudioFocusChangeListener({ change ->
      if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
        endSound()
      }
      if (change < 0) {
        endDuck()
      }
    }, handler)
    .build()

  private val duckLimit = Runnable { endDuck() }

  /** Turns other apps down until [restore], or for [maxMs] if that never comes. */
  fun duck(maxMs: Long) = onMain {
    handler.removeCallbacks(duckLimit)
    isDucking = true
    requestFocus()
    handler.postDelayed(duckLimit, maxMs.coerceAtLeast(0))
  }

  fun restore() = onMain { endDuck() }

  /** Plays a short local sound over the music, at the music's volume setting. */
  fun play(uri: Uri) = onMain {
    endSound()
    val sound = MediaPlayer()
    player = sound
    try {
      sound.setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
      )
      sound.setOnCompletionListener { finished(sound) }
      sound.setOnErrorListener { _, _, _ ->
        finished(sound)
        true
      }
      sound.setOnPreparedListener {
        if (player === sound) {
          requestFocus()
          sound.start()
        }
      }
      sound.setDataSource(context, uri)
      sound.prepareAsync()
    } catch (e: Exception) {
      Log.w(TAG, "could not play a sound", e)
      finished(sound)
    }
  }

  fun releaseAll() = onMain {
    endSound()
    endDuck()
  }

  private fun onMain(action: () -> Unit) {
    handler.post(action)
  }

  private fun finished(sound: MediaPlayer) {
    if (player === sound) {
      endSound()
      releaseIfUnused()
    }
  }

  private fun endDuck() {
    handler.removeCallbacks(duckLimit)
    isDucking = false
    releaseIfUnused()
  }

  private fun endSound() {
    player?.release()
    player = null
  }

  private fun requestFocus() {
    // Refused during a phone call, for example. The change is then heard as it
    // was before there were fades.
    audioManager.requestAudioFocus(request)
  }

  private fun releaseIfUnused() {
    if (!isDucking && player == null) {
      // Does nothing when the focus is not held.
      audioManager.abandonAudioFocusRequest(request)
    }
  }

  private companion object {
    const val TAG = "AudioDucking"
  }
}
