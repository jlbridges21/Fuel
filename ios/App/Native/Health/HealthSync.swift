import Foundation
import HealthKit
import UIKit

/**
 Keeps Apple Health and Point & Eat in step, in both directions, without the
 pages. iOS wakes the app when new health data arrives; each run sends only
 what changed and moves its bookmarks only after the server has it, so a run
 that's cut short is simply repeated.
 */
@MainActor
final class HealthSync {
    static let shared = HealthSync()
    static var available: Bool { HKHealthStore.isHealthDataAvailable() }

    private let store = HKHealthStore()
    private var observers: [HKObserverQuery] = []
    private var watching: Set<HealthKind> = []
    private var running: Task<Void, Error>?
    private(set) var lastError: String?
    var onChange: (() -> Void)?
    /// Something new may be on the server.
    var onImport: (() -> Void)?

    private var user: String? { AppContext.load()?.userId }

    // MARK: Choices

    func state(_ user: String) -> HealthState { HealthState.load(user) }

    /// Things iOS will not let us write. Reading is different: Apple never says whether it was allowed.
    func refused(_ kinds: Set<HealthKind>) -> [HealthKind] {
        kinds.filter { k in !k.reads && !k.writeTypes.isEmpty && k.writeTypes.allSatisfy { store.authorizationStatus(for: $0) == .sharingDenied } }
    }

    func choose(_ user: String, _ kinds: Set<HealthKind>) async throws {
        let share = Set(kinds.flatMap(\.writeTypes))
        let read = Set(kinds.compactMap(\.readType))
        // Shows Apple's sheet only for things that were never asked about.
        if !kinds.isEmpty { try await store.requestAuthorization(toShare: share, read: read) }
        var s = state(user)
        s.choose(kinds)
        s.save(user)
        watch()
        onChange?()
        sync()
    }

    // MARK: Waking up

    /// Called at every launch, including launches in the background, and when choices change.
    func watch() {
        guard Self.available, let user else { return stop() }
        let kinds = state(user).on.filter(\.reads)
        guard kinds != watching else { return }
        stop()
        watching = kinds
        for kind in kinds {
            guard let type = kind.readType as? HKSampleType else { continue }
            let q = HKObserverQuery(sampleType: type, predicate: nil) { [weak self] _, done, error in
                Task { @MainActor in
                    if error == nil { try? await self?.sync().value }
                    done()
                }
            }
            store.execute(q)
            observers.append(q)
            store.enableBackgroundDelivery(for: type, frequency: kind == .readWeight || kind == .readWorkouts ? .immediate : .hourly) { _, _ in }
        }
    }

    /// Signed out or everything turned off.
    func stop() {
        observers.forEach(store.stop)
        observers = []
        if !watching.isEmpty { store.disableAllBackgroundDelivery { _, _ in } }
        watching = []
    }

    // MARK: Syncing

    /// Several reasons to sync often arrive at once; they queue up behind each other.
    @discardableResult
    func sync() -> Task<Void, Error> {
        let before = running
        let task = Task { @MainActor in
            _ = try? await before?.value
            guard Self.available, let user = self.user else { return }
            var background = UIBackgroundTaskIdentifier.invalid
            background = UIApplication.shared.beginBackgroundTask { UIApplication.shared.endBackgroundTask(background) }
            defer { UIApplication.shared.endBackgroundTask(background) }
            do {
                try await self.bringIn(user)
                try await self.writeOut(user)
                self.lastError = nil
                var s = self.state(user)
                if !s.on.isEmpty { s.lastSync = .now; s.save(user) }
            } catch let e as HKError where e.code == .errorDatabaseInaccessible {
                // The phone is locked. iOS wakes us again once it isn't.
            } catch {
                self.lastError = Self.explain(error)
                self.onChange?()
                throw error
            }
            self.onChange?()
        }
        running = task
        return task
    }

