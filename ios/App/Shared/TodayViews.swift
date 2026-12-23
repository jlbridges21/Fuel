import AppIntents
import SwiftUI
import WidgetKit

struct TodayEntry: TimelineEntry {
    let date: Date
    let state: TodayState

    static func timeline(_ saved: SavedToday?, signedIn: Bool, now: Date = .now) -> Timeline<TodayEntry> {
        func entry(_ d: Date) -> TodayEntry { TodayEntry(date: d, state: .now(saved, signedIn: signedIn, at: d)) }
        guard signedIn, let saved else { return Timeline(entries: [entry(now)], policy: .after(now + 3600)) }
        let midnight = saved.numbers.nextMidnight(after: now)
        let stale = saved.at + TodayState.staleAfter + 1
        // The new day and the "last updated" note appear on time, even if iOS doesn't run us then.
        let dates = [now] + [midnight, stale].filter { $0 > now }.sorted()
        return Timeline(entries: dates.map(entry), policy: .after(min(now + 3600, midnight + 60)))
    }
}

/// The widget itself. Shared with the app only so that tests can draw every state.
struct TodayView: View {
    let state: TodayState
    let family: WidgetFamily

    var body: some View {
        switch state {
        case .signedOut: MessageView(family: family, title: "Sign in", detail: "Open Point & Eat to see today.").widgetURL(URL(string: "pointandeat://home"))
        case .waiting: MessageView(family: family, title: "Almost ready", detail: "Open Point & Eat once to load today.").widgetURL(URL(string: "pointandeat://home"))
        case .numbers(let n, let updated, let stale):
            Group {
                switch family {
                case .systemMedium: MediumView(n: n, updated: updated, stale: stale)
                case .accessoryCircular: CircularView(n: n)
                case .accessoryRectangular: RectangularView(n: n)
                case .accessoryInline: Text(verbatim: "\(calories(n)) · \(protein(n))").privacySensitive()
                default: SmallView(n: n, updated: updated, stale: stale)
                }
            }
            .widgetURL(URL(string: "pointandeat://home"))
        }
    }
}

/// "1,200 cal left", "120 cal over" or, without a goal, "900 cal eaten".
func calories(_ n: TodayNumbers) -> String {
    guard let left = n.caloriesLeft else { return "\(Int(n.calories.rounded()).formatted()) cal eaten" }
    return left >= 0 ? "\(left.formatted()) cal left" : "\((-left).formatted()) cal over"
}

func protein(_ n: TodayNumbers) -> String {
    guard let left = n.proteinLeft else { return "\(Int(n.protein.rounded())) g protein" }
    return left > 0 ? "\(left) g protein left" : "Protein goal met"
}

private let blue = Color(uiColor: Brand.primary)
private let coral = Color(uiColor: UIColor(hex: 0xFF6B4A))
private let amber = Color(uiColor: Brand.dynamic(0xB45309, 0xFBBF24))

private struct BigNumber: View {
    let n: TodayNumbers
    var size: CGFloat = 38

    var body: some View {
        let left = n.caloriesLeft
        VStack(alignment: .leading, spacing: -1) {
            Text((left.map { abs($0) } ?? Int(n.calories.rounded())).formatted())
                .font(.system(size: size, weight: .heavy, design: .rounded)).minimumScaleFactor(0.6).lineLimit(1)
                .foregroundStyle((left ?? 0) < 0 ? amber : .primary)
                .contentTransition(.numericText())
                .privacySensitive()
                .widgetAccentable()
            Text(left == nil ? "calories eaten" : left! >= 0 ? "calories left" : "calories over").font(.caption.weight(.medium)).foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(calories(n))
    }
}

private struct Bar: View {
    let value: Double, total: Double?, color: Color
    var body: some View {
        GeometryReader { g in
            Capsule().fill(color.opacity(0.18))
            Capsule().fill(color).frame(width: g.size.width * min(1, max(0, total.map { $0 > 0 ? value / $0 : 0 } ?? 0))).widgetAccentable()
        }
        .frame(height: 7)
        .privacySensitive()
        .accessibilityHidden(true)
    }
}

private struct ProteinRow: View {
    let n: TodayNumbers
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(protein(n)).font(.caption.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8).privacySensitive()
            if n.proteinTarget != nil { Bar(value: n.protein, total: n.proteinTarget, color: coral) }
        }
    }
}

private struct Updated: View {
    let at: Date
    var body: some View { Text("Updated \(at, format: .dateTime.hour().minute())").font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.7) }
}

