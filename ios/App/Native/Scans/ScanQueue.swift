import Foundation
import Network
import UIKit
import UserNotifications

/**
 Sends scans to the server, whatever happens to the app in the meantime.

 Uploads belong to a background URLSession: iOS carries them on while the app
 is suspended or closed, holds them while there's no connection, and wakes the
 app when one is done. Sending the same scan twice is harmless (the server
 knows it by id), so whenever in doubt this sends again.
 */
@MainActor
final class ScanQueue: NSObject {
    static let shared = ScanQueue()
    static let sessionID = "com.pointandeat.scans"

    let store: ScanStore
    private let configuration: URLSessionConfiguration
    private lazy var session = URLSession(configuration: configuration, delegate: self, delegateQueue: .main)
    private let network = NWPathMonitor()
    private(set) var online = true
    private var received: [Int: Data] = [:]
    private var retryAt: [String: Date] = [:]
    var backgroundDone: (() -> Void)?
    var onChange: (() -> Void)?

    override convenience init() {
        let c = URLSessionConfiguration.background(withIdentifier: Self.sessionID)
        c.sessionSendsLaunchEvents = true
        c.isDiscretionary = false
        c.timeoutIntervalForResource = 7 * 24 * 3600
        self.init(store: .standard, configuration: c)
        network.pathUpdateHandler = { [weak self] path in
            Task { @MainActor in
                guard let self else { return }
                let was = self.online
                self.online = path.status == .satisfied
                if self.online, !was {
                    self.retryAt.removeAll()
                    self.sendAll()
                }
                if was != self.online { self.onChange?() }
            }
        }
        network.start(queue: .global(qos: .utility))
    }

    init(store: ScanStore, configuration: URLSessionConfiguration) {
        self.store = store
        self.configuration = configuration
        super.init()
    }

    #if DEBUG
    /// For tests: nothing of this queue is sent any more.
    func close() { session.invalidateAndCancel() }
    #endif

    // MARK: What's in the queue

    /// Everything of this person's that the pages should show.
    func list(_ user: String) -> [QueuedScan] { store.all(user).filter { $0.state != .canceled } }
    /// Not on the server yet: would be lost by signing out.
    func unsent(_ user: String) -> Int { store.all(user).filter { $0.state == .waiting || $0.state == .failed }.count }

    func add(_ scan: QueuedScan, photos: [Data]) throws {
        try store.add(scan, photos: photos)
        send(scan)
        onChange?()
    }

    func retry(_ user: String, _ id: String) {
        guard var s = store.load(user, id), s.state == .failed || s.state == .waiting else { return }
        s.state = .waiting
        s.code = nil
        s.message = nil
        s.tries = 0
        update(s)
        retryAt[id] = nil
        restart(s)
    }

    /// Log it from words instead of the photo.
    func describe(_ user: String, _ id: String, _ text: String) {
        guard var s = store.load(user, id), s.state != .sent else { return }
        s.kind = "text"
        s.method = "text"
        s.description = String(text.prefix(1500))
        s.state = .waiting
        s.code = nil
        s.message = nil
        s.tries = 0
        update(s)
        restart(s)
    }

    func cancel(_ user: String, _ id: String) {
        guard var s = store.load(user, id) else { return }
        s.state = .canceled
        s.tries = 0
        for i in 0..<s.photos { try? FileManager.default.removeItem(at: store.photo(s, i)) }
        update(s)
        restart(s)
    }

    /// The pages have the result: nothing left to keep.
    func settled(_ user: String, _ id: String) {
        guard let s = store.load(user, id), s.state == .sent else { return }
        store.remove(user, id)
        stopTasks(user, id)
        onChange?()
    }

    /// Signing out: stop everything and forget it.
    func erase(_ user: String) {
        stopTasks(user, nil)
        store.erase(user)
        onChange?()
    }

