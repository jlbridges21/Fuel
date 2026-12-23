import Capacitor
import RevenueCat
import StoreKit
import UIKit

/**
 Subscriptions, bought through Apple and checked by RevenueCat. The pages see
 them through src/lib/native/purchases.ts.

 This only ever reports what happened on the phone. Access is decided by our
 server, which asks RevenueCat itself (/api/billing/sync).
 */
@objc(PurchasesPlugin)
final class PurchasesPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PurchasesPlugin"
    let jsName = "PointEatPurchases"
    let pluginMethods: [CAPPluginMethod] = ["setUser", "plans", "purchase", "resend", "restore", "manage"].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private static let key = (Bundle.main.object(forInfoDictionaryKey: "PERevenueCatKey") as? String ?? "").trimmingCharacters(in: .whitespaces)
    private let listener = PurchasesListener()

    /// Whoever is signed in to Point & Eat, or nobody. RevenueCat knows people only by our account id.
    @objc func setUser(_ call: CAPPluginCall) {
        guard !Self.key.isEmpty else { return call.resolve(["ready": false]) }
        let user = call.getString("userId")
        listener.changed = { [weak self] active in self?.notifyListeners("changed", data: ["active": active]) }
        Task { @MainActor in
            do {
                if let user {
                    if !Purchases.isConfigured { configure(user) } else if Purchases.shared.appUserID != user { _ = try await Purchases.shared.logIn(user) }
                } else if Purchases.isConfigured, !Purchases.shared.isAnonymous {
                    _ = try await Purchases.shared.logOut()
                }
                call.resolve(["ready": Purchases.isConfigured])
            } catch { Self.fail(call, error) }
        }
    }

    @MainActor private func configure(_ user: String) {
        Purchases.logLevel = .error
        #if DEBUG && targetEnvironment(simulator)
        // The test stack stands in for RevenueCat (scripts/local-stack/revenuecat.mjs).
        if let proxy = Bundle.main.object(forInfoDictionaryKey: "PERevenueCatProxy") as? String, let url = URL(string: proxy), url.host != nil { Purchases.proxyURL = url }
        #endif
        Purchases.configure(with: Configuration.Builder(withAPIKey: Self.key)
            .with(appUserID: user)
            .with(deviceIdentifierCollectionMode: .functional) // no advertising or vendor identifiers
            .build())
        Purchases.shared.delegate = listener
    }

    /// The plans on sale, with the App Store's own prices and wording for this person's country.
    @objc func plans(_ call: CAPPluginCall) {
        guard ready(call) else { return }
        Task { @MainActor in
            do {
                let packages = try await Purchases.shared.offerings().current?.availablePackages ?? []
                let plans = packages.compactMap(Self.describe)
                guard !plans.isEmpty else { return call.reject("No plans", "unavailable") }
                call.resolve(["plans": plans, "next": await Self.nextPlan(packages) ?? NSNull()])
            } catch { Self.fail(call, error) }
        }
    }

    private static func describe(_ p: Package) -> [String: Any]? {
        let product = p.storeProduct
        guard let period = product.subscriptionPeriod else { return nil }
        let plan: String? = switch (period.unit, period.value) {
        case (.month, 1): "monthly"
        case (.year, 1), (.month, 12): "annual"
        default: nil
        }
        guard let plan else { return nil }
        return [
            "id": p.identifier,
            "product": product.productIdentifier,
            "plan": plan,
            "name": product.localizedTitle,
            "price": product.localizedPriceString,
            "perMonth": plan == "annual" ? product.localizedPricePerMonth ?? NSNull() : NSNull(),
        ]
    }

    /// The plan Apple will renew into, when it isn't the current one (a downgrade waits for the period to end).
    private static func nextPlan(_ packages: [Package]) async -> String? {
        guard let group = packages.lazy.compactMap({ $0.storeProduct.subscriptionGroupIdentifier }).first,
              let statuses = try? await Product.SubscriptionInfo.status(for: group) else { return nil }
        for s in statuses where s.state == .subscribed || s.state == .inGracePeriod {
            guard case .verified(let renewal) = s.renewalInfo, renewal.willAutoRenew, let next = renewal.autoRenewPreference, next != renewal.currentProductID else { continue }
            return next
        }
        return nil
    }

    @objc func purchase(_ call: CAPPluginCall) {
        guard ready(call), let id = call.getString("id") else { return }
        Task { @MainActor in
            do {
                guard AppStore.canMakePayments else { return call.reject("Not allowed", "not_allowed") }
                guard let package = try await Purchases.shared.offerings().current?.package(identifier: id) else { return call.reject("No such plan", "unavailable") }
                // This Apple Account already pays for a plan. Never charge twice: attach it if it's theirs, or say whose it is.
                if await Self.hasSubscription() {
                    _ = try await Purchases.shared.restorePurchases()
                    return call.resolve()
                }
                let r = try await Purchases.shared.purchase(package: package)
                if r.userCancelled { call.reject("Canceled", "canceled") } else { call.resolve() }
            } catch {
                // Apple took the payment and only telling RevenueCat failed. Never say "you haven't been subscribed":
                // the page goes on to confirm the plan, and keeps trying until our server has it.
                if ["offline", "failed", "already"].contains(Self.code(error)), await Self.hasSubscription() { return call.resolve() }
                Self.fail(call, error)
            }
        }
    }

    private static func hasSubscription() async -> Bool {
        for await t in StoreKit.Transaction.currentEntitlements { if case .verified(let t) = t, t.productType == .autoRenewable { return true } }
        return false
    }

    @objc func restore(_ call: CAPPluginCall) {
        guard ready(call) else { return }
        Task { @MainActor in
            do {
                let info = try await Purchases.shared.restorePurchases()
                call.resolve(["found": !info.activeSubscriptions.isEmpty])
            } catch { Self.fail(call, error) }
        }
    }

    /// Gives RevenueCat what this phone has bought, without asking the person anything. For a purchase made while RevenueCat couldn't be reached.
    @objc func resend(_ call: CAPPluginCall) {
        guard ready(call) else { return }
        Task { @MainActor in
            do {
                _ = try await Purchases.shared.syncPurchases()
                call.resolve()
            } catch { Self.fail(call, error) }
        }
    }

    /// Apple's own sheet for changing or canceling a plan. Resolves when it is closed.
    @objc func manage(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard let scene = bridge?.viewController?.view.window?.windowScene else { return call.reject("No window", "failed") }
            do {
                try await AppStore.showManageSubscriptions(in: scene)
                call.resolve()
            } catch { call.reject("Couldn't open", "failed") }
        }
    }

    private func ready(_ call: CAPPluginCall) -> Bool {
        // Never act for anyone but the person the page is showing.
        if Purchases.isConfigured, let user = call.getString("userId"), Purchases.shared.appUserID == user { return true }
        call.reject("Not set up", Self.key.isEmpty ? "not_configured" : "unavailable")
        return false
    }

    private static func fail(_ call: CAPPluginCall, _ error: Error) {
        let code = code(error)
        call.reject("Purchase \(code)", code)
    }

    private static func code(_ error: Error) -> String {
        switch error as? RevenueCat.ErrorCode ?? RevenueCat.ErrorCode(rawValue: (error as NSError).code) ?? .unknownError {
        case .purchaseCancelledError: "canceled"
        case .paymentPendingError: "pending"
        case .networkError, .offlineConnectionError, .productRequestTimedOut: "offline"
        case .receiptAlreadyInUseError, .receiptInUseByOtherSubscriberError, .purchaseBelongsToOtherUser: "other_account"
        case .purchaseNotAllowedError, .insufficientPermissionsError: "not_allowed"
        case .productAlreadyPurchasedError: "already"
        case .operationAlreadyInProgressForProductError: "busy"
        case .productNotAvailableForPurchaseError, .configurationError, .invalidCredentialsError: "unavailable"
        default: "failed"
        }
    }
}

/// Renewals, approvals from a parent and refunds can arrive at any time.
private final class PurchasesListener: NSObject, PurchasesDelegate {
    var changed: ((Bool) -> Void)?
    func purchases(_ purchases: Purchases, receivedUpdated customerInfo: CustomerInfo) { changed?(!customerInfo.activeSubscriptions.isEmpty) }
    /// "Buy" pressed on our App Store page: the plans are shown in the app first.
    func purchases(_ purchases: Purchases, readyForPromotedProduct product: StoreProduct, purchase startPurchase: @escaping StartPurchaseBlock) {
        Task { @MainActor in AppLinks.openPage("/profile/plan") }
    }
}
