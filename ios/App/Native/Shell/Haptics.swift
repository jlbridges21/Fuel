import UIKit

/// The iPhone's haptic engine, prepared ahead of time so feedback lands with the touch.
@MainActor
enum Haptics {
    private static let impact = UIImpactFeedbackGenerator(style: .light)
    private static let notice = UINotificationFeedbackGenerator()
    private static let selection = UISelectionFeedbackGenerator()

    static func play(_ kind: String) {
        switch kind {
        case "success": notice.notificationOccurred(.success)
        case "warning": notice.notificationOccurred(.warning)
        case "error": notice.notificationOccurred(.error)
        case "select": selection.selectionChanged()
        default:
            impact.impactOccurred()
            impact.prepare()
        }
    }
}
