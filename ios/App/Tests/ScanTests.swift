@testable import App
import XCTest

/// Answers requests in place of the server.
final class FakeServer: URLProtocol {
    nonisolated(unsafe) static var answer: (URLRequest) -> (Int, String)? = { _ in nil }
    nonisolated(unsafe) static var seen: [(method: String, path: String, auth: String)] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        Self.seen.append((request.httpMethod ?? "", request.url?.path ?? "", request.value(forHTTPHeaderField: "Authorization") ?? ""))
        guard let (status, body) = Self.answer(request) else {
            client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet))
            return
        }
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

@MainActor
final class ScanTests: XCTestCase {
    private var store: ScanStore!
    private var context: AppContext?
    private var key: DeviceKey?
    private var queues: [ScanQueue] = []
    private let photo = Data([0xFF, 0xD8, 1, 2, 3])

    override func setUp() async throws {
        store = ScanStore(root: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString))
        context = AppContext.load()
        key = DeviceKey.load()
        DeviceKey.save(DeviceKey(user: "anna", key: "anna-key"))
        FakeServer.seen = []
        FakeServer.answer = { _ in nil }
    }

    override func tearDown() async throws {
        // A retry that's still waiting would otherwise arrive during the next test.
        queues.forEach { $0.close() }
        queues = []
        AppContext.save(context)
        DeviceKey.save(key)
        try? FileManager.default.removeItem(at: store.root)
    }

    private func queue() -> ScanQueue {
        let c = URLSessionConfiguration.ephemeral
        c.protocolClasses = [FakeServer.self]
        let q = ScanQueue(store: store, configuration: c)
        queues.append(q)
        return q
    }

    private func until(_ what: String, _ done: () -> Bool) async throws {
        for _ in 0..<60 where !done() { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertTrue(done(), what)
    }

    // MARK: Safekeeping

    func testPhotosSurviveARestartWithTheirDayAndTime() throws {
        let taken = Date(timeIntervalSince1970: 1_772_949_000) // March 7, 11:50 PM in Chicago
        let s = QueuedScan(userId: "anna", kind: "photo", capturedAt: taken, zone: TimeZone(identifier: "America/Chicago")!, photos: 2)
        try store.add(s, photos: [photo, photo])
        let again = ScanStore(root: store.root).all("anna")
        XCTAssertEqual(again.map(\.id), [s.id])
        XCTAssertEqual(again[0].localDate, "2026-03-07")
        XCTAssertEqual(again[0].timezone, "America/Chicago")
        XCTAssertEqual(try Data(contentsOf: store.photo(s, 1)), photo)
        // Sending tomorrow, or from another time zone, says the same.
        XCTAssertEqual(again[0].meta["local_date"] as? String, "2026-03-07")
        XCTAssertEqual(again[0].meta["captured_at"] as? String, LocalDay.iso(taken))
    }

    func testAHalfSavedScanIsIgnored() throws {
        let s = QueuedScan(userId: "anna", kind: "photo", photos: 1)
        try FileManager.default.createDirectory(at: store.folder("anna", s.id), withIntermediateDirectories: true)
        try photo.write(to: store.photo(s, 0)) // the app died before the record was written
        XCTAssertEqual(store.all("anna"), [])
    }

    func testUploadHoldsTheDetailsAndEveryPhoto() throws {
        let s = QueuedScan(userId: "anna", kind: "photo", description: " with rice ", photos: 2)
        try store.add(s, photos: [photo, photo])
        let text = String(decoding: try Data(contentsOf: store.writeBody(s)), as: UTF8.self)
        XCTAssertEqual(text.components(separatedBy: "name=\"photo\"").count, 3)
        XCTAssertTrue(text.contains("\"id\":\"\(s.id)\""))
        XCTAssertTrue(text.contains("\"with rice\""))
        XCTAssertTrue(text.hasSuffix("--\(ScanStore.boundary)--\r\n"))
    }

    // MARK: Sending

    func testOfflineWaitsThenSendsOnceUnderTheSameId() async throws {
        let q = queue()
        let s = QueuedScan(userId: "anna", kind: "photo", photos: 1)
        try q.add(s, photos: [photo])
        try await until("tried") { (self.store.load("anna", s.id)?.tries ?? 0) >= 1 }
        XCTAssertEqual(store.load("anna", s.id)?.state, .waiting)
        XCTAssertEqual(q.unsent("anna"), 1)

        // The app is restarted, and there's a connection.
        FakeServer.answer = { r in r.httpMethod == "POST" ? (200, "{}") : (200, #"{"scan":{"status":"done"}}"#) }
        let later = queue()
        later.sendAll()
        try await until("sent") { self.store.load("anna", s.id)?.state == .sent }
        XCTAssertEqual(later.unsent("anna"), 0)
        XCTAssertEqual(later.list("anna").map(\.id), [s.id])
        later.settled("anna", s.id)
        XCTAssertEqual(later.list("anna"), [])
    }

    func testNeverSentWithAnotherPersonsKey() async throws {
        try store.add(QueuedScan(userId: "anna", kind: "photo", photos: 1), photos: [photo])
        DeviceKey.save(DeviceKey(user: "ben", key: "ben-key"))
        FakeServer.answer = { _ in (200, "{}") }
        let q = queue()
        q.sendAll()
        try q.add(QueuedScan(userId: "anna", kind: "text", description: "toast"), photos: [])
        try await Task.sleep(for: .milliseconds(500))
        XCTAssertTrue(FakeServer.seen.isEmpty, "\(FakeServer.seen)")
        XCTAssertEqual(q.unsent("anna"), 2) // still safe for when they're back
        XCTAssertEqual(q.list("ben"), [])
    }

    func testARefusalStopsAndKeepsThePhoto() throws {
        let q = queue()
        let s = QueuedScan(userId: "anna", kind: "photo", photos: 1)
        try store.add(s, photos: [photo])
        q.finished("anna/\(s.id)", status: 403, data: Data(#"{"error":"Allow AI first","code":"ai_consent"}"#.utf8), failed: false, checking: false)
        let now = store.load("anna", s.id)!
        XCTAssertEqual(now.state, .failed)
        XCTAssertEqual(now.code, "ai_consent")
        XCTAssertNoThrow(try Data(contentsOf: store.photo(s, 0)))
    }

    func testALateFailureOfASecondCopyChangesNothing() throws {
        let q = queue()
        let s = QueuedScan(userId: "anna", kind: "photo", photos: 2)
        try store.add(s, photos: [photo, photo])
        q.finished("anna/\(s.id)", status: 202, data: Data("{}".utf8), failed: false, checking: false, method: "POST")
        for status in [400, 500, 0] { q.finished("anna/\(s.id)", status: status, data: Data(), failed: status == 0, checking: false, method: "POST") }
        XCTAssertEqual(store.load("anna", s.id)?.state, .sent)
    }

    func testOnlyTheCancellationsOwnAnswerEndsIt() throws {
        let q = queue()
        let s = QueuedScan(userId: "anna", kind: "photo", photos: 1)
        try store.add(s, photos: [photo])
        q.cancel("anna", s.id)
        q.finished("anna/\(s.id)", status: 202, data: Data("{}".utf8), failed: false, checking: false, method: "POST")
        XCTAssertEqual(store.load("anna", s.id)?.state, .canceled) // still to be told to the server
        q.finished("anna/\(s.id)", status: 200, data: Data("{}".utf8), failed: false, checking: false, method: "DELETE")
        XCTAssertNil(store.load("anna", s.id))
    }

    func testWorkForOnePersonNeverRunsAsAnother() {
        AppContext.save(AppContext(userId: "anna", timezone: "UTC", units: "metric", maxPhotos: 5, photo: true, label: true, text: true))
        XCTAssertNoThrow(try PEClient.request("/api/today", user: "anna"))
        XCTAssertThrowsError(try PEClient.request("/api/today", user: "ben"))
    }

    func testAServerErrorIsTriedAgain() throws {
        let q = queue()
        let s = QueuedScan(userId: "anna", kind: "photo", photos: 1)
        try store.add(s, photos: [photo])
        for status in [500, 503, 429, 0] { q.finished("anna/\(s.id)", status: status, data: Data(), failed: status == 0, checking: false) }
        XCTAssertEqual(store.load("anna", s.id)?.state, .waiting)
        XCTAssertEqual(store.load("anna", s.id)?.tries, 4)
    }

    func testDescribeInsteadKeepsTheIdAndDropsThePhotoFromTheUpload() async throws {
        let q = queue()
        let s = QueuedScan(userId: "anna", kind: "photo", photos: 1)
        try q.add(s, photos: [photo])
        q.describe("anna", s.id, "two eggs")
        let now = store.load("anna", s.id)!
        XCTAssertEqual(now.kind, "text")
        XCTAssertFalse(String(decoding: try Data(contentsOf: store.writeBody(now)), as: UTF8.self).contains("name=\"photo\""))
    }

    func testCancelHidesAtOnceAndTellsTheServer() async throws {
        let q = queue()
        let s = QueuedScan(userId: "anna", kind: "photo", photos: 1)
        try q.add(s, photos: [photo])
        try await until("tried") { !FakeServer.seen.isEmpty }
        FakeServer.answer = { _ in (200, "{}") }
        q.cancel("anna", s.id)
        XCTAssertEqual(q.list("anna"), [])
        XCTAssertEqual(q.unsent("anna"), 0)
        XCTAssertThrowsError(try Data(contentsOf: store.photo(s, 0)))
        try await until("withdrawn") { self.store.load("anna", s.id) == nil }
        XCTAssertEqual(FakeServer.seen.last?.method, "DELETE")
    }

    func testSigningOutErasesOnlyThatPerson() throws {
        let q = queue()
        try store.add(QueuedScan(userId: "anna", kind: "photo", photos: 1), photos: [photo])
        try store.add(QueuedScan(userId: "ben", kind: "photo", photos: 1), photos: [photo])
        q.erase("anna")
        XCTAssertEqual(store.all("anna"), [])
        XCTAssertEqual(store.all("ben").count, 1)
    }
}
