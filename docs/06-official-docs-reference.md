# AScript 官方文档参考索引(公开文档,2026-12-08 整理)

> 来源是 AScript 公开文档站 `https://www.ascript.cn/docs/`(任何人可访问)。
> 本文是**转述的要点索引,不是原文镜像**(文档有版权)。要看原文请走下面的链接。
> 这里只摘录对"理解运行机制 + 做检测"有用的部分,并标出它印证或修正了我们之前哪些推断。

## 站点地图(iOS 部分)

| URL | 主题 |
| --- | --- |
| `/docs/ios/intro/` | iOS 引擎总览、API 速览、性能数据 |
| `/docs/ios/download/app/` | 下载安装 |
| `/docs/ios/download/wda-mode/` | 免越狱 Agent 模式激活(即 WDA 模式) |
| `/docs/ios/download/hid-mode/` | ESP32 HID 外设模式 |
| `/docs/ios/devtools/` | 选择开发工具(Web-IDE / PyCharm / VSCode) |
| `/docs/ios/esp32/` | ESP32-HID 外设接口 |
| `/docs/ios/api/action/`(及 `/ime/`、`/nextap/`) | 基础动作 API |
| `/docs/ios/api/node/intro/` | 控件检索 |
| `/docs/ios/api/screen/`(及 `/vlm/cloud/`) | 图色、OCR、YOLO、AI 识别 |
| `/docs/ios/api/ui/webwindow/` | WebWindow UI |
| `/docs/ios/api/tunner/http/`、`/tunner/thread/` | 通信、多线程 |
| `/docs/ios/api/db/mysql/` | 云 MySQL |
| `/docs/ios/api/file/`、`/media/`、`/system/`、`/cloud_control/` | 文件、媒体、系统、云控 |
| `/docs/service/cloud/intro/`、`/docs/service/cloud/ws/` | 超级云控、自对接云控(WebSocket) |
| `/docs/service/db/`、`/docs/service/yolo-training/` | 云数据库、YOLO 训练 |

## 1. 两种模式(官方对比)—— 直接对应检测信号

| 维度 | Agent 模式(默认,即 WDA) | HID 模式(ESP32) |
| --- | --- | --- |
| 触摸来源 | "Agent 通道"(= 进程内 XCTest,见 `docs/05`) | ESP32 蓝牙 HID 物理信号 |
| 截图方式 | **系统截图** | **系统录屏扩展(Broadcast Extension)** |
| 硬件成本 | 0 | ESP32 芯片约 9–20 元 |
| **是否需开发者模式** | **需要** | 不需要 |
| 最低 iOS | 15(宣称已适配 27+) | 13 |
| 其它强制项 | 激活走 XCTest;**重启后激活失效,需重新激活** | **必须开启"辅助触控"(AssistiveTouch)**,否则只移动不点击;蓝牙设备名以 `AS_` 开头,首次需配对 |

**这几行基本就是检测清单:**
- Agent 模式 → 设备**开了开发者模式**、存在 XCTest 自动化会话、刚重启后需重新激活(说明是人工挂机)。
- HID 模式 → 设备**开了辅助触控**、连着名为 `AS_*` 的蓝牙 HID 设备、正在录屏(Broadcast Extension 活跃)。辅助触控 + 蓝牙指针这个组合,正常用户极少出现,是高价值信号。

## 2. 云控(印证并补充 `docs/05`)

- 官方"超级云控"控制台:`http://control.ascript.cn:8088`(HTTP 控制台)——和我们之前从二进制里找到的 `ws://control.ascript.cn:8180/ws/device`(设备侧 WS)是同一套云控的两个面:`:8088` 是人用的控制台,`:8180` 是设备连的通道。
- 官方宣传的云控能力:设备分组、画面回传、实时运行状态、**批量启停和下发指令、定时任务、自定义交互数据**。这证实了 §`docs/05` 里"一对多群控"的判断。
- 有"自对接云控(WebSocket)"文档 `/docs/service/cloud/ws/`,说明第三方可以自建云控服务端——即市面上会存在非官方的 `control` 地址。

## 3. 公开 API 速览(用于识别脚本在做什么)

官方列出的 iOS Python API(`ascript.ios.*`),和仓库里提取的源码一致:

| 模块 | 能力 |
| --- | --- |
| `action` | `click(x,y,duration,jitter)`、`click_random`、`slide`、`slide_path`、`touch_and_slide`、`input`、`keys`、`double_tap`、`home`、`slide_left/right/up/down` |
| `node.Selector` | 按 label/name/type/xpath/关系/点探测查控件,链式 `.click()/.input()/.find(timeout)` |
| `screen` | `Ocr`(PaddleOCR V5)、`Ocr.vision`(Apple Vision,iOS16+)、`Ocr.mlkit`、`yolov11.load(param,bin,yaml,nc,use_gpu)`、`FindImages`、`FindColors`、`CodeScanner`、`opencv` 算子链 |
| `system` | `app_start`(宣称 465+ App 启动库)、剪贴板、`notify`、`device`(UUID/系统版本/屏幕/朝向/IP)、`KeyValue`、`Control`(云控) |
| `ui.WebWindow` | 内嵌 HTML/JS UI,Python-JS 互调 |
| `ime`、`media`、`pymysql`、`requests` | 输入法、媒体、云 MySQL、HTTP |

**反检测相关**:官方在 `action.click` 文档里明确写了 `jitter`(随机抖动)参数,`slide_path` 支持多段轨迹和自定义每段耗时——印证了"坐标/轨迹层面的拟人是它的卖点",检测不能只看坐标重复和直线滑动。

## 4. 官方自报性能(iPhone 15 / iOS 17)—— 行为节奏参考

截图 50ms、控件检索 15ms、全屏找色 20ms、全屏找图 120ms、PaddleOCR 全屏 400ms、YOLO 300ms,宣称可连续运行 24h+。
含义:脚本的"看一眼→动一下"循环间隔通常在几十到几百毫秒的识别开销之上,再叠加脚本自己的 `sleep`;**连续 24 小时无休**本身就是服务端侧的强特征。

## 5. 对我们结论的修正/确认

| 之前的说法 | 官方文档 | 结论 |
| --- | --- | --- |
| 截图走 ReplayKit 录屏 | 只有 **HID 模式**才是录屏;Agent 模式是系统截图 | 修正:按模式区分 |
| WDA 可能进程内 | 官方称 "Agent / no-WDA",但仍需开发者模式 + XCTest 激活 | 确认:是 XCTest 进程内方案,不是独立 Runner |
| 免电脑但重启后要重来 | 官方明确"关机后激活失效,需重新激活" | 确认:这是挂机设备的一个可观测特征 |

> 下一步(仍在自有测试机 / 自有数据范围内):用测试机核对第 1 节每一条信号的真实可采集性和误报率。采集方案见 `collector-ios/`。
