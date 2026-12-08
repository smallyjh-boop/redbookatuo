import UIKit

/// 采集界面:顶部选标签 + 开始/停止/导出;中间是采集靶区(按钮、可滑列表、输入框)。
/// 触摸由 GlobalTouchWindow 在 sendEvent 层采集,这里只管 UI 和会话生命周期。
final class ViewController: UIViewController {
    private let labels = ["human", "agent-wda", "hid-esp32", "nextap"]
    private var recorder: SessionRecorder?
    private let labelControl = UISegmentedControl(items: ["human", "agent-wda", "hid-esp32", "nextap"])
    private let statusLabel = UILabel()
    private let table = UITableView()
    private let textField = UITextField()

    /// 由 SceneDelegate 注入的采集窗口。
    weak var touchWindow: GlobalTouchWindow?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        labelControl.selectedSegmentIndex = 0

        let start = UIButton(type: .system); start.setTitle("开始", for: .normal); start.addTarget(self, action: #selector(startTap), for: .touchUpInside)
        let stop  = UIButton(type: .system); stop.setTitle("停止", for: .normal); stop.addTarget(self, action: #selector(stopTap), for: .touchUpInside)
        let exp   = UIButton(type: .system); exp.setTitle("导出", for: .normal); exp.addTarget(self, action: #selector(exportTap), for: .touchUpInside)
        let bar = UIStackView(arrangedSubviews: [start, stop, exp]); bar.distribution = .fillEqually
        statusLabel.text = "未开始"; statusLabel.textAlignment = .center; statusLabel.font = .monospacedSystemFont(ofSize: 12, weight: .regular)
        statusLabel.numberOfLines = 0

        let targetButton = UIButton(type: .system)
        targetButton.setTitle("采集靶点(点我)", for: .normal); targetButton.backgroundColor = .secondarySystemBackground
        targetButton.heightAnchor.constraint(equalToConstant: 60).isActive = true
        textField.placeholder = "输入靶框"; textField.borderStyle = .roundedRect
        table.dataSource = self; table.register(UITableViewCell.self, forCellReuseIdentifier: "c")

        let content = UIStackView(arrangedSubviews: [labelControl, bar, statusLabel, targetButton, textField, table])
        content.axis = .vertical; content.spacing = 8; content.isLayoutMarginsRelativeArrangement = true
        content.layoutMargins = .init(top: 50, left: 16, bottom: 16, right: 16)
        content.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(content)
        NSLayoutConstraint.activate([
            content.topAnchor.constraint(equalTo: view.topAnchor), content.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            content.trailingAnchor.constraint(equalTo: view.trailingAnchor), content.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
    }

    func handleTouches(_ touches: Set<UITouch>, event: UIEvent, window: GlobalTouchWindow) {
        guard let r = recorder else { return }
        for t in touches {
            r.add(t, id: window.idFor(t), window: window, event: event)
            if t.phase == .ended || t.phase == .cancelled {
                statusLabel.text = "[\(r.session.label)] 手势 \(r.session.gestures.count) / 环境 \(r.session.environment.count)"
            }
        }
    }

    @objc private func startTap() {
        let r = SessionRecorder(label: labels[labelControl.selectedSegmentIndex])
        r.start(); recorder = r; statusLabel.text = "采集中: \(r.session.label)"
    }
    @objc private func stopTap() { recorder?.stop(); statusLabel.text = "已停止" }
    @objc private func exportTap() {
        guard let r = recorder else { return }
        do {
            let url = try r.exportJSON()
            let share = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            if let pop = share.popoverPresentationController { pop.sourceView = view; pop.sourceRect = view.bounds }
            present(share, animated: true)
        } catch { statusLabel.text = "导出失败: \(error)" }
    }
}

extension ViewController: UITableViewDataSource {
    func tableView(_ t: UITableView, numberOfRowsInSection s: Int) -> Int { 40 }
    func tableView(_ t: UITableView, cellForRowAt i: IndexPath) -> UITableViewCell {
        let c = t.dequeueReusableCell(withIdentifier: "c", for: i); c.textLabel?.text = "可滑动行 \(i.row)"; return c
    }
}
