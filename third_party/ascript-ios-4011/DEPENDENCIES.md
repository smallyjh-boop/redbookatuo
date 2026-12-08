# 依赖分析:这份源码能不能脱离 AScript App 运行

**结论:基本不能。** 补齐 PyPI 依赖(见 `requirements-bundled.txt`)只能让少数纯 Python 模块被导入。
核心功能都要通过 `rubicon.objc` 调用 AScript 主程序里的**闭源原生类**,这些类只存在于那个 iOS App 进程中。

## 1. 依赖分层

| 层 | 内容 | PC 上能否补齐 |
| --- | --- | --- |
| PyPI 纯 Python 库 | requests、retry、jedi、SimpleWebSocketServer、PyMySQL、openpyxl 等 | 可以(`pip install -r requirements-bundled.txt`) |
| PyPI 原生扩展库 | numpy、pandas、Pillow、opencv、cryptography | 可以(装对应平台的版本) |
| iOS 桥接库 | `rubicon-objc`、`toga-iOS`、`std_nslog` | 只在 Apple 平台上可用 |
| **AScript 闭源原生类** | `PythonBridge`、`NodeDispatcher`、`FBInProcessDispatcher`、`FBScreenshotCommands`、`ASNextapHelper`、`UIScreen` 等,以及 `kASRunModeKey` 等 NSUserDefaults 配置 | **不能**,只存在于 `AScriptServer` 二进制中 |

源码里 20 个模块直接依赖第 3、4 层,包括所有核心模块:`action`、`system`、`screen`、`wdapy`、`esp32hid`、`nextap`、`ime`、`ui`、`media`、`developer/*`。

## 2. 新发现:WebDriverAgent 很可能编进了主程序进程内

`wdapy/_base.py` 和 `_wdapy.py` 不走 HTTP,而是通过 `ObjCClass("FB"+"InProcess"+"Dispatcher")` 和 `PythonBridge.wdaDispatch` 在进程内分发 WDA 命令,截图直接调 `FBScreenshotCommands.fb_fastRawScreenshot()`。
原生二进制里还能看到 `XCSynthesizedEventRecord`、`XCPointerEventPath` 等 XCTest 私有类。
这说明 WebDriverAgentLib 很可能被**静态链接进 AScript 主程序**,`localhost:8100` 只是后备通道。
这一点修正了 `docs/04-static-analysis-v4011.md` 里"安装包里没有 WDA"的说法(没有的只是独立的 Runner),需要动态分析确认。

## 3. 做"实际运行测试"的可行方式

| 方式 | 可行性 | 说明 |
| --- | --- | --- |
| 在 PC 上补依赖直接运行这份源码 | ✗ | 缺闭源原生层。为它伪造原生类,等于重写 AScript,也测不到真实行为 |
| **在隔离测试机上安装官方安装包运行** | ✓ 推荐 | 所有依赖都已打包在 App 内。在它的网页 IDE(`web/editor.html` 对应的手机端服务)里写测试脚本,对自研测试 App 执行,在测试 App 里采集触摸和环境信号 |
| 在 Mac 上用开源 WebDriverAgent 加本仓库的 `lab/wda_client.py` | ✓ | 能复现 WDA 模式的合成触摸,用来做对照组;但测不到 AScript 的 HID 模式、机械臂模式和进程内 WDA 的差异 |
| 对 `wdapy`、`screen` 里的纯算法部分做离线静态阅读或单元研究 | ✓ | 例如找色找图、坐标换算、HID 校准算法,用于理解它的反检测参数 |
