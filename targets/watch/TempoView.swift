import SwiftUI

/// Chooses the tempo of the tracks to come with the crown. Nothing happens
/// before the button is pressed: a sleeve or a bent wrist turns the crown too.
/// Only tempos that some track of the playlist matches can be chosen.
struct TempoView: View {
  let tempo: TempoState
  var use: (Int) -> Void = { _ in }
  var cancel: () -> Void = {}

  @State private var index: Double

  init(tempo: TempoState, start: Int?, use: @escaping (Int) -> Void = { _ in }, cancel: @escaping () -> Void = {}) {
    self.tempo = tempo
    self.use = use
    self.cancel = cancel
    _index = State(initialValue: Double(Self.nearest(to: tempo.chosen ?? start, in: tempo.choices)))
  }

  static func nearest(to bpm: Int?, in choices: [TempoChoice]) -> Int {
    guard let bpm else { return choices.count / 2 }
    return choices.indices.min { abs(choices[$0].bpm - bpm) < abs(choices[$1].bpm - bpm) } ?? 0
  }

  private var choice: TempoChoice? {
    guard !tempo.choices.isEmpty else { return nil }
    return tempo.choices[min(tempo.choices.count - 1, max(0, Int(index.rounded())))]
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let choice {
        Text("Next tracks at").font(Theme.strong()).foregroundStyle(Theme.muted)
        Text(String(choice.bpm)).font(Theme.heading(50, relativeTo: .largeTitle)).foregroundStyle(Theme.link)
        Text("to \(choice.bpm + tempo.range) BPM, \(choice.tracks) \(choice.tracks == 1 ? "track" : "tracks")")
          .font(Theme.body()).foregroundStyle(Theme.text)
          .minimumScaleFactor(0.75)
        Text("Turn the crown").font(Theme.body(13)).foregroundStyle(Theme.muted).padding(.top, 2)
        Spacer(minLength: 4)
        HStack(spacing: 8) {
          Button("Cancel", action: cancel).buttonStyle(PillStyle(height: 46))
          Button("Use \(String(choice.bpm))") { use(choice.bpm) }
            .buttonStyle(PillStyle(fill: Theme.primary, ink: .white, height: 46))
        }
      }
    }
    .lineLimit(1)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .crown($index, through: Double(max(1, tempo.choices.count - 1)))
  }
}

extension View {
  @ViewBuilder func crown(_ value: Binding<Double>, through last: Double) -> some View {
    #if os(watchOS)
    self
      .focusable()
      .digitalCrownRotation(value, from: 0, through: last, by: 1, sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
    #else
    self
    #endif
  }
}
