import Capacitor
import UIKit
import UserNotifications

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        CrashReporting.start()
        FirstLaunch.prepare()
        LaunchTap.shared.listen()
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
        bridge?.notificationRouter.pushNotificationHandler?.didReceive(response: response)
    }
}
