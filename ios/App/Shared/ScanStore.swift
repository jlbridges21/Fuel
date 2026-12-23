import Foundation

/// A food scan (or a described meal) on its way to the server.
struct QueuedScan: Codable, Equatable {
    enum State: String, Codable {
        /// Not on the server yet.
        case waiting
        /// The server has it and takes it from here.
        case sent
        /// The server refused it for good; the person decides what's next.
        case failed
        /// Being withdrawn. Kept until the server knows, in case the photo already arrived.
        case canceled
    }

    var id: String
    var userId: String
    var kind: String
    var method: String
    var capturedAt: Date
    var timezone: String
    var localDate: String
    var backdated: Bool
    var description: String?
    var photos: Int
    var state: State = .waiting
    var code: String?
    var message: String?
    var tries = 0
    var checks = 0

    init(id: String = UUID().uuidString.lowercased(), userId: String, kind: String, method: String? = nil, capturedAt: Date = .now, zone: TimeZone = .current, localDate: String? = nil, description: String? = nil, photos: Int = 0) {
        self.id = id
        self.userId = userId
        self.kind = kind
        self.method = method ?? kind
        self.capturedAt = capturedAt
        timezone = zone.identifier
        self.localDate = localDate ?? LocalDay.string(capturedAt, in: zone)
        backdated = localDate != nil
        let text = description?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        self.description = text.isEmpty ? nil : String(text.prefix(1500))
        self.photos = photos
    }

    var meta: [String: Any] {
        var m: [String: Any] = ["id": id, "kind": kind, "method": method, "local_date": localDate, "captured_at": LocalDay.iso(capturedAt), "timezone": timezone, "backdated": backdated, "source": "ios"]
        if let description { m["description"] = description }
        return m
    }
}

/**
 Where scans live until the server has them: a folder per person, encrypted by
 iOS, readable in the background after the first unlock, and left out of backups.
 Writing the photos comes first and the record last, so a crash in between
 leaves nothing half-saved.
 */
struct ScanStore {
    let root: URL

    static var standard: ScanStore {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return ScanStore(root: base.appendingPathComponent("Scans", isDirectory: true))
    }

    func folder(_ user: String, _ id: String) -> URL { root.appendingPathComponent(user, isDirectory: true).appendingPathComponent(id, isDirectory: true) }
    func photo(_ s: QueuedScan, _ i: Int) -> URL { folder(s.userId, s.id).appendingPathComponent("\(i).jpg") }
    func body(_ s: QueuedScan) -> URL { folder(s.userId, s.id).appendingPathComponent("upload") }

    private static let options: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]

    func add(_ scan: QueuedScan, photos: [Data]) throws {
        let dir = folder(scan.userId, scan.id)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var top = root
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? top.setResourceValues(values)
        do {
            for (i, p) in photos.enumerated() { try p.write(to: dir.appendingPathComponent("\(i).jpg"), options: Self.options) }
            try save(scan)
        } catch {
            try? FileManager.default.removeItem(at: dir) // no photo stays behind that nothing would ever show or send
            throw error
        }
    }

    func hasPhotos(_ s: QueuedScan) -> Bool { (0..<s.photos).allSatisfy { ((try? photo(s, $0).resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0) > 0 } }

    func save(_ scan: QueuedScan) throws {
        try JSONEncoder().encode(scan).write(to: folder(scan.userId, scan.id).appendingPathComponent("scan.json"), options: Self.options)
    }

    func load(_ user: String, _ id: String) -> QueuedScan? {
        guard let data = try? Data(contentsOf: folder(user, id).appendingPathComponent("scan.json")) else { return nil }
        return try? JSONDecoder().decode(QueuedScan.self, from: data)
    }

    func all(_ user: String) -> [QueuedScan] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: root.appendingPathComponent(user).path)) ?? []
        return names.compactMap { load(user, $0) }.sorted { $0.capturedAt > $1.capturedAt }
    }

    func remove(_ user: String, _ id: String) { try? FileManager.default.removeItem(at: folder(user, id)) }
    func erase(_ user: String) { try? FileManager.default.removeItem(at: root.appendingPathComponent(user)) }

    static let boundary = "pointandeat-scan"

    /// The upload as one file, which is what iOS needs to send it while the app isn't running.
    func writeBody(_ s: QueuedScan) throws -> URL {
        var out = Data()
        func part(_ header: String, _ data: Data) {
            out.append(Data("--\(Self.boundary)\r\nContent-Disposition: form-data; \(header)\r\n\r\n".utf8))
            out.append(data)
            out.append(Data("\r\n".utf8))
        }
        part("name=\"meta\"", try JSONSerialization.data(withJSONObject: s.meta, options: .sortedKeys))
        if s.kind != "text" {
            for i in 0..<s.photos { part("name=\"photo\"; filename=\"\(i).jpg\"\r\nContent-Type: image/jpeg", try Data(contentsOf: photo(s, i))) }
        }
        out.append(Data("--\(Self.boundary)--\r\n".utf8))
        let url = body(s)
        try out.write(to: url, options: Self.options)
        return url
    }
}
