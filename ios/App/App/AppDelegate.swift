import Capacitor
import UIKit
import UserNotifications

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        CrashReporting.start()
        FirstLaunch.prepare()
        #if DEBUG && targetEnvironment(simulator)
        DebugHooks.prepare()
        DebugHooks.listen()
        #endif
        LaunchTap.shared.listen()
        _ = ScanQueue.shared // picks up uploads that finished while the app was closed
        HealthSync.shared.watch() // must happen on every launch for background updates to arrive
        return true
    }

    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: session.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }

    func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        .portrait
    }

    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void) {
        if identifier == ScanQueue.sessionID {
            ScanQueue.shared.backgroundDone = completionHandler
            ScanQueue.shared.sendAll()
        } else { completionHandler() }
    }

    // Capacitor's push plugin listens for these.
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }
}

/// Keeps the notification tap that opened the app. iOS hands it over as soon as
/// launching finishes, before Capacitor is listening, so it would be lost.
final class LaunchTap: NSObject, UNUserNotificationCenterDelegate {
    static let shared = LaunchTap()
    private var response: UNNotificationResponse?

    func listen() {
        UNUserNotificationCenter.current().delegate = self
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        self.response = response
        done()
    }

    /// Capacitor is listening from now on: pass on the tap, if there was one.
    func handOver(to bridge: CAPBridgeProtocol?) {
        guard let response else { return }
        self.response = nil
        (bridge?.notificationRouter.pushNotificationHandler ?? bridge?.notificationRouter.localNotificationHandler)?.didReceive(response: response)
    }
}
