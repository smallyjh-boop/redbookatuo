import Foundation
import UIKit

/// 把 UITouch 采样聚合成手势,按手指分组;并按固定间隔采环境快照。
final class SessionRecorder {
    private(set) var session: Session
    private var gestureIndex: [String: Int] = [:]
    private let probe = EnvProbe()
    private var timer: Timer?
    private let scale: Double

    init(label: String) {
        let s = UIScreen.main
        scale = Double(s.scale)
        let b = s.bounds
        session = Session(
            label: label,
            startedAt: Date(),
            device: DeviceInfo(model: UIDevice.current.model,
                               systemVersion: UIDevice.current.systemVersion,
                               screenScale: Double(s.scale),
                               screenW: Double(b.width) * Double(s.scale),
                               screenH: Double(b.height) * Double(s.scale)),
            gestures: [],
            environment: [],
            note: nil)
    }

    func start() {
        timer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
            guard let self = self else { return }
            self.session.environment.append(self.probe.snapshot())
        }
    }
    func stop() { timer?.invalidate(); timer = nil }

    /// 记录一个 touch 的所有 coalesced 子样本(高频中间点),坐标基于 window。
    func add(_ t: UITouch, id: String, window: UIWindow, event: UIEvent?) {
        let subs = event?.coalescedTouches(for: t) ?? [t]
        for sub in subs { addOne(sub, id: id, window: window) }
    }

    private func addOne(_ t: UITouch, id: String, window: UIWindow) {
        let p = t.location(in: window)
        let sample = TouchSample(
            t: t.timestamp,
            x: Double(p.x) * scale,
            y: Double(p.y) * scale,
            phase: t.phase.rawValue,
            type: t.type.rawValue,
            majorRadius: Double(t.majorRadius),
            majorRadiusTolerance: Double(t.majorRadiusTolerance),
            force: Double(t.force),
            maximumPossibleForce: Double(t.maximumPossibleForce),
            estimated: !t.estimatedProperties.isEmpty)
        if let idx = gestureIndex[id] {
            session.gestures[idx].samples.append(sample)
        } else {
            gestureIndex[id] = session.gestures.count
            session.gestures.append(Gesture(touchId: id, samples: [sample]))
        }
    }

    func exportJSON() throws -> URL {
        let enc = JSONEncoder()
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        enc.dateEncodingStrategy = .iso8601
        let data = try enc.encode(session)
        let name = "session-\(session.label)-\(Int(session.startedAt.timeIntervalSince1970)).json"
        let url = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent(name)
        try data.write(to: url)
        return url
    }
}
