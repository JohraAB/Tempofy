import Foundation
import UserNotifications
import WatchKit

/// Taps the wrist 5 s before a rest is over.
///
/// An app can only tap while its screen is on. With the wrist down only a
/// notification can, so that is what this is where the user allows it: one
/// at a time, for the rest that is going on, and taken back when that rest is.
@MainActor
final class WristTap: NSObject, ObservableObject {
  /// Nil until the user has been asked.
  @Published private(set) var isOn = UserDefaults.standard.object(forKey: key) as? Bool
  @Published private(set) var isDenied = false

  private static let key = "tapBeforeRestEnds"
  private static let id = "restEnds"

  private var state: PlayerState?
  /// When the tap that is waiting comes.
  private var planned: Date?
  private var wait: Task<Void, Never>?

  func start() {
    UNUserNotificationCenter.current().delegate = self
    // Of a rest from before the app was closed.
    drop()
    Task { await readPermission() }
  }

  func set(_ on: Bool) {
    isOn = on
    UserDefaults.standard.set(on, forKey: Self.key)
    drop()
    Task {
      if on {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
      }
      await readPermission()
      plan()
    }
  }

  func update(_ state: PlayerState) {
    self.state = state
    plan()
  }

  func readPermission() async {
    let status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
    isDenied = status == .denied
    let could = canNotify
    canNotify = status == .authorized || status == .provisional
    if canNotify != could {
      // What is waiting was planned the other way.
      drop()
      plan()
    }
  }

  private var canNotify = false

  private func plan() {
    let now = Date()
    if let planned, isStillRight(planned, for: state) { return }
    drop()
    guard isOn == true, let date = tapDate(for: state, now: now) else { return }
    planned = date
    let tempo = state?.bpm.map { "\(Int($0.rounded())) BPM" } ?? ""
    if canNotify {
      let content = UNMutableNotificationContent()
      content.title = "Music in 5 s"
      content.body = tempo
      content.sound = .default
      let trigger = UNTimeIntervalNotificationTrigger(timeInterval: date.timeIntervalSince(now), repeats: false)
      UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: Self.id, content: content, trigger: trigger))
    } else {
      wait = Task {
        try? await Task.sleep(for: .seconds(date.timeIntervalSinceNow))
        // The app can have been asleep until after the rest.
        guard !Task.isCancelled, date.timeIntervalSinceNow > -1 else { return }
        WKInterfaceDevice.current().play(.notification)
      }
    }
  }

  private func drop() {
    planned = nil
    wait?.cancel()
    wait = nil
    let center = UNUserNotificationCenter.current()
    center.removePendingNotificationRequests(withIdentifiers: [Self.id])
    center.removeDeliveredNotifications(withIdentifiers: [Self.id])
  }
}

extension WristTap: UNUserNotificationCenterDelegate {
  /// The app is on screen: only the tap, nothing over the buttons.
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    willPresent notification: UNNotification
  ) async -> UNNotificationPresentationOptions {
    [.sound]
  }
}
