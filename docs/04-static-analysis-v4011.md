# AScript iOS 安装包静态分析(build 4011)

| 项 | 值 |
| --- | --- |
| 来源 | `https://ios.ascript.cn/AScript.plist` → `https://airscript.oss-cn-hangzhou.aliyuncs.com/ios/ios-tj/AScript-4011-yq.ipa` |
| SHA-256 | `eda751fd801488a8cad9aac8dda89902f3be31ecbbcb953d9b6e3943226d86e0` |
| 大小 | 84,750,129 字节 |
| Bundle ID / 版本 | `com.aojoy.ascript.ios` / 1.26 (4011) |
| 主程序 | `AScriptServer.app`,最低 iOS 12.2,用 Xcode 26.5 SDK 构建 |
| 分析方式 | 只做了静态分析(解压、看 plist、看描述文件、读明文 Python 源码、跑 `strings`),**没有在设备上运行** |

> 安装包本身没有提交到仓库(第三方二进制文件,体积大)。需要时用上面的地址重新下载,并核对 SHA-256。

## 1. 签名:滥用第三方企业证书

`embedded.mobileprovision`:
- TeamName:**NongHyup Agribusiness Group Inc.**,Team ID `WJ34MKGGVD`
- 描述文件名:`NongHyup Agribusiness Group Inc InHouse MDM`,`ProvisionsAllDevices = true`(企业 In-House 证书)
- 描述文件里的 application-identifier 是 `com.nonghyup.nheconomy.mdm`,和 App 的 Bundle ID 对不上
- 有效期:2026-07-01 ~ 2027-07-01

结论:这是一张**与 AScript 无关的韩国企业的 In-House 证书,被拿来做公开分发**,属于苹果企业开发者协议禁止的用法。这张证书被吊销后,已安装的副本会全部无法启动。

## 2. 架构:主 App 内置 Python 运行时,带三种触摸注入后端

主 App 里嵌入了 CPython 3.12、numpy、pandas、OpenCV(`cv2`)、PIL、PaddleOCR 模型(`models_v5`、`ppocr_keys_v1.txt`)、TomatoOCR 和 YOLOv11。
Python 层的 `ascript` 包是**明文 `.py` 源码**,路径在 `app/ascript/ios/`。

| 组件 | 作用 |
| --- | --- |
| `GCDWebServer` + `websites/`(editor.html、vtree.html) | 手机上开一个网页 IDE,电脑浏览器可以直接编写和调试脚本 |
| `SocketRocket` + `developer/ws.py` + `ASCloudControllView` | WebSocket 云控(群控)通道 |
| `PlugIns/AScriptBroadcast.appex` | ReplayKit 屏幕直播扩展:**截图靠录屏实现**,不走 WebDriverAgent 截图 |
| `PlugIns/ASKeyboardViewController.appex` | 自定义输入法:用来跨 App 输入文字(`ime.py`) |
| WireGuard(`com.wireguard.ios.app_group_id`、`/api/node/getVpnConfig`) | 内置 VPN,从服务端下发配置(见 §3) |
| `UIBackgroundModes`:audio、location、voip、bluetooth、fetch 等 | 保活,让脚本在后台持续运行 |

### 2.1 触摸注入后端(`system/__init__.py` 根据 `kASRunModeKey` 切换)

| 模式 | 实现 | 目标 App 收到的事件 |
| --- | --- | --- |
| **WDA 模式**(默认) | `wdapy` 客户端,地址 `http://localhost:8100`。点击、滑动、W3C actions 都走 WebDriverAgent | XCTest 合成触摸 |
| **蓝牙 HID 模式**(`kASRunModeKey == 1`) | `esp32hid/ble_device.py`:手机通过 CoreBluetooth 连一块 ESP32,ESP32 再伪装成蓝牙 HID 鼠标或绝对坐标指针。自定义 Service `4fafc201-1fb5-459e-8fcc-c5c9c331914b`,Characteristic `beb5483e-36e1-4688-b7f5-ea07361b26a8`,登录口令 `as_ble_hid_` | 外接指针设备产生的触摸(经辅助触控 AssistiveTouch 或指针路径),**不是 XCTest 事件** |
| **NexTap 机械臂** | `nextap.py` + 原生类 `ASNextapHelper`,通过蓝牙控制龙门式机械臂,用电容笔点屏幕 | **真实的物理触摸** |

### 2.2 WDA 是怎么在设备上拉起来的(推测,需要动态验证)

> 补充:Python 层是通过 `FBInProcessDispatcher` 和 `PythonBridge.wdaDispatch` 在进程内调用 WDA 的,WebDriverAgentLib 很可能直接编进了主程序。详见 `third_party/ascript-ios-4011/DEPENDENCIES.md`。

原生二进制里有 `+[PythonBridge wdaDDIMounted]`、`wdaBootstrapFinished`、`wdaRetryBootstrap`、`wdaDiagnosticReport`,
再加上内置的 WireGuard。我们推测它用的是"配对文件 + 本机回环 VPN + 挂载开发者磁盘镜像(DDI)+ 启动 XCTest"这套免电脑方案,和 SideStore/StosVPN 的思路类似。
这样 WebDriverAgent 就能在手机本地监听 8100 端口,不用插电脑。

## 3. 自带的反检测手段

- `action.click(..., jitter=N)`:坐标随机抖动,注释原文是"拟人/反检测"。
- `click_random`:在一个矩形区域内随机取点。
- `slide_path`:多段折线轨迹,每段可以设不同的耗时。
- 蓝牙 HID 模式的 `slide` 支持 `easing_mode`/`easing_power` 缓动;NexTap 的 `slide` 支持随机贝塞尔控制点(`_random_control_points`)。
- 结论:**坐标重复率和"直线匀速滑动"这两个特征,脚本作者都能在 API 层绕过去**,检测不能只靠它们。

## 4. 对检测方案的修正

1. `docs/02-detection.md` 里的"合成触摸半径不变"只适用于 **WDA 模式**,而且仍要在真机上核实。
2. 蓝牙 HID 模式和机械臂模式下,触摸事件来自真实硬件,单靠触摸特征很难识别,检测重点要转到:
   - 环境信号:有外接 HID 指针设备、开启了辅助触控,或者 `UITouch.type` 是间接指针
   - 行为和时序信号,以及服务端风控
3. 新增几个高价值的环境信号(都要在真机上验证能否采到、误报率多高):
   - 系统 VPN 处于开启状态(WireGuard 隧道)
   - 开发者模式开启 / 已挂载开发者磁盘镜像
   - 正在进行 ReplayKit 录屏
   - 第三方输入法处于激活状态
   - 本机 8100 端口有 WebDriverAgent 在监听
4. 签名情况(企业证书、Team `WJ34MKGGVD`)可以用于 **向苹果举报**,让证书被吊销,这是成本最低的打击手段。
