import Foundation

/// Settings the app and its widgets share, from Config/*.xcconfig by way of each Info.plist.
enum PEConfig {
    private static func value(_ key: String) -> String {
        (Bundle.main.object(forInfoDictionaryKey: key) as? String ?? "").trimmingCharacters(in: .whitespaces)
    }

    static let apiURL = URL(string: value("PEApiURL"))
    /// Keychain group shared by the app and its widgets. Empty when the build isn't signed by a team.
    static let keychainGroup = value("PEKeychainGroup")
    static let appGroup = "group.com.pointandeat.shared"
    static let scheme = "pointandeat"

    /// Files both the app and the widgets can read.
    static let sharedFolder: URL? = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)
    static let defaults = UserDefaults(suiteName: appGroup) ?? .standard
}
