import Capacitor
import LocalAuthentication
import UIKit

/// The biometric prompt, and the moments the app is left and returned to. See src/app/native/app-lock.ts.
@objc(AppLockPlugin)
class AppLockPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "AppLockPlugin"
    let jsName = "AppLock"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "checkBiometrics", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "authenticate", returnType: CAPPluginReturnPromise)
    ]

    override func load() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(onLeave), name: UIApplication.willResignActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(onReturn), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    @objc func checkBiometrics(_ call: CAPPluginCall) {
        let available = LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        call.resolve(["available": available])
    }

    /// Face ID or Touch ID, falling back to the device's passcode.
    @objc func authenticate(_ call: CAPPluginCall) {
        let reason = call.getString("reason") ?? "lMangaloide"
        LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { success, error in
            if success {
                call.resolve()
            } else {
                let notSecured = (error as? LAError)?.code == .passcodeNotSet
                call.reject(error?.localizedDescription ?? "Not authenticated", notSecured ? "NOT_SECURED" : "FAILED", error)
            }
        }
    }

    @objc private func onLeave() {
        notifyListeners("leave", data: [:])
    }

    @objc private func onReturn() {
        notifyListeners("return", data: [:])
    }
}
