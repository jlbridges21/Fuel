import AuthenticationServices
import Capacitor

/// Apple's own sign-in sheet. The nonce passed in is already hashed (see src/lib/native/apple.ts).
@objc(ApplePlugin)
final class ApplePlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    let identifier = "ApplePlugin"
    let jsName = "PointEatApple"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise)]
    private var call: CAPPluginCall?
    private var controller: ASAuthorizationController?

    @objc func signIn(_ call: CAPPluginCall) {
        guard let nonce = call.getString("nonce"), nonce.count == 64 else { return call.reject("Missing nonce") }
        DispatchQueue.main.async { [self] in
            guard self.call == nil else { return call.reject("Already signing in", "canceled") }
            self.call = call
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = [.fullName, .email]
            request.nonce = nonce
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            self.controller = controller
            controller.performRequests()
        }
    }

    private func finish(_ body: (CAPPluginCall) -> Void) {
        if let call { body(call) }
        call = nil
        controller = nil
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        finish { call in
            guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
                  let token = credential.identityToken.flatMap({ String(data: $0, encoding: .utf8) })
            else { return call.reject("Apple didn't return a sign-in") }
            call.resolve([
                "identityToken": token,
                "authorizationCode": credential.authorizationCode.flatMap { String(data: $0, encoding: .utf8) } ?? NSNull(),
                "user": credential.user,
                "givenName": credential.fullName?.givenName ?? NSNull(),
                "familyName": credential.fullName?.familyName ?? NSNull(),
            ])
        }
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let canceled = (error as? ASAuthorizationError)?.code == .canceled
        finish { $0.reject(canceled ? "Canceled" : "Apple sign-in failed", canceled ? "canceled" : "failed") }
    }
}
