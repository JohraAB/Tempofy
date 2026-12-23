import ExpoModulesCore
import UIKit

public class WatchLinkModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WatchLink")

    Events("onCommand")

    OnStartObserving {
      DispatchQueue.main.async { [weak self] in
        WatchLink.shared.onCommand = { id, command in
          self?.sendEvent("onCommand", ["id": id, "command": command])
        }
      }
    }

    OnStopObserving {
      DispatchQueue.main.async { WatchLink.shared.onCommand = nil }
    }

    Function("publish") { (state: String) in
      DispatchQueue.main.async { WatchLink.shared.publish(state) }
    }

    Function("answer") { (id: String, result: String) in
      DispatchQueue.main.async { WatchLink.shared.answer(id, result) }
    }
  }
}

/// The delegate has to be there at launch: the system hands over a command of the
/// watch right after it, also when that command is what started the app.
public class WatchLinkAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    WatchLink.shared.activate()
    return true
  }
}
