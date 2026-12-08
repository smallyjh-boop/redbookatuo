# redbookatuo — iOS 自动化工具(AScript 类)运行流程研究与检测

本仓库用于**防御性安全研究**:拆解 AScript 这类基于 WebDriverAgent(WDA)的 iOS 自动化工具的运行流程,
在实验环境中复刻其**通用控制链路**,并据此设计客户端与服务端的**检测特征和风控策略**。

> 范围说明:这里只复刻通用的自动化控制链路(脚本 → HTTP → WDA → XCTest 合成触摸),
> 演示目标是一个 mock 设备/通用 UI,**不包含任何针对小红书业务的自动操作脚本**(点赞、关注、评论、发布、养号等)。
> 实验请只在自有测试设备和测试账号上进行。

## 目录

| 路径 | 内容 |
| --- | --- |
| `docs/00-worklog.md` | 工作记录:时间线、结论、待验证项、决策、待办 |
| `docs/01-architecture.md` | AScript 类工具的架构与运行流程拆解 |
| `docs/02-detection.md` | 客户端 / 服务端检测信号与安全优化建议 |
| `docs/03-lab-guide.md` | 实验环境使用说明 |
| `docs/04-static-analysis-v4011.md` | AScript build 4011 安装包静态分析结果 |
| `docs/05-server-protocol.md` | 服务端接口与协议(纯从客户端代码还原,未连接其服务器) |
| `docs/06-official-docs-reference.md` | 官方公开文档要点索引(转述,非镜像) |
| `collector-ios/` | 自研信号采集测试 App(Swift/UIKit)与分析桥接 |
| `lab/wda_client.py` | 最小 WDA HTTP 客户端(复刻工具与设备的通信层) |
| `lab/mock_wda.py` | 模拟 WDA 服务端,记录合成的触摸事件,无需真机 |
| `lab/script_engine.py` | 仿 AScript 风格的脚本 API(click / swipe / find_text / sleep) |
| `detection/features.py` | 从触摸事件轨迹中提取自动化特征 |
| `detection/scorer.py` | 基于特征的自动化风险评分 |
| `detection/simulate.py` | 生成"人类"与"脚本"两类触摸轨迹,用于验证检测效果 |
| `tools/extract_ascript_ipa.py` | 安装包静态拆解脚本 |
| `third_party/ascript-ios-4011/` | 从 AScript 安装包提取的源码和元数据(第三方代码,仅供内部分析) |
| `ipa/` | AScript 原始安装包、SHA256 校验值、测试机安装说明 |
| `tools/decode_app_bundle.py` | 把 .app 里的二进制 plist、Mach-O 解码成文本 |
| `tests/` | 单元测试 |

## 快速开始

```bash
python3 -m pytest -q
```

```bash
python3 -m lab.demo
```

`lab.demo` 会启动 mock WDA,用脚本引擎跑一段通用流程,再把记录下的事件交给检测器打分。
