# ASCollector — 自动化信号采集测试 App(防御侧)

一个**你们自研**的 iOS 测试 App,用来在自有测试机上采集"真人 vs 自动化工具"的差异信号,
为小红书的客户端风控和检测模型标定提供带标签的数据。它**只采集作用在它自己身上的输入**,
不 hook 其它 App,不注入,不越狱。

## 它做什么

1. 在屏幕上显示一个采集区(按钮、可滑动列表、文本框),让操作者(真人,或 AScript / 开源 WDA)去点、滑、输入。
2. 在 UIKit 事件入口采集每个 `UITouch` 的底层属性(时间戳、坐标、`type`、`majorRadius`、`force`、`phase`)。
3. 周期性采集环境信号(辅助触控、外接指针、是否在录屏、系统 VPN、本机端口、设备方向与传感器静止度等)。
4. 给每段会话打标签(`human` / `agent-wda` / `hid-esp32` / `nextap`),导出成 JSON。
5. 导出的数据喂给仓库里的 `detection/` 做特征验证和阈值标定。

## 为什么要自研这个 App

- 目标 App(真实的小红书)里不方便直接做这种底层采集实验;一个干净的测试 App 能拿到最原始的 `UITouch` 数据。
- 采集逻辑本身就是未来要内置到风控 SDK 里的原型:这里验证过的信号,才往生产客户端里放。

## 目录

| 路径 | 说明 |
| --- | --- |
| `ASCollector/` | App 源码(Swift,UIKit) |
| `SignalDocs/signals.md` | 采集的每个信号、判据、预期差异、误报风险 |
| `schema/session.schema.json` | 导出 JSON 的结构 |
| `analysis/load_sessions.py` | 把导出的会话转成 `detection/` 能吃的手势格式 |

## 怎么用(需要 Mac + Xcode + 测试机)

1. 用这些源码建一个 Xcode 项目(单 target,UIKit,无第三方依赖),用你们自己的开发者证书签名。
2. 装到隔离测试机。开始一段会话前先选标签。
3. 分别让真人、AScript(三种模式)、开源 WDA 各跑若干轮相同的操作脚本。
4. 在 App 里导出 JSON(或用 Finder 从 App 文档目录取出),放到 `collector-ios/data/`(该目录不入库)。
5. 运行 `python3 collector-ios/analysis/load_sessions.py <data目录>`,再接 `detection/scorer.py` 看区分度。

> 本 App 仅用于自有测试机上的安全研究;采集的是本机输入和本机环境,不涉及任何其它 App 或用户数据。
