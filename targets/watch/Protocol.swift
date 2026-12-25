import Foundation

// What the phone and the watch say to each other, as JSON text. The phone's
// side, with what each field means, is src/watch/protocol.ts: change both
// together. A field that only one of the two knows must not break the other.

enum PlayerStatus: String, Codable {
  case none, starting, playing, paused, resting, failed, disconnected
}

struct TempoChoice: Codable, Equatable {
  var bpm: Int
  var tracks: Int
}

struct TempoState: Codable, Equatable {
  var chosen: Int?
  var range: Int
  var choices: [TempoChoice]
}

struct PlayerState: Codable, Equatable {
  /// When the phone sent it, in ms since 1970, like every time here.
  var at: Double
  var inFront: Bool
  var status: PlayerStatus
  var title: String
  var track: String
  var bpm: Double?
  var label: String
  var endsAt: Double?
  var left: Double?
  var total: Double?
  var canNext: Bool
  var canExtend: Bool
  var tempo: TempoState?
  /// "Step 1 of 3 · Easy", and "2 of 2" of its tracks. An older phone app sends neither.
  var step: String?
  var turn: String?

  static func read(_ json: String) -> PlayerState? {
    try? JSONDecoder().decode(PlayerState.self, from: Data(json.utf8))
  }

  var endDate: Date? { endsAt.map { Date(timeIntervalSince1970: $0 / 1000) } }

  /// What is left at a moment, in seconds; nil when there is no time to show.
  func secondsLeft(at now: Date) -> Double? {
    if let endDate { return max(0, endDate.timeIntervalSince(now)) }
    return left.map { $0 / 1000 }
  }
}

enum CommandName: String, Codable {
  case pause, play, next, startNow, moreRest, retry, tempo
}

struct Command: Codable {
  var name: CommandName
  var at: Double
  var status: PlayerStatus
  var track: String
  var bpm: Int?

  init(_ name: CommandName, on state: PlayerState, bpm: Int? = nil, now: Date = Date()) {
    self.name = name
    self.at = (now.timeIntervalSince1970 * 1000).rounded()
    self.status = state.status
    self.track = state.track
    self.bpm = bpm
  }

  var json: String {
    (try? JSONEncoder().encode(self)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
  }
}

/// What the watch knows about the phone.
struct Contact: Equatable {
  var state: PlayerState?
  /// Since when the phone is out of reach; nil while it is there.
  var outOfReachSince: Date?
  /// When `state` came with `inFront` false.
  var awaySince: Date?
  /// The phone answered a command with "Tempofy is not on my screen".
  var answeredAway = false
  /// When the watch was last looked at: the app may have been asleep before.
  var lookedAtSince: Date?
  /// When the buttons last got another meaning.
  private(set) var changedAt: Date?

  /// Reconnecting to Spotify takes Tempofy off the screen for a moment, and the
  /// link drops for a moment now and then. Neither is worth a warning.
  static let grace: TimeInterval = 3
  /// The phone sends what follows the moment a part or a rest is over. Without
  /// any word for this long after it, the timer no longer runs. Spotify can take
  /// a few seconds to start.
  static let overdue: TimeInterval = 15
  /// Where "Start now" was, "Next" is as soon as the music plays. A press that
  /// was meant for the button before is not taken for this long.
  static let settles: TimeInterval = 0.7

  mutating func take(_ new: PlayerState, now: Date) {
    // The same state comes in two ways, and an old one can come last.
    if let state, new.at < state.at { return }
    if new.inFront {
      awaySince = nil
    } else if awaySince == nil {
      awaySince = now
    }
    answeredAway = false
    if let state, state.status != new.status || state.track != new.track { changedAt = now }
    state = new
  }

  /// Whether a press can be meant for the buttons that are on the screen.
  func takesPresses(at now: Date) -> Bool {
    guard let changedAt else { return true }
    return now.timeIntervalSince(changedAt) >= Self.settles
  }

  /// How long something has been so, as far as this app could notice.
  private func noticed(since start: Date, at now: Date) -> TimeInterval {
    now.timeIntervalSince(max(start, lookedAtSince ?? start))
  }

  func screen(at now: Date) -> Screen {
    if let outOfReachSince, noticed(since: outOfReachSince, at: now) >= Self.grace { return .noPhone }
    guard let state, !answeredAway else { return .openPhone }
    // Without a clock running there is nothing to be patient for.
    if let awaySince, now.timeIntervalSince(awaySince) >= Self.grace { return .openPhone }
    if let end = state.endDate, now.timeIntervalSince(end) >= Self.overdue,
       noticed(since: end, at: now) >= Self.grace { return .openPhone }
    switch state.status {
    case .none: return .nothing
    case .disconnected: return .lostSpotify
    default: return .player(state)
    }
  }
}

enum Screen: Equatable {
  case player(PlayerState)
  case nothing
  case lostSpotify
  /// Tempofy is not on the phone's screen, so its timer does not run.
  case openPhone
  case noPhone
}

/// "0:42", rounded up like on the phone: 1 shows until the very end.
func clockText(_ seconds: Double) -> String {
  // The hair's breadth is for a tick that comes just before its second.
  let whole = max(0, Int((seconds - 0.05).rounded(.up)))
  return "\(whole / 60):" + String(format: "%02d", whole % 60)
}

/// When to tap the wrist for a state, or nil: 5 s before the rest is over.
func tapDate(for state: PlayerState?, now: Date) -> Date? {
  guard let state, state.inFront, state.status == .resting, let end = state.endDate else { return nil }
  let date = end.addingTimeInterval(-tapLead)
  // Too short a rest to be told that it is nearly over.
  return date.timeIntervalSince(now) >= 1 ? date : nil
}

let tapLead: TimeInterval = 5

/// Whether a tap that is waiting, or has just been, is still the right one. The
/// state comes again for other reasons in the last seconds of a rest.
func isStillRight(_ planned: Date, for state: PlayerState?) -> Bool {
  guard let state, state.inFront, state.status == .resting, let end = state.endDate else { return false }
  return abs(planned.timeIntervalSince(end.addingTimeInterval(-tapLead))) < 0.05
}
