# AScript iOS build 4011 拆解材料

> **非本团队代码。** 本目录内容是从 AScript 公开分发的安装包里静态提取出来的,**仅供内部安全分析**。
> 安装包里没有附带任何 LICENSE 或开源声明。请勿再分发,也不要把本目录的代码合入产品代码。

## 来源

| 项 | 值 |
| --- | --- |
| 安装清单 | `https://ios.ascript.cn/AScript.plist` |
| 安装包 | `https://airscript.oss-cn-hangzhou.aliyuncs.com/ios/ios-tj/AScript-4011-yq.ipa` |
| 安装包 SHA-256 | `eda751fd801488a8cad9aac8dda89902f3be31ecbbcb953d9b6e3943226d86e0` |
| Bundle ID / 版本 | `com.aojoy.ascript.ios` / 1.26 (4011) |
| 提取方式 | `python3 -I tools/extract_ascript_ipa.py <ipa> third_party/ascript-ios-4011`,只做静态提取,没有执行包内任何代码 |

每个文件的 SHA-256 见 `MANIFEST.tsv`,总体摘要见 `summary.json`。

## 目录

| 目录 | 内容 | 建议先看 |
| --- | --- | --- |
| `python/ascript/ios/` | 内置 Python 运行时的明文源码(脚本 API 层) | `action/__init__.py`(点击/滑动/输入)、`system/__init__.py`(WDA/HID 模式切换)、`wdapy/`(WebDriverAgent 客户端)、`esp32hid/ble_device.py`(蓝牙 HID)、`nextap.py`(机械臂)、`node.py`(控件查找)、`screen/`(找图找色、OCR、YOLO)、`developer/`(网页 IDE 后端和 WebSocket) |
| `web/` | 手机端网页 IDE 的前端(编辑器、控件树、找色找图工具) | `editor.html`、`vtree.html`、`js/` |
| `meta/` | 主 App 和扩展的 Info.plist、描述文件(JSON)、OCR 配置,以及 Frameworks、`app_packages`、`python-stdlib` 的文件清单 | `embedded.mobileprovision.json`、`AScriptServer.Info.json` |
| `DEPENDENCIES.md` / `requirements-bundled.txt` | 依赖分析,以及包内附带的第三方库版本清单 |
| `native/` | 4 个原生二进制(主程序 + 3 个扩展)的链接库、Objective-C 类名和方法名、URL 和接口路径 | `AScriptServer.objc_methods.txt`、`AScriptServer.urls_and_api_paths.txt` |

## 完整文件与解码数据(仓库改为私有后补充)

| 路径 | 内容 |
| --- | --- |
| `/ipa/AScript-4011-yq.ipa` | 原始安装包,安装说明见 `/ipa/INSTALL.md` |
| `raw/AScriptServer.app/` | 安装包解压后的**完整** `.app` 目录(7,951 个文件,原样保留,包括 `.pyc`、模型、Frameworks、`.idea`) |
| `decoded/plists/` | 159 个 plist(包括二进制 plist)转成的 JSON |
| `decoded/macho/` | 149 个 Mach-O(主程序、扩展、所有 dylib)的链接库、符号表(`llvm-nm`)、可打印字符串 |
| `decoded/inventory.tsv` | 每个文件的 SHA-256、大小、类型 |
| `decoded/stats.json` | 解码统计。21 个 `NIBArchive` 格式的 nib 没有解码,可以在 Mac 上用 Xcode 或 `ibtool` 查看 |

用 `python3 -I tools/decode_app_bundle.py raw/AScriptServer.app decoded` 可以重新生成。

## 没有提取的内容(仅指 python/、web/、meta/、native/ 这几个精选目录)

- 原生 Mach-O 二进制本身(主程序约 58 MB)。只导出了文本信息;需要的话,用原始安装包配合 IDA、Ghidra 或 Hopper 分析。
- `.pyc` 文件、IDE 配置(`.idea/`,里面可能有开发者的本地信息)、Python 标准库、`app_packages` 里的第三方库(只保留了文件清单)、OCR 和 YOLO 模型、`websites/static/libs` 下的第三方前端库。
- 超过 256 KB 的图片资源。

## 初步线索(给后续分析用)

- **云控和 AI 通道**:`ws://control.ascript.cn:8180/ws/device`、`wss://ai.ascript.cn/api/device`
- **VPN 配置下发**:`%@/api/node/getVpnConfig`(对应内置的 WireGuard)
- **免电脑拉起 WDA**:`/api/poc/lockdown`、`PythonBridge wdaDDIMounted / wdaBootstrapFinished`,文档页 `https://www.ascript.cn/docs/ios/download/wda-mode/`
- **本机服务**:`http://localhost:8100`(WDA)、`http://127.0.0.1:9096/api/inputcontent`(输入法通道)、`/api/hid/*`(HID 模式)
- **崩溃和统计 SDK**:腾讯 Bugly、Google 的日志接口

背景分析见 `docs/04-static-analysis-v4011.md`。
