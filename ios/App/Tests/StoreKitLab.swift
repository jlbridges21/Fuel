import StoreKit
import StoreKitTest
import XCTest

/**
 Apple's local test store, held open while someone (or a script) uses the app.
 Skipped in normal test runs; started and controlled by scripts/ios-store.sh.
 Nothing here is part of the app.
 */
final class StoreKitLab: XCTestCase {
    private var commands: URL { FileManager.default.temporaryDirectory.appendingPathComponent("store.in") }
    private var answers: URL { FileManager.default.temporaryDirectory.appendingPathComponent("store.out") }

    @MainActor func testHoldStoreOpen() async throws {
        guard ProcessInfo.processInfo.environment["PE_STORE_LAB"] == "1" else { throw XCTSkip("Run scripts/ios-store.sh start") }
        executionTimeAllowance = 6 * 3600
        let store = try SKTestSession(configurationFileNamed: "Products")
        store.resetToDefaultState()
        store.clearTransactions()
        store.disableDialogs = true
        try? FileManager.default.removeItem(at: commands)
        try "ready".write(to: answers, atomically: true, encoding: .utf8)
        while true {
            try await Task.sleep(for: .milliseconds(200))
            guard let line = try? String(contentsOf: commands, encoding: .utf8) else { continue }
            try? FileManager.default.removeItem(at: commands)
            let words = line.split(whereSeparator: \.isWhitespace).map(String.init)
            if words.first == "stop" { break }
            let answer: String
            do { answer = try await run(store, words) } catch { answer = "error: \(error)" }
            try answer.write(to: answers, atomically: true, encoding: .utf8)
        }
        store.clearTransactions()
    }

    private func run(_ s: SKTestSession, _ w: [String]) async throws -> String {
        let last = s.allTransactions().max { $0.purchaseDate < $1.purchaseDate }
        func latest() throws -> SKTestTransaction { try XCTUnwrap(last, "nothing bought yet") }
        switch w.first {
        case "list": break
        case "clear": s.clearTransactions()
        case "dialogs": s.disableDialogs = w[1] == "off"
        case "refund": try s.refundTransaction(identifier: latest().identifier)
        case "expire": try s.expireSubscription(productIdentifier: latest().productIdentifier)
        case "renew": try s.forceRenewalOfSubscription(productIdentifier: latest().productIdentifier)
        case "cancel": try s.disableAutoRenewForTransaction(identifier: latest().identifier)
        case "buy": _ = try await s.buyProduct(identifier: w[1])
        case "ask": s.askToBuyEnabled = w[1] == "on"
        case "approve": try s.approveAskToBuyTransaction(identifier: XCTUnwrap(s.allTransactions().first { $0.pendingAskToBuyConfirmation }).identifier)
        case "decline": try s.declineAskToBuyTransaction(identifier: XCTUnwrap(s.allTransactions().first { $0.pendingAskToBuyConfirmation }).identifier)
        case "billing": s.shouldEnterBillingRetryOnRenewal = w[1] == "on"
        case "grace": s.billingGracePeriodIsEnabled = w[1] == "on"
        case "country": s.storefront = w[1]; s.locale = Locale(identifier: w[2])
        case "fail":
            switch w[1] {
            case "off":
                try await s.setSimulatedError(nil, forAPI: .purchase)
                try await s.setSimulatedError(nil, forAPI: .loadProducts)
            case "purchase": try await s.setSimulatedError(.generic(.unknown), forAPI: .purchase)
            case "network": try await s.setSimulatedError(.generic(.networkError(URLError(.notConnectedToInternet))), forAPI: .purchase)
            case "products": try await s.setSimulatedError(.generic(.networkError(URLError(.notConnectedToInternet))), forAPI: .loadProducts)
            default: return "?"
            }
        default: return "?"
        }
        return s.allTransactions().map { "\($0.productIdentifier) \($0.state.rawValue) pending=\($0.pendingAskToBuyConfirmation) renews=\($0.autoRenewingEnabled) until=\($0.expirationDate.map(String.init(describing:)) ?? "-") refunded=\($0.cancelDate != nil)" }.joined(separator: "\n") + "\nok"
    }
}
