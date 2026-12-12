import UIKit

// SwiftUI owns the window, and a scene delegate that implements
// scene(_:openURLContexts:) would take URL delivery away from App.swift's .onOpenURL,
// so keep this to per-scene UIKit APIs that SwiftUI does not surface.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    private var privacyCovers: [UIView] = []

    // Called before the app switcher shows the app and before iOS takes its snapshot.
    // Covering the windows, rather than the SwiftUI view, also hides native sheets.
    func sceneWillResignActive(_ scene: UIScene) {
        guard privacyCovers.isEmpty, let windowScene = scene as? UIWindowScene else { return }
        privacyCovers = windowScene.windows.map { window in
            let cover = UIView(frame: window.bounds)
            cover.backgroundColor = UIColor(red: 0x2B / 255, green: 0x2B / 255, blue: 0x2B / 255, alpha: 1)
            cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            window.addSubview(cover)
            return cover
        }
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        privacyCovers.forEach { $0.removeFromSuperview() }
        privacyCovers = []
    }
}
