// Checks the watch app's logic and draws its screens on the Mac, without a watch
// or a simulator: scripts/watch-check/run.sh [folder for the pictures]
// The system's own parts (clock, crown, page dots, Always On) are not in them.
import SwiftUI
import AppKit
@MainActor func shot<V: View>(_ name: String, _ v: V, small: Bool = false, dim: Bool = false) {
  let w: CGFloat = small ? 162 : 208, h: CGFloat = small ? 197 : 248
  let framed = v.environment(\.isLuminanceReduced, dim).padding(.horizontal, small ? 6 : 10).padding(.top, small ? 26 : 34).padding(.bottom, small ? 6 : 12)
    .frame(width: w, height: h).background(Color.black).environment(\.colorScheme, .dark).clipShape(RoundedRectangle(cornerRadius: small ? 28 : 40))
  let host = NSHostingView(rootView: framed); host.frame = CGRect(x: 0, y: 0, width: w, height: h)
  let win = NSWindow(contentRect: host.frame, styleMask: .borderless, backing: .buffered, defer: false); win.contentView = host
  host.layoutSubtreeIfNeeded(); RunLoop.main.run(until: Date().addingTimeInterval(0.1))
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(w*2), pixelsHigh: Int(h*2), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  rep.size = CGSize(width: w, height: h); host.cacheDisplay(in: host.bounds, to: rep)
  try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[2] + "/" + name + ".png"))
}
var bad = 0
func check(_ ok: Bool, _ what: String, line: Int = #line) { if !ok { bad += 1; print("FAIL", what, line) } }
let now = Date()
func ms(_ s: Double) -> Double { (now.timeIntervalSince1970 + s) * 1000 }
let tempo = TempoState(chosen: 128, range: 5, choices: [.init(bpm: 126, tracks: 9), .init(bpm: 128, tracks: 14), .init(bpm: 150, tracks: 1)])
func st(_ status: PlayerStatus, _ label: String, ends: Double? = nil, left: Double? = nil, total: Double? = 60000, bpm: Double? = 130, at: Double = 0, front: Bool = true, title: String = "Night Signal", next: Bool = true) -> PlayerState {
  PlayerState(at: ms(at), inFront: front, status: status, title: title, track: "t", bpm: bpm, label: label, endsAt: ends.map(ms), left: left, total: total, canNext: next, canExtend: status == .resting, tempo: tempo)
}
let app = NSApplication.shared; app.setActivationPolicy(.prohibited)
for f in try! FileManager.default.contentsOfDirectory(atPath: CommandLine.arguments[1]) { CTFontManagerRegisterFontsForURL(URL(fileURLWithPath: CommandLine.arguments[1] + "/" + f) as CFURL, .process, nil) }

// Logic
let json = #"{"at":5,"version":1,"extra":[1],"inFront":true,"status":"playing","title":"T","track":"u","bpm":null,"label":"Rest in","endsAt":1000,"left":null,"total":60000,"canNext":true,"canExtend":false,"tempo":{"chosen":null,"range":5,"choices":[{"bpm":128,"tracks":2}]}}"#
let r = PlayerState.read(json); check(r?.status == .playing && r?.bpm == nil && r?.tempo?.choices.count == 1 && r?.endDate == Date(timeIntervalSince1970: 1), "decode")
check(r?.step == nil && r?.turn == nil, "a phone without steps")
check(PlayerState.read(json.replacingOccurrences(of: "\"tempo\":", with: "\"step\":\"Step 1 of 3 · Easy\",\"turn\":null,\"tempo\":"))?.step == "Step 1 of 3 · Easy", "steps")
check(PlayerState.read("{}") == nil, "refuse")
var c = Contact(); check(c.screen(at: now) == .openPhone, "nothing heard")
let p = st(.playing, "Rest in", ends: 42); c.take(p, now: now); check(c.screen(at: now) == .player(p), "player")
c.take(st(.paused, "old", at: -5), now: now); check(c.state == p, "old state dropped")
check(c.screen(at: now.addingTimeInterval(56)) == .player(p) && c.screen(at: now.addingTimeInterval(58)) == .openPhone, "overdue")
c.outOfReachSince = now; check(c.screen(at: now.addingTimeInterval(2)) == .player(p) && c.screen(at: now.addingTimeInterval(3)) == .noPhone, "reach"); c.outOfReachSince = nil
c.take(st(.playing, "x", ends: 42, at: 1, front: false), now: now); c.take(st(.playing, "x", ends: 42, at: 2, front: false), now: now.addingTimeInterval(2))
check(c.screen(at: now.addingTimeInterval(2.9)) != .openPhone && c.screen(at: now.addingTimeInterval(3)) == .openPhone, "away")
c.answeredAway = true; c.take(st(.none, "n", at: 3), now: now); check(c.screen(at: now) == .nothing, "back")
check(clockText(42) == "0:42" && clockText(41.2) == "0:42" && clockText(41.01) == "0:41" && clockText(0) == "0:00" && clockText(0.4) == "0:01" && clockText(300) == "5:00", "clock")
let q = st(.resting, "r", ends: 20); check(abs(tapDate(for: q, now: now)!.timeIntervalSince(now) - 15) < 0.01, "tap")
check(tapDate(for: st(.resting, "r", ends: 5), now: now) == nil && tapDate(for: p, now: now) == nil && tapDate(for: st(.resting, "r", ends: 20, front: false), now: now) == nil, "no tap")
var k = Contact(); k.take(q, now: now); check(k.takesPresses(at: now), "first state")
k.take(st(.playing, "p", ends: 60, at: 1), now: now); check(!k.takesPresses(at: now.addingTimeInterval(0.6)) && k.takesPresses(at: now.addingTimeInterval(0.8)), "a late press on Start now is no Next")
k.take(st(.playing, "p", ends: 60, at: 2), now: now.addingTimeInterval(5)); check(k.takesPresses(at: now.addingTimeInterval(5)), "same buttons")
var other = st(.playing, "p", ends: 60, at: 3); other.track = "u"; var m = k; m.take(other, now: now.addingTimeInterval(9)); check(!m.takesPresses(at: now.addingTimeInterval(9.1)), "another track")
k.lookedAtSince = now.addingTimeInterval(200); k.outOfReachSince = now
check(k.screen(at: now.addingTimeInterval(202)) != .openPhone && k.screen(at: now.addingTimeInterval(202)) != .noPhone, "just woken"); k.outOfReachSince = nil
check(k.screen(at: now.addingTimeInterval(203)) == .openPhone, "woken, and still no word")
let due = tapDate(for: q, now: now)!
check(isStillRight(due, for: st(.resting, "r", ends: 20)) && !isStillRight(due, for: st(.resting, "r", ends: 35)) && !isStillRight(due, for: st(.resting, "r", ends: 20, front: false)) && !isStillRight(due, for: p) && !isStillRight(due, for: nil), "waiting tap")
let cmd = Command(.tempo, on: p, bpm: 128, now: now).json; print(cmd)
check(TempoView.nearest(to: 127, in: tempo.choices) <= 1 && TempoView.nearest(to: nil, in: tempo.choices) == 1 && TempoView.nearest(to: 300, in: tempo.choices) == 2, "nearest")
print(bad == 0 ? "logic ok" : "\(bad) failed")

let rest = st(.resting, "Next track in", ends: 14, total: 20000, bpm: 131, title: "Paper Lanterns", next: false)
let long = st(.playing, "No contact with Spotify", ends: 300, total: 300000, bpm: 208, title: "A very long title that does not fit on a watch at all")
func inPattern(_ state: PlayerState, _ step: String, _ turn: String? = nil) -> PlayerState { var s = state; s.step = step; s.turn = turn; s.tempo = nil; return s }
let step1 = inPattern(st(.playing, "Rest in", ends: 42, bpm: 94, title: "Quiet Engines"), "Step 1 of 3 · Easy", "2 of 2")
let step2 = inPattern(st(.resting, "Next track in", ends: 14, total: 20000, bpm: 116, title: "Glass Hours", next: false), "Step 2 of 3 · Hard", "1 of 2")
let longStep = inPattern(long, "Step 5 of 6 · Slo…/Jazzy things", "8 of 9")
MainActor.assumeIsolated {
  for (name, state) in [("p-playing", step1), ("p-rest", step2), ("p-tempo", inPattern(p, "Step 1 of 2 · 150 BPM")), ("p-long", longStep)] {
    shot(name, PlayerView(state: state)); shot("s-" + name, PlayerView(state: state), small: true)
  }
  shot("p-wrist-down", PlayerView(state: step2), dim: true)
  shot("1-playing", PlayerView(state: p)); shot("2-rest", PlayerView(state: rest))
  shot("3-paused", PlayerView(state: st(.paused, "Paused", left: 42000))); shot("4-timer-off", PlayerView(state: st(.playing, "Now playing", total: nil)))
  shot("5-tempo", TempoView(tempo: tempo, start: 130)); shot("6-wrist-down", PlayerView(state: rest), dim: true)
  shot("7-starting", PlayerView(state: st(.starting, "Starting", left: 60000))); shot("8-failed", PlayerView(state: st(.failed, "Not playing", total: nil)))
  shot("9-long", PlayerView(state: long))
  for (i, s) in [Screen.openPhone, .noPhone, .lostSpotify, .nothing].enumerated() { shot("b\(i)", ProblemView(screen: s)) ; shot("s-b\(i)", ProblemView(screen: s), small: true) }
  shot("c-ask", TapQuestionView()); shot("c-set", TapSettingView(isOn: .constant(true)))
  shot("s-1", PlayerView(state: p), small: true); shot("s-2", PlayerView(state: rest), small: true); shot("s-9", PlayerView(state: long), small: true)
  shot("s-tempo", TempoView(tempo: tempo, start: 130), small: true); shot("s-ask", TapQuestionView(), small: true); shot("s-set", TapSettingView(isOn: .constant(true)), small: true)
}
exit(bad == 0 ? 0 : 1)
