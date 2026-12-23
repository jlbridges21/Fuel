@testable import App
import SwiftUI
import WidgetKit
import XCTest

final class TodayTests: XCTestCase {
    private let chicago = TimeZone(identifier: "America/Chicago")!

    private func numbers(_ change: (inout TodayNumbers) -> Void = { _ in }) -> TodayNumbers {
        var n = TodayNumbers(date: "2026-03-07", timezone: "America/Chicago", units: "imperial", calories: 1500, calorieTarget: 2350, baseCalorieTarget: 2200, protein: 90, proteinTarget: 150, waterMl: 710)
        change(&n)
        return n
    }

    private func at(_ iso: String) -> Date { HealthMap.date(iso)! }

    func testReadsWhatTheServerSends() throws {
        let json = #"{"date":"2026-03-07","timezone":"America/Chicago","units":"metric","calories":10,"calorieTarget":null,"baseCalorieTarget":null,"protein":0,"proteinTarget":null,"waterMl":0}"#
        let n = try JSONDecoder().decode(TodayNumbers.self, from: Data(json.utf8))
        XCTAssertNil(n.caloriesLeft)
        XCTAssertEqual(calories(n), "10 cal eaten")
        XCTAssertEqual(n.waterText, "0 ml")
    }

    func testSameDayKeepsNumbers() {
        XCTAssertEqual(numbers().at(at("2026-03-08T05:59:00Z")), numbers()) // 11:59 PM in Chicago
        XCTAssertEqual(numbers().caloriesLeft, 850)
    }

    func testMidnightStartsAFreshDayWithoutYesterdaysExercise() {
        let n = numbers().at(at("2026-03-08T06:00:00Z"))
        XCTAssertEqual(n.date, "2026-03-08")
        XCTAssertEqual(n.calories, 0)
        XCTAssertEqual(n.caloriesLeft, 2200)
        XCTAssertEqual(n.proteinLeft, 150)
        XCTAssertEqual(n.waterMl, 0)
    }

    func testMidnightFollowsThePersonsTimeZoneAndDaylightSaving() {
        // The clocks go forward on March 8, 2026: that day is 23 hours long.
        XCTAssertEqual(numbers().nextMidnight(after: at("2026-03-07T20:00:00Z")), at("2026-03-08T06:00:00Z"))
        XCTAssertEqual(numbers().nextMidnight(after: at("2026-03-08T12:00:00Z")), at("2026-03-09T05:00:00Z"))
        XCTAssertEqual(numbers { $0.timezone = "Asia/Tokyo" }.nextMidnight(after: at("2026-03-07T20:00:00Z")), at("2026-03-08T15:00:00Z"))
    }

    /// After flying west the server's day can be ahead of the phone's. Nothing is wiped.
    func testDayBehindKeepsNumbers() { XCTAssertEqual(numbers { $0.date = "2026-03-09" }.at(at("2026-03-08T12:00:00Z")).calories, 1500) }

    func testTimelineHasMidnightAndStaleMoments() {
        let now = at("2026-03-08T02:00:00Z") // 8 PM
        let t = TodayEntry.timeline(SavedToday(userId: "a", at: now, numbers: numbers()), signedIn: true, now: now)
        XCTAssertEqual(t.entries.map(\.date), [now, at("2026-03-08T06:00:00Z"), now + 6 * 3600 + 1])
        guard case .numbers(let first, _, let stale) = t.entries[0].state, case .numbers(let fresh, _, _) = t.entries[1].state, case .numbers(_, _, let old) = t.entries[2].state else { return XCTFail() }
        XCTAssertEqual(first.calories, 1500)
        XCTAssertFalse(stale)
        XCTAssertEqual(fresh.calories, 0)
        XCTAssertTrue(old)
    }

    func testSignedOutNeverShowsNumbers() {
        let saved = SavedToday(userId: "a", at: .now, numbers: numbers())
        XCTAssertEqual(TodayState.now(saved, signedIn: false), .signedOut)
        XCTAssertEqual(TodayState.now(nil, signedIn: true), .waiting)
    }

    func testWords() {
        XCTAssertEqual(calories(numbers()), "850 cal left")
        XCTAssertEqual(calories(numbers { $0.calories = 2470 }), "120 cal over")
        XCTAssertEqual(protein(numbers()), "60 g protein left")
        XCTAssertEqual(protein(numbers { $0.protein = 160 }), "Protein goal met")
        XCTAssertEqual(DescribeMealIntent.left(-5), "You're 5 calories over today")
    }

    /// Only the signed-in person's numbers are ever read back.
    func testAnotherPersonsNumbersAreIgnored() {
        let context = AppContext.load(), today = TodayStore.load()
        defer { AppContext.save(context); TodayStore.save(today) }
        AppContext.save(AppContext(userId: "one", timezone: "UTC", units: "metric", maxPhotos: 3, photo: true, label: true, text: true))
        TodayStore.save(SavedToday(userId: "two", at: .now, numbers: numbers()))
        XCTAssertNil(TodayStore.load())
        TodayStore.save(SavedToday(userId: "one", at: .now, numbers: numbers()))
        XCTAssertEqual(TodayStore.load()?.numbers, numbers())
    }

    /// Draws every state at every size, to look at. Set WIDGET_PICTURES to a folder to keep them.
    @MainActor func testEveryStateDraws() throws {
        let now = Date.now
        let states: [(String, TodayState)] = [
            ("normal", .numbers(numbers(), updated: now, stale: false)),
            ("over", .numbers(numbers { $0.calories = 2890; $0.protein = 171 }, updated: now, stale: false)),
            ("nogoal", .numbers(numbers { $0.calorieTarget = nil; $0.proteinTarget = nil; $0.calories = 11234 }, updated: now, stale: false)),
            ("stale", .numbers(numbers(), updated: now - 30000, stale: true)),
            ("signedout", .signedOut), ("waiting", .waiting),
        ]
        let sizes: [(WidgetFamily, CGSize)] = [(.systemSmall, .init(width: 164, height: 164)), (.systemMedium, .init(width: 350, height: 164)), (.accessoryRectangular, .init(width: 172, height: 76)), (.accessoryCircular, .init(width: 76, height: 76))]
        let folder = ProcessInfo.processInfo.environment["WIDGET_PICTURES"].map { URL(fileURLWithPath: $0) }
        for scheme in [ColorScheme.light, .dark] {
            let grid = Grid(horizontalSpacing: 14, verticalSpacing: 14) {
                ForEach(states, id: \.0) { _, state in
                    GridRow {
                        ForEach(sizes, id: \.0) { family, size in
                            TodayView(state: state, family: family)
                                .padding(size.height > 100 ? 16 : 4)
                                .frame(width: size.width, height: size.height)
                                .background(scheme == .dark ? Color(uiColor: UIColor(hex: 0x111827)) : .white, in: .rect(cornerRadius: 22))
                        }
                    }
                }
            }
            .padding(14).background(.gray).environment(\.colorScheme, scheme)
            let r = ImageRenderer(content: grid)
            r.scale = 2
            let image = try XCTUnwrap(r.uiImage)
            if let folder { try image.pngData()!.write(to: folder.appendingPathComponent("widgets-\(scheme == .dark ? "dark" : "light").png")) }
        }
    }
}