    /// What became of a scan, if it's settled soon enough to tell someone who is waiting.
    func outcome(_ id: String, within seconds: Double) async -> [String: Any]? {
        let until = Date(timeIntervalSinceNow: seconds)
        while Date.now < until {
            try? await Task.sleep(for: .seconds(1))
            guard let data = try? await PEClient.send("/api/scans/\(id)"), let scan = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["scan"] as? [String: Any], let status = scan["status"] as? String else { continue }
            if status != "queued", status != "processing" { return scan }
        }
        return nil
    }

    private func update(_ s: QueuedScan) {
        try? store.save(s)
        onChange?()
    }

    // MARK: Sending

    /// Start whatever isn't already on its way. Called at launch, on sign-in and when a connection returns.
    func sendAll() {
        guard let device = DeviceKey.load() else { return }
        session.getAllTasks { tasks in
            Task { @MainActor in
                // Tasks held back for a retry shouldn't make a working connection wait.
                let waiting = Set(tasks.filter { $0.earliestBeginDate ?? .distantPast > .now }.map { t in t.cancel(); return t.taskDescription ?? "" })
                let running = Set(tasks.compactMap(\.taskDescription)).subtracting(waiting)
                for s in self.store.all(device.user) where !running.contains("\(s.userId)/\(s.id)") {
                    if s.state == .waiting || s.state == .canceled { self.send(s) } else if s.state == .sent { self.check(s) }
                }
            }
        }
    }

    private func restart(_ s: QueuedScan) {
        session.getAllTasks { tasks in
            Task { @MainActor in
                tasks.filter { $0.taskDescription == "\(s.userId)/\(s.id)" }.forEach { $0.cancel() }
                if let now = self.store.load(s.userId, s.id) { self.send(now) }
            }
        }
    }

    private func stopTasks(_ user: String, _ id: String?) {
        session.getAllTasks { tasks in
            tasks.filter { $0.taskDescription?.hasPrefix(id.map { "\(user)/\($0)" } ?? "\(user)/") ?? false }.forEach { $0.cancel() }
        }
    }

    /// Only ever with the key of the person who took the photo.
    private func request(_ s: QueuedScan, _ path: String, _ method: String) -> URLRequest? {
        guard let device = DeviceKey.load(), device.user == s.userId, let base = PEConfig.apiURL, let url = URL(string: path, relativeTo: base) else { return nil }
        var r = URLRequest(url: url)
        r.httpMethod = method
        r.setValue("Bearer \(device.key)", forHTTPHeaderField: "Authorization")
        return r
    }

    private func send(_ s: QueuedScan) {
        let task: URLSessionTask
        if s.state == .canceled {
            guard let r = request(s, "/api/scans/\(s.id)", "DELETE") else { return }
            let empty = store.body(s)
            try? Data().write(to: empty)
            task = session.uploadTask(with: r, fromFile: empty)
        } else {
            guard var r = request(s, "/api/scans", "POST") else { return }
            r.setValue("multipart/form-data; boundary=\(ScanStore.boundary)", forHTTPHeaderField: "Content-Type")
            guard let body = try? store.writeBody(s) else {
                // The photos are fine but there's no room to prepare the upload: keep them and try again next time.
                if store.hasPhotos(s) { return }
                var broken = s
                broken.state = .failed
                broken.code = "bad_photo"
                broken.message = "This photo couldn't be read. Take it again or describe the meal."
                return update(broken)
            }
            task = session.uploadTask(with: r, fromFile: body)
        }
        task.taskDescription = "\(s.userId)/\(s.id)"
        task.countOfBytesClientExpectsToReceive = 4_000
        if let at = retryAt[s.id], at > .now { task.earliestBeginDate = at }
        task.resume()
    }

    /// Ask how it went, so there can be a notification even if the app isn't open.
    private func check(_ s: QueuedScan) {
        guard s.checks < 12, let r = request(s, "/api/scans/\(s.id)?wait=1", "GET") else { return }
        var s = s
        s.checks += 1
        try? store.save(s)
        let task = session.downloadTask(with: r)
        task.taskDescription = "\(s.userId)/\(s.id)"
        if s.checks > 2 { task.earliestBeginDate = Date(timeIntervalSinceNow: 20) }
        task.resume()
    }