private struct SmallView: View {
    let n: TodayNumbers, updated: Date, stale: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top) {
                BigNumber(n: n, size: 34)
                Spacer(minLength: 4)
                Link(destination: URL(string: "pointandeat://scan")!) {
                    Image(systemName: "camera.fill").font(.system(size: 16, weight: .semibold)).foregroundStyle(.white).frame(width: 40, height: 40).background(LinearGradient(colors: [Color(uiColor: Brand.gradient[0]), Color(uiColor: Brand.gradient[1])], startPoint: .top, endPoint: .bottom), in: .circle)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Scan food")
            }
            Spacer(minLength: 4)
            if n.calorieTarget != nil { Bar(value: n.calories, total: n.calorieTarget, color: (n.caloriesLeft ?? 0) < 0 ? amber : blue).padding(.bottom, 8) }
            if stale { Updated(at: updated) } else { ProteinRow(n: n) }
        }
    }
}

private struct MediumView: View {
    let n: TodayNumbers, updated: Date, stale: Bool

    var body: some View {
        HStack(spacing: 16) {
            VStack(alignment: .leading, spacing: 0) {
                BigNumber(n: n, size: 42)
                Spacer(minLength: 4)
                if n.calorieTarget != nil { Bar(value: n.calories, total: n.calorieTarget, color: (n.caloriesLeft ?? 0) < 0 ? amber : blue).padding(.bottom, 10) }
                ProteinRow(n: n)
                if stale { Updated(at: updated).padding(.top, 5) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            VStack(spacing: 8) {
                // A link opens the camera sooner than an intent does.
                Link(destination: URL(string: "pointandeat://scan")!) { action("Scan", "camera.fill", filled: true) }.accessibilityLabel("Scan food")
                Button(intent: WaterButtonIntent()) { action(n.waterMl > 0 ? n.waterText : "Water", "drop.fill", filled: false).contentTransition(.numericText()) }
                    .privacySensitive()
                    .accessibilityLabel("Log a glass of water. \(n.waterText) so far today.")
            }
            .buttonStyle(.plain)
            .frame(width: 104)
        }
    }

    private func action(_ title: String, _ icon: String, filled: Bool) -> some View {
        Label(title, systemImage: icon).font(.subheadline.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8)
            .foregroundStyle(filled ? .white : blue)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(filled ? AnyShapeStyle(LinearGradient(colors: [Color(uiColor: Brand.gradient[0]), Color(uiColor: Brand.gradient[1])], startPoint: .top, endPoint: .bottom)) : AnyShapeStyle(blue.opacity(0.13)), in: .rect(cornerRadius: 16))
    }
}

private struct CircularView: View {
    let n: TodayNumbers
    var body: some View {
        let left = n.caloriesLeft
        Gauge(value: min(1, max(0, n.calorieTarget.map { $0 > 0 ? n.calories / $0 : 0 } ?? 0))) { Text("cal") } currentValueLabel: {
            VStack(spacing: -2) {
                Text((left.map { abs($0) } ?? Int(n.calories.rounded())).formatted(.number.grouping(.never))).font(.system(.body, design: .rounded).bold()).minimumScaleFactor(0.5)
                Text(left == nil ? "cal" : left! >= 0 ? "left" : "over").font(.system(size: 9, weight: .medium))
            }
        }
        .gaugeStyle(.accessoryCircularCapacity)
        .privacySensitive()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(calories(n))
    }
}

private struct RectangularView: View {
    let n: TodayNumbers
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(calories(n)).font(.headline).widgetAccentable().minimumScaleFactor(0.8).lineLimit(1)
            Text(protein(n)).font(.subheadline).foregroundStyle(.secondary).minimumScaleFactor(0.8).lineLimit(1)
            if let t = n.calorieTarget, t > 0 { Gauge(value: min(1, max(0, n.calories / t))) { EmptyView() }.gaugeStyle(.accessoryLinearCapacity).accessibilityHidden(true) }
        }
        .privacySensitive()
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct MessageView: View {
    let family: WidgetFamily, title: String, detail: String

    var body: some View {
        switch family {
        case .accessoryInline: Text("Point & Eat: \(title)")
        case .accessoryCircular: Image(systemName: "fork.knife").font(.title2).accessibilityLabel("\(title). \(detail)")
        case .accessoryRectangular:
            VStack(alignment: .leading) { Text(title).font(.headline); Text(detail).font(.caption).foregroundStyle(.secondary) }.frame(maxWidth: .infinity, alignment: .leading)
        default:
            VStack(alignment: .leading, spacing: 6) {
                Image(systemName: "camera.viewfinder").font(.title.weight(.medium)).foregroundStyle(blue).widgetAccentable()
                Spacer(minLength: 0)
                Text(title).font(.headline)
                Text(detail).font(.caption).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        }
    }
}
