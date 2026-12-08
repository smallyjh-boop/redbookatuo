# AScript 服务端接口与协议(从客户端侧还原)

> 本文**只依据仓库里已有的客户端材料**还原:明文 Python 源码(`third_party/.../python/`)、原生二进制的符号和字符串(`third_party/.../native/`、`decoded/macho/`)。
> **没有连接过 AScript 的任何服务器**,下面所有"服务端行为"都是从客户端怎么调用反推出来的,属于推断,需要日后用你自己测试机上的抓包来印证。
> 标注"推断"的条目尤其如此。

## 0. 端点总览

| 端点 | 地址 | 载体 | 角色 |
| --- | --- | --- | --- |
| HTTP 业务后端 | `https://as.airscript.cn/`(推断为 `ASHttpManager` 的基址) | HTTPS | 授权卡密、心跳、版本、VPN 配置 |
| 云控通道 | `ws://control.ascript.cn:8180/ws/device` | WebSocket(明文) | 远程下发操作指令、回传结果和截图(群控) |
| AI 通道 | `wss://ai.ascript.cn/api/device` | WebSocket(TLS) | 配对码连接、RPC、工程指令、HTTP 代理 |
| 远程 IDE VPN | `ide.airscript.cn:51820` | WireGuard(UDP 51820) | 免电脑模式下把手机并入隧道 |
| 本机 IDE 服务 | 手机本机 `GCDWebServer`,`/api/*` | HTTP | 网页 IDE 的后端,**运行在手机上**,不是远程服务端 |

> 注意区分:上表最后一行的 `/api/*` 是**手机本机**起的服务(编辑器用),前四行才是 AScript 的**远程服务端**。原生二进制里泄露的构建路径 `/tmp/ascript-release-4011/...` 也说明这些 `/api` 处理器编译在客户端内。

---

## 1. HTTP 业务后端(`ASHttpManager`)

从 `AScriptServer.objc_methods.txt` 里 `ASHttpManager` 的方法名还原。所有请求推断都带统一的 `commonParameters` 和 `headers:deviceId:`(即每个请求都携带设备标识)。

| 客户端方法 | 推断的服务端用途 | 关键参数(推断) |
| --- | --- | --- |
| `getAppinfo:success:failure:` | 取 App 基本信息/开关配置 | deviceId、version |
| `getCardInfo:card:success:failure:` | **卡密校验**:查一张卡的有效期和状态 | card(卡号)、deviceId |
| `sendHeartBit:card:bit:success:failure:` | **心跳**:维持卡密与设备绑定,计时扣费 | card、deviceId、bit(心跳序号/用量) |
| `getUpdateInfo:failure:` | 查新版本 | version |
| `getVpnConfig:failure:` | **下发 WireGuard 配置**(对应 `/api/node/getVpnConfig`) | deviceId |
| `requestScreenshot:success:failure:` | 推断为云控侧请求设备截图 | deviceId |

**对检测/风控的含义**:
- 它的授权模型是**卡密 + 设备绑定 + 心跳计费**。心跳接口会周期性打到 `as.airscript.cn`,是客户端侧一个稳定的对外特征(固定 host、固定周期)。
- VPN 配置由服务端按设备下发,见 §4。

---

## 2. 云控通道(`ASWSClientManager`,群控核心)

- 连接:Python `system.Control.connect(address)` → `oc.ws_connect(url, account)` → 原生 `ASWSClientManager connect:developerAccount:`。
- 地址规则(`system/__init__.py` 的 `Control`):传 `ws://`/`wss://` 开头就连自定义通道;传**纯数字账号**就连默认通道 `ws://control.ascript.cn:8180/ws/device`,数字作为 `developerAccount`。
- 状态机:`ws_state()` 返回 `0 断开 / 1 已连接 / -1 连接中 / -2 断开中`。
- 发送节流:`Control.send` 里有 `0.7s` 最小间隔。

### 2.1 设备 → 服务端(上行,客户端主动发)

| 客户端方法 | 推断含义 |
| --- | --- |
| `sendDeviceInfoMsg:` / `sendDeviceInfoMsgFormPy:`(Python 的 `Control.send`) | 上报设备信息/状态/自定义数据 |
| `sendAppRunMsg:` | 上报"脚本已开始运行" |
| `sendAppStopSuccessMsg:` / `sendAppStopFailMsg:msg:` | 上报"脚本已停止/停止失败" |
| `sendResultOK:dic:` / `sendResultFail:dic:msg:` | 回传指令执行结果(成功/失败) |
| `sendWdMsg:` | 推断:回传控件树/WDA 相关数据 |
| `sendscreenShotMsg:` | 回传屏幕截图(`compressImage:maxSideLength:` 先压缩) |

### 2.2 服务端 → 设备(下行,远程下指令)

`webSocket:didReceiveMessage:` 收到后分派:

