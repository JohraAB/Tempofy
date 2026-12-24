import SwiftUI

/// A screen that is one message, with at most one row of buttons.
struct MessageView<Buttons: View>: View {
  var icon: String?
  let color: Color
  let title: String
  let text: String
  @ViewBuilder let buttons: Buttons

  var body: some View {
    GeometryReader { space in
      ScrollView {
        VStack(alignment: .leading, spacing: 4) {
          // The smallest watches have no room for it above the text.
          if let icon, space.size.width >= 170 {
            Image(systemName: icon)
              .font(.system(size: 22, weight: .semibold))
              .foregroundStyle(color)
              .accessibilityHidden(true)
          }
          Text(title)
            .font(Theme.heading(20))
            .foregroundStyle(Theme.text)
          Text(text)
            .font(Theme.body())
            .foregroundStyle(Theme.muted)
          Spacer(minLength: 6)
          buttons
        }
        .frame(maxWidth: .infinity, minHeight: space.size.height, alignment: .topLeading)
      }
    }
  }
}

extension MessageView where Buttons == EmptyView {
  init(icon: String?, color: Color, title: String, text: String) {
    self.init(icon: icon, color: color, title: title, text: text) { EmptyView() }
  }
}

/// Everything that is not the player.
struct ProblemView: View {
  let screen: Screen
  var busy = false
  var reconnect: () -> Void = {}

  var body: some View {
    switch screen {
    case .player: EmptyView()
    case .nothing:
      MessageView(icon: "music.note", color: Theme.link, title: "Nothing is playing",
                  text: "Start a playlist in Tempofy on your phone.")
    case .lostSpotify:
      MessageView(icon: "exclamationmark.triangle", color: Theme.warning, title: "Lost Spotify",
                  text: "The music has stopped.") {
        Button("Reconnect", action: reconnect)
          .buttonStyle(PillStyle(fill: Theme.text, ink: Theme.onLight))
          .disabled(busy)
      }
    case .openPhone:
      MessageView(icon: "iphone", color: Theme.info, title: "Open Tempofy on your phone",
                  text: "The timer only runs while Tempofy is on the phone’s screen.")
    case .noPhone:
      MessageView(icon: "iphone.slash", color: Theme.warning, title: "No contact with your phone",
                  text: "Bring it closer, with Tempofy open.")
    }
  }
}