    // MARK: Answers

    func finished(_ description: String?, status: Int, data: Data, failed: Bool, checking: Bool, method: String? = nil) {
        let parts = (description ?? "").split(separator: "/").map(String.init)
        guard parts.count == 2, var s = store.load(parts[0], parts[1]) else { return }
        let json = (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
        let scan = json["scan"] as? [String: Any]

        if s.state == .canceled {
            // A late answer to the upload itself isn't an answer to the cancellation, which is on its way.
            if let method, method != "DELETE" { return }
            if (200..<300).contains(status) || status == 404 { store.remove(s.userId, s.id) } else { again(&s) }
            return
        }
        if checking {
            guard let scan, let now = scan["status"] as? String else {
                if status == 404 { store.remove(s.userId, s.id); onChange?() } else { check(s) }
                return
            }
            if now == "queued" || now == "processing" { return check(s) }
            announce(s, json)
            Task { try? await TodayStore.refresh() } // the widgets show the new meal too
            onChange?()
            return
        }
        // The same photo can be sent twice. Once the server has it, a late failure of the other copy means nothing.
        guard s.state != .sent else { return }
        switch status {
        case 200..<300:
            s.state = .sent
            s.code = nil
            s.message = nil
            // One photo stays for the card until the result is on screen.
            for i in 1..<max(s.photos, 1) { try? FileManager.default.removeItem(at: store.photo(s, i)) }
            try? FileManager.default.removeItem(at: store.body(s))
            update(s)
            check(s)
        case 401:
            // The key was turned off, for example by signing out elsewhere. Wait for this person to sign in again.
            if DeviceKey.load()?.user == s.userId { DeviceKey.save(nil) }
            s.code = "auth"
            update(s)
        case 400..<429 where !failed:
            s.state = .failed
            s.code = json["code"] as? String ?? "refused"
            s.message = json["error"] as? String ?? "This scan couldn't be sent."
            update(s)
        default: again(&s)
        }
    }

    private func again(_ s: inout QueuedScan) {
        s.tries += 1
        try? store.save(s)
        retryAt[s.id] = Date(timeIntervalSinceNow: min(300, 3 * pow(2, Double(min(s.tries, 7)))))
        send(s)
        onChange?()
    }

    /// The server's push normally does this. Without one, the phone tells the person itself, if they're away.
    private func announce(_ s: QueuedScan, _ json: [String: Any]) {
        guard json["push"] as? Bool != true, UIApplication.shared.applicationState != .active, let n = json["notification"] as? [String: Any], let title = n["title"] as? String else { return }
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = n["body"] as? String ?? ""
        content.sound = .default
        content.threadIdentifier = "scans"
        content.userInfo = ["url": n["url"] as? String ?? "/", "scan": s.id]
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: s.id, content: content, trigger: nil))
    }
}

extension ScanQueue: URLSessionDataDelegate, URLSessionDownloadDelegate {
    nonisolated func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        MainActor.assumeIsolated { received[dataTask.taskIdentifier, default: Data()].append(data) }
    }

    nonisolated func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        let data = (try? Data(contentsOf: location)) ?? Data()
        MainActor.assumeIsolated { received[downloadTask.taskIdentifier] = data }
    }

    nonisolated func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        MainActor.assumeIsolated {
            let data = received.removeValue(forKey: task.taskIdentifier) ?? Data()
            if (error as? URLError)?.code == .cancelled {
                // Force-quitting the app cancels its uploads; they start again at the next launch.
                return
            }
            finished(task.taskDescription, status: (task.response as? HTTPURLResponse)?.statusCode ?? 0, data: data, failed: error != nil, checking: task is URLSessionDownloadTask, method: task.originalRequest?.httpMethod)
        }
    }

    nonisolated func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        MainActor.assumeIsolated {
            backgroundDone?()
            backgroundDone = nil
        }
    }
}
