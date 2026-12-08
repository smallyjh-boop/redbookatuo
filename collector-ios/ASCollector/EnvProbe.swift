import Foundation
import UIKit
import ExternalAccessory
import ReplayKit
import CoreMotion

/// 环境信号快照。所有判据都只读本机自身的公开 API,不探测其它 App。
struct EnvSnapshot: Codable {
    let t: Double
    let assistiveTouchOn: Bool       // 辅助触控(HID 模式强制要求开启)
    let isRecording: Bool            // 本机是否在录屏 / Broadcast(HID 模式截图方式)
    let externalAccessoryCount: Int  // 已连接的外设(ESP32 走 BLE,不一定出现在这里;作参考)
    let vpnActive: Bool              // 系统是否存在 VPN 接口(WireGuard 免电脑模式)
    let port8100Open: Bool           // 本机 127.0.0.1:8100(WDA)是否可连
    let port9096Open: Bool           // 本机 127.0.0.1:9096(输入法通道)是否可连
    let deviceStationary: Bool       // 加速度计是否几乎静止(挂机设备常放在桌上/支架)
    let accelMagnitude: Double
}

final class EnvProbe {
    private let motion = CMMotionManager()
    private var lastAccel: Double = 0

    init() {
        if motion.isAccelerometerAvailable {
            motion.accelerometerUpdateInterval = 0.2
            motion.startAccelerometerUpdates(to: .main) { [weak self] data, _ in
                guard let a = data?.acceleration else { return }
                // 去掉重力基线 1g,留运动分量
                self?.lastAccel = abs(sqrt(a.x*a.x + a.y*a.y + a.z*a.z) - 1.0)
            }
        }
    }

    func snapshot() -> EnvSnapshot {
        EnvSnapshot(
            t: ProcessInfo.processInfo.systemUptime,
            assistiveTouchOn: UIAccessibility.isAssistiveTouchRunning,
            isRecording: UIScreen.main.isCaptured,
            externalAccessoryCount: EAAccessoryManager.shared().connectedAccessories.count,
            vpnActive: Self.isVPNActive(),
            port8100Open: Self.canConnectLocal(port: 8100),
            port9096Open: Self.canConnectLocal(port: 9096),
            deviceStationary: lastAccel < 0.02,
            accelMagnitude: lastAccel
        )
    }

    /// 读 CFNetwork 代理配置里的 VPN scoped 接口(tun/tap/ppp/ipsec/utun)。
    static func isVPNActive() -> Bool {
        guard let settings = CFNetworkCopySystemProxySettings()?.takeRetainedValue() as? [String: Any],
              let scoped = settings["__SCOPED__"] as? [String: Any] else { return false }
        for key in scoped.keys {
            if ["tap", "tun", "ppp", "ipsec", "utun"].contains(where: { key.hasPrefix($0) }) { return true }
        }
        return false
    }

    /// 尝试连本机端口,判断是否有服务在听(WDA=8100 等)。非阻塞,50ms 超时。
    static func canConnectLocal(port: UInt16) -> Bool {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        if fd < 0 { return false }
        defer { close(fd) }
        var tv = timeval(tv_sec: 0, tv_usec: 50_000)
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))
        var addr = sockaddr_in()
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = port.bigEndian
        inet_pton(AF_INET, "127.0.0.1", &addr.sin_addr)
        let r = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                connect(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        return r == 0
    }
}