    private static func explain(_ e: Error) -> String {
        switch e {
        case PEClient.Failure.offline: "No connection. We'll try again soon."
        case PEClient.Failure.signedOut: "Open Point & Eat to finish connecting."
        case PEClient.Failure.server(_, let message): message
        default: "Apple Health didn't answer. We'll try again soon."
        }
    }

    /// Apple Health to Point & Eat.
    private func bringIn(_ user: String) async throws {
        var s = state(user)
        guard s.on.contains(where: \.reads) else { return }
        var body: [String: Any] = ["connect": !s.connected, "timezone": TimeZone.current.identifier, "snapshot_at": LocalDay.iso(.now)]
        let snapshot = Date.now
        var deleted: [String] = []

        // Never read back what Point & Eat wrote itself.
        let notOurs = NSCompoundPredicate(notPredicateWithSubpredicate: HKQuery.predicateForObjects(from: HKSource.default()))
        let recent = HKQuery.predicateForSamples(withStart: s.from, end: nil)
        let wanted = NSCompoundPredicate(andPredicateWithSubpredicates: [notOurs, recent])

        if s.on.contains(.readWeight) {
            let r = try await HKAnchoredObjectQueryDescriptor(predicates: [.quantitySample(type: HKQuantityType(.bodyMass), predicate: wanted)], anchor: s.anchor("weight"), limit: 500).result(for: store)
            body["weights"] = r.addedSamples.map(HealthMap.weight)
            deleted += r.deletedObjects.map { $0.uuid.uuidString.lowercased() }
            s.setAnchor("weight", r.newAnchor)
        }
        if s.on.contains(.readWorkouts) {
            let r = try await HKAnchoredObjectQueryDescriptor(predicates: [.workout(wanted)], anchor: s.anchor("workouts"), limit: 500).result(for: store)
            body["workouts"] = r.addedSamples.filter { !HealthMap.isStrava($0.sourceRevision.source.bundleIdentifier) }.map(HealthMap.workout)
            deleted += r.deletedObjects.map { $0.uuid.uuidString.lowercased() }
            s.setAnchor("workouts", r.newAnchor)
        }
        var days: [String: [String: Any]] = [:]
        if s.on.contains(.readSteps) { try await addDays(.stepCount, .count(), "steps", from: s.firstDay(), into: &days) }
        if s.on.contains(.readEnergy) { try await addDays(.activeEnergyBurned, .kilocalorie(), "active_kcal", from: s.firstDay(), into: &days) }
        body["days"] = days.sorted { $0.key < $1.key }.map { $0.value.merging(["date": $0.key]) { a, _ in a } }
        body["deleted"] = Array(deleted.prefix(1000))

        let answer: Data
        do { answer = try await PEClient.send("/api/health/native", method: "POST", json: body, user: user) } catch PEClient.Failure.server(409, _) {
            // Disconnected on the website or another phone. Respect that here too.
            s = state(user)
            s.choose(s.on.filter { !$0.reads })
            s.save(user)
            watch()
            return
        }
        // Choices may have changed while the request was on its way; don't undo them.
        var now = state(user)
        guard now.on == s.on else { return }
        now.connected = true
        now.anchors = s.anchors
        now.daysSent = snapshot
        now.save(user)
        let counts = try? JSONSerialization.jsonObject(with: answer) as? [String: Any]
        if (counts?["records"] as? Int ?? 0) + (counts?["removed"] as? Int ?? 0) > 0 {
            onImport?()
            _ = try? await TodayStore.refresh()
        }
    }

