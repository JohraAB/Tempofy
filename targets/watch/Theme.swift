import SwiftUI

/// The colours and fonts of src/theme/tokens.ts. Only the ground is the
/// watch's own black, so that the screen has no edge.
enum Theme {
  static let text = Color(hex: 0xECECF4)
  static let muted = Color(hex: 0xC4C4E0)
  static let subtle = Color(hex: 0xA6A6CC)
  static let raised = Color(hex: 0x2E2E48)
  static let track = Color(hex: 0x525280)
  static let primary = Color(hex: 0xE93696)
  static let link = Color(hex: 0xFD77A4)
  static let info = Color(hex: 0x419EF9)
  static let warning = Color(hex: 0xFF9F89)
  static let onLight = Color(hex: 0x1E1E2F)

  static func heading(_ size: CGFloat, relativeTo style: Font.TextStyle = .title) -> Font {
    .custom("SpaceGrotesk-Bold", size: size, relativeTo: style)
  }

  static func body(_ size: CGFloat = 15) -> Font { .custom("Inter-Regular", size: size, relativeTo: .body) }
  static func strong(_ size: CGFloat = 15) -> Font { .custom("Inter-SemiBold", size: size, relativeTo: .body) }
}

extension Color {
  init(hex: UInt32) {
    self.init(
      red: Double((hex >> 16) & 0xFF) / 255,
      green: Double((hex >> 8) & 0xFF) / 255,
      blue: Double(hex & 0xFF) / 255
    )
  }
}

/// A big round-ended button.
struct PillStyle: ButtonStyle {
  var fill: Color = Theme.raised
  var ink: Color = Theme.text
  var height: CGFloat = 52
  @Environment(\.isEnabled) private var isEnabled

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(Theme.strong(17))
      .lineLimit(1)
      .minimumScaleFactor(0.7)
      .padding(.horizontal, 6)
      .foregroundStyle(ink)
      .frame(maxWidth: .infinity, minHeight: height, maxHeight: height)
      .background(fill, in: Capsule())
      .contentShape(Capsule())
      .opacity(!isEnabled ? 0.4 : configuration.isPressed ? 0.7 : 1)
  }
}
