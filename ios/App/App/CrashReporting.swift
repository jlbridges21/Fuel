import Foundation
import Sentry

/**
 Native crash reports. Off unless PE_SENTRY_DSN is set. Only the crash itself
 is sent: no breadcrumbs, screenshots, network details, or anything about the person.
 */
enum CrashReporting {
    static func start() {
        guard !AppConfig.sentryDSN.isEmpty else { return }
        SentrySDK.start { options in
            options.dsn = AppConfig.sentryDSN
            options.environment = AppConfig.configuration.lowercased()
            options.releaseName = "ios@\(AppConfig.version)+\(AppConfig.build)"
            options.sendDefaultPii = false
            options.enableAutoBreadcrumbTracking = false
            options.enableNetworkBreadcrumbs = false
            options.enableCaptureFailedRequests = false
            options.enableSwizzling = false
            options.enableAutoPerformanceTracing = false
            options.attachScreenshot = false
            options.attachViewHierarchy = false
            options.maxBreadcrumbs = 0
            options.beforeSend = { event in
                event.user = nil
                event.request = nil
                event.breadcrumbs = nil
                event.extra = nil
                // Messages could quote something the person typed; the stack trace is enough.
                event.message = nil
                event.exceptions?.forEach { $0.value = "" }
                event.serverName = nil
                return event
            }
        }
    }
}
