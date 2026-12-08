"""
绝对鼠标方案测试脚本

测试步骤:
1. ESP32 烧录新固件后，iOS 设置 → 蓝牙 → 忘记设备，重新配对
2. 运行此脚本，按顺序测试各项功能
"""
import time
from ascript.ios.esp32hid.ble_device import BleDevice


def test_connect(device):
    """测试连接"""
    print("=" * 40)
    print("1. 测试连接")
    print("=" * 40)
    ok = device.connect()
    print(f"连接结果: {ok}")
    print(f"设备状态: {device.state()}")
    return ok


def test_click_center(device):
    """测试点击屏幕中心"""
    print("\n" + "=" * 40)
    print("2. 点击屏幕中心")
    print("=" * 40)
    w, h = device._current_screen_size()
    cx, cy = w // 2, h // 2
    print(f"屏幕: {w}x{h}px, 中心: ({cx}, {cy})")
    abs_x, abs_y = device._to_esp32(cx, cy)
    print(f"绝对坐标: ({abs_x}, {abs_y}) (应接近 2047,2047)")
    device.click(cx, cy)
    print("已点击中心")


def test_click_corners(device):
    """测试点击四个角落"""
    print("\n" + "=" * 40)
    print("3. 依次点击四个角落 (间隔2秒)")
    print("=" * 40)
    w, h = device._current_screen_size()
    margin = int(w * 0.05)  # 5% 边距，避开圆角

    corners = [
        ("左上", margin, margin),
        ("右上", w - margin, margin),
        ("右下", w - margin, h - margin),
        ("左下", margin, h - margin),
    ]

    for name, x, y in corners:
        abs_x, abs_y = device._to_esp32(x, y)
        print(f"  点击{name}: ({x},{y})px → abs({abs_x},{abs_y})")
        device.click(x, y)
        time.sleep(2)


def test_click_grid(device):
    """测试 3x3 网格点击，验证精度"""
    print("\n" + "=" * 40)
    print("4. 3x3 网格点击 (验证精度)")
    print("=" * 40)
    w, h = device._current_screen_size()

    for row in range(3):
        for col in range(3):
            x = int(w * (col + 1) / 4)
            y = int(h * (row + 1) / 4)
            abs_x, abs_y = device._to_esp32(x, y)
            print(f"  格子({row},{col}): ({x},{y})px → abs({abs_x},{abs_y})")
            device.click(x, y)
            time.sleep(1.5)


def test_swipe(device):
    """测试滑动"""
    print("\n" + "=" * 40)
    print("5. 测试滑动")
    print("=" * 40)
    w, h = device._current_screen_size()

    # 从中间向上滑
    print("  向上滑...")
    device.swipe(w // 2, h * 3 // 4, w // 2, h // 4, 500)
    time.sleep(2)

    # 从中间向下滑
    print("  向下滑...")
    device.swipe(w // 2, h // 4, w // 2, h * 3 // 4, 500)
    time.sleep(2)

    # 从左向右滑
    print("  向右滑...")
    device.swipe(w // 4, h // 2, w * 3 // 4, h // 2, 500)
    time.sleep(2)


def test_raw_send(device):
    """测试原始绝对坐标发送"""
    print("\n" + "=" * 40)
    print("6. 原始绝对坐标发送 (直接发 0-4095)")
    print("=" * 40)

    coords = [
        ("左上 1/4", 1024, 1024),
        ("中心",     2048, 2048),
        ("右下 3/4", 3072, 3072),
    ]

    for name, ax, ay in coords:
        print(f"  移动到{name}: abs({ax},{ay})")
        device.send(0, ax, ay)   # 移动，不按
        time.sleep(1)
        device.send(1, ax, ay)   # 按下
        time.sleep(0.1)
        device.send(0, ax, ay)   # 释放
        time.sleep(1.5)


def test_touch(device):
    """测试 touch 方法 (slide 的简写)"""
    print("\n" + "=" * 40)
    print("7. 测试 touch (点击指定坐标)")
    print("=" * 40)
    w, h = device._current_screen_size()
    x, y = w // 2, h // 3
    print(f"  touch({x}, {y})")
    device.touch(x, y)
    time.sleep(2)


def main():
    device = BleDevice()

    if not test_connect(device):
        print("连接失败，退出")
        return

    time.sleep(1)

    print("\n提示: 请确保 iOS 已在主屏幕或某个 App 中")
    print("测试将在 3 秒后开始...\n")
    time.sleep(3)

    test_click_center(device)
    time.sleep(2)

    test_click_corners(device)
    time.sleep(2)

    test_swipe(device)
    time.sleep(2)

    test_raw_send(device)
    time.sleep(2)

    test_click_grid(device)

    print("\n" + "=" * 40)
    print("全部测试完成!")
    print("=" * 40)
    print("观察要点:")
    print("  - 点击位置是否准确?")
    print("  - 四个角落是否都能到达?")
    print("  - 滑动方向是否正确?")
    print("  - 横屏时是否仍然准确? (可旋转后再跑一次)")


if __name__ == "__main__":
    main()
