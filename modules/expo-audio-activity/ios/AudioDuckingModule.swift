import AVFoundation
import ExpoModulesCore

public class AudioDuckingModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AudioDucking")

    Function("isSupported") { () -> Bool in true }

    Function("duck") { (maxMs: Double) in
      DuckingSession.shared.duck(maxMs: maxMs)
    }

    Function("restore") {
      DuckingSession.shared.restore()
    }

    Function("playSound") { (url: URL) in
      DuckingSession.shared.play(url)
    }

    // A suspended app cannot give the sound back, so it is done on the way out.
    OnAppEntersBackground {
      DuckingSession.shared.releaseAll()
    }

    OnDestroy {
      DuckingSession.shared.releaseAll()
    }
  }
}

/// The app's one user of `AVAudioSession`.
///
/// While the session is active with `.duckOthers`, iOS plays every other app
/// more quietly; when it is deactivated iOS turns them up again. Both are
/// ramps made by the system, and nothing about the phone's volume is changed,
/// so if the app is killed the system ends the session and the sound is back.
///
/// Two things can need the session: a fade (`duck`) and a sound of our own
/// (`play`). It is given back when neither does. Everything runs on one queue:
/// `setActive` can block for a good while, which must not happen on the main
/// thread.
final class DuckingSession: NSObject, AVAudioPlayerDelegate {
  static let shared = DuckingSession()

  private static let retryDelay = 0.2
  private static let maxRetries = 25

  private let queue = DispatchQueue(label: "expo.modules.audioactivity.ducking", qos: .userInitiated)
  private var isActive = false
  private var isDucking = false
  private var player: AVAudioPlayer?
  private var duckLimit: DispatchWorkItem?
  private var soundLimit: DispatchWorkItem?
  private var retry: DispatchWorkItem?

  override private init() {
    super.init()
    let center = NotificationCenter.default
    center.addObserver(
      self, selector: #selector(interrupted), name: AVAudioSession.interruptionNotification, object: nil)
    center.addObserver(
      self, selector: #selector(servicesReset), name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
  }

  /// Turns other apps down until `restore()`, or for `maxMs` if that never comes.
  func duck(maxMs: Double) {
    queue.async {
      self.duckLimit?.cancel()
      self.isDucking = true
      self.activate()
      let limit = DispatchWorkItem { self.endDuck() }
      self.duckLimit = limit
      self.queue.asyncAfter(deadline: .now() + max(0, maxMs) / 1000, execute: limit)
    }
  }

  func restore() {
    queue.async { self.endDuck() }
  }

  /// Plays a short local sound file over the music.
  func play(_ url: URL) {
    queue.async {
      guard url.isFileURL, let player = try? AVAudioPlayer(contentsOf: url) else {
        return
      }
      self.endSound()
      self.player = player
      player.delegate = self
      self.activate()
      guard self.isActive, player.play() else {
        self.endSound()
        self.releaseIfUnused()
        return
      }
      // In case the end of the sound is never reported.
      let limit = DispatchWorkItem {
        self.endSound()
        self.releaseIfUnused()
      }
      self.soundLimit = limit
      self.queue.asyncAfter(deadline: .now() + player.duration + 1, execute: limit)
    }
  }

  func releaseAll() {
    queue.async {
      self.endSound()
      self.endDuck()
    }
  }

  func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
    queue.async {
      guard self.player === player else {
        return
      }
      self.endSound()
      self.releaseIfUnused()
    }
  }

  // MARK: - On the queue

  private func endDuck() {
    duckLimit?.cancel()
    duckLimit = nil
    isDucking = false
    releaseIfUnused()
  }

  private func endSound() {
    soundLimit?.cancel()
    soundLimit = nil
    player?.stop()
    player = nil
  }

  private func activate() {
    let wasReleasing = retry != nil
    retry?.cancel()
    retry = nil
    guard !isActive else {
      return
    }
    let session = AVAudioSession.sharedInstance()
    do {
      // Never without duckOthers, which includes mixWithOthers: a session that
      // does not mix would stop the music instead of lowering it.
      try session.setCategory(.playback, mode: .default, options: [.duckOthers])
      try session.setActive(true)
      isActive = true
    } catch {
      // For example during a phone call. The change is then heard as it was
      // before there were fades.
      NSLog("[AudioDucking] could not activate: %@", error.localizedDescription)
      if wasReleasing {
        deactivate(retriesLeft: Self.maxRetries)
      }
    }
  }

  private func releaseIfUnused() {
    guard isActive, !isDucking, player == nil else {
      return
    }
    deactivate(retriesLeft: Self.maxRetries)
  }

  /// When this fails the music could stay low, so it is tried until it works.
  /// While a sound of ours is winding down, iOS before 26 reports a failure
  /// (`isBusy`) although it did deactivate the session; trying again is harmless.
  private func deactivate(retriesLeft: Int) {
    retry = nil
    // Also when it fails: a fade that comes now has to activate it again.
    isActive = false
    do {
      // Without notifyOthersOnDeactivation: that tells interrupted apps to go
      // on playing. Nothing was interrupted, and Spotify may be paused for a rest.
      try AVAudioSession.sharedInstance().setActive(false)
    } catch {
      NSLog("[AudioDucking] could not deactivate: %@", error.localizedDescription)
      guard retriesLeft > 0 else {
        // The next `restore` tries again.
        isActive = true
        return
      }
      let next = DispatchWorkItem { self.deactivate(retriesLeft: retriesLeft - 1) }
      retry = next
      queue.asyncAfter(deadline: .now() + Self.retryDelay, execute: next)
    }
  }

  // MARK: - The system took the session

  @objc private func interrupted(_ notification: Notification) {
    guard
      let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
      AVAudioSession.InterruptionType(rawValue: raw) == .began
    else {
      return
    }
    sessionLost()
  }

  @objc private func servicesReset(_ notification: Notification) {
    sessionLost()
  }

  private func sessionLost() {
    queue.async {
      self.retry?.cancel()
      self.retry = nil
      self.endSound()
      // The system has ended the session. In case one was started since, that
      // one goes too.
      self.isActive = true
      self.endDuck()
    }
  }
}
