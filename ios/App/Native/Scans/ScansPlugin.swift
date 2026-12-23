import Capacitor
import UIKit
import UserNotifications

/// The camera and the scan queue, for the pages (src/lib/native/scans.ts).
@objc(ScansPlugin)
final class ScansPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "ScansPlugin"
    let jsName = "PointEatScans"
    let pluginMethods: [CAPPluginMethod] = ["setContext", "setKey", "openCamera", "prepareCamera", "list", "retry", "describe", "cancel", "settled", "unsent", "erase", "askToNotify"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }

    override func load() {
        Task { @MainActor in
            ScanQueue.shared.onChange = { [weak self] in self?.notifyListeners("changed", data: [:]) }
            ScanQueue.shared.sendAll()
        }
    }

    /// Who is signed in. Answers whether this phone still needs its background key.
    @objc func setContext(_ call: CAPPluginCall) {
        guard let user = call.getString("userId") else {
            AppContext.save(nil)
            TodayStore.clear()
            Task { @MainActor in HealthSync.shared.stop() }
            return call.resolve(["needsKey": false])
        }
        AppContext.save(AppContext(userId: user, timezone: call.getString("timezone") ?? TimeZone.current.identifier, units: call.getString("units") ?? "imperial", maxPhotos: call.getInt("maxPhotos") ?? 5, photo: call.getBool("photo") ?? true, label: call.getBool("label") ?? true, text: call.getBool("text") ?? true))
        call.resolve(["needsKey": DeviceKey.load()?.user != user])
    }

    @objc func setKey(_ call: CAPPluginCall) {
        guard let user = call.getString("userId"), let key = call.getString("key") else { return call.reject("Missing key") }
        DeviceKey.save(DeviceKey(user: user, key: key))
        Task { @MainActor in
            ScanQueue.shared.sendAll()
            call.resolve()
        }
    }

    @objc func prepareCamera(_ call: CAPPluginCall) {
        CameraSession.shared.prepare()
        call.resolve()
    }

    @objc func openCamera(_ call: CAPPluginCall) {
        Task { @MainActor in
            var o = CameraOptions()
            o.mode = call.getString("mode").flatMap(CameraMode.init) ?? .food
            o.day = call.getString("day")
            o.dayLabel = call.getString("dayLabel")
            o.library = call.getBool("library") ?? false
            o.only = call.getBool("only") ?? false
            ShellViewController.current?.openCamera(o)
            call.resolve()
        }
    }

    @objc func list(_ call: CAPPluginCall) {
        guard let user = call.getString("userId") else { return call.reject("Missing user") }
        Task { @MainActor in
            let queue = ScanQueue.shared
            call.resolve(["online": queue.online, "items": queue.list(user).map { s in
                var d: [String: Any] = ["id": s.id, "kind": s.kind, "state": s.state.rawValue, "local_date": s.localDate, "captured_at": LocalDay.iso(s.capturedAt), "trying": s.tries]
                d["description"] = s.description
                d["code"] = s.code
                d["message"] = s.message
                if s.photos > 0 { d["photo"] = queue.store.photo(s, 0).absoluteString }
                return d
            }])
        }
    }

    private func act(_ call: CAPPluginCall, _ body: @escaping @MainActor (ScanQueue, String, String) -> Void) {
        guard let user = call.getString("userId"), let id = call.getString("id") else { return call.reject("Missing scan") }
        Task { @MainActor in
            body(ScanQueue.shared, user, id)
            call.resolve()
        }
    }

    @objc func retry(_ call: CAPPluginCall) { act(call) { $0.retry($1, $2) } }
    @objc func cancel(_ call: CAPPluginCall) { act(call) { $0.cancel($1, $2) } }
    @objc func settled(_ call: CAPPluginCall) { act(call) { $0.settled($1, $2) } }
    @objc func describe(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        act(call) { $0.describe($1, $2, text) }
    }

    @objc func unsent(_ call: CAPPluginCall) {
        guard let user = call.getString("userId") else { return call.reject("Missing user") }
        Task { @MainActor in call.resolve(["count": ScanQueue.shared.unsent(user)]) }
    }

    /// Signing out: nothing of this person's stays behind to be sent later. Returns the key, to turn it off on the server.
    @objc func erase(_ call: CAPPluginCall) {
        guard let user = call.getString("userId") else { return call.reject("Missing user") }
        Task { @MainActor in
            ScanQueue.shared.erase(user)
            let key = DeviceKey.load().flatMap { $0.user == user ? $0.key : nil }
            if key != nil { DeviceKey.save(nil) }
            AppContext.save(nil)
            TodayStore.clear()
            HealthSync.shared.stop()
            call.resolve(["key": key as Any? ?? NSNull()])
        }
    }

    @objc func askToNotify(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { ok, _ in call.resolve(["granted": ok]) }
    }
}

/// Notifications while the app is open, and taps on the ones the phone made itself.
final class NotificationManners: NSObject, NotificationHandlerProtocol {
    private weak var push: NotificationHandlerProtocol?
    init(push: NotificationHandlerProtocol?) { self.push = push }

    /// The card on Home already shows how a scan went, so its notification stays quiet while the app is open.
    func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        if notification.request.content.userInfo["scan"] != nil { return [] }
        return push?.willPresent(notification: notification) ?? [.banner, .sound]
    }

    func didReceive(response: UNNotificationResponse) {
        if response.notification.request.trigger is UNPushNotificationTrigger { push?.didReceive(response: response) } else if let url = response.notification.request.content.userInfo["url"] as? String {
            DispatchQueue.main.async { AppLinks.openPage(url) }
        }
    }
}

/// Ways into the app from outside: widgets, Siri, controls and notifications.
@MainActor
enum AppLinks {
    private static var waiting: (() -> Void)?

    static func open(_ url: URL) -> Bool {
        guard url.scheme == PEConfig.scheme else { return false }
        let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
        switch url.host {
        case "scan": scan(query?.first { $0.name == "mode" }?.value.flatMap(CameraMode.init) ?? .food)
        case "log": openPage("/?log=1")
        default: openPage("/")
        }
        return true
    }

    /// Opens straight into the camera, without waiting for the pages to load.
    static func scan(_ mode: CameraMode = .food) {
        whenReady {
            guard AppContext.load() != nil else { return } // Signed out: the sign-in screen is what they need.
            var o = CameraOptions()
            o.mode = mode
            ShellViewController.current?.openCamera(o)
        }
    }

    static func openPage(_ path: String) {
        whenReady { ShellViewController.current?.channel.send("open", ["url": path]) }
    }

    private static func whenReady(_ action: @escaping () -> Void) {
        if ShellViewController.current?.viewIfLoaded?.window != nil { action() } else { waiting = action }
    }

    static func shellAppeared() {
        waiting?()
        waiting = nil
    }
}
