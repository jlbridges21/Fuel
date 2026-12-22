import Foundation

/// Server addresses and public keys for this build, from Config/*.xcconfig by way of Info.plist.
enum AppConfig {
    private static func value(_ key: String) -> String {
        (Bundle.main.object(forInfoDictionaryKey: key) as? String ?? "").trimmingCharacters(in: .whitespaces)
    }

    static let sentryDSN = value("PESentryDSN")
    static let configuration = value("PEConfiguration")
    static let version = value("CFBundleShortVersionString")
    static let build = value("CFBundleVersion")
    /// Keychain group shared with a future widget. Empty when the build isn't signed by a team.
    static let keychainGroup = value("PEKeychainGroup")

    /**
     Which Apple push service this build's device tokens belong to. Builds
     installed from Xcode carry a development profile (sandbox). TestFlight
     and App Store builds use production, and the App Store removes the profile.
     */
    static let pushEnvironment: String = {
        #if targetEnvironment(simulator)
        return "sandbox"
        #else
        guard let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
              let data = try? Data(contentsOf: url),
              let start = data.range(of: Data("<plist".utf8)),
              let end = data.range(of: Data("</plist>".utf8), in: start.lowerBound..<data.endIndex),
              let plist = try? PropertyListSerialization.propertyList(from: data[start.lowerBound..<end.upperBound], format: nil) as? [String: Any],
              let entitlements = plist["Entitlements"] as? [String: Any]
        else { return "production" }
        return entitlements["aps-environment"] as? String == "development" ? "sandbox" : "production"
        #endif
    }()

    /// Runs before any page script; read by nativeConfig() in src/lib/native/flag.ts.
    static var script: String {
        let config = [
            "apiUrl": value("PEApiURL"),
            "supabaseUrl": value("PESupabaseURL"),
            "supabaseKey": value("PESupabaseKey"),
            "sentryDsn": sentryDSN,
            "configuration": configuration,
            "version": version,
            "build": build,
            "pushEnvironment": pushEnvironment,
        ]
        let json = (try? JSONSerialization.data(withJSONObject: config)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        return "window.__PE_CONFIG__ = Object.freeze(\(json));"
    }
}
