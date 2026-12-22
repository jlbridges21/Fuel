import Capacitor
import SwiftUI

@main
struct PointEatApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    var body: some Scene {
        WindowGroup {
            AppWebView()
                // Full screen, except that the page shrinks to make room for the keyboard.
                .ignoresSafeArea(.container)
                .background(Color("LaunchBackground").ignoresSafeArea())
                .onOpenURL { SceneDelegateProxy.shared.handle(openURL: $0) }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { SceneDelegateProxy.shared.handle(userActivity: $0) }
        }
    }
}

struct AppWebView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> AppViewController { AppViewController() }
    func updateUIViewController(_ controller: AppViewController, context: Context) {}
}

/// Deliberately empty: SwiftUI owns the window (see PointEatApp).
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {}