    private func addDays(_ id: HKQuantityTypeIdentifier, _ unit: HKUnit, _ key: String, from: Date, into days: inout [String: [String: Any]]) async throws {
        let type = HKQuantityType(id)
        let sources = try await HKSourceQueryDescriptor(predicate: .quantitySample(type: type)).result(for: store)
        let allowed = Set(sources.filter { $0 != .default() && !HealthMap.isStrava($0.bundleIdentifier) })
        guard !allowed.isEmpty else { return }
        let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [HKQuery.predicateForSamples(withStart: from, end: nil), HKQuery.predicateForObjects(from: allowed)])
        // Apple adds up phone and watch without counting anything twice.
        let result = try await HKStatisticsCollectionQueryDescriptor(predicate: .quantitySample(type: type, predicate: predicate), options: .cumulativeSum, anchorDate: Calendar.current.startOfDay(for: from), intervalComponents: DateComponents(day: 1)).result(for: store)
        for stat in result.statistics() {
            guard let sum = stat.sumQuantity()?.doubleValue(for: unit) else { continue }
            days[LocalDay.string(stat.startDate), default: [:]][key] = sum.rounded()
        }
    }

    /// Point & Eat to Apple Health: new, edited and deleted entries, wherever they were made.
    private func writeOut(_ user: String) async throws {
        struct Page: Decodable { let items: [HealthMap.Item]; let cursor: String; let more: Bool }
        while true {
            let s = state(user)
            guard s.on.contains(where: { !$0.reads }), let since = s.written, let query = since.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else { return }
            let page = try JSONDecoder().decode(Page.self, from: await PEClient.send("/api/health/native?since=\(query)", user: user))
            for item in page.items {
                guard self.user == user else { return } // someone else signed in meanwhile
                guard let kind = item.switchedBy, s.on.contains(kind) else { continue }
                try await clear(item)
                let new = HealthMap.samples(for: item).compactMap(allowed)
                if !new.isEmpty {
                    do { try await store.save(new) } catch let e as HKError where e.code == .errorAuthorizationDenied || e.code == .errorAuthorizationNotDetermined { continue }
                }
            }
            var now = state(user)
            guard now.written == since else { continue } // choices changed meanwhile
            now.written = page.cursor
            now.save(user)
            if !page.more { return }
        }
    }

    /// In Apple's sheet a person can allow calories but not sodium. Write what's allowed.
    private func allowed(_ o: HKObject) -> HKObject? {
        func ok(_ t: HKObjectType) -> Bool { store.authorizationStatus(for: t) == .sharingAuthorized }
        guard let meal = o as? HKCorrelation else { return (o as? HKSample).flatMap { ok($0.sampleType) ? $0 : nil } }
        let parts = meal.objects.filter { ok($0.sampleType) }
        return parts.isEmpty ? nil : HKCorrelation(type: meal.correlationType, start: meal.startDate, end: meal.endDate, objects: parts, metadata: meal.metadata)
    }

    private func clear(_ item: HealthMap.Item) async throws {
        try await delete(HealthMap.types(for: item), HKQuery.predicateForObjects(withMetadataKey: HealthMap.idKey, operatorType: .equalTo, value: item.id))
    }

    /// Only ever removes samples this app wrote; iOS doesn't allow anything else.
    private func delete(_ types: [HKObjectType], _ predicate: NSPredicate) async throws {
        for t in types {
            do { _ = try await store.deleteObjects(of: t, predicate: predicate) } catch let e as HKError where [.errorAuthorizationDenied, .errorAuthorizationNotDetermined, .errorNoData, .errorInvalidArgument].contains(e.code) {}
        }
    }

    /// Take everything Point & Eat ever added back out of Apple Health.
    func removeWritten(_ user: String) async throws {
        let ours = HKQuery.predicateForObjects(from: HKSource.default())
        try await delete([HKCorrelationType(.food)] + HealthKind.allCases.flatMap(\.writeTypes), ours)
        var s = state(user)
        s.choose(s.on.filter(\.reads))
        s.save(user)
        onChange?()
    }
}

extension HealthState {
    func anchor(_ key: String) -> HKQueryAnchor? { anchors[key].flatMap { try? NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: $0) } }
    mutating func setAnchor(_ key: String, _ a: HKQueryAnchor?) { anchors[key] = a.flatMap { try? NSKeyedArchiver.archivedData(withRootObject: $0, requiringSecureCoding: true) } }
}
