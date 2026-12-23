#if DEBUG && targetEnvironment(simulator)
import Foundation

/**
 For automated checks in the Simulator only; not compiled into anything that
 runs on a phone or goes to the App Store.
   -PETestSession <base64>  starts signed in as a person on the local test server
   -PETestSession out       starts signed out
 and scripts/ios-sim-js.sh runs JavaScript in the open page.
 */
enum DebugHooks {
    static func prepare() {
        guard let given = UserDefaults.standard.string(forKey: "PETestSession") else { return }
        if given == "out" { try? Keychain.remove("session") } else if let data = Data(base64Encoded: given), let json = String(data: data, encoding: .utf8) {
            try? Keychain.set("session", json)
        }
    }

    static func listen() {
        CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), nil, { _, _, _, _, _ in
            DispatchQueue.main.async {
                let tmp = FileManager.default.temporaryDirectory
                guard let js = try? String(contentsOf: tmp.appendingPathComponent("debug.js"), encoding: .utf8) else { return }
                ShellViewController.current?.pages.webView?.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { result in
                    let out: String
                    switch result {
                    case .success(let v): out = (v as? String) ?? "\(v)"
                    case .failure(let e): out = "error: \((e as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? e)"
                    }
                    try? out.write(to: tmp.appendingPathComponent("debug.out"), atomically: true, encoding: .utf8)
                }
            }
        }, "com.pointandeat.debug" as CFString, nil, .deliverImmediately)
    }
}
#endif
