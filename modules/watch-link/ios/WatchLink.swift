import UIKit
import WatchConnectivity

/// The phone's end of the link to the watch. It does not know what the state or
/// a command means: both are JSON text that TypeScript and the watch app agree on
/// (src/watch/protocol.ts and targets/watch/Protocol.swift).
///
/// It belongs to the app and not to the JavaScript, because the watch can wake the
/// app in the background before, or without, any JavaScript running.
final class WatchLink: NSObject, WCSessionDelegate {
  static let shared = WatchLink()

  /// A command that JavaScript has not answered by then gets an answer from here.
  private static let answerWithin: TimeInterval = 4

  /// Hands a command to JavaScript. Nil while no JavaScript listens.
  var onCommand: ((_ id: String, _ command: String) -> Void)?

  // Everything below is only touched on the main thread.
  private var latest: String?
  private var answers: [String: ([String: Any]) -> Void] = [:]

  /// Called at launch. Does nothing on a device without WatchConnectivity (an iPad).
  func activate() {
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  func publish(_ state: String) {
    latest = state
    send()
  }

  func answer(_ id: String, _ result: String) {
    answers.removeValue(forKey: id)?(["result": result])
  }

  private func send() {
    guard let latest, WCSession.isSupported() else { return }
    let session = WCSession.default
    guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return }
    // The context is kept for when the watch app opens. The message is for
    // the watch app that is on screen now: it is not held back.
    try? session.updateApplicationContext(["state": latest])
    if session.isReachable {
      session.sendMessage(["state": latest], replyHandler: nil, errorHandler: nil)
    }
  }

  private func take(_ message: [String: Any], _ reply: @escaping ([String: Any]) -> Void) {
    guard let command = message["command"] as? String else {
      reply(["result": "unknown"])
      return
    }
    // Woken in the background by this very command. The timer does not run
    // there and Spotify cannot be reached for sure, so nothing is promised.
    guard UIApplication.shared.applicationState != .background else {
      reply(["result": "away"])
      return
    }
    guard let onCommand else {
      reply(["result": "notReady"])
      return
    }
    let id = UUID().uuidString
    answers[id] = reply
    onCommand(id, command)
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.answerWithin) { [weak self] in
      self?.answer(id, "notReady")
    }
  }

  // MARK: - WCSessionDelegate. Called on a thread of the system's.

  func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
    DispatchQueue.main.async { self.send() }
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  /// Another watch took over.
  func sessionDidDeactivate(_ session: WCSession) {
    session.activate()
  }

  func sessionWatchStateDidChange(_ session: WCSession) {
    DispatchQueue.main.async { self.send() }
  }

  func sessionReachabilityDidChange(_ session: WCSession) {
    DispatchQueue.main.async { self.send() }
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    DispatchQueue.main.async { self.take(message) { _ in } }
  }

  func session(
    _ session: WCSession,
    didReceiveMessage message: [String: Any],
    replyHandler: @escaping ([String: Any]) -> Void
  ) {
    DispatchQueue.main.async { self.take(message, replyHandler) }
  }
}
