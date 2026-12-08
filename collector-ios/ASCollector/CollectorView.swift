import UIKit

/// 全局触摸采集窗口:重写 sendEvent 看到每一个 UITouch,再原样转发,不干扰正常交互。
/// 这是非侵入式采集的正确做法——按钮、列表、输入框都照常工作。
final class GlobalTouchWindow: UIWindow {
    var onTouches: ((Set<UITouch>, UIEvent) -> Void)?
    private var ids = NSMapTable<UITouch, NSString>(keyOptions: .weakMemory, valueOptions: .strongMemory)
    private var counter = 0

    override func sendEvent(_ event: UIEvent) {
        if event.type == .touches, let touches = event.allTouches, !touches.isEmpty {
            onTouches?(touches, event)
        }
        super.sendEvent(event)
    }

    func idFor(_ t: UITouch) -> String {
        if let s = ids.object(forKey: t) { return s as String }
        counter += 1
        let s = "g\(counter)" as NSString
        ids.setObject(s, forKey: t)
        return s as String
    }
}
