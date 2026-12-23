import Foundation
import WebKit

/// What the pages tell the app about moving between screens. See src/lib/native/shell.ts.
struct PageMove {
    enum Kind: String { case none, push, pop, tab, replace }
    let kind: Kind
    /// Position in the page history before and after.
    let from: Int
    let to: Int
    /// How many screens deep we are; 0 means there is nothing to go back to.
    let depth: Int
    /// The active tab's address, or nil when the tab bar doesn't belong on this screen.
    let tab: String?
    let canRefresh: Bool
    /// The screen starts with the blue Home header, so the space above it is blue too.
    let hero: Bool

    init?(_ d: [String: Any]) {
        guard let kind = (d["kind"] as? String).flatMap(Kind.init) else { return nil }
        self.kind = kind
        from = d["from"] as? Int ?? 0
        to = d["to"] as? Int ?? 0
        depth = d["depth"] as? Int ?? 0
        tab = d["tab"] as? String
        canRefresh = d["refresh"] as? Bool ?? false
        hero = d["hero"] as? Bool ?? false
    }
}

protocol PageChannelDelegate: AnyObject {
    /// Called while the page is paused, before it can draw the new screen.
    func pageWillMove(_ move: PageMove)
    func pageReady()
    func page(_ message: String, _ body: [String: Any])
    /// The page is starting over, at launch or after iOS reclaimed its memory: nothing in it is open any more.
    func pageWillLoad()
}

/**
 A direct line between the pages and the shell, separate from Capacitor's
 plugins, which reply on another thread and out of order.

 Screen changes arrive through `prompt()`, the one call that pauses the page
 until it's answered. That gives the shell time to photograph the old screen
 before the new one is drawn; without it, animations sometimes start from the
 wrong picture.
 */
final class PageChannel: NSObject, WKScriptMessageHandler, WKUIDelegate {
    static let name = "pointeat"
    weak var delegate: PageChannelDelegate?
    /// Capacitor's own delegate, for alerts and camera permission.
    private let next: (NSObject & WKUIDelegate)?
    private weak var webView: WKWebView?

    init(webView: WKWebView) {
        next = webView.uiDelegate as? (NSObject & WKUIDelegate)
        self.webView = webView
        super.init()
        webView.uiDelegate = self
        webView.configuration.userContentController.add(WeakHandler(self), name: Self.name)
        loading = webView.observe(\.isLoading, options: [.new]) { [weak self] _, change in
            guard change.newValue == true else { return }
            self?.ready = false
            self?.delegate?.pageWillLoad()
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        if type == "ready" { delegate?.pageReady() } else { delegate?.page(type, body) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        if frame.isMainFrame, prompt.hasPrefix("pointeat:"),
           let body = try? JSONSerialization.jsonObject(with: Data(prompt.dropFirst("pointeat:".count).utf8)) as? [String: Any],
           let move = PageMove(body) {
            delegate?.pageWillMove(move)
            completionHandler("")
            return
        }
        guard let next else { return completionHandler(nil) }
        next.webView?(webView, runJavaScriptTextInputPanelWithPrompt: prompt, defaultText: defaultText, initiatedByFrame: frame, completionHandler: completionHandler)
    }

    override func responds(to selector: Selector!) -> Bool { super.responds(to: selector) || (next?.responds(to: selector) ?? false) }
    override func forwardingTarget(for selector: Selector!) -> Any? { next }

    private var ready = false
    private var loading: NSKeyValueObservation?
    private var early: [(String, [String: Any])] = []

    /// Someone is signed in and the pages are listening.
    func pagesReady() {
        ready = true
        let waiting = early
        early = []
        waiting.forEach { send($0.0, $0.1) }
    }

    /// Fires `pe:<event>` on the page's window. Camera results and links from before the pages were up are kept for them.
    func send(_ event: String, _ detail: [String: Any] = [:]) {
        if !ready, event == "camera" || event == "open" { return early.append((event, detail)) }
        let json = (try? JSONSerialization.data(withJSONObject: detail)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('pe:\(event)',{detail:\(json)}))")
    }
}

/// The web view keeps its message handlers alive, which would keep the shell alive too.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    private weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}
