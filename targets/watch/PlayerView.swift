import SwiftUI

/// The time left, the tempo and the title, and the two buttons that a teacher
/// needs at that moment.
struct PlayerView: View {
  let state: PlayerState
  /// A command is on its way.
  var busy = false
  var send: (CommandName) -> Void = { _ in }
  var openTempo: () -> Void = {}

  @Environment(\.isLuminanceReduced) private var wristDown

  private var resting: Bool { state.status == .resting }

  private var color: Color {
    switch state.status {
    case .resting: return Theme.info
    case .playing: return Theme.link
    default: return Theme.subtle
    }
  }

  var body: some View {
    GeometryReader { space in
      let small = space.size.width < 170
      VStack(alignment: .leading, spacing: 0) {
        Text(state.label)
          .font(Theme.strong())
          .foregroundStyle(resting ? Theme.info : state.status == .failed ? Theme.warning : Theme.muted)
          .lineLimit(1)
          .minimumScaleFactor(0.75)
        if hasTime {
          TimeLeftView(state: state, color: color, size: small ? 46 : 56, tempo: tempo(size: small ? 24 : 28))
        } else {
          tempo(size: small ? 46 : 56, alone: true)
        }
        if let step = state.step {
          Text(step)
            .font(Theme.strong())
            .foregroundStyle(Theme.text)
            .lineLimit(1)
            .minimumScaleFactor(0.75)
            .padding(.top, 4)
            .accessibilityLabel(state.turn.map { "\(step), track \($0)" } ?? step)
        }
        // A small watch has no room for both.
        if state.step == nil || !small {
          Text(titleLine)
            .font(Theme.body())
            .foregroundStyle(state.step == nil ? Theme.text : Theme.muted)
            .lineLimit(1)
            .padding(.top, state.step == nil ? 4 : 0)
        }
        Spacer(minLength: 4)
        if !wristDown {
          buttons(height: small ? 46 : 52, narrow: small)
        }
      }
      .frame(width: space.size.width, height: space.size.height, alignment: .topLeading)
    }
  }

  /// The title, after which track of the step it is.
  private var titleLine: String { state.turn.map { "\($0) · \(state.title)" } ?? state.title }

  private var hasTime: Bool { state.endsAt != nil || state.left != nil }

  /// The tempo of the track. A tap on it chooses another tempo, where that can be done.
  @ViewBuilder private func tempo(size: CGFloat, alone: Bool = false) -> some View {
    if let bpm = state.bpm {
      let number = Text(String(Int(bpm.rounded()))).font(Theme.heading(size)).foregroundStyle(alone ? color : Theme.text)
      let unit = Text("BPM").font(Theme.body(13)).foregroundStyle(Theme.muted)
      let label = Group {
        if alone {
          HStack(alignment: .firstTextBaseline, spacing: 6) { number; unit }
        } else {
          VStack(alignment: .trailing, spacing: -2) { number; unit }
        }
      }
      .lineLimit(1)
      .fixedSize()
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("\(Int(bpm.rounded())) BPM")
      if state.tempo == nil || wristDown {
        label
      } else {
        Button(action: openTempo) {
          label
            .padding(.horizontal, 6)
            .background(Theme.raised, in: RoundedRectangle(cornerRadius: 10))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint("Chooses the tempo of the next tracks")
      }
    }
  }

  @ViewBuilder private func buttons(height: CGFloat, narrow: Bool) -> some View {
    HStack(spacing: 8) {
      if resting {
        Button("+15 s") { send(.moreRest) }
          .buttonStyle(PillStyle(height: height))
          .frame(width: narrow ? 56 : 70)
          .disabled(busy || !state.canExtend)
          .accessibilityLabel("Rest 15 seconds longer")
        Button("Start now") { send(.startNow) }
          .buttonStyle(PillStyle(fill: Theme.info, ink: Theme.onLight, height: height))
          .disabled(busy)
      } else {
        Button { main.map { send($0.command) } } label: {
          Image(systemName: main?.icon ?? "play.fill").font(.system(size: 24, weight: .bold))
        }
        .buttonStyle(PillStyle(fill: Theme.text, ink: Theme.onLight, height: height))
        .disabled(busy || main == nil)
        .accessibilityLabel(main?.name ?? "Starting the track")
        Button { send(.next) } label: {
          Image(systemName: "forward.end.fill").font(.system(size: 22, weight: .bold))
        }
        .buttonStyle(PillStyle(height: height))
        .disabled(busy || !state.canNext)
        .accessibilityLabel("Next track")
      }
    }
  }

  /// The big button outside a rest. None while a track is on its way.
  private var main: (command: CommandName, icon: String, name: String)? {
    switch state.status {
    case .playing: return (.pause, "pause.fill", "Pause")
    case .paused: return (.play, "play.fill", "Play")
    case .failed: return (.retry, "arrow.clockwise", "Try again")
    default: return nil
    }
  }
}

/// The largest thing on the screen, with the tempo beside it and the bar under it.
struct TimeLeftView<Tempo: View>: View {
  let state: PlayerState
  let color: Color
  let size: CGFloat
  let tempo: Tempo

  @Environment(\.isLuminanceReduced) private var wristDown

  var body: some View {
    if let end = state.endDate, !wristDown {
      // One tick for every second that is shown, on the second itself.
      TimelineView(.periodic(from: end.addingTimeInterval(-3600), by: 1)) { context in
        content(Text(clockText(state.secondsLeft(at: context.date) ?? 0)), left: state.secondsLeft(at: context.date))
      }
    } else if let end = state.endDate {
      // With the wrist down the app is seldom asked to draw. The system
      // counts this text down by itself, as exactly as it allows then.
      content(Text(timerInterval: min(Date(), end)...end, countsDown: true), left: nil)
    } else {
      content(Text(clockText(state.secondsLeft(at: Date()) ?? 0)), left: state.secondsLeft(at: Date()))
    }
  }

  private func content(_ time: Text, left: Double?) -> some View {
    VStack(spacing: 2) {
      HStack(alignment: .bottom, spacing: 4) {
        time
          .font(Theme.heading(size, relativeTo: .largeTitle))
          .monospacedDigit()
          .foregroundStyle(color)
          .lineLimit(1)
          .minimumScaleFactor(0.6)
          .accessibilityLabel("\(state.label) \(spoken(left))")
        Spacer(minLength: 0)
        tempo.padding(.bottom, 2)
      }
      if let left, let total = state.total, total > 0 {
        GeometryReader { bar in
          Capsule().fill(Theme.track)
          Capsule().fill(barColor).frame(width: bar.size.width * min(1, max(0, left * 1000 / total)))
        }
        .frame(height: 5)
        .accessibilityHidden(true)
      }
    }
  }

  private var barColor: Color {
    switch state.status {
    case .resting: return Theme.info
    case .playing: return Theme.primary
    default: return Theme.subtle
    }
  }

  private func spoken(_ left: Double?) -> String {
    guard let left else { return "" }
    return "\(Int(left.rounded(.up))) seconds"
  }
}
