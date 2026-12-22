import Capacitor
import UIKit
import WebKit

/// The one screen: a web view showing the pages bundled in the app.
final class AppViewController: CAPBridgeViewController {
    override func router() -> Router { PageRouter() }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(SecurePlugin())
        bridge?.registerPluginInstance(StorePlugin())
        bridge?.registerPluginInstance(ApplePlugin())
        webView?.configuration.userContentController.addUserScript(
            WKUserScript(source: AppConfig.script, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
        // No flash of white behind the pages while they load or bounce.
        let background = UIColor(named: "LaunchBackground")
        view.backgroundColor = background
        webView?.isOpaque = false
        webView?.backgroundColor = background
        webView?.scrollView.backgroundColor = background
        webView?.allowsBackForwardNavigationGestures = true
        webView?.scrollView.keyboardDismissMode = .interactive
        LaunchTap.shared.handOver(to: bridge)
    }

    /// If iOS closes the page's process to free memory, load it again instead of showing an empty screen.
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if let webView, webView.url == nil, !webView.isLoading { loadWebView() }
    }
}

/// Finds the file for a page address: "/profile/account" is profile/account.html.
struct PageRouter: Router {
    var basePath = ""

    func route(for path: String) -> String {
        let trimmed = path.count > 1 && path.hasSuffix("/") ? String(path.dropLast()) : path
        if trimmed.isEmpty || trimmed == "/" { return basePath + "/index.html" }
        if !(trimmed as NSString).pathExtension.isEmpty { return basePath + trimmed }
        let page = basePath + trimmed + ".html"
        return FileManager.default.fileExists(atPath: page) ? page : basePath + "/index.html"
    }
}
