# AScript 安装包(build 4011):测试机安装说明

| 项 | 值 |
| --- | --- |
| 文件 | `AScript-4011-yq.ipa`(84,750,129 字节) |
| SHA-256 | 见 `SHA256SUMS`;安装前用 `sha256sum -c SHA256SUMS` 校验 |
| 来源 | `https://ios.ascript.cn/AScript.plist` 中的下载地址,2026-12-08 获取 |
| 原签名 | NongHyup Agribusiness Group 的企业证书(Team `WJ34MKGGVD`),有效期到 2027-07-01;苹果随时可能吊销 |

> **第三方软件,仅限隔离测试机使用。** 不要装在个人或办公手机上,不要登录真实业务账号,测试机不要连办公网络。

## 方式 A:直接安装(用原企业签名)

在 Mac 上用 Apple Configurator 2 把 ipa 拖到测试机上;或者用 `ideviceinstaller -i AScript-4011-yq.ipa`(libimobiledevice)。
装好后在"设置 → 通用 → VPN 与设备管理"里信任 NongHyup 的证书。证书被吊销后,这种方式会失效。

## 方式 B:用自己的开发者证书重签(推荐)

好处是不用信任那张被滥用的证书,而且证书吊销后也能继续测试。主程序、3 个 `.appex` 扩展、`Frameworks/` 下的所有 framework,都要用你们自己的证书重新签名:

1. 在开发者账号里为测试机注册一个 App ID,包括 3 个扩展各自的 ID,开通 App Groups,生成 Development 描述文件。
2. 用 `codesign -f -s "<你的证书>"` 由内向外签名:先签 `Frameworks/*`,再签每个 `PlugIns/*.appex`(带各自的 entitlements),最后签主程序。
3. 重签后 App Group 会从 `group.com.aojoy.ascript.ios` 变成你们的 ID。主程序和扩展之间的共享(比如录屏扩展传截图)可能会失效,测到的录屏行为要以方式 A 为准。
4. 也可以用 Sideloadly、iOS App Signer 之类的工具,效果一样。

## 测试时建议记录的内容

- 首次启动时要求开启的权限,以及它引导你做的设置(开发者模式、VPN、录屏、输入法、蓝牙)
- 抓包:`/api/node/getVpnConfig`、`control.ascript.cn:8180`、`ai.ascript.cn`、`as.airscript.cn`
- 在三种运行模式下,目标测试 App 采集到的触摸数据和环境信号
