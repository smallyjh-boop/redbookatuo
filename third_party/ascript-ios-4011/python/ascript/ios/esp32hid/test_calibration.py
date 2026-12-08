"""
BLE HID 绝对定位校准测试

在目标设备上运行，依次点击 9 个已知坐标（3x3 网格）。
每个点击间隔 4 秒，方便截图记录实际落点位置。

使用方法:
1. 打开一个纯白/纯色背景的 App（如备忘录空白页），方便观察指针落点
2. 运行此脚本
3. 每次点击后立即截图
4. 事后在截图上量出每个实际落点的物理像素坐标
5. 将结果填入下方表格，发给开发者分析

结果记录表:
  点位  |  目标坐标(px)  |  发送abs值  |  实际落点(px)  |  X偏差  |  Y偏差
  ------|---------------|------------|---------------|--------|-------
  左上  |               |            |               |        |
  中上  |               |            |               |        |
  右上  |               |            |               |        |
  左中  |               |            |               |        |
  中心  |               |            |               |        |
  右中  |               |            |               |        |
  左下  |               |            |               |        |
  中下  |               |            |               |        |
  右下  |               |            |               |        |
"""
import time
from ascript.ios.esp32hid.ble_device import BleDevice


def run_calibration():
    device = BleDevice()

    print("=" * 50)
    print("BLE HID 绝对定位校准测试")
    print("=" * 50)

    # 连接
    print("\n[1/3] 正在连接设备...")
    ok = device.connect()
    if not ok:
        print("连接失败，退出")
        return
    print(f"连接成功，设备状态: {device.state()}")

    # 读取屏幕参数
    w, h = device._current_screen_size()
    scale = device._retina_scale
    print(f"\n屏幕信息:")
    print(f"  物理像素: {w} x {h}")
    print(f"  逻辑点:   {w/scale:.0f} x {h/scale:.0f}")
    print(f"  Retina:   {scale:.0f}x")

    # 3x3 网格：20%、50%、80% 位置
    ratios = [0.2, 0.5, 0.8]
    names = [
        "左上", "中上", "右上",
        "左中", "中心", "右中",
        "左下", "中下", "右下",
    ]

    points = []
    for ry in ratios:
        for rx in ratios:
            px_x = int(w * rx)
            px_y = int(h * ry)
            abs_x, abs_y = device._to_esp32(px_x, px_y)
            points.append((px_x, px_y, abs_x, abs_y))

    print(f"\n[2/3] 即将依次点击 {len(points)} 个点")
    print("请打开一个纯色背景 App，准备截图")
    print("5 秒后开始...\n")
    time.sleep(5)

    # 依次点击
    for i, (px_x, px_y, abs_x, abs_y) in enumerate(points):
        name = names[i]
        print(f"  [{i+1}/9] {name}: 目标({px_x}, {px_y})px  abs({abs_x}, {abs_y})")
        device.click(px_x, px_y, duration=150)
        if i < len(points) - 1:
            print(f"         等待 4 秒，请截图...")
            time.sleep(4)

    # 汇总
    print("\n" + "=" * 50)
    print("[3/3] 测试完成！请对照截图填写实际落点坐标:")
    print("=" * 50)
    print(f"\n设备: ________ / iOS ________")
    print(f"屏幕: {w}x{h}px ({w/scale:.0f}x{h/scale:.0f}pt, {scale:.0f}x)\n")

    header = f"{'点位':<6} {'目标X':>6} {'目标Y':>6} {'absX':>6} {'absY':>6} {'实际X':>6} {'实际Y':>6}"
    print(header)
    print("-" * len(header))
    for i, (px_x, px_y, abs_x, abs_y) in enumerate(points):
        print(f"{names[i]:<6} {px_x:>6} {px_y:>6} {abs_x:>6} {abs_y:>6} {'____':>6} {'____':>6}")

    print(f"\n请将以上表格填写完整后发给开发者。")
    print(f"有了 9 个点的数据，就能判断偏差是 scale/offset/非线性，")
    print(f"从而在代码中做精确补偿。")


if __name__ == "__main__":
    run_calibration()