| 客户端方法 | 推断含义 |
| --- | --- |
| `actionCmdMsg:` | **远程下发一条操作指令**(点击/滑动/运行某脚本等) |
| `appStopCmdMsg:` | 远程下发停止指令 |
| → 透传给 Python:`tunner_ws_call_py(data_json)` → `utils.control_tunner(dict)` | 云控指令进入 Python 回调,由脚本处理 |

**含义**:这是一个典型的**一对多群控**结构——一个控制端(developerAccount/数字账号)可以给挂在同一账号下的多台设备下发 `actionCmdMsg`,设备回 `sendResultOK/Fail` 和截图。消息是 **JSON**(`dictionaryWithJSON:`),通道是 **ws:// 明文**,这两点对识别和取证都有意义。

---

## 3. AI 通道(`ASAIConnectionManager`)

- 地址:`wss://ai.ascript.cn/api/device`(TLS)。
- 配对:`connectWithPairingCode:` / `sendPairing` / `pendingCode` / `resumeToken`——用**配对码**把一个外部客户端(很可能是 PC/AI 侧的 IDE)连到这台设备,断线用 `resumeToken` 续连。
- 能力:
  - `handleRPCRequest:` + `sendRPCResponseID:result:error:`:一套 **RPC**。
  - `executeProjectCommand:params:completion:`:远程执行工程命令。
  - `executeHTTPRequest:completion:` + `isAllowedHTTPPath:` / `isAllowedStaticHTTPPath:`:**把 HTTP 请求代理到本机 `/api/*`**,并有一张白名单限制可访问路径。
- 含义:这条通道让外部(PC/AI)能远程驱动设备上的网页 IDE 后端,等于把 §5 的本机接口暴露到公网(经 `ai.ascript.cn` 中转)。

---

## 4. 远程 IDE VPN(WireGuard)

- 端点:`ide.airscript.cn:51820`(WireGuard 默认 UDP 端口),配置由 §1 的 `getVpnConfig` / `/api/node/getVpnConfig` 下发,App 内置 WireGuard(`com.wireguard.ios.app_group_id`)。
- 推断用途:**免电脑模式(wda-mode)**下,把手机接入 AScript 的隧道,使远程 IDE / 配对端能直达手机本机的 `localhost:8100`(WDA)和 `/api/*`,无需 USB。官方文档页:`https://www.ascript.cn/docs/ios/download/wda-mode/`。
- 这解释了之前的疑问:免电脑拉起 WDA = 本机起 WDA(进程内) + WireGuard 打通远程可达 + `/api/poc/lockdown` 走 lockdown 协议挂载开发者镜像。细节仍需动态验证。

---

## 5. 本机 IDE 后端(手机上的 `GCDWebServer`,`/api/*`)

这些**不是远程服务端**,是手机本机给网页 IDE(`web/editor.html` 等)用的接口,但它们定义了"一条指令进来后本机怎么处理",也是 §3 AI 通道代理的目标。按前缀归类:

| 前缀 | 作用 | 对应 Python |
| --- | --- | --- |
| `/api/module/list|run|runline|stop` | 脚本工程的列出/运行/逐行运行/停止 | `developer/api/api_module.py` |
| `/api/code/` | 代码补全等(用到 `jedi`) | `api_code.py` |
| `/api/file/get|upload` | 工程文件读写 | `api_file.py` |
| `/api/screen/`、`/api/gp/`、`/api/webselector/` | 截图、找图找色、控件选择 | `api_screen.py`、`api_gp.py`、`api_node.py` |
| `/api/hid/register|frame|screenshot|apps|status|test` | HID 模式(ESP32)下的注册、投屏、截图 | `esp32hid/` |
| `/api/nextap/orientation` | 机械臂朝向 | `nextap.py` |
| `/api/poc/lockdown` | 免电脑拉起 WDA 的 lockdown 流程 | 原生 `PythonBridge` |
| `/api/node/getVpnConfig` | 本机转发到 §1 的 VPN 配置 | — |

---

## 6. 给检测与取证的要点

1. **客户端稳定外联特征**(可用于网络侧识别,均为 AScript 自身流量):
   - `as.airscript.cn` 周期性心跳(卡密计费)
   - `ws://control.ascript.cn:8180`(群控,明文 JSON)
   - `wss://ai.ascript.cn`、`ide.airscript.cn:51820/udp`(WireGuard)
2. **授权模型**是卡密+设备绑定+心跳,意味着封设备、封卡会直接影响一批挂机设备。
3. **群控规模**可从 §2 的结构推:一个 developerAccount 聚合多设备。要印证得靠你方服务端日志里"同控制特征的设备簇",**不是**去连它的云控服务器。
4. **下一步验证**(全部在你自有测试机 / 自有数据上):
   - 测试机抓包核对 §1–§4 的真实报文结构(host、路径、字段、心跳周期)。
   - 从小红书服务端日志找 §2 群控结构留下的设备簇与行为同步特征。
