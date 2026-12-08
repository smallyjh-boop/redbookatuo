import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let w = GlobalTouchWindow(windowScene: scene)   // 用采集窗口替代默认 window
        let vc = ViewController()
        vc.touchWindow = w
        w.onTouches = { [weak vc, weak w] touches, event in
            guard let vc = vc, let w = w else { return }
            vc.handleTouches(touches, event: event, window: w)
        }
        w.rootViewController = vc
        window = w
        w.makeKeyAndVisible()
    }
}
