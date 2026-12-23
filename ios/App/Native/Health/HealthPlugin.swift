import Capacitor

/// Apple Health choices, for the page in Profile (src/lib/native/health.ts).
@objc(HealthPlugin)
final class HealthPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "HealthPlugin"
    let jsName = "PointEatHealth"
    let pluginMethods: [CAPPluginMethod] = ["status", "choose", "sync", "removeWritten"].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    override func load() {
        Task { @MainActor in
            HealthSync.shared.onChange = { [weak self] in self?.notifyListeners("changed", data: [:]) }
            HealthSync.shared.onImport = { [weak self] in self?.notifyListeners("imported", data: [:]) }
        }
    }

    @MainActor private func answer(_ user: String) -> [String: Any] {
        let s = HealthSync.shared.state(user)
        return [
            "available": HealthSync.available,
            "on": s.on.map(\.rawValue),
            "refused": HealthSync.shared.refused(s.on).map(\.rawValue),
            "lastSync": s.lastSync.map(LocalDay.iso) as Any? ?? NSNull(),
            "error": HealthSync.shared.lastError as Any? ?? NSNull(),
        ]
    }

    private func run(_ call: CAPPluginCall, _ body: @escaping @MainActor (HealthSync, String) async throws -> Void) {
        guard let user = call.getString("userId") else { return call.reject("Missing user") }
        Task { @MainActor in
            do {
                try await body(.shared, user)
                call.resolve(self.answer(user))
            } catch { call.reject("Apple Health couldn't be reached. Please try again.") }
        }
    }

    @objc func status(_ call: CAPPluginCall) { run(call) { _, _ in } }
    @objc func removeWritten(_ call: CAPPluginCall) { run(call) { try await $0.removeWritten($1) } }
    @objc func choose(_ call: CAPPluginCall) {
        let kinds = Set((call.getArray("on") as? [String] ?? []).compactMap(HealthKind.init))
        run(call) { try await $0.choose($1, kinds) }
    }

    /// Anything logged in the app reaches Health and the widgets right away.
    @objc func sync(_ call: CAPPluginCall) {
        Task { try? await TodayStore.refresh() }
        Task { @MainActor in
            HealthSync.shared.watch()
            if let user = AppContext.load()?.userId, !HealthSync.shared.state(user).on.isEmpty { HealthSync.shared.sync() }
            call.resolve()
        }
    }
}
