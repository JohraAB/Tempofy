import SwiftUI

@main
struct TempofyWatchApp: App {
  @StateObject private var link = PhoneLink()
  @StateObject private var tap = WristTap()
  @State private var started = false

  var body: some Scene {
    WindowGroup {
      RootView(link: link, tap: tap)
        .onAppear {
          guard !started else { return }
          started = true
          tap.start()
          link.onState = { [tap] in tap.update($0) }
          link.start()
        }
    }
  }
}

struct RootView: View {
  @ObservedObject var link: PhoneLink
  @ObservedObject var tap: WristTap
  @Environment(\.scenePhase) private var scenePhase
  @State private var choosingTempo = false

  var body: some View {
    TabView {
      main.padding(.horizontal, 4)
      TapSettingView(isOn: Binding(get: { tap.isOn ?? false }, set: { tap.set($0) }), isDenied: tap.isDenied)
    }
    .tabViewStyle(.page)
    .background(Color.black)
    .onChange(of: scenePhase) {
      // The permission can have been changed on the phone.
      if scenePhase == .active { Task { await tap.readPermission() } }
    }
  }

  @ViewBuilder private var main: some View {
    if tap.isOn == nil {
      TapQuestionView { tap.set($0) }
    } else {
      // Looked at every second, because no word from the phone also says something.
      TimelineView(.periodic(from: .now, by: 1)) { context in
        let screen = link.contact.screen(at: context.date)
        if case .player(let state) = screen {
          PlayerView(state: state, busy: link.busy, send: { link.send($0) }, openTempo: { choosingTempo = true })
        } else {
          ProblemView(screen: screen, busy: link.busy) { link.send(.retry) }
        }
      }
      .sheet(isPresented: $choosingTempo) { tempoSheet }
    }
  }

  @ViewBuilder private var tempoSheet: some View {
    if let state = link.contact.state, let tempo = state.tempo {
      TempoView(tempo: tempo, start: state.bpm.map { Int($0.rounded()) }, use: { bpm in
        choosingTempo = false
        link.send(.tempo, bpm: bpm)
      }, cancel: { choosingTempo = false })
      .toolbar(.hidden)
    }
  }
}
