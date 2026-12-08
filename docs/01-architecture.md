# AScript 类 iOS 自动化工具运行流程拆解

> 依据:公开的 WebDriverAgent / XCTest 机制,以及 AScript 安装页(logo 标注为 "AScriptWDA")。
> 具体实现细节(端口、签名方式、私有扩展)需在自有测试设备上抓包和逆向核实,下文中标注"推测"的部分尤其如此。
>
> **更新**:已对 build 4011 做了静态分析,见 `04-static-analysis-v4011.md`。实际情况是:主 App 内置 Python,支持三种触摸注入方式(WebDriverAgent、ESP32 蓝牙 HID、机械臂);截图走 ReplayKit;签名用的是被滥用的第三方企业证书。本文 2.1 和 2.3 节以那份文档为准。

## 1. 总体链路

```
脚本 (Python / 自有 DSL)
   │  click(x,y) / swipe / find_text / find_image / ocr
   ▼
脚本运行时 (App 内或 PC 端)
   │  HTTP JSON 请求
   ▼
WebDriverAgent (XCTest Runner, 常驻 HTTP 服务, 默认端口 8100)
   │  XCUIApplication / XCUIElement / XCSynthesizedEventRecord
   ▼
testmanagerd → 系统级合成触摸事件 (IOHIDEvent)
   ▼
目标 App 收到 UITouch(与真实手指经同一 UIKit 路径分发)
```

## 2. 各组成部分

### 2.1 安装与签名(推测)
- 安装页通过 `itms-services` 或描述文件方式分发,常见为企业证书 / 个人开发者证书重签的 WDA Runner。
- WDA 本质是一个 **UI Test Bundle**,需要以 XCTest 方式启动才能获得合成事件权限;
  免电脑方案通常依赖一次性用电脑 / 快捷指令 / 开发者模式唤起,之后常驻。
- 可关注的设备侧痕迹:开发者模式开启、已挂载 Developer Disk Image、存在非 App Store 签名的 Runner。

### 2.2 WDA 控制接口(公开协议)
| 能力 | 典型接口 |
| --- | --- |
| 状态 | `GET /status` |
| 建立会话 | `POST /session` |
| 截图 | `GET /screenshot`(base64 PNG) |
| 控件树 | `GET /source?format=json` |
| 点击 | `POST /session/{sid}/wda/tap/0` `{x, y}` |
| 滑动 | `POST /session/{sid}/wda/dragfromtoforduration` |
| 启动 App | `POST /session/{sid}/wda/apps/launch` `{bundleId}` |
| 回桌面 | `POST /wda/homescreen` |

### 2.3 脚本层能力
- **坐标点击 / 滑动**:直接映射到上面的接口。
- **找字**:读 `/source` 控件树,按 label/name/value 匹配,取 rect 中心点点击。
- **找图 / OCR**:拉取截图后在运行时做模板匹配或 OCR(App 自身无法感知截图动作,但截图频率会影响设备负载)。
- **流程控制**:sleep、循环、条件判断、多任务调度。

## 3. 对目标 App 而言"看得到"的部分

| 环节 | 目标 App 是否可感知 | 说明 |
| --- | --- | --- |
| WDA HTTP 服务 | 弱 | 本机端口可能可探测,但端口可改 |
| 控件树抓取 | 间接 | 触发 Accessibility 快照,频繁时可能有性能痕迹 |
| 截图 | 基本不可 | 走系统接口 |
| 合成触摸 | **可以**(最重要) | UITouch 属性和时序与真人存在统计差异 |
| 操作节奏 | **可以**(服务端) | 间隔、路径、会话结构 |

结论:对抗重点应放在 **触摸事件特征 + 服务端行为风控**,端口/签名探测只能作为辅助信号。
复刻代码见 `lab/`,检测代码见 `detection/`。
