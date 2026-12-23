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
                .onOpenURL { if !AppLinks.open($0) { SceneDelegateProxy.shared.handle(openURL: $0) } }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { SceneDelegateProxy.shared.handle(userActivity: $0) }
        }
    }
}

struct AppWebView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> ShellViewController { ShellViewController() }
    func updateUIViewController(_ controller: ShellViewController, context: Context) {}
}

/// Deliberately empty: SwiftUI owns the window (see PointEatApp).
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {}
