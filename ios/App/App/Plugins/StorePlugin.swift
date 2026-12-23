import Capacitor
import Foundation

/**
 Saved Home, Progress and meals, and entries waiting to be sent. One folder per
 user, encrypted by iOS while the iPhone is locked, and left out of backups.
 */
enum UserStore {
    static let root = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("users", isDirectory: true)

    private static func folder(_ user: String) throws -> URL {
        guard user.range(of: "^[A-Za-z0-9-]{1,64}$", options: .regularExpression) != nil else { throw CocoaError(.fileNoSuchFile) }
        return root.appendingPathComponent(user, isDirectory: true)
    }

    private static func file(_ user: String, _ name: String) throws -> URL {
        guard name.range(of: "^[a-z0-9-]{1,40}$", options: .regularExpression) != nil else { throw CocoaError(.fileNoSuchFile) }
        return try folder(user).appendingPathComponent(name + ".json")
    }

    static func read(_ user: String, _ name: String) throws -> String? {
        let url = try file(user, name)
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        return try String(contentsOf: url, encoding: .utf8)
    }

    static func write(_ user: String, _ name: String, _ value: String) throws {
        var dir = root
        try FileManager.default.createDirectory(at: try folder(user), withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.complete])
        var noBackup = URLResourceValues()
        noBackup.isExcludedFromBackup = true
        try dir.setResourceValues(noBackup)
        try Data(value.utf8).write(to: try file(user, name), options: [.atomic, .completeFileProtection])
    }

    static func remove(_ user: String, _ name: String) throws { try delete(try file(user, name)) }
    static func erase(_ user: String) throws { try delete(try folder(user)) }
    static func eraseAll() throws { try delete(root) }

    private static func delete(_ url: URL) throws {
        if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
    }
}

@objc(StorePlugin)
final class StorePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "StorePlugin"
    let jsName = "PointEatStore"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "write", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "eraseUser", returnType: CAPPluginReturnPromise),
    ]
    /// One at a time and in order, so an erase can't be overtaken by an earlier write.
    private let queue = DispatchQueue(label: "com.pointandeat.store", qos: .userInitiated)

    private func run(_ call: CAPPluginCall, _ body: @escaping (String) throws -> [String: Any]) {
        guard let user = call.getString("user") else { return call.reject("No user") }
        queue.async {
            do { call.resolve(try body(user)) } catch { call.reject("Saved data unavailable") }
        }
    }

    @objc func read(_ call: CAPPluginCall) {
        let name = call.getString("name") ?? ""
        run(call) { ["value": try UserStore.read($0, name) ?? NSNull()] }
    }

    @objc func write(_ call: CAPPluginCall) {
        let name = call.getString("name") ?? ""
        guard let value = call.getString("value") else { return call.reject("Nothing to save") }
        run(call) { try UserStore.write($0, name, value); return [:] }
    }

    @objc func remove(_ call: CAPPluginCall) {
        let name = call.getString("name") ?? ""
        run(call) { try UserStore.remove($0, name); return [:] }
    }

    @objc func eraseUser(_ call: CAPPluginCall) { run(call) { try UserStore.erase($0); return [:] } }
}

/// iOS keeps Keychain items when an app is deleted. A new install must not open someone's old account.
enum FirstLaunch {
    static func prepare() {
        let key = "pe-installed"
        // Before the first unlock after a restart, settings read as empty: that isn't a new install.
        guard UIApplication.shared.isProtectedDataAvailable, !UserDefaults.standard.bool(forKey: key) else { return }
        try? Keychain.remove("session")
        try? Keychain.remove("device")
        try? UserStore.eraseAll()
        UserDefaults.standard.set(true, forKey: key)
    }
}
