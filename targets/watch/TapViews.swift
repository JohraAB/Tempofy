import SwiftUI

/// Asked once, the first time the app is open.
struct TapQuestionView: View {
  var answer: (Bool) -> Void = { _ in }

  var body: some View {
    MessageView(icon: nil, color: Theme.info, title: "Tap before a rest ends?",
                text: "5 s before the music starts.") {
      HStack(spacing: 8) {
        Button("Not now") { answer(false) }.buttonStyle(PillStyle(height: 46))
        Button("Yes") { answer(true) }.buttonStyle(PillStyle(fill: Theme.info, ink: Theme.onLight, height: 46))
      }
    }
  }
}

struct TapSettingView: View {
  @Binding var isOn: Bool
  /// Notifications are off for Tempofy, so a tap comes only while the screen is on.
  var isDenied = false

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        Toggle(isOn: $isOn) {
          Text("Tap before a rest ends").font(Theme.strong()).foregroundStyle(Theme.text)
        }
        .tint(Theme.info)
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(Theme.raised, in: RoundedRectangle(cornerRadius: 16))
        if isOn && isDenied {
          note("Notifications are off for Tempofy, so the tap only comes while the watch’s screen is on. Turn them on in the Watch app on your phone.")
        }
        note("To keep Tempofy open for a whole class, on the watch: Settings, General, Return to Clock, Tempofy, After 1 hour.")
      }
    }
  }

  private func note(_ text: String) -> some View {
    Text(text).font(Theme.body(14)).foregroundStyle(Theme.muted)
  }
}
