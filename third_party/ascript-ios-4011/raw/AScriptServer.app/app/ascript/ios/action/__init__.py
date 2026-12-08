import random
from typing import Sequence, Union
from ascript.ios import system
from ascript.ios.developer.api import oc
from ascript.ios.screen.gp import Point

KEY_HOME = "home"
KEY_VOLUMEUP = "volumeup"
KEY_volumedown = "volumedown"
KEY_POWER = "power"
KEY_SNAPSHOT = "snapshot"
KEY_POWER_AND_HOME = "power_plus_home"


def _to_point(v):
    return float(v) / system.client.scale


def click(x, y: int = 0, duration: float = 20, jitter: int = 0):
    """jitter:点击随机抖动(像素)。>0 时在 [-jitter, jitter] 范围内对 x、y 各加一个随机偏移(拟人/反检测)。"""
    if isinstance(x, Point):
        y = x.y
        x = x.x

    if jitter and jitter > 0:
        x += random.randint(-jitter, jitter)
        y += random.randint(-jitter, jitter)

    x = _to_point(x)
    y = _to_point(y)

    system.client.tap(x, y, duration / 1000)

    # if duration == 20:
    #     system.client.tap(x, y)
    #     return

    # x = int(x)
    # y = int(y)
    #
    # system.client.click(x, y, duration / 1000)


def click_random(x1: int, y1: int, x2: int, y2: int, duration: int = 20) -> bool:
    """在矩形区域 (x1,y1)-(x2,y2) 内随机点击一个点(像素坐标)。x1/x2、y1/y2 不要求大小顺序。"""
    rx = random.randint(min(x1, x2), max(x1, x2))
    ry = random.randint(min(y1, y2), max(y1, y2))
    click(rx, ry, duration)
    return True


def double_tap(x: int, y: int):
    x = _to_point(x)
    y = _to_point(y)
    system.client.double_tap(x, y)


def slide(x1: int, y1: int, x2: int, y2: int, duration: float = 200):
    x1 = _to_point(x1)
    y1 = _to_point(y1)
    x2 = _to_point(x2)
    y2 = _to_point(y2)
    system.client.swipe(x1, y1, x2, y2, duration / 1000)


def _path_point(v):
    if isinstance(v, Point):
        return v.x, v.y
    if isinstance(v, dict):
        return v["x"], v["y"]
    return v[0], v[1]


def slide_path(points: Sequence[Union[Point, Sequence[float], dict]],
               duration: int = 800,
               durations: Sequence[int] = None,
               touch_down_duration: int = 0,
               touch_up_duration: int = 0):
    """按多段轨迹滑动。points 为像素坐标;durations 为每段移动耗时(毫秒)。"""
    if len(points) < 2:
        raise ValueError("slide_path requires at least two points")

    pts = []
    for p in points:
        x, y = _path_point(p)
        pts.append((_to_point(x), _to_point(y)))

    segment_count = len(pts) - 1
    if durations is None:
        per_segment = max(0, int(duration)) / segment_count
        durations = [per_segment] * segment_count
    elif len(durations) != segment_count:
        raise ValueError("durations length must equal len(points) - 1")

    actions = [
        {"type": "pointerMove", "duration": 0, "x": pts[0][0], "y": pts[0][1]},
        {"type": "pointerDown", "button": 0},
    ]
    if touch_down_duration and touch_down_duration > 0:
        actions.append({"type": "pause", "duration": int(touch_down_duration)})
    for (x, y), seg_duration in zip(pts[1:], durations):
        actions.append({
            "type": "pointerMove",
            "duration": max(0, int(seg_duration)),
            "x": x,
            "y": y,
        })
    if touch_up_duration and touch_up_duration > 0:
        actions.append({"type": "pause", "duration": int(touch_up_duration)})
    actions.append({"type": "pointerUp", "button": 0})

    payload = [{
        "type": "pointer",
        "id": "finger1",
        "parameters": {"pointerType": "touch"},
        "actions": actions,
    }]
    return system.client.perform_w3c_actions(payload)


def touch_and_slide(from_x: int,
                    from_y: int,
                    to_x: int,
                    to_y: int,
                    touch_down_duration: int = 500,
                    touch_move_duration: int = 1000,
                    touch_up_duration: int = 500):
    from_x = _to_point(from_x)
    from_y = _to_point(from_y)
    to_x = _to_point(to_x)
    to_y = _to_point(to_y)

    system.client.touch_and_swipe(from_x, from_y, to_x, to_y,
                                  touch_down_duration / 1000, touch_move_duration / 1000, touch_up_duration / 1000)


def _screen_wh():
    # window_size() 默认返回截图像素尺寸;slide() 内部再按 scale 折算到点,故这里传像素即可。
    return system.client.window_size()


def slide_left():
    w, h = _screen_wh()
    slide(int(w * 0.8), int(h * 0.5), int(w * 0.2), int(h * 0.5), 300)


def slide_up():
    w, h = _screen_wh()
    slide(int(w * 0.5), int(h * 0.8), int(w * 0.5), int(h * 0.2), 300)


def slide_right():
    w, h = _screen_wh()
    slide(int(w * 0.2), int(h * 0.5), int(w * 0.8), int(h * 0.5), 300)


def slide_down():
    w, h = _screen_wh()
    slide(int(w * 0.5), int(h * 0.2), int(w * 0.5), int(h * 0.8), 300)


def input(value, interval=120):
    """输入文本。interval=逐字间距(★毫秒,仅 iOS<18 跨 App 逐字输入生效),默认 120;
    长串/中文乱跳就调大(如 200~350),想更快就调小。iOS>=18 整串一次,interval 不影响。"""
    keys(value, interval)


def home():
    key_press(KEY_HOME)


def keys(value, interval=120):
    system.client.send_keys(value, interval)


def key_press(key):
    system.client.press(key)


def key_press_hid(key, duration: float = 20):
    system.client.press_duration(key, duration / 1000)
