import AppIntents
import SwiftUI
import WidgetKit

@main
struct PointEatWidgets: WidgetBundle {
    var body: some Widget {
        TodayWidget()
        ScanWidget()
        if #available(iOS 18.0, *) {
            ScanControl()
            WaterControl()
        }
    }
}

// MARK: Data

struct TodayProvider: TimelineProvider {
    static let sample = TodayNumbers(date: "2026-01-01", timezone: "UTC", units: "imperial", calories: 1240, calorieTarget: 2200, baseCalorieTarget: 2200, protein: 82, proteinTarget: 150, waterMl: 0)

    func placeholder(in context: Context) -> TodayEntry { TodayEntry(date: .now, state: .numbers(Self.sample, updated: .now, stale: false)) }

    func getSnapshot(in context: Context, completion: @escaping (TodayEntry) -> Void) {
        let state = TodayState.now(TodayStore.load(), signedIn: AppContext.load() != nil)
        // The gallery shows what it could look like, not an empty box.
        if context.isPreview, case .numbers = state {} else if context.isPreview { return completion(placeholder(in: context)) }
        completion(TodayEntry(date: .now, state: state))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<TodayEntry>) -> Void) {
        Task {
            // The app keeps this current as you log. Ask only when it hasn't been open for a while.
            if AppContext.load() != nil, (TodayStore.load()?.at ?? .distantPast).timeIntervalSinceNow < -600 { _ = try? await TodayStore.refresh(redraw: false) }
            completion(TodayEntry.timeline(TodayStore.load(), signedIn: AppContext.load() != nil))
        }
    }
}

// MARK: Today

struct TodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "today", provider: TodayProvider()) { entry in
            TodayWidgetView(state: entry.state).containerBackground(for: .widget) { Color(uiColor: Brand.dynamic(0xFFFFFF, 0x111827)) }
        }
        .configurationDisplayName("Today")
        .description("Calories and protein left today, with one-tap scanning.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

/// The widget at whatever size the person chose.
private struct TodayWidgetView: View {
    let state: TodayState
    @Environment(\.widgetFamily) private var family
    var body: some View { TodayView(state: state, family: family) }
}

// MARK: Scan

struct ScanWidget: Widget {
    struct Provider: TimelineProvider {
        func placeholder(in context: Context) -> TodayEntry { TodayEntry(date: .now, state: .waiting) }
        func getSnapshot(in context: Context, completion: @escaping (TodayEntry) -> Void) { completion(placeholder(in: context)) }
        func getTimeline(in context: Context, completion: @escaping (Timeline<TodayEntry>) -> Void) { completion(Timeline(entries: [placeholder(in: context)], policy: .never)) }
    }

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "scan", provider: Provider()) { _ in
            ZStack { AccessoryWidgetBackground(); Image(systemName: "camera.viewfinder").font(.title2.weight(.semibold)).widgetAccentable() }
                .accessibilityLabel("Scan food")
                .widgetURL(URL(string: "pointandeat://scan"))
                .containerBackground(.clear, for: .widget)
        }
        .configurationDisplayName("Scan Food")
        .description("Opens the Point & Eat camera.")
        .supportedFamilies([.accessoryCircular])
    }
}

@available(iOS 18.0, *)
struct ScanControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "com.pointandeat.scan") { ControlWidgetButton(action: ScanButtonIntent()) { Label("Scan Food", systemImage: "camera.viewfinder") } }
            .displayName("Scan Food")
            .description("Opens the Point & Eat camera.")
    }
}

@available(iOS 18.0, *)
struct WaterControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "com.pointandeat.water") { ControlWidgetButton(action: WaterButtonIntent()) { Label("Log Water", systemImage: "drop.fill") } }
            .displayName("Log Water")
            .description("Adds one glass of water.")
    }
}
