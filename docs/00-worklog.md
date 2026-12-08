# 工作记录(阶段一:AScript 拆解与检测预研)

## 时间线

| 日期 | 提交 | 工作内容 | 产出 |
| --- | --- | --- | --- |
| 2026-12-08 | `632acab` | 根据公开的 WebDriverAgent / XCTest 原理,推导 AScript 类工具的架构;复刻通用控制链路;搭建触摸特征检测原型 | `docs/01`–`03`、`lab/`、`detection/`、`tests/` |
| 2026-12-08 | `31110ea` | 从官方安装清单 `AScript.plist` 拿到安装包(build 4011),做静态分析 | `docs/04-static-analysis-v4011.md` |
| 2026-12-08 | `0d1ce68` | 写拆解脚本,提取明文 Python 源码、网页 IDE、元数据、原生符号和 URL | `tools/extract_ascript_ipa.py`、`third_party/ascript-ios-4011/` |
| 2026-12-08 | `58368a7` | 依赖分析:哪些部分依赖闭源原生层,包内附带的第三方库版本 | `third_party/ascript-ios-4011/DEPENDENCIES.md`、`requirements-bundled.txt` |

## 已确认的结论(静态分析)

1. **签名**:用的是韩国 NongHyup Agribusiness Group 的企业 In-House 证书(Team `WJ34MKGGVD`),描述文件里的 App ID 和 AScript 的 Bundle ID 对不上,属于被滥用的第三方企业证书。
2. **架构**:主 App 内置 CPython 3.12,另带 OpenCV、PaddleOCR、YOLO;Python 层是明文源码,核心能力靠 `rubicon-objc` 调用闭源的原生类。
3. **三种触摸注入方式**:
   - WDA 模式:WebDriverAgentLib 很可能编进了主程序,在进程内分发命令;`localhost:8100` 作为后备
   - ESP32 蓝牙 HID 模式
   - NexTap 机械臂
4. **辅助组件**:
   - ReplayKit 录屏扩展:负责截图
   - 自定义输入法:负责输入文字
   - 内置 WireGuard VPN:配置由服务端下发
   - 云控 WebSocket:`control.ascript.cn:8180`
   - 多种后台保活模式
5. **自带反检测**:点击坐标抖动、在区域内随机点击、多段滑动轨迹、缓动曲线、随机贝塞尔控制点。

## 尚未验证的推测(需要动态分析)

- 免电脑拉起 WDA 的完整流程:配对文件、回环 VPN、挂载开发者磁盘镜像、`/api/poc/lockdown`
- WDA 合成触摸的属性:触摸半径是否不变、按压力度是否为 0
- HID 模式下 `UITouch.type` 和事件特征
- 本机 8100 和 9096 端口能否从目标 App 探测到
- VPN 配置和云控通道的协议内容

## 决策记录

| 决策 | 原因 |
| --- | --- |
| 源码用静态方式提取,安装包二进制、模型和第三方库都不入库 | 体积大,分析价值低;原始安装包可以按 SHA-256 重新下载 |
| 不在 PC 上为闭源原生类做伪实现 | 等于重写 AScript,而且测不到真实行为 |
| 仓库在本阶段结束后改为私有 | 仓库里有第三方代码(没有开源许可)和检测方案,由仓库负责人决定改私有的时间 |

## 下一阶段待办

1. 向苹果举报被滥用的企业证书。
2. 开发一个自研的信号采集测试 App:采集触摸数据(时间戳、坐标、力度、触摸半径、触摸类型)和环境信号(VPN、开发者模式、录屏、第三方输入法、外接指针设备、本机端口)。
3. 在隔离的测试机上对 AScript 做动态分析,三种模式分别采集样本;对照组用开源 WebDriverAgent。
4. 用真实数据标定 `detection/scorer.py`,再打开 AScript 自带的抖动和缓动做对抗测试。
5. 服务端行为特征原型;摸清云控协议后用来识别群控。
