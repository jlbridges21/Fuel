import Foundation
import HealthKit

/// Each thing the person can turn on or off by itself.
enum HealthKind: String, Codable, CaseIterable {
    case readWeight, readWorkouts, readSteps, readEnergy, writeMeals, writeWater, writeWeight
    var reads: Bool { rawValue.hasPrefix("read") }

    var readType: HKObjectType? {
        switch self {
        case .readWeight: HKQuantityType(.bodyMass)
        case .readWorkouts: HKObjectType.workoutType()
        case .readSteps: HKQuantityType(.stepCount)
        case .readEnergy: HKQuantityType(.activeEnergyBurned)
        default: nil
        }
    }

    var writeTypes: [HKSampleType] {
        switch self {
        case .writeMeals: HealthMap.nutrients.map { HKQuantityType($0.type) }
        case .writeWater: [HKQuantityType(.dietaryWater)]
        case .writeWeight: [HKQuantityType(.bodyMass)]
        default: []
        }
    }
}

/// How Point & Eat's data and Apple Health's line up. No queries here, so it can be tested on its own.
enum HealthMap {
    static let nutrients: [(key: String, type: HKQuantityTypeIdentifier, unit: HKUnit)] = [
        ("calories", .dietaryEnergyConsumed, .kilocalorie()),
        ("protein_g", .dietaryProtein, .gram()),
        ("carbs_g", .dietaryCarbohydrates, .gram()),
        ("fat_g", .dietaryFatTotal, .gram()),
        ("fiber_g", .dietaryFiber, .gram()),
        ("sugar_g", .dietarySugar, .gram()),
        ("sat_fat_g", .dietaryFatSaturated, .gram()),
        ("sodium_mg", .dietarySodium, .gramUnit(with: .milli)),
        ("cholesterol_mg", .dietaryCholesterol, .gramUnit(with: .milli)),
    ]

    /// Marks a sample as ours: the id of the meal, glass of water or weigh-in it came from.
    static let idKey = HKMetadataKeyExternalUUID

    struct Item: Decodable {
        let kind: String
        let id: String
        let deleted: Bool
        let at: String?
        let name: String?
        let values: [String: Double]?

        var switchedBy: HealthKind? { ["meal": .writeMeals, "water": .writeWater, "weight": .writeWeight][kind] }
    }

    /// What to save for one item. Empty when there's nothing worth writing.
    static func samples(for item: Item) -> [HKObject] {
        guard !item.deleted, let at = item.at.flatMap(date), let values = item.values else { return [] }
        var meta: [String: Any] = [idKey: item.id]
        func quantity(_ type: HKQuantityTypeIdentifier, _ unit: HKUnit, _ value: Double) -> HKQuantitySample {
            HKQuantitySample(type: HKQuantityType(type), quantity: HKQuantity(unit: unit, doubleValue: value), start: at, end: at, metadata: meta)
        }
        switch item.kind {
        case "meal":
            if let name = item.name { meta[HKMetadataKeyFoodType] = name }
            let parts = nutrients.compactMap { n in values[n.key].map { quantity(n.type, n.unit, max(0, $0)) } }
            guard !parts.isEmpty else { return [] }
            return [HKCorrelation(type: HKCorrelationType(.food), start: at, end: at, objects: Set(parts), metadata: meta)]
        case "water":
            guard let ml = values["ml"], ml > 0 else { return [] }
            return [quantity(.dietaryWater, .literUnit(with: .milli), ml)]
        case "weight":
            guard let kg = values["kg"], kg > 0 else { return [] }
            meta[HKMetadataKeyWasUserEntered] = true
            return [quantity(.bodyMass, .gramUnit(with: .kilo), kg)]
        default: return []
        }
    }

    /// Everything that may hold samples for one item, to clear before writing it again.
    static func types(for item: Item) -> [HKObjectType] {
        guard let kind = item.switchedBy else { return [] }
        return (item.kind == "meal" ? [HKCorrelationType(.food)] : []) + kind.writeTypes
    }

