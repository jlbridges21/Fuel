import Foundation
import Security

/**
 The sign-in session's only home on the device. Readable after the first
 unlock (so a widget can refresh in the background), never leaves this iPhone,
 and isn't in backups. A widget with the same access group can read the item
 `service: com.pointandeat.session, account: session`.
 */
enum Keychain {
    static let service = "com.pointandeat.session"

    struct Failure: Error { let status: OSStatus }

    private static func query(_ key: String, group: Bool) -> [CFString: Any] {
        var q: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: service,
            kSecAttrAccount: key,
            kSecUseDataProtectionKeychain: true,
        ]
        if group { q[kSecAttrAccessGroup] = AppConfig.keychainGroup }
        return q
    }

    /// Unsigned simulator builds have no access group. There, and only there, use the app's own.
    private static func run(_ body: (Bool) -> OSStatus) -> OSStatus {
        #if targetEnvironment(simulator)
        let status = AppConfig.keychainGroup.isEmpty ? errSecMissingEntitlement : body(true)
        return status == errSecMissingEntitlement ? body(false) : status
        #else
        return body(true)
        #endif
    }

    static func get(_ key: String) throws -> String? {
        var item: CFTypeRef?
        let status = run { group in
            var q = query(key, group: group)
            q[kSecReturnData] = true
            q[kSecMatchLimit] = kSecMatchLimitOne
            return SecItemCopyMatching(q as CFDictionary, &item)
        }
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = item as? Data else { throw Failure(status: status) }
        return String(data: data, encoding: .utf8)
    }

    static func set(_ key: String, _ value: String) throws {
        let values: [CFString: Any] = [kSecValueData: Data(value.utf8), kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        let status = run { group in
            let q = query(key, group: group)
            let updated = SecItemUpdate(q as CFDictionary, values as CFDictionary)
            guard updated == errSecItemNotFound else { return updated }
            return SecItemAdd(q.merging(values) { $1 } as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw Failure(status: status) }
    }

    static func remove(_ key: String) throws {
        let status = run { SecItemDelete(query(key, group: $0) as CFDictionary) }
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure(status: status) }
    }
}
