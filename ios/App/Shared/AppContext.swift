import Foundation

/// Who is signed in and the few settings the camera, widgets and Siri need without the pages running.
struct AppContext: Codable, Equatable {
    var userId: String
    var timezone: String
    var units: String
    var maxPhotos: Int
    /// AI features that are switched on for this account.
    var photo: Bool
    var label: Bool
    var text: Bool

    /// The clock this person's days follow, which may not be the phone's after a flight.
    var zone: TimeZone { TimeZone(identifier: timezone) ?? .current }

    private static var file: URL? { PEConfig.sharedFolder?.appendingPathComponent("context.json") }

    static func load() -> AppContext? {
        guard let file, let data = try? Data(contentsOf: file) else { return nil }
        return try? JSONDecoder().decode(AppContext.self, from: data)
    }

    static func save(_ context: AppContext?) {
        guard let file else { return }
        if let context, let data = try? JSONEncoder().encode(context) {
            try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } else { try? FileManager.default.removeItem(at: file) }
    }
}

/// The restricted key background work uses instead of the sign-in session (server: src/lib/device.ts).
struct DeviceKey: Codable {
    let user: String
    let key: String

    static func load() -> DeviceKey? {
        guard let raw = (try? Keychain.get("device")) ?? nil else { return nil }
        return try? JSONDecoder().decode(DeviceKey.self, from: Data(raw.utf8))
    }

    static func save(_ value: DeviceKey?) {
        if let value, let data = try? JSONEncoder().encode(value) { try? Keychain.set("device", String(decoding: data, as: UTF8.self)) } else { try? Keychain.remove("device") }
    }
}

/// Small requests made without the pages: from widgets, Siri and Apple Health sync.
enum PEClient {
    enum Failure: Error { case signedOut, offline, server(Int, String) }

    static func request(_ path: String, method: String = "GET", json: Any? = nil, user: String? = nil) throws -> URLRequest {
        guard let base = PEConfig.apiURL, let url = URL(string: path, relativeTo: base) else { throw Failure.server(0, "The app isn't set up.") }
        guard let context = AppContext.load(), let device = DeviceKey.load(), device.user == context.userId, user == nil || user == device.user else { throw Failure.signedOut }
        var r = URLRequest(url: url, timeoutInterval: 20)
        r.httpMethod = method
        r.setValue("Bearer \(device.key)", forHTTPHeaderField: "Authorization")
        if let json {
            r.httpBody = try JSONSerialization.data(withJSONObject: json)
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        return r
    }

    /// Pass `user` when the work belongs to one person, so it stops if someone else signs in meanwhile.
    @discardableResult
    static func send(_ path: String, method: String = "GET", json: Any? = nil, user: String? = nil) async throws -> Data {
        let r = try request(path, method: method, json: json, user: user)
        let data: Data, response: URLResponse
        do { (data, response) = try await URLSession.shared.data(for: r) } catch { throw Failure.offline }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if (200..<300).contains(status) { return data }
        if status == 401 {
            // This key was turned off. Forgetting it makes the app ask for a new one the next time it opens.
            if let device = DeviceKey.load(), r.value(forHTTPHeaderField: "Authorization") == "Bearer \(device.key)" { DeviceKey.save(nil) }
            throw Failure.signedOut
        }
        let message = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
        throw Failure.server(status, message ?? "Something went wrong.")
    }
}

enum LocalDay {
    static func string(_ date: Date = .now, in zone: TimeZone = .current) -> String {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zone
        let p = c.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", p.year!, p.month!, p.day!)
    }

    static func iso(_ date: Date) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.string(from: date)
    }
}
