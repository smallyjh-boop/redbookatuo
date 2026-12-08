# 采集信号说明:判据、预期差异、误报风险

> 所有信号都只读本机自身公开 API。标注的"预期差异"是假设,**必须用测试机实测数据验证**,
> 阈值不要照抄,要用真人样本标定(尤其辅助功能用户)。

## A. 触摸级(每个 UITouch)

| 信号 | 字段 | 真人预期 | 自动化预期 | 误报风险 |
| --- | --- | --- | --- | --- |
| 接触半径 | `majorRadius` | 随按压变化,有方差 | WDA 合成事件常为常量/很小;HID 物理触摸可能更接近真人 | 触控笔、戴手套 |
| 压力 | `force`/`maximumPossibleForce` | 支持机型上有变化 | 合成事件常恒定 | 不支持 force 的机型本就恒定,此信号无效 |
| 触摸类型 | `type` | `.direct`(手指) | HID 指针可能是 `.indirectPointer`;Pencil 是 `.pencil` | 用户外接鼠标/触控板也会是 indirect |
| 估计属性 | `estimated` | 真手指常带待修正估计值 | 合成事件通常没有 | — |
| 坐标抖动 | x/y | 落点有自然散布 | 可被 `jitter` 伪造,**单用不可靠** | — |
| 轨迹 | coalesced 采样 | 有弧度、变速、抖动 | 可被 `slide_path`/缓动伪造 | — |
| 采样密度 | 每手势样本数 | 60/120Hz 连续 | 合成滑动的中间点可能更规整或稀疏 | 高刷屏差异 |

> 结论延续 `docs/`:坐标和轨迹能被它自带 API 绕过;**`majorRadius`/`force`/`type`/`estimated` 这类"事件来源属性"更难伪造**,是 WDA 模式的重点。HID 模式因为是真实硬件触摸,要靠 B 组环境信号。

## B. 环境级(周期快照)

| 信号 | 字段 | 指向 | 误报风险 |
| --- | --- | --- | --- |
| 辅助触控开启 | `assistiveTouchOn` | **HID 模式强制要求**,是高价值信号 | 肢体障碍用户会长期开启——**必须白名单/单独模型,严禁据此直接处罚** |
| 正在录屏 | `isRecording` | HID 模式截图靠录屏 | 用户正常录屏、直播 |
| 系统 VPN | `vpnActive` | 免电脑 Agent 模式的 WireGuard | 大量用户常开 VPN,**弱信号** |
| 本机 8100 端口 | `port8100Open` | WDA 在听 | 端口可改;其它开发工具 |
| 本机 9096 端口 | `port9096Open` | AScript 输入法通道 | — |
| 外设数量 | `externalAccessoryCount` | 参考(ESP32 走 BLE 不一定出现) | 耳机、车机等 |
| 设备静止 | `deviceStationary`/`accelMagnitude` | 挂机设备常年不动 | 手机放桌上正常使用也静止——**弱信号,只作辅助** |

## C. 组合判据(建议)

单信号都可能误报或被绕过。建议按模式组合:
- **疑似 HID 模式**:`assistiveTouchOn` + `isRecording` + 触摸 `type` 非 direct(或半径异常稳定),三者同时成立时置信度才高。
- **疑似 Agent/WDA 模式**:`port8100Open` 或 `vpnActive` + 触摸 `estimated==false` + `majorRadius` 方差极低 + 操作 24h 无休。
- 最终判定必须叠加服务端行为信号(见 `docs/05` §2、§6),客户端信号只负责"提名"。
