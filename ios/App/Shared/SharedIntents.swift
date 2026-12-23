import AppIntents
import Foundation

/// Actions that widgets and Control Center can also use. The rest are in Native/Intents.
struct ScanFoodIntent: AppIntent {
    static let title: LocalizedStringResource = "Scan Food"
    static let description = IntentDescription("Opens the Point & Eat camera.")
    static let openAppWhenRun = true

    @MainActor func perform() async throws -> some IntentResult {
        #if !WIDGETS
        AppLinks.scan() // iOS always runs this one inside the app
        #endif
        return .result()
    }
}

struct LogWaterIntent: AppIntent {
    static let title: LocalizedStringResource = "Log Water"
    static let description = IntentDescription("Adds water to today in Point & Eat.")
    static let openAppWhenRun = false

    @Parameter(title: "Amount", description: "Leave empty for one glass.")
    var amount: Measurement<UnitVolume>?

    static var parameterSummary: some ParameterSummary { Summary("Log \(\.$amount) of water") }

    init() {}

    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard let context = AppContext.load() else { throw IntentProblem.signedOut }
        let metric = context.units == "metric"
        let ml = amount.map { $0.converted(to: .milliliters).value } ?? (metric ? 250 : 8 * 29.5735)
        guard ml > 0, ml <= 5000 else { throw IntentProblem.amount }
        let zone = TimeZone(identifier: context.timezone) ?? .current
        try await IntentProblem.sending {
            // The same id on every try, so it's counted once.
            let body: [String: Any] = ["client_request_id": UUID().uuidString.lowercased(), "amount_ml": (ml * 10).rounded() / 10, "local_date": LocalDay.string(in: zone)]
            do { try await PEClient.send("/api/water", method: "POST", json: body) } catch PEClient.Failure.offline { try await PEClient.send("/api/water", method: "POST", json: body) }
        }
        let logged = metric ? "\(Int(ml.rounded())) milliliters" : "\(Int((ml / 29.5735).rounded())) ounces"
        guard let today = try? await TodayStore.refresh() else { return .result(dialog: "Logged \(logged) of water.") }
        return .result(dialog: "Logged \(logged) of water. That's \(today.waterText) today.")
    }
}

/// Spoken by Siri when something can't be done.
enum IntentProblem: Error, CustomLocalizedStringResourceConvertible {
    case signedOut, offline, amount, message(String)

    var localizedStringResource: LocalizedStringResource {
        switch self {
        case .signedOut: "Open Point & Eat and sign in first."
        case .offline: "I couldn't reach Point & Eat. Check your connection and try again."
        case .amount: "That amount doesn't look right. Try something like 8 ounces."
        case .message(let m): "\(m)"
        }
    }

    static func sending<T>(_ body: () async throws -> T) async throws -> T {
        do { return try await body() } catch PEClient.Failure.signedOut { throw IntentProblem.signedOut } catch PEClient.Failure.offline { throw IntentProblem.offline } catch PEClient.Failure.server(_, let m) { throw IntentProblem.message(m) }
    }
}
