import ExpoModulesCore
import UIKit

public class RemoteKeysModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RemoteKeys")

    Events("onKey")

    OnCreate {
      DispatchQueue.main.async { [weak self] in
        // What was asked for before a reload is over.
        RemoteKeys.shared.keys = []
        RemoteKeys.shared.learning = false
        RemoteKeys.shared.onKey = { key, down in
          self?.sendEvent("onKey", ["key": key, "down": down])
        }
      }
    }

    Function("setKeys") { (keys: [String]) in
      DispatchQueue.main.async { RemoteKeys.shared.keys = Set(keys) }
    }

    Function("setLearning") { (learning: Bool) in
      DispatchQueue.main.async { RemoteKeys.shared.learning = learning }
    }

    View(RemoteKeysView.self) {}
  }
}

/// What is taken, and where it goes. Used on the main thread only.
final class RemoteKeys {
  static let shared = RemoteKeys()

  var keys = Set<String>()
  var learning = false
  var onKey: ((String, Bool) -> Void)?

  /// The name of a key that is to be taken, or nil when it is somebody else's.
  func name(of press: UIPress) -> String? {
    guard let key = press.key,
      // With one of these it is a shortcut of a real keyboard. Caps Lock and the
      // mark for arrows ("numeric pad") don't count.
      key.modifierFlags.isDisjoint(with: [.command, .control, .alternate, .shift]),
      let name = RemoteKeys.name(of: key.keyCode)
    else {
      return nil
    }
    return learning || keys.contains(name) ? name : nil
  }

  private static func name(of code: UIKeyboardHIDUsage) -> String? {
    switch code {
    case .keyboardUpArrow: return "up"
    case .keyboardDownArrow: return "down"
    case .keyboardLeftArrow: return "left"
    case .keyboardRightArrow: return "right"
    case .keyboardPageUp: return "pageUp"
    case .keyboardPageDown: return "pageDown"
    case .keyboardSpacebar: return "space"
    case .keyboardReturnOrEnter, .keypadEnter: return "enter"
    case .keyboardEscape: return "escape"
    case .keyboardHome: return "home"
    case .keyboardEnd: return "end"
    // Volume and mute are the phone's. Tab is how a real keyboard gets around.
    case .keyboardMute, .keyboardVolumeUp, .keyboardVolumeDown, .keyboardCapsLock, .keyboardTab: return nil
    default: break
    }
    let raw = code.rawValue
    switch raw {
    case 0x04...0x1D: return String(UnicodeScalar(UInt8(raw - 0x04) + 97))
    case 0x1E...0x26: return String(raw - 0x1E + 1)
    case 0x27: return "0"
    case ..<0x04, 0xE0...0xE7: return nil
    default: return "code:\(raw)"
    }
  }
}

/// Gets the keys as the first responder, whenever nothing else is: not a text
/// field, and not a web page that is on top.
final class RemoteKeysView: ExpoView {
  private var observers: [NSObjectProtocol] = []

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isAccessibilityElement = false
    let names: [Notification.Name] = [
      UITextField.textDidEndEditingNotification,
      UITextView.textDidEndEditingNotification,
      UIApplication.didBecomeActiveNotification,
      UIWindow.didBecomeKeyNotification,
      UIResponder.keyboardDidHideNotification,
    ]
    observers = names.map { name in
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
        self?.listenSoon()
      }
    }
  }

  deinit {
    observers.forEach { NotificationCenter.default.removeObserver($0) }
  }

  override var canBecomeFirstResponder: Bool { true }

  /// Touches go to what is under it. Not by switching off user interaction: that
  /// would drop the keys too.
  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? { nil }

  /// To a text field, or to nothing at all: then the keys come back here.
  override func resignFirstResponder() -> Bool {
    let resigned = super.resignFirstResponder()
    listenSoon()
    return resigned
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    listenSoon()
  }

  /// After the field that was left has let go, or the next one has taken over.
  private func listenSoon() {
    DispatchQueue.main.async { [weak self] in
      guard let self, let window = self.window, window.isKeyWindow, !self.isFirstResponder else { return }
      if window.firstResponderBelow() != nil { return }
      self.becomeFirstResponder()
    }
  }

  override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    let others = take(presses, down: true)
    if !others.isEmpty { super.pressesBegan(others, with: event) }
  }

  override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    let others = take(presses, down: false)
    if !others.isEmpty { super.pressesEnded(others, with: event) }
  }

  override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    let others = take(presses, down: false)
    if !others.isEmpty { super.pressesCancelled(others, with: event) }
  }

  /// Reports the presses that are ours and returns the rest.
  private func take(_ presses: Set<UIPress>, down: Bool) -> Set<UIPress> {
    presses.filter { press in
      guard let name = RemoteKeys.shared.name(of: press) else { return true }
      RemoteKeys.shared.onKey?(name, down)
      return false
    }
  }
}

private extension UIView {
  func firstResponderBelow() -> UIView? {
    if isFirstResponder { return self }
    for view in subviews {
      if let found = view.firstResponderBelow() { return found }
    }
    return nil
  }
}
