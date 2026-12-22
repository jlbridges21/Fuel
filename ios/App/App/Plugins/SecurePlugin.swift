import Capacitor

@objc(SecurePlugin)
final class SecurePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "SecurePlugin"
    let jsName = "PointEatSecure"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
    ]

    private func run(_ call: CAPPluginCall, _ body: (String) throws -> [String: Any]) {
        guard let key = call.getString("key"), key == "session" || key.hasPrefix("session-") else { return call.reject("Unknown key") }
        do {
            call.resolve(try body(key))
        } catch {
            call.reject("Keychain unavailable (\((error as? Keychain.Failure)?.status ?? 0))")
        }
    }

    @objc func get(_ call: CAPPluginCall) { run(call) { ["value": try Keychain.get($0) ?? NSNull()] } }

    @objc func set(_ call: CAPPluginCall) {
        guard let value = call.getString("value") else { return call.reject("Nothing to save") }
        run(call) { try Keychain.set($0, value); return [:] }
    }

    @objc func remove(_ call: CAPPluginCall) { run(call) { try Keychain.remove($0); return [:] } }
}
