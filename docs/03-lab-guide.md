# 实验环境说明

1. `python3 -m lab.demo`:启动 `lab/mock_wda.py` 模拟设备,运行 `lab/script_engine.py` 中的通用脚本,
   mock 设备记录所有合成触摸事件,最后用 `detection/scorer.py` 打分。
2. 真机实验(自有测试机):用 Xcode 构建开源 WebDriverAgent,`iproxy 8100 8100` 转发后,
   把 `WDAClient("http://127.0.0.1:8100")` 指向真机,对**自研测试 App** 运行脚本,
   在测试 App 里采集 UITouch 数据并与真人样本对比,标定 `detection/scorer.py` 中的阈值。
3. `detection/simulate.py` 生成的轨迹仅用于单元测试和演示,不能替代真机数据。
