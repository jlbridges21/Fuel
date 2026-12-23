@testable import App
import HealthKit
import XCTest

final class HealthTests: XCTestCase {
    private func item(_ json: String) throws -> HealthMap.Item { try JSONDecoder().decode(HealthMap.Item.self, from: Data(json.utf8)) }

    func testAMealBecomesOneFoodWithItsNutrients() throws {
        let i = try item(#"{"kind":"meal","id":"m1","deleted":false,"at":"2026-03-07T18:00:00.000Z","name":"Eggs","values":{"calories":200,"protein_g":14,"sodium_mg":300}}"#)
        let food = try XCTUnwrap(HealthMap.samples(for: i).first as? HKCorrelation)
        XCTAssertEqual(food.objects.count, 3)
        XCTAssertEqual(food.metadata?[HealthMap.idKey] as? String, "m1")
        let kcal = food.objects(for: HKQuantityType(.dietaryEnergyConsumed)).first as? HKQuantitySample
        XCTAssertEqual(kcal?.quantity.doubleValue(for: .kilocalorie()), 200)
        XCTAssertEqual(kcal?.metadata?[HealthMap.idKey] as? String, "m1") // so an edit or a delete can find it
    }

    func testDeletedAndEmptyItemsWriteNothing() throws {
        XCTAssertTrue(HealthMap.samples(for: try item(#"{"kind":"meal","id":"m1","deleted":true}"#)).isEmpty)
        XCTAssertTrue(HealthMap.samples(for: try item(#"{"kind":"water","id":"w","deleted":false,"at":"2026-03-07T18:00:00Z","values":{"ml":0}}"#)).isEmpty)
        // but what was there before is still cleared
        XCTAssertTrue(HealthMap.types(for: try item(#"{"kind":"meal","id":"m1","deleted":true}"#)).contains(HKCorrelationType(.food)))
    }

    func testUnits() throws {
        let water = HealthMap.samples(for: try item(#"{"kind":"water","id":"w","deleted":false,"at":"2026-03-07T18:00:00Z","values":{"ml":250}}"#)).first as? HKQuantitySample
        XCTAssertEqual(water!.quantity.doubleValue(for: .literUnit(with: .milli)), 250, accuracy: 0.001)
        let weight = HealthMap.samples(for: try item(#"{"kind":"weight","id":"k","deleted":false,"at":"2026-03-07T18:00:00Z","values":{"kg":80.5}}"#)).first as? HKQuantitySample
        XCTAssertEqual(weight!.quantity.doubleValue(for: .gramUnit(with: .kilo)), 80.5, accuracy: 0.001)
    }

    func testStravaStaysOut() {
        XCTAssertTrue(HealthMap.isStrava("com.strava.stravaride"))
        XCTAssertFalse(HealthMap.isStrava("com.garmin.connect.mobile"))
        XCTAssertFalse(HealthMap.isStrava("com.apple.health.123"))
    }

    func testTurningReadingOffForgetsProgressAndOnAgainStartsComplete() {
        var s = HealthState()
        s.choose([.readWeight, .readSteps])
        s.connected = true
        s.anchors["weight"] = Data([1])
        s.daysSent = .now
        s.choose([.readWeight, .readSteps, .readWorkouts])
        XCTAssertNotNil(s.anchors["weight"], "adding one type doesn't restart the others")
        s.choose([.writeMeals])
        XCTAssertFalse(s.connected)
        XCTAssertTrue(s.anchors.isEmpty)
        XCTAssertNil(s.daysSent)
    }

    func testOnlyNewFoodIsWrittenWhenTurnedOn() {
        var s = HealthState()
        let now = HealthMap.date("2026-03-07T18:00:00Z")!
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = .gmt
        s.choose([.writeMeals], now: now, calendar: utc)
        XCTAssertEqual(s.written.flatMap(HealthMap.date), HealthMap.date("2026-03-07T00:00:00Z"))
    }

    func testRecentDaysAreSentAgainButNeverMoreThanNinety() {
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = .gmt
        let now = HealthMap.date("2026-06-30T18:00:00Z")!
        var s = HealthState()
        XCTAssertEqual(s.firstDay(now: now, calendar: utc), HealthMap.date("2026-04-02T00:00:00Z"))
        s.daysSent = HealthMap.date("2026-06-29T10:00:00Z")
        XCTAssertEqual(s.firstDay(now: now, calendar: utc), HealthMap.date("2026-06-26T00:00:00Z"))
        s.daysSent = HealthMap.date("2025-01-01T10:00:00Z")
        XCTAssertEqual(s.firstDay(now: now, calendar: utc), HealthMap.date("2026-04-02T00:00:00Z"))
    }
}
