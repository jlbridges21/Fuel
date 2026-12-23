import AppIntents
import Foundation

struct ScanFoodIntent: AppIntent {
    static let title: LocalizedStringResource = "Scan Food"
    static let description = IntentDescription("Opens the Point & Eat camera.")
    static let openAppWhenRun = true

    @MainActor func perform() async throws -> some IntentResult {
        AppLinks.scan()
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

    func perform() async throws -> some IntentResult & ProvidesDialog {
        .result(dialog: "\(try await WaterLog.add(amount))")
    }
}

struct DescribeMealIntent: AppIntent {
    static let title: LocalizedStringResource = "Log a Meal"
    static let description = IntentDescription("Describe what you ate and Point & Eat works out the calories and macros.")
    static let openAppWhenRun = false

    @Parameter(title: "What you ate", inputOptions: String.IntentInputOptions(capitalizationType: .sentences, multiline: true), requestValueDialog: "What did you eat?")
    var meal: String

    static var parameterSummary: some ParameterSummary { Summary("Log \(\.$meal)") }

    @MainActor func perform() async throws -> some IntentResult & ProvidesDialog {
        guard let context = AppContext.load() else { throw IntentProblem.signedOut }
        guard context.text else { throw IntentProblem.message("Logging by description is turned off right now.") }
        let words = meal.trimmingCharacters(in: .whitespacesAndNewlines)
        guard words.count > 1 else { throw $meal.needsValueError("What did you eat?") }
        // Saved on the phone first, like a photo, so it's never lost.
        let scan = QueuedScan(userId: context.userId, kind: "text", zone: context.zone, description: words)
        try ScanQueue.shared.add(scan, photos: [])
        guard ScanQueue.shared.online else { return .result(dialog: "Saved. I'll log it when you're back online.") }
        guard let done = await ScanQueue.shared.outcome(scan.id, within: 20) else { return .result(dialog: "Got it. It will be in your log in a moment.") }
        switch done["status"] as? String {
        case "done":
            let name = done["entry_name"] as? String ?? words
            guard let left = try? await TodayStore.refresh().caloriesLeft else { return .result(dialog: "Logged \(name).") }
            return .result(dialog: "Logged \(name). \(Self.left(left)).")
        case "no_food": return .result(dialog: "I couldn't tell what food that was. Try describing it again.")
        default:
            if done["code"] as? String == "ai_consent" { return .result(dialog: "It's saved. Open Point & Eat and allow AI to finish logging it.") }
            if done["code"] as? String == "ai_trial_ended" { return .result(dialog: "You've used your free scans. Open Point & Eat to log it another way.") }
            return .result(dialog: "That didn't work. It's saved in Point & Eat so you can try again.")
        }
    }

    static func left(_ n: Int) -> String { n >= 0 ? "You have \(n.formatted()) calories left today" : "You're \((-n).formatted()) calories over today" }
}

struct CaloriesLeftIntent: AppIntent {
    static let title: LocalizedStringResource = "Calories Left Today"
    static let description = IntentDescription("How many calories you have left today.")
    /// Personal numbers aren't read out while the phone is locked.
    static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    func perform() async throws -> some IntentResult & ReturnsValue<Int> & ProvidesDialog {
        let today = try await TodayAnswer.get()
        guard let left = today.caloriesLeft else {
            let eaten = Int(today.calories.rounded())
            return .result(value: eaten, dialog: "You've eaten \(eaten.formatted()) calories today. Set a goal in Point & Eat to see what's left.")
        }
        return .result(value: left, dialog: "\(DescribeMealIntent.left(left)).")
    }
}

struct ProteinLeftIntent: AppIntent {
    static let title: LocalizedStringResource = "Protein Left Today"
    static let description = IntentDescription("How much protein you have left today.")
    static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    func perform() async throws -> some IntentResult & ReturnsValue<Int> & ProvidesDialog {
        let today = try await TodayAnswer.get()
        let eaten = Int(today.protein.rounded())
        guard let left = today.proteinLeft else { return .result(value: eaten, dialog: "You've had \(eaten) grams of protein today. Set a goal in Point & Eat to see what's left.") }
        return .result(value: max(left, 0), dialog: left > 0 ? "You have \(left) grams of protein left today." : "You've reached your protein goal, with \(eaten) grams today.")
    }
}

private enum TodayAnswer {
    /// Fresh from the server, or the last known numbers when there's no connection.
    static func get() async throws -> TodayNumbers {
        do { return try await TodayStore.refresh() } catch PEClient.Failure.offline {
            guard let saved = TodayStore.load() else { throw IntentProblem.offline }
            return saved.numbers.at(.now)
        } catch PEClient.Failure.signedOut { throw IntentProblem.signedOut } catch PEClient.Failure.server(_, let m) { throw IntentProblem.message(m) }
    }
}

/// Ready to use in Siri, Spotlight, Shortcuts and the Action Button, with no setup.
struct PointEatShortcuts: AppShortcutsProvider {
    static let shortcutTileColor: ShortcutTileColor = .blue

    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: ScanFoodIntent(), phrases: ["Scan food with \(.applicationName)", "Scan my meal with \(.applicationName)", "Open the \(.applicationName) camera"], shortTitle: "Scan Food", systemImageName: "camera.viewfinder")
        AppShortcut(intent: DescribeMealIntent(), phrases: ["Log a meal in \(.applicationName)", "Log food in \(.applicationName)", "Tell \(.applicationName) what I ate"], shortTitle: "Log a Meal", systemImageName: "text.bubble")
        AppShortcut(intent: LogWaterIntent(), phrases: ["Log water in \(.applicationName)", "Add water to \(.applicationName)"], shortTitle: "Log Water", systemImageName: "drop.fill")
        AppShortcut(intent: CaloriesLeftIntent(), phrases: ["How many calories do I have left in \(.applicationName)", "Calories left in \(.applicationName)"], shortTitle: "Calories Left", systemImageName: "flame.fill")
        AppShortcut(intent: ProteinLeftIntent(), phrases: ["How much protein do I have left in \(.applicationName)", "Protein left in \(.applicationName)"], shortTitle: "Protein Left", systemImageName: "bolt.heart.fill")
    }
}
