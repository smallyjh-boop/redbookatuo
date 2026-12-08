import Foundation
import UIKit

/// 单个触摸采样点(一次 touchesMoved/Began/Ended 里对某个 UITouch 的一次读数)。
struct TouchSample: Codable {
    let t: Double            // 事件时间戳(UITouch.timestamp,秒,单调)
    let x: Double            // 物理像素坐标
    let y: Double
    let phase: Int           // UITouch.Phase 原始值
    let type: Int            // UITouch.TouchType: .direct=0 手指 / .pencil / .indirectPointer=3 等
    let majorRadius: Double  // 接触半径(点)
    let majorRadiusTolerance: Double
    let force: Double         // 压力(非 force-touch 设备恒为 0 或 1)
    let maximumPossibleForce: Double
    let estimated: Bool       // 是否有待修正的估计属性(真手指常见,合成事件通常没有)
}

/// 一个手势 = 一根手指从按下到抬起之间的所有采样点。
struct Gesture: Codable {
    var touchId: String
    var samples: [TouchSample]
}

/// 一次采集会话。
struct Session: Codable {
    var label: String                 // human / agent-wda / hid-esp32 / nextap
    var startedAt: Date
    var device: DeviceInfo
    var gestures: [Gesture]
    var environment: [EnvSnapshot]    // 周期性环境快照
    var note: String?
}

struct DeviceInfo: Codable {
    var model: String
    var systemVersion: String
    var screenScale: Double
    var screenW: Double
    var screenH: Double
}
