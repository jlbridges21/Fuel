import Foundation
import WidgetKit

/// Today's numbers for widgets and Siri, as last heard from the server (src/lib/today-types.ts).
struct TodayNumbers: Codable, Equatable {
    var date: String
    var timezone: String
    var units: String
    var calories: Double
    var calorieTarget: Double?
    var baseCalorieTarget: Double?
    var protein: Double
    var proteinTarget: Double?
    var waterMl: Double

    var zone: TimeZone { TimeZone(identifier: timezone) ?? .current }

    /// These numbers as they should read at a moment: after the person's midnight, a new day has begun with nothing eaten.
    func at(_ moment: Date) -> TodayNumbers {
        let day = LocalDay.string(moment, in: zone)
        guard day > date else { return self }
        var n = self
        n.date = day
        n.calories = 0
        n.protein = 0
        n.waterMl = 0
        n.calorieTarget = baseCalorieTarget // yesterday's workouts don't earn food today
        return n
    }

    func nextMidnight(after moment: Date) -> Date {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zone
        return c.date(byAdding: .day, value: 1, to: c.startOfDay(for: moment))!
    }

    /// Negative when over the goal; nil without one.
    var caloriesLeft: Int? { calorieTarget.map { Int(($0 - calories).rounded()) } }
    var proteinLeft: Int? { proteinTarget.map { Int(($0 - protein).rounded()) } }
    var waterText: String { units == "metric" ? "\(Int(waterMl.rounded())) ml" : "\(Int((waterMl / 29.5735).rounded())) fl oz" }
}

struct SavedToday: Codable, Equatable {
    var userId: String
    var at: Date
    var numbers: TodayNumbers
}

/// Kept in the folder the app and its widgets share, readable while the phone is locked.
enum TodayStore {
    private static var file: URL? { PEConfig.sharedFolder?.appendingPathComponent("today.json") }

    /// Only ever the signed-in person's.
    static func load() -> SavedToday? {
        guard let file, let data = try? Data(contentsOf: file), let saved = try? JSONDecoder().decode(SavedToday.self, from: data), saved.userId == AppContext.load()?.userId else { return nil }
        return saved
    }

    static func save(_ value: SavedToday?) {
        guard let file else { return }
        if let value, let data = try? JSONEncoder().encode(value) {
            try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } else { try? FileManager.default.removeItem(at: file) }
    }

    static func clear() {
        save(nil)
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// Asks the server and redraws the widgets if something changed.
    @discardableResult
    static func refresh(redraw: Bool = true) async throws -> TodayNumbers {
        struct Answer: Decodable { let today: TodayNumbers }
        guard let user = AppContext.load()?.userId else { throw PEClient.Failure.signedOut }
        let numbers = try JSONDecoder().decode(Answer.self, from: await PEClient.send("/api/today")).today
        let before = load()
        guard AppContext.load()?.userId == user else { throw PEClient.Failure.signedOut }
        save(SavedToday(userId: user, at: .now, numbers: numbers))
        if redraw, before?.numbers != numbers { WidgetCenter.shared.reloadAllTimelines() }
        return numbers
    }
}

/// What a widget shows at one moment.
enum TodayState: Equatable {
    case signedOut
    /// Signed in, but nothing heard from the server yet.
    case waiting
    case numbers(TodayNumbers, updated: Date, stale: Bool)

    /// Old enough that the person should know. A fresh day starts from zero, which needs no update to be right.
    static let staleAfter: TimeInterval = 6 * 3600

    static func now(_ saved: SavedToday?, signedIn: Bool, at moment: Date = .now) -> TodayState {
        guard signedIn else { return .signedOut }
        guard let saved else { return .waiting }
        return .numbers(saved.numbers.at(moment), updated: saved.at, stale: moment.timeIntervalSince(saved.at) > staleAfter)
    }
}
