import Foundation
import WatchConnectivity
import WatchKit

/// The watch's end of the link to the phone. It shows what the phone last said
/// and sends what is pressed. It never works out by itself what a press does.
@MainActor
final class PhoneLink: NSObject, ObservableObject {
  @Published private(set) var contact = Contact()
  /// A command is on its way, and what it does has not come back yet.
  @Published private(set) var busy = false

  /// Told of every new state, also while the wrist is down.
  var onState: (PlayerState) -> Void = { _ in }

  /// A press that has no visible effect frees the buttons again after this.
  private static let freeAfter: TimeInterval = 1.5
  /// Waking Spotify takes a few seconds, and a second press would start it over.
  private static let freeAfterRetry: TimeInterval = 15
  private var busyId = 0

  func start() {
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  func send(_ name: CommandName, bpm: Int? = nil) {
    guard let state = contact.state else { return }
    // "Use 128" means the same whatever has changed meanwhile.
    guard name == .tempo || (!busy && contact.takesPresses(at: Date())) else { return }
    WKInterfaceDevice.current().play(.click)
    guard WCSession.default.isReachable else {
      failed()
      return
    }
    busy = true
    busyId += 1
    let id = busyId
    WCSession.default.sendMessage(
      ["command": Command(name, on: state, bpm: bpm).json],
      replyHandler: { [weak self] reply in
        let result = reply["result"] as? String
        Task { @MainActor in self?.answered(result, id) }
      },
      errorHandler: { [weak self] _ in
        Task { @MainActor in
          self?.free(id)
          self?.failed()
        }
      }
    )
    Task {
      try? await Task.sleep(for: .seconds(name == .retry ? Self.freeAfterRetry : Self.freeAfter))
      free(id)
    }
  }

  func lookedAt() {
    contact.lookedAtSince = Date()
  }

  private func answered(_ result: String?, _ id: Int) {
    switch result {
    case "done":
      return
    case "away":
      contact.answeredAway = true
      failed()
    default:
      failed()
    }
    free(id)
  }

  private func free(_ id: Int) {
    if id == busyId { busy = false }
  }

  private func failed() {
    WKInterfaceDevice.current().play(.failure)
  }

  private func take(_ message: [String: Any]) {
    guard let json = message["state"] as? String, let state = PlayerState.read(json) else { return }
    let before = contact.state
    contact.take(state, now: Date())
    guard contact.state == state else { return }
    if before?.at != state.at { busy = false }
    onState(state)
  }

  private func reach(_ isReachable: Bool) {
    if isReachable {
      contact.outOfReachSince = nil
    } else if contact.outOfReachSince == nil {
      contact.outOfReachSince = Date()
    }
  }
}

extension PhoneLink: WCSessionDelegate {
  nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
    let last = session.receivedApplicationContext
    let isReachable = session.isReachable
    Task { @MainActor in
      take(last)
      reach(isReachable)
    }
  }

  nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
    let isReachable = session.isReachable
    Task { @MainActor in reach(isReachable) }
  }

  nonisolated func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) {
    Task { @MainActor in take(context) }
  }

  nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    Task { @MainActor in take(message) }
  }
}