    static func activity(_ t: HKWorkoutActivityType) -> String {
        switch t {
        case .running, .wheelchairRunPace: "running"
        case .walking, .wheelchairWalkPace: "walking"
        case .traditionalStrengthTraining, .functionalStrengthTraining, .coreTraining: "strength"
        case .cycling, .handCycling: "cycling"
        case .swimming: "swimming"
        case .hiking: "hiking"
        case .highIntensityIntervalTraining, .crossTraining, .mixedCardio: "hiit"
        case .elliptical: "elliptical"
        case .rowing: "rowing"
        case .basketball, .soccer, .tennis, .volleyball, .baseball, .softball, .americanFootball, .badminton, .boxing, .cricket, .golf, .handball, .hockey, .lacrosse, .martialArts, .kickboxing, .pickleball, .racquetball, .rugby, .squash, .tableTennis, .waterPolo, .discSports, .fencing, .wrestling, .climbing, .skatingSports, .downhillSkiing, .crossCountrySkiing, .snowboarding, .surfingSports: "sports"
        default: "other"
        }
    }

    static func weight(_ s: HKQuantitySample) -> [String: Any] {
        ["id": s.uuid.uuidString.lowercased(), "at": LocalDay.iso(s.startDate), "kg": s.quantity.doubleValue(for: .gramUnit(with: .kilo))]
    }

    static func workout(_ w: HKWorkout) -> [String: Any] {
        let minutes = w.duration / 60
        let kcal = w.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie())
        let distance = [HKQuantityTypeIdentifier.distanceWalkingRunning, .distanceCycling, .distanceSwimming].lazy
            .compactMap { w.statistics(for: HKQuantityType($0))?.sumQuantity()?.doubleValue(for: .meterUnit(with: .kilo)) }.first
        return [
            "id": w.uuid.uuidString.lowercased(),
            "activity": activity(w.workoutActivityType),
            "start": LocalDay.iso(w.startDate),
            "duration_min": minutes > 0 && minutes <= 1440 ? minutes : NSNull(),
            "distance_km": distance ?? NSNull() as Any,
            "active_kcal": kcal ?? NSNull() as Any,
            "from": w.sourceRevision.source.bundleIdentifier,
        ]
    }

    /// Strava's own rules keep its data out of AI, so it only comes in through the Strava connection.
    static func isStrava(_ bundle: String) -> Bool { bundle.lowercased().hasPrefix("com.strava.") }

    static func date(_ iso: String) -> Date? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: iso) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: iso)
    }
}

/// What this person switched on here, and how far each direction has got. No health data in it.
struct HealthState: Codable, Equatable {
    var on: Set<HealthKind> = []
    /// The server knows this iPhone reads Health directly.
    var connected = false
    /// Weigh-ins and workouts from this date on are read.
    var from: Date = .now
    var anchors: [String: Data] = [:]
    /// Days up to here have been sent; the last few are sent again, since a watch can deliver late.
    var daysSent: Date?
    /// Our own changes up to here have been written.
    var written: String?
    var lastSync: Date?

    static func file(_ user: String) -> URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Health/\(user).json")
    }

    static func load(_ user: String) -> HealthState {
        (try? Data(contentsOf: file(user))).flatMap { try? JSONDecoder().decode(HealthState.self, from: $0) } ?? HealthState()
    }

    func save(_ user: String) {
        let url = Self.file(user)
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? JSONEncoder().encode(self).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    /// Apply the person's choices, forgetting progress for anything newly turned on so it starts complete.
    mutating func choose(_ kinds: Set<HealthKind>, now: Date = .now, calendar: Calendar = .current) {
        let added = kinds.subtracting(on)
        if !kinds.contains(where: \.reads) { connected = false; anchors = [:]; daysSent = nil }
        if added.contains(.readWeight) { anchors["weight"] = nil }
        if added.contains(.readWorkouts) { anchors["workouts"] = nil }
        if added.contains(.readSteps) || added.contains(.readEnergy) { daysSent = nil }
        if !on.contains(where: \.reads) { from = calendar.date(byAdding: .day, value: -90, to: calendar.startOfDay(for: now))! }
        // Start with today's food. Older days may already be in Health from another app.
        if added.contains(where: { !$0.reads }) { written = LocalDay.iso(calendar.startOfDay(for: now)) }
        on = kinds
    }

    func firstDay(now: Date = .now, calendar: Calendar = .current) -> Date {
        let floor = calendar.date(byAdding: .day, value: -89, to: calendar.startOfDay(for: now))!
        guard let daysSent else { return floor }
        return max(floor, calendar.date(byAdding: .day, value: -3, to: calendar.startOfDay(for: daysSent))!)
    }
}
