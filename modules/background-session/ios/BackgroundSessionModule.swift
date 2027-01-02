import ExpoModulesCore
import UIKit

public class BackgroundSessionModule: Module {
  private var sessionActive: Bool = false
  private var backgroundTaskId: UIBackgroundTaskIdentifier = .invalid
  private var observers: [NSObjectProtocol] = []

  private func ensureBackgroundTaskOnMain() {
    guard sessionActive else { return }
    if backgroundTaskId != .invalid { return }

    var newId: UIBackgroundTaskIdentifier = .invalid
    newId = UIApplication.shared.beginBackgroundTask(withName: "net.aiuo.local-session") { [weak self] in
      guard let self = self else {
        if newId != .invalid {
          UIApplication.shared.endBackgroundTask(newId)
        }
        return
      }
      self.sendEvent("onBackgroundExpiring", ["reason": "expiration"])
      self.endBackgroundTaskOnMain(expectedId: newId)
    }
    backgroundTaskId = newId
  }

  private func endBackgroundTaskOnMain(expectedId: UIBackgroundTaskIdentifier? = nil) {
    let current = backgroundTaskId
    guard current != .invalid else { return }
    if let expected = expectedId, expected != current {
      UIApplication.shared.endBackgroundTask(expected)
      return
    }
    backgroundTaskId = .invalid
    UIApplication.shared.endBackgroundTask(current)
  }

  private func registerObservers() {
    guard observers.isEmpty else { return }
    let center = NotificationCenter.default
    let didEnterBg = center.addObserver(
      forName: UIApplication.didEnterBackgroundNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.ensureBackgroundTaskOnMain()
    }
    let willEnterFg = center.addObserver(
      forName: UIApplication.willEnterForegroundNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      guard let self = self else { return }
      self.endBackgroundTaskOnMain()
      if self.sessionActive {
        self.ensureBackgroundTaskOnMain()
      }
    }
    observers = [didEnterBg, willEnterFg]
  }

  private func removeObservers() {
    let center = NotificationCenter.default
    for obs in observers {
      center.removeObserver(obs)
    }
    observers.removeAll()
  }

  public func definition() -> ModuleDefinition {
    Name("AiuoBackgroundSession")

    Events("onBackgroundExpiring")

    OnCreate {
      DispatchQueue.main.async { [weak self] in
        self?.registerObservers()
      }
    }

    OnDestroy {
      DispatchQueue.main.async { [weak self] in
        guard let self = self else { return }
        self.sessionActive = false
        self.removeObservers()
        self.endBackgroundTaskOnMain()
      }
    }

    AsyncFunction("begin") { (_ title: String?, _ body: String?, promise: Promise) in
      DispatchQueue.main.async { [weak self] in
        guard let self = self else {
          promise.resolve(["ok": false])
          return
        }
        self.registerObservers()
        self.sessionActive = true
        self.ensureBackgroundTaskOnMain()
        promise.resolve(["ok": self.backgroundTaskId != .invalid])
      }
    }

    AsyncFunction("update") { (_ title: String?, _ body: String?, promise: Promise) in
      DispatchQueue.main.async { [weak self] in
        guard let self = self else {
          promise.resolve(["ok": false])
          return
        }
        if self.sessionActive {
          self.ensureBackgroundTaskOnMain()
        }
        promise.resolve(["ok": self.backgroundTaskId != .invalid])
      }
    }

    AsyncFunction("end") { (promise: Promise) in
      DispatchQueue.main.async { [weak self] in
        guard let self = self else {
          promise.resolve(["ok": true])
          return
        }
        self.sessionActive = false
        self.endBackgroundTaskOnMain()
        promise.resolve(["ok": true])
      }
    }

    AsyncFunction("getStatus") { (promise: Promise) in
      DispatchQueue.main.async { [weak self] in
        guard let self = self else {
          promise.resolve(["platform": "ios", "active": false])
          return
        }
        promise.resolve([
          "platform": "ios",
          "active": self.sessionActive && self.backgroundTaskId != .invalid,
          "remainingSeconds": UIApplication.shared.backgroundTimeRemaining,
        ])
      }
    }
  }
}
